import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority, createGalleryRegistry, createGalleryRegistryHub, createGallerySession, GallerySubmissionError, type GalleryDraft, type GallerySubmissionIO } from './gallerySubmission';

const file = (id: string) => ({ id, label: `Photo ${id}`, media: { uri: `file:///${id}.jpg`, kind: 'photo' as const, width: 10, height: 20, durationMs: null, fileSize: 100, mimeType: 'image/jpeg' } });
const draft = (): GalleryDraft => ({ rideId: 'ride', albumChosen: true, caption: '  Morning  ', websiteOk: false, consent: false, files: [file('one'), file('two')], requireRecentAlbum: true });
const deferred = <T>() => { let resolve!: (v:T)=>void; const promise = new Promise<T>(r => { resolve=r; }); return {promise,resolve}; };
function fixture() {
  const authority = createGalleryAuthority(); authority.update('a', true);
  const staged: string[] = []; const published: unknown[] = [];
  const io: GallerySubmissionIO = {
    begin: owner => authority.capture(owner), validate: async () => {},
    stage: async f => { staged.push(f.id); return {kind:f.media.kind,path:`gallery/a/${f.id}.jpg`,poster_path:null,width:10,height:20,duration_ms:null}; },
    publish: async attempt => { published.push(attempt); return {count:attempt.items.length}; },
  };
  return {authority,staged,published,io,session:createGallerySession('a',draft(),()=>io)};
}

test('nothing uploads until explicit submit; one album and normalized caption apply to the atomic manifest', async () => {
  const f=fixture(); assert.deepEqual(f.staged,[]); assert.deepEqual(f.published,[]);
  assert.equal((await f.session.submit())?.count,2);
  assert.deepEqual(f.staged,['one','two']); assert.equal(f.published.length,1);
  const attempt=f.session.snapshot().attempt!;
  assert.equal(attempt.rideId,'ride'); assert.equal(attempt.caption,'Morning'); assert.equal(attempt.websiteOk,false);
  assert.equal((await f.session.submit())?.count,2); assert.equal(f.published.length,1);
});

test('file failures retain staged successes and retry only the failed file before any publication', async () => {
  const f=fixture(); const stage=f.io.stage; let fail=true;
  f.io.stage=async (row,guard)=>{ if(row.id==='two'&&fail) throw new Error('Unreadable video'); return stage(row,guard); };
  assert.equal(await f.session.submit(),null); assert.deepEqual(f.staged,['one']); assert.equal(f.published.length,0);
  assert.equal(f.session.snapshot().files.two.error,'Unreadable video'); assert.equal(f.session.snapshot().files.one.status,'staged');
  fail=false; await f.session.submit(); assert.deepEqual(f.staged,['one','two']); assert.equal(f.published.length,1);
});

test('removing a failed file keeps the selected album and requires another explicit Add', async () => {
  const f=fixture(); f.io.stage=async row=>{if(row.id==='two')throw new Error('Failed');return {kind:'photo',path:'gallery/a/one.jpg',poster_path:null,width:10,height:20,duration_ms:null};};
  await f.session.submit(); assert.equal(f.session.edit({files:[file('one')]}),true);
  assert.equal(f.published.length,0); assert.equal(f.session.snapshot().draft.rideId,'ride');
  assert.equal((await f.session.submit())?.count,1);
});

test('double taps share one operation and draft controls are locked during upload', async () => {
  const f=fixture(); const wait=deferred<void>(); f.io.validate=()=>wait.promise;
  const first=f.session.submit(); assert.equal(f.session.edit({rideId:null}),false); assert.equal(await f.session.submit(),null);
  wait.resolve(); await first; assert.equal(f.published.length,1);
});

test('lost commit reply retains exact immutable request and paths, even after a later permission refusal', async () => {
  const f=fixture(); let committed=false; let refuse=false; const attempts: unknown[]=[];
  f.io.publish=async a=>{attempts.push(a);if(refuse)throw new GallerySubmissionError('Permission lost','refused');if(!committed){committed=true;throw new GallerySubmissionError('Reply lost','uncertain');}return {count:2};};
  await f.session.submit(); const attempt=f.session.snapshot().attempt;
  assert.equal(f.session.snapshot().phase,'uncertain'); assert.equal(f.session.edit({caption:'Different'}),false);
  refuse=true; await f.session.submit(); assert.equal(f.session.snapshot().phase,'uncertain');
  refuse=false; assert.equal((await f.session.submit())?.count,2);
  assert.equal(attempts.every(a=>a===attempt),true); assert.deepEqual(f.staged,['one','two']);
});

