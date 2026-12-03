import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { createAlbumExportFiles as webFiles } from './albumExportFiles.web';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import { AlbumContentChanged } from '../domain/albumExport';
import { AlbumHandoffUnavailable, AlbumTransferFailure } from './albumExportFailures';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, type AlbumExportFiles, type AlbumAcquisitionTicket } from './albumExportPorts';
import { createAlbumExportController } from './albumExportController';

const id=(n:number)=>'b0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const root='file:///cache/ride-album-export-v1', output=(n:number)=>root+'/album-'+id(n)+'.zip';
const source='file:///picker/private.mov', name='ride-album-2026-12-04.zip';
const guard=()=>{}, signal=new AbortController().signal;
const signed='https://club.invalid/prefix/storage/v1/object/sign/chat-media/chat/one.mov?token=signed';
function ticket(bytes=3): Extract<AlbumAcquisitionTicket,{kind:'live'}> {
  return { kind:'live', storageBaseUrl:'https://club.invalid/prefix', signedUrl:signed,
    original:{kind:'live',objectId:'object',path:'chat/one.mov',bucket:'chat-media',bytes,contentType:'video/quicktime',
      version:{kind:'strong-etag', strongETag:'"exact"'}} };
}
function deferred<T>() {let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
function harness(copyEmbedded?: () => Promise<{ localUri: string }>) {
  const files=new Map<string,Uint8Array>(), dirs=new Set(['file:///cache',root]), events:string[]=[], removed:string[]=[];
  const state={id:0,available:true, failRemove:false, failSize:false, wrongSize:false, failWrite:false, failClose:false,
    verifyShare:(bytes:Uint8Array|undefined)=>assert.deepEqual(bytes,Uint8Array.of(4,5,6)),
    onTimerCancel:()=>{}, onOwnerCheck:()=>{},
    onWrite:async()=>{}, onRead:async()=>{}, onClose:()=>{}, share:async()=>{}, availability:async()=>{},
    fetch:async (_:string,_init:RequestInit)=>new Response(Uint8Array.of(1,2,3),{headers:{etag:'"exact"','Content-Type':'video/quicktime'}})};
  const join=(parts:(string|{uri:string})[])=>parts.map(p=>(typeof p==='string'?p:p.uri).replace(/\/+$/,'')).join('/');
  class Directory {
    uri:string; constructor(...p:(string|{uri:string})[]){this.uri=join(p);} get name(){return this.uri.split('/').at(-1);}
    get exists(){return dirs.has(this.uri);} create(){dirs.add(this.uri);}
    list(){const start=this.uri+'/';return [...dirs,...files.keys()].filter(s=>s.startsWith(start)&&!s.slice(start.length).includes('/'))
      .map(s=>dirs.has(s)?new Directory(s):new File(s));}
  }
  class File {
    uri:string; constructor(...p:(string|{uri:string})[]){this.uri=join(p);} get name(){return this.uri.split('/').at(-1);}
    get exists(){return files.has(this.uri);} get size(){if(state.failSize)throw Error('disk stat failed '+this.uri);return (files.get(this.uri)?.length??0)+(state.wrongSize?1:0);}
    get type(){return this.uri.endsWith('.mov')?'video/quicktime':'image/jpeg';}
    info(){return {exists:this.exists,size:this.size,modificationTime:1,creationTime:1};}
    create(opts:{overwrite:boolean}){assert.equal(opts.overwrite,false);if(this.exists||dirs.has(this.uri))throw Error('exists');files.set(this.uri,new Uint8Array());events.push('create');}
    delete(){if(state.failRemove)throw Error('busy');if(!files.delete(this.uri))throw Error('missing');removed.push(this.uri);events.push('delete');}
    open(mode:string){const f=this;let offset=0,closed=false;events.push('open:'+mode);
      return {get size(){return closed?null:f.size;},async readBytes(n:number){await state.onRead();if(closed)throw Error('closed');
        const b=files.get(f.uri)!.slice(offset,offset+n);offset+=b.length;return b;},
      async writeBytes(b:Uint8Array){await state.onWrite();if(closed||state.failWrite)throw Error('disk full');const before=files.get(f.uri)!;
        const all=new Uint8Array(before.length+b.length);all.set(before);all.set(b,before.length);files.set(f.uri,all);},
      close(){state.onClose();if(state.failClose)throw Error('disk full at close');if(closed)throw Error('duplicate close');closed=true;events.push('close');}};
    }
  }
  class Asset {
    static fromModule() {
      return copyEmbedded ? {uri:'file:///android_res/drawable/ride.jpg', localUri:null, name:'ride', type:'jpg'} : {uri:source, localUri:source};
    }
    downloadAsync() {
      assert.ok(copyEmbedded);
      return copyEmbedded();
    }
  }
  const modules:Record<string,unknown>={'expo-file-system':{File,Directory,Paths:{cache:new Directory('file:///cache')},FileMode:{ReadOnly:'r',WriteOnly:'w'}},
    'expo-sharing':{isAvailableAsync:async()=>{await state.availability();return state.available;},shareAsync:async(uri:string,opts:{mimeType:string;UTI:string;dialogTitle:string})=>{
      assert.equal(opts.dialogTitle,name);assert.equal(opts.mimeType,'application/zip');assert.equal(opts.UTI,'public.zip-archive');state.verifyShare(files.get(uri));events.push('share');await state.share();}},
    'expo-crypto':{randomUUID:()=>id(++state.id)},'expo-asset':{Asset},
    'expo/fetch':{fetch:(url:string,init:RequestInit)=>state.fetch(url,init)}};
  const filename=new URL('./albumExportFiles.native.ts',import.meta.url), req=createRequire(filename), exports:Record<string,unknown>={};
  const code=ts.transpileModule(readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',code)(exports,(n:string)=>modules[n]??req(n));
  const factory=exports.createAlbumExportFiles as ()=>AlbumExportFiles;
  return {files,dirs,state,events,removed,api:factory(),factory};
}
async function prepared(api:AlbumExportFiles,owner=guard){const s=await api.newSink(owner,signal);await s.write(Uint8Array.of(4,5,6));return s.finish(3);}

// Real controller and adapter, with only the OS modules and the one approved media row supplied locally.
async function nativeAlbum() {
  const h = harness(), jpeg = Uint8Array.of(255, 216, 255), uri = 'file:///picker/photo.jpg';
  h.files.set(uri, jpeg);
  h.state.verifyShare = bytes => assert.deepEqual([...bytes!.subarray(0, 2)], [80, 75]);
  const timestamp = '2026-12-04T00:00:00Z', mediaRef = { kind: 'gallery_media', targetId: 'photo' } as const;
  const row = { ref: mediaRef, group: { createdAt: timestamp, id: 'photo', gallery: true }, rideId: 'ride',
    conversationId: null, messageId: null, position: 0, kind: 'photo', path: 'picked', authorId: null, caption: null } as const;
  const original = { kind: 'demo-file', objectId: 'picked', bytes: 3, contentType: 'image/jpeg',
    revision: 'sha256:' + createHash('sha256').update(jpeg).digest('hex') } as const;
  let now = 0, owner = true, opened = 0;
  const timers = new Set<{ when: number; run(): void }>();
  const c = createAlbumExportController({ source: () => ({ guard() {}, readContext: async () => ({
    context: { mode: 'demo', ownerId: 'owner', approval: 'approved', memberStatus: 'full', rideId: 'ride',
      rideTitle: 'Ride', rideStartsAt: timestamp, rideChatId: null }, credits: new Map() }),
    readPage: async () => ({ before: null, nextCursor: null, candidates: [row] }), readExact: async () => row,
    inspectOriginal: async () => original, acquireOriginal: async () => { opened++; return { kind: 'demo-file', uri, original }; },
  }), files: h.api, current: () => { h.state.onOwnerCheck(); return owner; }, clock: { now: () => now, isoNow: () => timestamp, schedule(delay, run) {
    const timer = { when: now + delay, run }; timers.add(timer); return () => { timers.delete(timer); h.state.onTimerCancel(); };
  } } });
  await c.discover(c.snapshot()); await c.prepare(c.snapshot(), 'full-captured'); assert.equal(c.snapshot().phase, 'ready');
  return { h, c, opened: () => opened, replace: () => { owner = false; }, advance(ms: number, fire = true) {
    now += ms;
    if (fire) for (const timer of [...timers]) if (timer.when <= now && timers.delete(timer)) timer.run();
  } };
}

test('native final owner check crossing the lease leaves the same cache file for recheck and a separate tap', async () => {
  const f = await nativeAlbum(), ready = f.c.snapshot();
  f.h.state.availability = async () => {
    // After native preflight the admission timer is disarmed for an OS-owned transition.
    // Checking the still-current owner then consumes the remaining foreground time.
    f.h.state.onTimerCancel = () => {
      f.h.state.onTimerCancel = () => {};
      f.h.state.onOwnerCheck = () => { f.h.state.onOwnerCheck = () => {}; f.advance(ALBUM_EXPORT_LIMITS.admissionMs + 1, false); };
    };
  };
  await f.c.handoff(ready);
  assert.equal(f.h.events.includes('share'), false);
  const expired = f.c.snapshot(); assert.equal(expired.phase, 'expired'); assert.ok(f.h.files.has(output(1)));
  f.h.state.availability = async () => {};
  await f.c.recheck(expired); assert.equal(f.c.snapshot().phase, 'ready');
  await f.c.handoff(ready); assert.equal(f.h.events.includes('share'), false);
  await f.c.handoff(f.c.snapshot()); assert.equal(f.c.snapshot().phase, 'handed-off');
  assert.equal(f.opened(), 1); assert.equal(f.h.events.filter(event => event === 'share').length, 1);
  assert.equal(f.h.removed.filter(uri => uri === output(1)).length, 1);
});

test('native preflight expiry releases its admission while the same closed ZIP survives another sweep and tap', async () => {
  const f = await nativeAlbum(), entered = deferred<void>(), late = deferred<void>();
  f.h.state.availability = async () => { entered.resolve(); await late.promise; };
  const ready = f.c.snapshot(), first = f.c.handoff(ready); await entered.promise;
  f.advance(ALBUM_EXPORT_LIMITS.admissionMs); await first;
  const expired = f.c.snapshot(); assert.equal(expired.phase, 'expired');
  assert.ok(f.h.files.has(output(1))); assert.equal(f.h.events.includes('share'), false);
  f.h.state.availability = async () => {}; await f.c.recheck(expired); assert.equal(f.c.snapshot().phase, 'ready');
  await f.c.handoff(ready); assert.equal(f.h.events.includes('share'), false);
  // The stale, uncancellable availability call can resolve after a second attempt has taken OS ownership.
  const sheet = deferred<void>(), invoked = deferred<void>();
  f.h.state.share = async () => { invoked.resolve(); await sheet.promise; };
  const second = f.c.handoff(f.c.snapshot()); await invoked.promise;
  late.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.h.files.has(output(1))); sheet.resolve(); await second;
  assert.equal(f.c.snapshot().phase, 'handed-off'); assert.equal(f.opened(), 1);
  assert.equal(f.h.removed.filter(file => file === output(1)).length, 1);
  assert.equal(f.h.events.filter(event => event === 'share').length, 1);
});
test('idle retires the closed native ZIP even while its expired availability call remains pending', async () => {
  const f = await nativeAlbum(), entered = deferred<void>(), late = deferred<void>();
  f.h.state.availability = async () => { entered.resolve(); await late.promise; };
  const first = f.c.handoff(f.c.snapshot()); await entered.promise;
  f.advance(ALBUM_EXPORT_LIMITS.idleMs); await first; await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.c.snapshot().phase, 'idle-expired'); assert.equal(f.h.files.has(output(1)), false);
  late.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.h.events.includes('share'), false); assert.equal(f.h.removed.filter(file => file === output(1)).length, 1);
});
for (const replaced of [false, true]) {
  test('actual native sheet rejection after admission expiry with owner replacement ' + replaced, async () => {
    const f = await nativeAlbum(), entered = deferred<void>(), late = deferred<void>();
    f.h.state.share = async () => { entered.resolve(); await late.promise; throw new Error('private receiving app'); };
    const handoff = f.c.handoff(f.c.snapshot()); await entered.promise;
    f.advance(ALBUM_EXPORT_LIMITS.admissionMs + 1);
    if (replaced) f.replace();
    late.resolve(); await handoff;
    assert.equal(f.c.snapshot().phase, replaced ? 'unavailable' : 'handoff-unavailable');
    assert.equal(f.h.removed.filter(file => file === output(1)).length, 1);
    assert.equal(f.h.events.filter(event => event === 'share').length, 1);
  });
}

