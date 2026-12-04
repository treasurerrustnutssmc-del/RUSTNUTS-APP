import { createRequire } from 'node:module';
import ts from 'typescript';
import { openOwnedInput } from '../albumExportFiles.shared';
import { createAlbumExportFiles } from '../albumExportFiles.web';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { captureArchivePhotos, type ExactPhoto } from './privatePhotoOriginal';
import { readVerifiedArchiveJpeg, UnsupportedArchivePhoto } from './archivePhotos';
import type { AlbumByteReader, AlbumDemoOriginal, AlbumExportFiles } from '../albumExportPorts';
const image = new Uint8Array(readFileSync(new URL('../fixtures/maintenanceAttachments/receipt-baseline.jpg', import.meta.url)));
const s = new AbortController().signal;
const item: ExactPhoto = Object.freeze({
  ref: {
    kind: 'gallery_media' as const,
    targetId: 'g'
  },
  path: 'demo/test.jpg',
  authorId: 'a',
  conversationId: null,
  kind: 'photo',
  rideId: null,
  rideTitle: null,
  caption: null,
  postedAt: '2026-01-01T00:00:00Z'
});
const original: AlbumDemoOriginal & {
  kind: 'demo-bundled';
} = {
  kind: 'demo-bundled',
  objectId: 'asset',
  bytes: image.length,
  contentType: 'image/jpeg',
  revision: 'r1'
};
const ticket = {
  kind: 'demo-bundled' as const,
  original,
  asset: 1
};
test('only exact items and observations issued by this capture reach physical inspection and signing', async () => {
  let sign = 0;
  let available = true;
  const capture = () => captureArchivePhotos({
    mode: 'demo',
    guard() {},
    async read() {
      return available ? Object.freeze({
        ...item
      }) : null;
    },
    async inspect() {
      return Object.freeze({
        ...original
      });
    },
    async acquire(_item, o) {
      sign++;
      return {
        ...ticket,
        original: o as typeof original
      };
    }
  });
  const a = capture(),
    b = capture(),
    exact = (await a.exact('g', s))!,
    obs = await a.inspect(exact, s);
  await assert.rejects(a.inspect({
    ...exact
  }, s));
  await assert.rejects(b.inspect(exact, s));
  await assert.rejects(a.acquire(exact, {
    ...obs
  }, s));
  available = false;
  await assert.rejects(a.acquire(exact, obs, s));
  assert.equal(sign, 0);
});
function reader(pieces: Uint8Array[], changes: Partial<AlbumByteReader> = {}): AlbumByteReader {
  return {
    original,
    contentType: 'image/jpeg',
    expectedBytes: original.bytes,
    read: async () => pieces.shift() ?? null,
    abort() {},
    close: async () => {},
    ...changes
  };
}
test('checked EOF strips metadata and reports actual JPEG dimensions; incomplete, excess or substituted readers fail', async () => {
  const run = (r: AlbumByteReader) => readVerifiedArchiveJpeg(ticket, async () => r, () => {}, async () => {}, s);
  const result = await run(reader([image]));
  assert.ok(result.bytes.length < image.length);
  assert.ok(result.width > 0 && result.height > 0);
  await assert.rejects(run(reader([image.subarray(1)])));
  await assert.rejects(run(reader([image, Uint8Array.of(0)])));
  await assert.rejects(run(reader([image], {
    original: {
      ...original,
      revision: 'replacement'
    }
  })));
  await assert.rejects(run(reader([image], {
    contentType: 'image/png'
  })));
});
test('a late-opened reader is aborted and closed even when the owner retires while opening', async () => {
  let active = true,
    closed = 0,
    aborted = 0;
  await assert.rejects(readVerifiedArchiveJpeg(ticket, async () => {
    active = false;
    return reader([], {
      abort() {
        aborted++;
      },
      close: async () => {
        closed++;
      }
    });
  }, () => assert.ok(active), async () => {}, s));
  assert.equal(aborted, 1);
  assert.equal(closed, 1);
});
test('a verified but undecodable picture is distinguishable from a source that disappears after EOF', async () => {
  const bad = reader([new Uint8Array(image.length)]);
  await assert.rejects(readVerifiedArchiveJpeg(ticket, async () => bad, () => {}, async () => {}, s), UnsupportedArchivePhoto);
  let checks = 0;
  await assert.rejects(readVerifiedArchiveJpeg(ticket, async () => reader([image]), () => {}, async () => {
    if (++checks === 2) throw Error('source disappeared');
  }, s), /disappeared/);
});
test('APP and COM bytes count toward the 2 MiB input budget; both dimension and length boundaries are inclusive', async () => {
  const metadata = Uint8Array.of(255, 225, 0, 6, 9, 8, 7, 6, 255, 254, 0, 5, 18, 19, 20);
  const addMetadata = (base: Uint8Array) => new Uint8Array([...base.slice(0, 2), ...metadata, ...base.slice(2)]);
  const observed = addMetadata(image);
  const run = async (input: Uint8Array) => {
    const o = {
        ...original,
        bytes: input.length
      },
      t = {
        ...ticket,
        original: o
      };
    let offset = 0;
    return readVerifiedArchiveJpeg(t, async () => reader([], {
      original: o,
      expectedBytes: input.length,
      read: async () => {
        if (offset === input.length) return null;
        const piece = input.subarray(offset, offset + 65536);
        offset += piece.length;
        return piece;
      }
    }), () => {}, async () => {}, s);
  };
  const base = await run(image),
    clean = await run(observed);
  assert.deepEqual(clean, base);
  const i = image.findIndex((b, i) => b === 255 && (image[i + 1] === 192 || image[i + 1] === 194));
  assert.ok(i >= 0);
  for (const size of [2048, 2049]) {
    const changed = image.slice();
    changed[i + 7] = size >>> 8;
    changed[i + 8] = size & 255;
    if (size === 2048) assert.equal((await run(changed)).width, 2048);else await assert.rejects(run(changed), UnsupportedArchivePhoto);
  }
  for (const size of [2 * 1024 * 1024, 2 * 1024 * 1024 + 1]) {
    const padded = new Uint8Array(size);
    padded.set(image.subarray(0, -2));
    padded.set([255, 217], size - 2);
    if (size === 2 * 1024 * 1024) assert.ok((await run(padded)).width > 0);else await assert.rejects(run(padded), UnsupportedArchivePhoto);
  }
});
test('an AbortSignal settles a pending open and cleans a reader which arrives after cancellation', async () => {
  const controller = new AbortController();
  let release!: (v: AlbumByteReader) => void,
    opened!: () => void,
    cleanup = 0;
  const entered = new Promise<void>(resolve => {
    opened = resolve;
  });
  const result = readVerifiedArchiveJpeg(ticket, () => new Promise(resolve => {
    release = resolve;
    opened();
  }), () => {}, async () => {}, controller.signal);
  await entered;
  controller.abort();
  await assert.rejects(result);
  release(reader([], {
    close: async () => {
      cleanup++;
    }
  }));
  await new Promise<void>(r => setImmediate(r));
  assert.equal(cleanup, 1);
});