test('album/permission validation failure creates neither uploads nor receipt attempt', async () => {
  const f=fixture(); f.io.validate=async()=>{throw new Error('Album unavailable');};
  await f.session.submit(); assert.equal(f.session.snapshot().error,'Album unavailable'); assert.deepEqual(f.staged,[]); assert.equal(f.session.snapshot().attempt,null);
  f.session.edit({albumChosen:false}); await f.session.submit(); assert.match(f.session.snapshot().error!,/Choose an album/);
});

test('auth generation loss and restoration during staging cannot continue the old operation', async () => {
  const f=fixture(); const wait=deferred<void>(); const stage=f.io.stage;
  f.io.stage=async(row,guard)=>{await wait.promise;return stage(row,guard);};
  const task=f.session.submit(); await Promise.resolve();
  f.authority.update('a',false); f.authority.update('a',true); wait.resolve(); await task;
  assert.equal(f.published.length,0); assert.match(f.session.snapshot().error!,/account|access/i);
});

test('account change during publication cannot navigate success or recreate as the new owner', async () => {
  const f=fixture(); const wait=deferred<{count:number}>(); f.io.publish=()=>wait.promise;
  const task=f.session.submit(); for(let i=0;i<6;i++)await Promise.resolve();
  f.authority.update('b',true); wait.resolve({count:2}); assert.equal(await task,null);
  assert.equal(await f.session.submit(),null); assert.match(f.session.snapshot().error!,/account|access/i);
  f.authority.update('a',true); assert.equal((await f.session.submit())?.count,2);
});

test('provider registry keeps the same uncertain request across form visits and isolates other accounts',async()=>{
  const f=fixture();const registry=createGalleryRegistry(()=>f.io);const session=registry.get('a','draft',draft());
  f.io.publish=async()=>{throw new GallerySubmissionError('Lost reply','uncertain');};await session.submit();
  const retained=session.snapshot().attempt;
  assert.equal(registry.get('a','draft',{...draft(),caption:'Changed route params'}),session);
  assert.equal(registry.get('a','draft',draft()).snapshot().attempt,retained);
  assert.notEqual(registry.get('b','draft',draft()),session);
});

test('account-keyed chat provider remounts rebind the original receipt session above the account boundary',async()=>{
  const f=fixture();const hub=createGalleryRegistryHub();
  const first=hub.bind('live','a',()=>f.io).get('a','draft',draft());
  f.io.publish=async()=>{throw new GallerySubmissionError('Lost','uncertain');};await first.submit();const attempt=first.snapshot().attempt;
  f.authority.invalidate();
  const other=hub.bind('live','b',()=>f.io).get('b','draft',draft());assert.notEqual(other,first);
  const restored={...f.io,publish:async()=>({count:2})};
  const same=hub.bind('live','a',()=>restored).get('a','draft',draft());assert.equal(same,first);
  assert.equal((await same.submit())?.count,2);assert.equal(same.snapshot().attempt,attempt);
});

test('confirmed sessions release local files while retaining the small completed receipt',async()=>{
  const f=fixture();await f.session.submit();assert.deepEqual(f.session.snapshot().draft.files,[]);assert.deepEqual(f.session.snapshot().files,{});
  assert.deepEqual(f.session.snapshot().receipt,{count:2});assert.equal((await f.session.submit())?.count,2);assert.equal(f.published.length,1);
});

test('a popped ordinary form exposes its unsettled receipt before a new gallery batch can start',async()=>{
  const f=fixture();const registry=createGalleryRegistry(()=>f.io);const session=registry.get('a','original',draft());
  f.io.publish=async()=>{throw new GallerySubmissionError('Lost','uncertain');};await session.submit();
  assert.deepEqual(registry.unsettled('a'),{draftId:'original',session});assert.equal(registry.unsettled('b'),null);
  f.io.publish=async()=>({count:2});await session.submit();assert.equal(registry.unsettled('a'),null);
});

test('removing definitely unsubmitted staged files tidies only those files; uncertain batches cannot discard',async()=>{
  const f=fixture();const removed:string[]=[];f.io.discard=async items=>{removed.push(...items.map(item=>item.path));};
  const stage=f.io.stage;f.io.stage=async(row,guard)=>{if(row.id==='two')throw new Error('Failed');return stage(row,guard);};
  await f.session.submit();assert.equal(f.session.discard(),true);await Promise.resolve();assert.deepEqual(removed,['gallery/a/one.jpg']);
  const uncertain=fixture();uncertain.io.publish=async()=>{throw new GallerySubmissionError('Lost','uncertain');};await uncertain.session.submit();
  assert.equal(uncertain.session.discard(),false);assert.equal(uncertain.session.snapshot().draft.files.length,2);
});
