import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { queryObjects } from 'node:v8';
import test, { type TestContext } from 'node:test';
import { AlbumContentChanged } from '../domain/albumExport';
import { AlbumAdmissionExpired, AlbumDownloadBlocked, AlbumHandoffUnavailable, AlbumTransferFailure } from './albumExportFailures';
import { ALBUM_EXPORT_LIMITS, AlbumSizeLimit, type AlbumAcquisitionTicket } from './albumExportPorts';
import { createAlbumExportController } from './albumExportController';
import { createAlbumExportFiles } from './albumExportFiles.web';

const guard = () => {}, signal = new AbortController().signal, name = 'ride-album-2026-12-04.zip';
const base = 'https://club.invalid/project';
const path = 'gallery/owner/ride.jpg';
function token(claims: object) { return Buffer.from('{"alg":"HS256"}').toString('base64url')+'.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.signature'; }
const route=base + '/storage/v1/object/sign/chat-media/' + path + '?token=';
const signed = route + token({url:'chat-media/'+path,scope:'download',versionId:'version-7'});
function ticket(bytes = 3, version = true): Extract<AlbumAcquisitionTicket, {kind:'live'}> {
  return { kind:'live', storageBaseUrl:base, signedUrl:version ? signed : route+'opaque',
    original:{ kind:'live', objectId:'object', bucket:'chat-media', path, bytes, contentType:'image/jpeg',
      version: version ? { kind:'version', versionId:'version-7', strongETag:null } : { kind:'strong-etag', strongETag:'"exact"' } } };
}
function body(bytes = Uint8Array.of(1, 2, 3), headers: Record<string,string> = {}, status = 200) {
  return new Response(bytes, {status, headers:{'Content-Type':'image/jpeg', ...headers}});
}
function setGlobal(t: { after(fn: () => void): void }, key:string, value:unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  t.after(() => { if (original) Object.defineProperty(globalThis,key,original); else Reflect.deleteProperty(globalThis,key); });
}
function dom(t: TestContext) {
  const downloads:string[] = [], revoked:string[] = [], blobs:Blob[] = [], timers:(()=>void)[] = [];
  const env = { active:true, failClick:false, wrongURL:false, removed:0, beforeClick:()=>{}, afterCreate:()=>{}, clickLookup:()=>{} };
  const origin = 'https://club.invalid';
  setGlobal(t,'location',new URL(origin)); setGlobal(t,'navigator',{userActivation:{get isActive(){return env.active;}}});
  const doc = { body:{appendChild() {env.beforeClick();}}, createElement() {
    return { href:'', download:'', style:{}, rel:'', remove(){env.removed++;}, get click() {
      env.clickLookup(); return () => { if(env.failClick) throw Error('blocked'); downloads.push(this.download); };
    } };
  }};
  setGlobal(t,'document',doc);
  t.mock.method(URL,'createObjectURL',(blob:Blob) => { blobs.push(blob); env.afterCreate(); return (env.wrongURL ? 'https://other.invalid/' : 'blob:'+origin+'/')+blobs.length; });
  t.mock.method(URL,'revokeObjectURL',(value:string)=>{revoked.push(value);});
  t.mock.method(globalThis,'setTimeout',(fn:()=>void,ms:number)=>{assert.equal(ms,10000); timers.push(fn); return 1;});
  return {env,downloads,revoked,blobs,timers};
}