test('compatible historical MIME claims reach the JPEG validator',async()=>{
  for(const claim of [null,'application/octet-stream','image/jpeg; charset=binary']){
    const o={...original,contentType:claim},t={...ticket,original:o};
    const result=await readVerifiedArchiveJpeg(t,async()=>reader([image],{original:o,contentType:claim}),()=>{},async()=>{},s);
    assert.deepEqual([result.width,result.height],[320,180]);
  }
});
test('unsupported illustration fallback requires authority after close',async()=>{
  let current=true;
  const result=readVerifiedArchiveJpeg(ticket,async()=>reader([new Uint8Array(image.length)],{close:async()=>{current=false;}}),
    ()=>{},async()=>{if(!current)throw Error('retired during disposal');},s);
  await assert.rejects(result,/retired during disposal/);
});
test('two concurrent claims of one physical observation have exactly one winner',async()=>{
  let calls=0;
  const source=captureArchivePhotos({mode:'demo',guard(){},async read(){return item;},async inspect(){return original;},
    async acquire(){calls++;return ticket;}});
  const exact=(await source.exact('g',s))!,obs=await source.inspect(exact,s);
  const results=await Promise.allSettled([source.acquire(exact,obs,s),source.acquire(exact,obs,s)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(calls,1);
});

test('physical web dispatch refuses an operation retired during prior reader cleanup',async t=>{
  let release!:()=>void,checked!:()=>void,allowed=true,attempts=0;
  const closing=new Promise<void>(r=>{release=r;}),admitted=new Promise<void>(r=>{checked=r;});
  const previous=await openOwnedInput(()=>{},s,async owner=>{owner.own(()=>closing);return reader([],{close:()=>owner.close()});});
  const retiring=previous.close();
  t.mock.method(globalThis,'fetch',async()=>{attempts++;throw Error('synthetic byte transport');});
  const live={kind:'live' as const,objectId:'g',bucket:'chat-media' as const,path:'gallery/owner/photo.jpg',bytes:image.length,contentType:'image/jpeg',
    version:{kind:'strong-etag' as const,strongETag:'"asset"'}};
  const result=readVerifiedArchiveJpeg({kind:'live',original:live,storageBaseUrl:'https://synthetic.invalid',signedUrl:'https://synthetic.invalid/storage/v1/object/sign/chat-media/gallery/owner/photo.jpg?token=opaque'},
    createAlbumExportFiles().openBytes,()=>{},async()=>{if(!allowed)throw Error('retired purpose');checked();},s);
  await admitted;await new Promise<void>(r=>setImmediate(r));allowed=false;release();await retiring;
  await assert.rejects(result,/retired purpose/);assert.equal(attempts,0);
});

function loadPlatform(which:'web'|'native',dependency:(name:string)=>unknown){
  const file=new URL('../albumExportFiles.'+which+'.ts',import.meta.url),req=createRequire(file);
  const module={exports:{} as {createAlbumExportFiles:()=>AlbumExportFiles}};
  const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:false}}).outputText;
  new Function('exports','require',code)(module.exports,(name:string)=>dependency(name)??req(name));
  return module.exports.createAlbumExportFiles();
}
for(const which of ['web','native'] as const)test(which+' rechecks archive admission after its pending asset '+(which==='web'?'module import':'cache copy'),async t=>{
  let entered!:()=>void,release!:()=>void,allowed=true,opens=0;
  const hit=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});
  const Asset=class{
    static fromModule(){return {name:'archive',type:'jpg',uri:which==='native'?'drawable_photo':'/assets/image.jpg'};}
    async downloadAsync(){entered();await gate;return {localUri:'file:///owned/image.jpg'};}
  };
  const files=loadPlatform(which,name=>{
    if(name==='expo-asset')return which==='native'?{Asset}:(async()=>{entered();await gate;return {Asset};})();
    if(name==='expo-file-system')return {FileMode:{ReadOnly:1},File:class{exists=true;type='image/jpeg';open(){opens++;throw Error('unexpected synthetic file open');}}};
    if(name.startsWith('expo'))return {};
  });
  const location=Object.getOwnPropertyDescriptor(globalThis,'location');
  Object.defineProperty(globalThis,'location',{configurable:true,value:new URL('https://demo.invalid/')});
  t.mock.method(globalThis,'fetch',async()=>{opens++;throw Error('unexpected synthetic GET');});
  try{
    const result=readVerifiedArchiveJpeg({...ticket,original:{...original,revision:'sha256:'+'a'.repeat(64)}},files.openBytes,()=>{},async()=>{
      if(!allowed)throw Error('Purpose retired during asset preparation');
    },s);
    await hit;allowed=false;release();
    await assert.rejects(result,/Purpose retired during asset preparation/);assert.equal(opens,0);
  }finally{
    if(location)Object.defineProperty(globalThis,'location',location);else Reflect.deleteProperty(globalThis,'location');
  }
});