test('native exclusive flat cache sweep preserves other directories, active outputs, and source files',async()=>{
  const h=harness(); h.files.set(output(9),Uint8Array.of(7)); h.files.set(source,Uint8Array.of(8));
  const keep=[root+'/album-bad.zip',root+'/unrelated.zip','file:///cache/album-'+id(8)+'.zip',root+'/folder/album-'+id(7)+'.zip'];
  for(const n of keep)h.files.set(n,Uint8Array.of(9)); h.dirs.add(root+'/folder'); h.dirs.add(output(8));
  const s=await h.api.newSink(guard,signal), another=await h.factory().newSink(guard,signal);
  assert.equal(h.files.has(output(9)),false); assert.ok(h.files.has(output(1)));assert.ok(h.files.has(output(2)));assert.ok(h.dirs.has(output(8)));
  for(const n of [...keep,source])assert.ok(h.files.has(n));await s.dispose();await another.dispose();
});
test('same-account retry after an orphan unlink failure and disposal failure is possible',async()=>{
  const h=harness();h.files.set(output(9),new Uint8Array());h.state.failRemove=true;
  await assert.rejects(h.api.newSink(guard,signal)); h.state.failRemove=false;const a=await prepared(h.api);
  h.state.failRemove=true;await assert.rejects(a.dispose());await assert.rejects(a.handoff(name,guard,guard));
  h.state.failRemove=false;const second=await h.api.newSink(guard,signal);assert.equal(h.files.has(output(1)),false);
  await a.dispose();await second.dispose();
});
test('partial write, finalization IO, size mismatch and duplicate close never publish an artifact',async()=>{
  for(const fail of ['failWrite','failSize','wrongSize','failClose'] as const){
    const h=harness(),s=await h.api.newSink(guard,signal);
    h.state[fail]=true;
    if(fail==='failWrite')await assert.rejects(s.write(Uint8Array.of(1)));
    else{await s.write(Uint8Array.of(1));await assert.rejects(s.finish(1));}
    h.state[fail]=false;await s.dispose();await s.dispose();assert.equal(h.files.size,0);assert.equal(h.events.includes('share'),false);
  }
});
test('an already pending write is retired promptly; deletion waits for outstanding disk work',async()=>{
  const h=harness(), ac=new AbortController(), late=deferred<void>();
  h.state.onWrite=()=>late.promise;const s=await h.api.newSink(guard,ac.signal);
  const writing=s.write(Uint8Array.of(4));ac.abort();await assert.rejects(writing);
  const disposing=s.dispose(); assert.ok(h.files.has(output(1)));late.resolve();await disposing;
  assert.equal(h.files.has(output(1)),false);assert.equal(h.events.filter(x=>x==='close').length,1);await assert.rejects(s.finish(1));
});
test('native close rechecks owner before transferring a measured artifact',async()=>{
  const h=harness();let current=true;const g=()=>{if(!current)throw Error('owner expired');},s=await h.api.newSink(g,signal);
  await s.write(Uint8Array.of(1));h.state.onClose=()=>{current=false;};await assert.rejects(s.finish(1));await s.dispose();assert.equal(h.files.size,0);
});
test('retiring before availability returns prevents OS dispatch; availability changes also release the artifact',async()=>{
  const h=harness(); assert.equal(await h.api.canHandoff(guard,signal),true);
  let a=await prepared(h.api);h.state.available=false;await assert.rejects(a.handoff(name,guard,guard));assert.equal(h.events.includes('share'),false);
  h.state.available=true;a=await prepared(h.api);const pending=deferred<void>();h.state.availability=()=>pending.promise;
  const handing=a.handoff(name,guard,guard);await a.dispose();pending.resolve();await assert.rejects(handing);assert.equal(h.files.size,0);
});
test('retired owner on native handoff entry still releases its exact cached file', async () => {
  const h = harness(); let current = true;
  const artifact = await prepared(h.api, () => { if (!current) throw new AlbumContentChanged(); });
  current = false;
  await assert.rejects(artifact.handoff(name, guard, guard), AlbumContentChanged);
  assert.equal(h.files.has(output(1)), false); assert.equal(h.events.includes('share'), false);
});
test('synchronous artifact retirement at the native invocation marker prevents OS sharing', async () => {
  const h = harness(), artifact = await prepared(h.api);
  await assert.rejects(artifact.handoff(name, guard, () => { void artifact.dispose(); }), AlbumContentChanged);
  assert.equal(h.events.includes('share'), false); assert.equal(h.files.has(output(1)), false);
  assert.equal(h.removed.filter(uri => uri === output(1)).length, 1);
});
test('OS sheet holds sole file across owner retirement and repeated dismiss until native promise settles',async()=>{
  const h=harness(),late=deferred<void>(),invoked=deferred<void>();let owner=true, invokes=0;
  const g=()=>{if(!owner)throw Error('retired');};const a=await prepared(h.api,g);h.state.share=()=>late.promise;
  const handing=a.handoff(name,g,()=>{invokes++;invoked.resolve();});await invoked.promise;owner=false;
  await a.dispose();await a.dispose();await assert.rejects(a.handoff(name,g,guard)); assert.ok(h.files.has(output(1)));
  const retry=await h.factory().newSink(guard,signal);assert.ok(h.files.has(output(1)));late.resolve();
  await Promise.allSettled([handing]);assert.equal(invokes,1);assert.equal(h.events.filter(x=>x==='share').length,1);
  assert.equal(h.files.has(output(1)),false);assert.equal(h.removed.filter(x=>x===output(1)).length,1);await retry.dispose();
  const b=await prepared(h.api);assert.equal(await b.handoff(name,guard,guard),'share-sheet-closed');
});
test('actual native signed GET uses only public headers, omits credentials, and requires exact size before dispatch',async()=>{
  const h=harness();let calls=0;
  h.state.fetch=async(url,init)=>{calls++;assert.equal(url,signed);assert.equal(init.method,'GET');assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');const headers=new Headers(init.headers);assert.equal(headers.get('cache-control'),'no-store');
    for(const privateHeader of ['authorization','apikey','cookie','referer'])assert.equal(headers.has(privateHeader),false);
    return new Response(Uint8Array.of(1,2,3),{headers:{etag:'"exact"','content-length':'3'}});};
  await assert.rejects(h.api.openBytes(ticket(52428801),guard,signal),AlbumSizeLimit);await assert.rejects(h.api.openBytes(ticket(0),guard,signal));assert.equal(calls,0);
  const r=await h.api.openBytes(ticket(),guard,signal);assert.deepEqual(await r.read(),Uint8Array.of(1,2,3));assert.equal(await r.read(),null);await r.close();
  h.state.fetch=async()=>new Response(Uint8Array.of(1,2,3));await assert.rejects(h.api.openBytes(ticket(),guard,signal));
});
test('late native GET body is canceled after same-user generation retirement without stale bytes',async()=>{
  const h=harness(),late=deferred<Response>(), ac=new AbortController();let current=true, writes=0,cancels=0;
  h.state.fetch=()=>late.promise;const opened=h.api.openBytes(ticket(),()=>{if(!current)throw Error('retired');},ac.signal);
  const old=opened.then(async r=>{if(await r.read())writes++;});current=false;ac.abort();await assert.rejects(old);
  late.resolve(new Response(new ReadableStream({cancel(){cancels++;}})));await new Promise(r=>setImmediate(r));assert.equal(cancels,1);assert.equal(writes,0);
});
test('native picker and bundled readers verify the SHA-256 of actual bytes and release source handles without unlinking',async()=>{
  const h=harness(),bytes=Uint8Array.of(4,5,6);h.files.set(source,bytes);const hash=createHash('sha256').update(bytes).digest('hex');
  for(const kind of ['demo-file','demo-bundled'] as const){
    const original={kind,objectId:'local',revision:'sha256:'+hash,bytes:3,contentType:'video/quicktime'} as const;
    const t=(kind==='demo-file'?{kind,original,uri:source}:{kind,original,asset:17}) as AlbumAcquisitionTicket;
    let r=await h.api.openBytes(t,guard,signal);assert.deepEqual(await r.read(),bytes);assert.equal(await r.read(),null);await r.close();
    r=await h.api.openBytes(t,guard,signal);h.files.set(source,Uint8Array.of(6,5,4));await assert.rejects(async()=>{while(await r.read()){}});
    await r.close();assert.ok(h.files.has(source));h.files.set(source,bytes);
  }
});
test('aborting an outstanding native file read rejects immediately and eventually closes its handle',async()=>{
  const h=harness(),late=deferred<void>(),ac=new AbortController();h.files.set(source,Uint8Array.of(1));
  const hash=createHash('sha256').update(Uint8Array.of(1)).digest('hex');
  const r=await h.api.openBytes({kind:'demo-file',uri:source,original:{kind:'demo-file',objectId:'picked',contentType:'video/quicktime',bytes:1,revision:'sha256:'+hash}},guard,ac.signal);
  h.state.onRead=()=>late.promise;const pending=r.read();ac.abort();await assert.rejects(pending);const closed=r.close();late.resolve();await closed;
  assert.ok(h.events.includes('close'));assert.ok(h.files.has(source));
});
test('a transient source-handle close failure can be retried after the owner retires',async()=>{
  const h=harness(),bytes=Uint8Array.of(1);h.files.set(source,bytes);
  const r=await h.api.openBytes({kind:'demo-file',uri:source,original:{kind:'demo-file',bytes:1,contentType:'video/quicktime',objectId:'picker-1',
    revision:'sha256:'+createHash('sha256').update(bytes).digest('hex')}},guard,signal);
  h.state.failClose=true;await assert.rejects(r.close());h.state.failClose=false;await r.close();assert.ok(h.events.includes('close'));
});
test('receiver errors preserve privacy and release the exact OS-owned file',async()=>{
  const h=harness(),a=await prepared(h.api);h.state.share=async()=>{throw Error('could not share '+output(1));};
  await assert.rejects(a.handoff(name,guard,guard),(e:Error)=>!e.message.includes('file:///'));
  assert.equal(h.files.has(output(1)),false);await a.dispose();
});
test('a loopback server receives two exact signed GETs without session headers from web and the native SDK-boundary host shim',async()=>{
  const requests:{url:string|undefined;headers:IncomingHttpHeaders;method:string|undefined}[]=[];
  const server=createServer((req,res)=>{
    requests.push({url:req.url,headers:req.headers,method:req.method});
    res.writeHead(200,{'Content-Type':'video/quicktime','Content-Length':3,ETag:'"exact"'});res.end(Buffer.from([1,2,3]));
  });
  try{
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const address=server.address();assert.ok(address&&typeof address==='object');
    const project='http://127.0.0.1:'+address.port+'/prefix';
    const route='/storage/v1/object/sign/chat-media/chat/one.mov?token=fixture-only';
    const local={...ticket(),storageBaseUrl:project,signedUrl:project+route};
    const h=harness();h.state.fetch=(url,options)=>fetch(url,options);
    for(const api of [webFiles(),h.api]){
      const reader=await api.openBytes(local,guard,signal);
      assert.deepEqual(await reader.read(),Uint8Array.of(1,2,3));assert.equal(await reader.read(),null);await reader.close();
    }
    assert.equal(requests.length,2);
    for(const req of requests){
      assert.equal(req.method,'GET');assert.equal(req.url,'/prefix'+route);
      for(const key of ['authorization','apikey','cookie','referer'])assert.equal(req.headers[key],undefined);
    }
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
test('round one failed native open retains its failed close across owner loss and retries before opening another handle', async () => {
  const h = harness();
  h.files.set(source, Uint8Array.of(1));
  const original = {kind:'demo-file', bytes:1, contentType:'video/quicktime', objectId:'picked',
    revision:'sha256:'+createHash('sha256').update(Uint8Array.of(1)).digest('hex')} as const;
  const picked = {kind:'demo-file', uri:source, original} as const;
  let owner = true, closes = 0;
  const oldGuard = () => { if (!owner) throw new Error('old owner'); };
  h.state.wrongSize = true; h.state.failClose = true;
  h.state.onClose = () => { owner = false; closes++; };
  await assert.rejects(h.api.openBytes(picked, oldGuard, signal), AlbumTransferFailure);
  assert.equal(h.events.filter(e=>e==='open:r').length,1);
  h.state.wrongSize = false;
  await assert.rejects(h.factory().openBytes(picked, guard, signal), AlbumTransferFailure);
  assert.equal(h.events.filter(e=>e==='open:r').length,1);
  h.state.failClose = false;
  const next = await h.factory().openBytes(picked, guard, signal);
  assert.ok(closes>=3); assert.deepEqual(h.events.slice(0,3), ['open:r','close','open:r']);
  await next.close();
});

test('round one native probe and final stat, availability and share failures are safe unavailable handoffs', async () => {
  for (const reason of ['probe','unavailable','availability','stat','share']) {
    const h = harness();
    let invoked = false;
    const accepted = (e: unknown) => e instanceof AlbumHandoffUnavailable && e.message === new AlbumHandoffUnavailable().message
      && !e.message.includes('file:///') && !('cause' in e);
    if (reason==='probe') {
      h.state.availability = async () => {throw Error('private SDK '+output(1));};
      await assert.rejects(h.api.canHandoff(guard,signal), accepted); continue;
    }
    const artifact = await prepared(h.api);
    if(reason==='unavailable')h.state.available=false;
    if(reason==='availability')h.state.availability=async()=>{throw Error('private SDK '+output(1));};
    if(reason==='stat')h.state.failSize=true;
    if(reason==='share')h.state.share=async()=>{throw Error('private SDK '+output(1));};
    await assert.rejects(artifact.handoff(name,guard,()=>{invoked=true;}),accepted);
    assert.equal(invoked,reason==='share');
    assert.equal(h.files.size,0);
  }
});
test('round one a retired owner preserves its exact authority failure across an SDK preflight rejection', async () => {
  const h = harness(), changed = new AlbumContentChanged();
  let current = true, invokes = 0;
  const owner = () => { if (!current) throw changed; };
  const artifact = await prepared(h.api, owner);
  h.state.availability = async () => { current = false; throw new Error('SDK failed '+output(1)); };
  await assert.rejects(artifact.handoff(name, owner, () => {invokes++;}), e => e === changed);
  assert.equal(invokes,0); assert.equal(h.files.size,0);
});
for (const completion of ['success', 'failure'] as const) {
  test('round two Android asset cancellation retains the slot through copy ' + completion, async () => {
    const started = deferred<void>(), settle = deferred<void>();
    const order: string[] = [];
    const h = harness(async () => {
      order.push('copy started');
      started.resolve();
      await settle.promise;
      order.push('copy settled');
      if (completion === 'failure') throw new Error('SDK resource copy failed');
      return {localUri: 'file:///cache/sdk-owned-ride.jpg'};
    });
    h.state.fetch = async () => {
      order.push('GET');
      return new Response(Uint8Array.of(4,5,6), {headers:{etag:'"exact"','Content-Type':'video/quicktime'}});
    };
    const cancelled = new AbortController();
    const opening = h.api.openBytes({kind:'demo-bundled',asset:1,original:{
      kind:'demo-bundled',objectId:'demo/ride.jpg',contentType:'image/jpeg',bytes:3,revision:'sha256:' + '0'.repeat(64),
    }}, guard, cancelled.signal);
    await started.promise;
    let retired = false;
    const old = assert.rejects(opening).then(() => { retired = true; });
    cancelled.abort();
    await new Promise(r => setImmediate(r));
    const retiredBeforeSettlement = retired;
    const next = h.factory().openBytes(ticket(), guard, signal);
    await new Promise(r => setImmediate(r));
    const whileCopyPending = order.slice();
    settle.resolve();
    await old;
    const reader = await next;
    try {
      assert.equal(retiredBeforeSettlement, true);
      assert.deepEqual(whileCopyPending, ['copy started']);
      assert.deepEqual(order, ['copy started','copy settled','GET']);
      assert.deepEqual(await reader.read(), Uint8Array.of(4,5,6));
      assert.equal(await reader.read(), null);
      assert.equal(h.events.includes('open:r'), false);
    } finally { await reader.close(); }
  });
}