test('web sink seals bounded mutable blocks during writes and composes the complete ZIP from immutable parts', async t => {
  const h = dom(t), NativeBlob = Blob, block = ALBUM_EXPORT_LIMITS.pieceBytes;
  const NativeBytes = Uint8Array;
  class SinkBlock extends NativeBytes {}
  setGlobal(t, 'Uint8Array', new Proxy(NativeBytes, { construct(target, args, constructor) {
    return Reflect.construct(target, args, args.length === 1 && args[0] === block ? SinkBlock : constructor);
  } }));
  const snapshots: { mutable: number; immutable: number; zip: boolean }[] = [];
  class ObservedBlob extends NativeBlob {
    constructor(parts: BlobPart[] = [], options?: BlobPropertyBag) {
      super(parts, options);
      let mutable = 0, immutable = 0;
      for (const part of parts) {
        if (part instanceof NativeBlob) immutable += part.size;
        else if (typeof part === 'string') assert.fail('unexpected string in ZIP');
        else mutable += part.byteLength;
      }
      snapshots.push({ mutable, immutable, zip: options?.type === 'application/zip' });
    }
  }
  setGlobal(t, 'Blob', ObservedBlob);
  const sink = await createAlbumExportFiles().newSink(guard, signal);
  const wanted = Uint8Array.from({ length: 16 * block + 37 }, (_, i) => (i + Math.floor(i / block)) % 251);
  for (let start = 0; start < wanted.length; start += 60001) {
    const input = wanted.slice(start, start + 60001);
    await sink.write(input); input.fill(0);
  }
  const sealed = snapshots.reduce((sum, part) => sum + part.mutable, 0);
  assert.ok(wanted.length - sealed <= block);
  assert.ok(queryObjects(SinkBlock, { format: 'count' }) <= 1, 'only the current mutable sink block may remain reachable');
  const artifact = await sink.finish(wanted.length);
  assert.equal(queryObjects(SinkBlock, { format: 'count' }), 0);
  assert.ok(snapshots.every(part => part.mutable <= block));
  assert.deepEqual(snapshots.at(-1), { mutable: 0, immutable: wanted.length, zip: true });
  await artifact.handoff(name, guard, guard);
  assert.deepEqual(new Uint8Array(await h.blobs[0].arrayBuffer()), wanted);
  h.timers[0](); await artifact.dispose();
  const abort = new AbortController(), partial = await createAlbumExportFiles().newSink(guard, abort.signal);
  await partial.write(wanted.subarray(0, 100));
  assert.equal(queryObjects(SinkBlock, { format: 'count' }), 1);
  abort.abort();
  assert.equal(queryObjects(SinkBlock, { format: 'count' }), 0);
  await assert.rejects(partial.finish(100)); await partial.dispose();
});

test('DOM preparation expiry revokes the unactivated URL and keeps the identical Blob for a fresh gesture', async t => {
  const h = dom(t), files = createAlbumExportFiles(), sink = await files.newSink(guard, signal);
  await sink.write(Uint8Array.of(1, 2, 3)); const artifact = await sink.finish(3);
  let expired = false, invoked = 0;
  h.env.beforeClick = () => { expired = true; };
  await assert.rejects(artifact.handoff(name, () => { if (expired) throw new AlbumAdmissionExpired(); }, () => { invoked++; }),
    (error: unknown) => error instanceof AlbumAdmissionExpired);
  assert.equal(h.downloads.length, 0); assert.equal(invoked, 0); assert.equal(h.revoked.length, 1);
  assert.equal(h.timers.length, 0); assert.equal(h.env.removed, 1);
  const next = artifact.handoff(name, guard, () => { invoked++; }); assert.deepEqual(h.downloads, [name]);
  assert.equal(await next, 'download-requested'); assert.equal(invoked, 1);
  assert.equal(h.blobs[1], h.blobs[0]); assert.equal(h.timers.length, 1);
  h.timers[0](); assert.equal(h.revoked.length, 2); await artifact.dispose();
});


test('web rejects final download capability work that crosses admission and rechecks the same Blob for an explicit tap', async t => {
  const h = dom(t), files = createAlbumExportFiles(), jpeg = Uint8Array.of(255,216,255);
  const ref = { kind: 'gallery_media', targetId: 'photo' } as const, timestamp = '2026-12-04T00:00:00Z';
  const row = { ref, group: { id: ref.targetId, createdAt: timestamp, gallery: true }, rideId: 'ride', conversationId: null,
    messageId: null, position: 0, kind: 'photo', path: 'picked', authorId: null, caption: null } as const;
  const original = { kind: 'demo-file', objectId: 'picker-1', bytes: 3, contentType: 'image/jpeg', revision: 'picker-1' } as const;
  const file = new File([jpeg], 'picked.jpg', { type: 'image/jpeg' });
  let now = 0, reads = 0;
  const c = createAlbumExportController({ source: () => ({ guard() {}, readContext: async () => ({
    context: { mode: 'demo', ownerId: 'member', approval: 'approved', memberStatus: 'full', rideId: 'ride',
      rideTitle: 'Ride', rideStartsAt: timestamp, rideChatId: null }, credits: new Map() }),
    readPage: async () => ({ before: null, nextCursor: null, candidates: [row] }), readExact: async () => row,
    inspectOriginal: async () => original, acquireOriginal: async () => { reads++; return { kind: 'demo-web-file', file, original }; },
  }), files, current: () => true, clock: { now: () => now, isoNow: () => timestamp, schedule: () => () => {} } });
  await c.discover(c.snapshot()); await c.prepare(c.snapshot(), 'full-captured');
  const ready = c.snapshot(); assert.equal(ready.phase, 'ready');
  h.env.clickLookup = () => { now = ALBUM_EXPORT_LIMITS.admissionMs + 1; };
  await c.handoff(ready);
  assert.deepEqual(h.downloads, []); const expired = c.snapshot(); assert.equal(expired.phase, 'expired');
  assert.equal(h.revoked.length, 1); assert.equal(h.env.removed, 1); assert.equal(h.timers.length, 0);
  h.env.clickLookup = () => {}; await c.recheck(expired); assert.equal(c.snapshot().phase, 'ready');
  assert.equal(h.downloads.length, 0); await c.handoff(ready); assert.equal(h.downloads.length, 0);
  const second = c.handoff(c.snapshot()); assert.deepEqual(h.downloads, [name]); await second;
  assert.equal(reads, 1); assert.equal(h.blobs[0], h.blobs[1]); assert.equal(h.timers.length, 1);
});

test('retirement at the web invocation marker still prevents the anchor click', async t => {
  const h = dom(t), files = createAlbumExportFiles(), sink = await files.newSink(guard, signal);
  await sink.write(Uint8Array.of(1)); const artifact = await sink.finish(1);
  await assert.rejects(artifact.handoff(name, guard, () => { void artifact.dispose(); }), AlbumHandoffUnavailable);
  assert.equal(h.downloads.length, 0); assert.equal(h.revoked.length, 1);
});

test('GET carries no session credentials, rejects redirects, and exposes bounded verified bytes',async t=>{
  let dispatches = 0;
  setGlobal(t,'fetch',async (url:string,init:RequestInit)=>{
    dispatches++; assert.equal(url,route+'opaque'); assert.equal(init.method,'GET'); assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error'); assert.equal(init.referrerPolicy,'no-referrer'); assert.equal(init.cache,'no-store');
    const headers = new Headers(init.headers);
    assert.equal([...headers].length,0,'browser cache mode omits author headers that trigger a preflight');
    for(const privateHeader of ['authorization','apikey','cookie','referer']) assert.equal(headers.has(privateHeader),false);
    assert.ok(init.signal); return body(undefined,{'etag':'"exact"','content-length':'3'});
  });
  const reader=await createAlbumExportFiles().openBytes(ticket(3,false),guard,signal);
  assert.equal(dispatches,1); assert.equal(reader.expectedBytes,3); assert.equal(reader.contentType,'image/jpeg');
  assert.deepEqual(await reader.read(),Uint8Array.of(1,2,3)); assert.equal(await reader.read(),null); await reader.close();
});
test('unadmitted sizes and noncanonical targets are refused before network dispatch',async t=>{
  let calls=0; setGlobal(t,'fetch',()=>{calls++; return Promise.resolve(body());});
  const files=createAlbumExportFiles();
  for(const n of [0,-1,NaN,1.5]) await assert.rejects(files.openBytes(ticket(n),guard,signal));
  await assert.rejects(files.openBytes(ticket(52428801),guard,signal),AlbumSizeLimit);
  for(const url of [signed.replace('/project',''), signed.replace('club.invalid','actor@club.invalid'),signed+'#x',
    signed+'&token=again',signed+'&download=x',signed.replace('/gallery/','/ignored/../gallery/'),signed.replace('owner/','owner%2f')]) {
    await assert.rejects(files.openBytes({...ticket(),signedUrl:url},guard,signal));
  }
  assert.equal(calls,0);
});
test('HTTP status, complete positive length, MIME, version and strong response validator are checked',async t=>{
  let reply=body(); setGlobal(t,'fetch',async()=>reply); const files=createAlbumExportFiles();
  for(const invalid of [body(undefined,{},403),body(undefined,{},206),body(undefined,{'content-range':'bytes 0-2/3'}),
    body(undefined,{'content-length':'4'}),body(undefined,{'content-length':'0'}),body(undefined,{'content-type':'text/html'}),
    body(undefined,{'x-amz-version-id':'other'}),new Response(null,{status:200})]) {
    reply=invalid; await assert.rejects(files.openBytes(ticket(),guard,signal));
  }
  for(const headers of [{},{etag:'W/"exact"'},{etag:'"other"'}]) {
    reply=body(undefined,headers as Record<string,string>); await assert.rejects(files.openBytes(ticket(3,false),guard,signal));
  }
  for(const length of [2,4]) {
    reply=body(new Uint8Array(length)); const r=await files.openBytes(ticket(),guard,signal);
    await assert.rejects(async()=>{while(await r.read()){} }); await r.close();
  }
  reply=body(); const r=await files.openBytes(ticket(),guard,signal); assert.equal((await r.read())?.length,3);
  assert.equal(await r.read(),null); await r.close();
});
test('retiring a pending GET cancels its late response without a writer seeing bytes',async t=>{
  const ac=new AbortController(); let resolve!:(v:Response)=>void, canceled=0, writes=0;
  setGlobal(t,'fetch',(_url:string,init:RequestInit)=>{ assert.ok(init.signal); return new Promise<Response>(r=>{resolve=r;});});
  const open=createAlbumExportFiles().openBytes(ticket(),guard,ac.signal);
  const attempt=open.then(async r=>{const x=await r.read(); if(x) writes++;});
  ac.abort(); await assert.rejects(attempt);
  resolve(new Response(new ReadableStream({cancel(){canceled++;}})));
  await new Promise(r=>setImmediate(r)); assert.equal(canceled,1); assert.equal(writes,0);
});
test('pending and errored reads are interrupted and the response lock is released',async t=>{
  let cancel=0; const stream=new ReadableStream<Uint8Array>({cancel(){cancel++;}});
  setGlobal(t,'fetch',async()=>new Response(stream)); const files=createAlbumExportFiles();
  const reader=await files.openBytes(ticket(),guard,signal); const first=reader.read(); reader.abort();
  await assert.rejects(first); await reader.close(); assert.equal(cancel,1); assert.equal(stream.locked,false);
  setGlobal(t,'fetch',async()=>new Response(new ReadableStream({pull(c){c.error(Error('offline'));}})));
  const broken=await files.openBytes(ticket(),guard,signal); await assert.rejects(broken.read()); await broken.close();
});
test('immutable browser picker file is read directly and bundled bytes prove their revision',async t=>{
  setGlobal(t,'location',new URL('https://club.invalid/'));
  const bytes=Uint8Array.of(7,8,9), file=new File([bytes],'private.jpg',{type:'image/jpeg'});
  let calls=0; setGlobal(t,'fetch',async()=>{calls++;return body(bytes);}); const files=createAlbumExportFiles();
  const local={kind:'demo-file',objectId:'picker-1',revision:'picker-1',contentType:'image/jpeg',bytes:3} as const;
  let r=await files.openBytes({kind:'demo-web-file',original:local,file},guard,signal);
  assert.deepEqual(await r.read(),bytes); assert.equal(await r.read(),null); await r.close(); assert.equal(calls,0);
  const bundled={kind:'demo-bundled',asset:{uri:'https://club.invalid/assets/one.jpg'},original:{...local,kind:'demo-bundled',revision:'sha256:'+createHash('sha256').update(bytes).digest('hex')}} as const;
  r=await files.openBytes(bundled,guard,signal); assert.deepEqual(await r.read(),bytes); assert.equal(await r.read(),null); await r.close();
  const bad={...bundled, original:{...bundled.original,revision:'sha256:'+'0'.repeat(64)}};
  await assert.rejects(async()=>{const r=await files.openBytes(bad,guard,signal);try{while(await r.read()){} }finally{await r.close();}});
  await assert.rejects(files.openBytes({...bundled,asset:{uri:'https://other.invalid/one.jpg'}},guard,signal));
});
test('web sink coalesces fragments and measures real Blob size, then clicks within gesture and revokes exactly once',async t=>{
  const h=dom(t), parts:number[]=[]; const OriginalBlob=globalThis.Blob;
  setGlobal(t,'Blob',class extends OriginalBlob{constructor(b:BlobPart[],opt:BlobPropertyBag){super(b,opt); parts.push(b.length);}});
  const files=createAlbumExportFiles(); assert.equal(await files.canHandoff(guard,signal),true);
  const sink=await files.newSink(guard,signal);
  for(let i=0;i<300;i++)await sink.write(new Uint8Array(1024).fill(i%256));
  const artifact=await sink.finish(307200); await sink.dispose(); assert.equal(artifact.bytes,307200);
  assert.ok(parts[0]<=2); assert.equal(h.blobs.length,0);
  let invoked=0; const handoff=artifact.handoff(name,guard,()=>{invoked++;});
  assert.deepEqual(h.downloads,[name]); assert.equal(invoked,1); assert.equal(await handoff,'download-requested');
  assert.equal(h.blobs[0].size,307200); assert.equal(h.blobs[0].type,'application/zip');
  const actual=new Uint8Array(await h.blobs[0].arrayBuffer()); assert.equal(actual[1024],1); assert.equal(actual.at(-1),43);
  await artifact.dispose(); await assert.rejects(artifact.handoff(name,guard,guard));
  assert.equal(h.revoked.length,0); assert.equal(h.timers.length,1); h.timers[0](); h.timers[0](); assert.equal(h.revoked.length,1);
});
test('inactive, retired and failed download gestures release output immediately',async t=>{
  const h=dom(t), files=createAlbumExportFiles(); let current=true;
  const currentGuard=()=>{if(!current)throw Error('owner changed');};
  async function artifact(){const s=await files.newSink(currentGuard,signal);await s.write(Uint8Array.of(1));return s.finish(1);}
  let a=await artifact(); h.env.active=false; await assert.rejects(a.handoff(name,currentGuard,guard)); assert.equal(h.downloads.length,0);
  h.env.active=true; h.env.failClick=true; a=await artifact(); await assert.rejects(a.handoff(name,currentGuard,guard));
  assert.equal(h.revoked.length,1); h.env.failClick=false;
  a=await artifact(); h.env.beforeClick=()=>{current=false;}; await assert.rejects(a.handoff(name,currentGuard,guard));
  assert.equal(h.revoked.length,2); current=true; h.env.beforeClick=guard;
  a=await artifact(); h.env.wrongURL=true; await assert.rejects(a.handoff(name,currentGuard,guard));
  assert.equal(h.downloads.length,0); assert.equal(h.timers.length,0);
});
test('finish refuses incorrect measured Blob size; cancellation and piece bounds retire unfinished sinks',async t=>{
  dom(t); const files=createAlbumExportFiles();
  const ac=new AbortController(), s=await files.newSink(guard,ac.signal); await s.write(Uint8Array.of(1)); ac.abort();
  await assert.rejects(s.finish(1)); await s.dispose();
  const tooBig=await files.newSink(guard,signal); await assert.rejects(tooBig.write(new Uint8Array(262145))); await tooBig.dispose();
  const RealBlob=globalThis.Blob; setGlobal(t,'Blob',class extends RealBlob{get size(){return 99;}});
  const bad=await files.newSink(guard,signal); await bad.write(Uint8Array.of(1)); await assert.rejects(bad.finish(1)); await bad.dispose();
});
test('50 MiB synthetic body reaches exact EOF with bounded pieces and exact output Blob',async t=>{
  dom(t); const size=52428800, chunk=new Uint8Array(1024*1024); let sent=0;
  setGlobal(t,'fetch',async()=>new Response(new ReadableStream({pull(c){if(sent===size)c.close();else{c.enqueue(chunk);sent+=chunk.length;}}})));
  const files=createAlbumExportFiles(), r=await files.openBytes(ticket(size),guard,signal), s=await files.newSink(guard,signal);
  let total=0; for(let value=await r.read();value!==null;value=await r.read()){
    assert.ok(value.length>0&&value.length<=262144); total+=value.length; await s.write(value);
  }
  await r.close(); assert.equal(total,size); const artifact=await s.finish(total);assert.equal(artifact.bytes,size);await artifact.dispose();
});
test('version proof comes from the accepted token for this exact object; ambiguous opaque versions fail closed',async t=>{
  setGlobal(t,'fetch',async()=>body());const files=createAlbumExportFiles();
  for(const value of ['opaque',token({url:'chat-media/'+path,scope:'download'}),token({url:'chat-media/other',scope:'download',versionId:'version-7'}),
    token({url:'chat-media/'+path,scope:'upload',versionId:'version-7'}),token({url:'chat-media/'+path,scope:'download',versionId:'wrong'})]){
    await assert.rejects(files.openBytes({...ticket(),signedUrl:route+value},guard,signal));
  }
  const r=await files.openBytes(ticket(),guard,signal);assert.deepEqual(await r.read(),Uint8Array.of(1,2,3));assert.equal(await r.read(),null);await r.close();
});
test('bundle digest matches independent SHA-256 across irregular reads and catches a same-length replacement',async t=>{
  const bytes=Uint8Array.from({length:345123},(_,i)=>i%251), sha=createHash('sha256').update(bytes).digest('hex');
  setGlobal(t,'location',new URL('https://club.invalid'));setGlobal(t,'fetch',async()=>new Response(new ReadableStream({start(c){
    let pos=0;for(const n of [1,63,7,262300,2000,999999]){const end=Math.min(bytes.length,pos+n);if(end>pos)c.enqueue(bytes.slice(pos,end));pos=end;}c.close();
  }})));const files=createAlbumExportFiles();
  const b={kind:'demo-bundled',asset:{uri:'https://club.invalid/assets/test.jpg'},original:{kind:'demo-bundled',objectId:'bundle',revision:'sha256:'+sha,bytes:bytes.length,contentType:'image/jpeg'}} as const;
  async function drain(){const r=await files.openBytes(b,guard,signal);try{while(await r.read()){} }finally{await r.close();}}
  await drain();bytes[385]^=1;await assert.rejects(drain);
});
test('signed locations stay private on fetch and stream failures; query aliases fail before dispatch',async t=>{
  let calls=0;setGlobal(t,'fetch',async()=>{calls++;throw Error('transport failure '+signed);});const files=createAlbumExportFiles();
  for(const url of [signed.replace('?token=','?%74oken='),signed+'&',signed+'&=']){
    await assert.rejects(files.openBytes({...ticket(),signedUrl:url},guard,signal));
  }
  assert.equal(calls,0);
  const privateError=(e:Error)=>!e.message.includes(signed) && !e.message.includes('token=');
  await assert.rejects(files.openBytes(ticket(),guard,signal),privateError);
  setGlobal(t,'fetch',async()=>new Response(new ReadableStream({pull(c){c.error(Error('transport failure '+signed));}})));
  const r=await files.openBytes(ticket(),guard,signal);await assert.rejects(r.read(),privateError);await r.close();
});
test('private signed responses with nonidentity content encodings or declared transformations cannot become originals',async t=>{
  let response=body();setGlobal(t,'fetch',async()=>response);
  const invalid: Record<string,string>[] = [{'content-encoding':'gzip'},{'x-transformations':'width:50'}];
  for(const headers of invalid){
    response=body(undefined,headers);
    await assert.rejects(createAlbumExportFiles().openBytes(ticket(),guard,signal));
  }
});
test('accepted version-bound URLs remain readable without browser base64 globals',async t=>{
  setGlobal(t,'atob',undefined);setGlobal(t,'fetch',async()=>body());
  const reader=await createAlbumExportFiles().openBytes(ticket(),guard,signal);
  assert.deepEqual(await reader.read(),Uint8Array.of(1,2,3));assert.equal(await reader.read(),null);await reader.close();
});
test('round one strong-ETag fallback rejects contradictory token and header revisions before returning a reader', async t => {
  const files = createAlbumExportFiles();
  let headers: Record<string, string> = {};
  setGlobal(t, 'fetch', async () => body(undefined, {etag: '"exact"', ...headers}));
  const pinned = {...ticket(3, false), signedUrl: signed};
  for (const values of [
    {'x-object-version-id': 'other'},
    {'x-amz-version-id': 'version-7', 'x-version-id': 'other'},
  ] as Record<string, string>[]) {
    headers = values;
    await assert.rejects(files.openBytes(pinned, guard, signal), AlbumContentChanged);
  }
  headers = {'x-amz-version-id': 'one', 'x-version-id': 'two'};
  await assert.rejects(files.openBytes(ticket(3,false), guard, signal), AlbumContentChanged);
  headers = {'x-amz-version-id':'version-7','x-version-id':'version-7'};
  const valid = await files.openBytes(pinned, guard, signal);
  assert.deepEqual(await valid.read(), Uint8Array.of(1,2,3));
  await valid.close();
});

test('round one transient GETs and denied originals have distinct safe failure classes', async t => {
  const files = createAlbumExportFiles();
  let status = 408;
  setGlobal(t, 'fetch', async () => body(undefined, {}, status));
  for (status of [408, 429, 500, 502, 503, 504]) {
    await assert.rejects(files.openBytes(ticket(), guard, signal), AlbumTransferFailure);
  }
  for (status of [401, 403, 404]) {
    await assert.rejects(files.openBytes(ticket(), guard, signal), AlbumContentChanged);
  }
});

test('round one web handoff distinguishes missing support and blocked or inactive gesture', async t => {
  const h = dom(t), files = createAlbumExportFiles();
  async function ready() { const sink = await files.newSink(guard, signal); await sink.write(Uint8Array.of(1)); return sink.finish(1); }
  h.env.active = false;
  await assert.rejects((await ready()).handoff(name, guard, guard), AlbumDownloadBlocked);
  h.env.active = true; h.env.failClick = true;
  await assert.rejects((await ready()).handoff(name, guard, guard), AlbumDownloadBlocked);
  setGlobal(t, 'document', undefined);
  await assert.rejects((await ready()).handoff(name, guard, guard), AlbumHandoffUnavailable);
  assert.equal(h.revoked.length, 1);
});

test('round one failed web opens await asynchronous cancellation before a replacement GET may start', async t => {
  const files = createAlbumExportFiles();
  let finish!: () => void, started!: () => void, calls = 0;
  const closing = new Promise<void>(r => {started = r;});
  setGlobal(t, 'fetch', async () => {
    if (++calls > 1) return body();
    return new Response(new ReadableStream({cancel(){started();return new Promise<void>(r=>{finish=r;});}}),
      {headers:{'Content-Type':'text/plain'}});
  });
  let rejected = false;
  const old = files.openBytes(ticket(), guard, signal).catch(e => {rejected=true; return e;});
  await closing;
  await new Promise(r=>setImmediate(r));
  const replacement = createAlbumExportFiles().openBytes(ticket(), guard, signal);
  await new Promise(r=>setImmediate(r));
  try { assert.equal(rejected,false); assert.equal(calls,1); }
  finally { finish(); }
  assert.ok(await old instanceof AlbumContentChanged);
  const reader = await replacement;
  try {
    assert.equal(calls,2);
    assert.deepEqual(await reader.read(),Uint8Array.of(1,2,3));
    assert.equal(await reader.read(),null);
  } finally { await reader.close(); }
});
test('round one cancelled pending GET owns its late body until it is released', async t => {
  const oldSignal = new AbortController();
  let arrive!: (response: Response) => void, canceled = 0, calls = 0;
  setGlobal(t, 'fetch', async () => {
    if (++calls > 1) return body();
    return new Promise<Response>(resolve => {arrive=resolve;});
  });
  const old = createAlbumExportFiles().openBytes(ticket(), guard, oldSignal.signal);
  oldSignal.abort();
  await assert.rejects(old);
  const next = createAlbumExportFiles().openBytes(ticket(), guard, signal);
  await new Promise(r=>setImmediate(r));
  const beforeLateResponse = calls;
  arrive(new Response(new ReadableStream({cancel(){canceled++;}})));
  const reader = await next;
  try {
    assert.equal(beforeLateResponse,1);
    assert.equal(canceled,1);
    assert.equal(calls,2);
    assert.deepEqual(await reader.read(),Uint8Array.of(1,2,3));
    assert.equal(await reader.read(),null);
  } finally { await reader.close(); }
});
test('round one an already-errored response body releases its slot after a retryable HTTP failure', async t => {
  let calls = 0;
  setGlobal(t, 'fetch', async () => ++calls === 1
    ? new Response(new ReadableStream({start(controller) { controller.error(new Error('transport')); }}), {status:503})
    : body());
  const files = createAlbumExportFiles();
  await assert.rejects(files.openBytes(ticket(), guard, signal), AlbumTransferFailure);
  const retry = await files.openBytes(ticket(), guard, signal);
  assert.deepEqual(await retry.read(), Uint8Array.of(1,2,3));
  await retry.close();
  assert.equal(calls,2);
});
