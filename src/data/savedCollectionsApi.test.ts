import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { createBookmarksApi } from './memberBookmarksApi';
import { createGuardedAuthStorage } from './guardedAuthStorage';
import { readPinnedSavedMessageRow } from './memberBookmarksMessage';
import { POLL_FIELDS } from './chat/liveChat';
import { createPlanAuthority, planRpc, planTransport } from './social/informalPlansLive';
import { createLiveSessionIdentity } from './liveSessionIdentity';
import { bindSavedClient, createSavedCollectionsApi, SavedCollectionError, type SavedRpc } from './savedCollectionsApi';

const id = (n: number) => n.toString(16).padStart(8, '0') + '-0000-4000-8000-000000000000';
const command = { op: 'create' as const, requestId: id(1), collectionId: id(1), name: 'Sunday ride' };
const collection = { id: id(1), name: 'Sunday ride', revision: 1 };
const ref = { kind: 'route', targetId: id(2), instanceId: id(3) };
const link = { kind: ref.kind, targetId: ref.targetId, collectionId: collection.id };
const index = { collections: [collection], refs: [ref], links: [link] };
test('ordinary list accepts the old absent instance but rejects every malformed present instance', async () => {
  const row = { kind: 'route', target_id: id(2), saved_at: '2026-12-03', target: null };
  const list = (fields: object) => createBookmarksApi(async () => ({ data: [{ ...row, ...fields }], error: null })).list();
  assert.equal((await list({}))[0].instanceId, undefined);
  assert.equal((await list({ instance_id: ref.instanceId }))[0].instanceId, ref.instanceId);
  for (const malformed of [null, false, ' ', [], undefined]) await assert.rejects(list({ instance_id: malformed }));
});
test('metadata strictly decodes complete arrays, unique collections, refs, instances and edges before publishing', async () => {
  const read = (raw: unknown) => createSavedCollectionsApi(async () => ({ data: raw, error: null })).index();
  assert.deepEqual(await read(index), index);
  const later = { id: id(4), name: 'Z', revision: 1 };
  assert.deepEqual((await read({ ...index, collections: [later, collection] })).collections, [collection, later]);
  for (const bad of [
    null, [], { ...index, refs: null }, { ...index, links: null }, { ...index, collections: null },
    { ...index, collections: [collection, collection] }, { ...index, collections: [collection, { ...collection, id: id(4) }] },
    { ...index, collections: [{ ...collection, name: ' trim ' }] }, { ...index, collections: [{ ...collection, revision: 0 }] },
    { ...index, links: [link, link] }, { ...index, links: [{ ...link, targetId: id(8) }] },
    { ...index, links: [{ ...link, collectionId: id(8) }] }, { ...index, refs: [ref, ref] },
    { ...index, refs: [ref, { ...ref, targetId: id(4) }] }, { ...index, refs: [{ ...ref, instanceId: '?' }] },
    { ...index, refs: [{ ...ref, kind: 'pdf' }] }, { ...index, refs: [{ ...ref, title: 'private' }] },
  ]) await assert.rejects(read(bad), { kind: 'invalid-read' });
});
test('command adapter admits only exact replies and database refusals and Check uses its own read RPC', async () => {
  let data: unknown = { requestId: id(1), collectionId: id(1), outcome: 'applied' }, error: unknown = null;
  const calls: Parameters<SavedRpc>[] = [];
  const api = createSavedCollectionsApi(async (...args) => {
    calls.push(args);
    return { data, error };
  });
  await api.apply(command);
  data = { requestId: id(1), collectionId: id(1), outcome: 'unconfirmed' };
  assert.equal((await api.check(command)).outcome, 'unconfirmed');
  await assert.rejects(api.apply(command), { kind: 'inconclusive' });
  data = { requestId: id(7), collectionId: id(1), outcome: 'applied' };
  await assert.rejects(api.apply(command), { kind: 'inconclusive' });
  assert.deepEqual(calls.map(c => c[0]), ['apply_saved_collection', 'check_saved_collection', 'apply_saved_collection', 'apply_saved_collection']);
  for (const [, args] of calls) assert.deepEqual(args, { p_command: command });
  for (const message of ['D08_BAD_COMMAND', 'D08_ACCOUNT', 'D08_NAME', 'D08_NAME_TAKEN', 'D08_NO_COLLECTION', 'D08_STALE', 'D08_NO_ITEM', 'D08_KEY_REUSED', 'D08_REV_LIMIT']) {
    error = { code: 'P0001', message };
    await assert.rejects(api.apply(command), { kind: 'first-refusal', reason: message });
    await assert.rejects(api.check(command), { kind: 'inconclusive' });
  }
  for (error of [{ code: 'P0002', message: 'D08_ACCOUNT' }, { code: 'P0001', message: 'Proxy D08_ACCOUNT' }, 'D08_ACCOUNT']) {
    await assert.rejects(api.apply(command), { kind: 'inconclusive' });
  }
  let called = false;
  const retired = createSavedCollectionsApi(async () => {
    called = true;
    return { data, error };
  }, () => { throw Object.assign(Error(), { kind: 'retired' }); });
  await assert.rejects(retired.index(), { kind: 'retired' });
  assert.equal(called, false);
});

test('review failed SDK credentials leave the captured actor intact; a verified missing session retires it', async () => {
  const identity = createLiveSessionIdentity();
  identity.observe(id(1), id(2));
  let retired = 0;
  let failure: unknown;
  let session: { user: { id: string }; access_token: string } | null = null;
  const make = () => bindSavedClient({
    ownerId: id(1), url: 'https://synthetic.invalid', key: 'local-only', guard() {},
    storage: { sessionIdentity: identity, capture: () => () => {}, assertBearer() {} },
    getSession: async () => ({ data: { session }, error: failure }),
    onRetire: () => { retired++; },
  });
  for (failure of [{ status: 401 }, { status: 403 }, { name: 'AuthSessionMissingError' }]) {
    const binding = make();
    await assert.rejects(binding.client(), { kind: 'invalid-read' });
    binding.guard();
  }
  assert.equal(retired, 0);
  failure = null;
  session = { user: { id: id(1) }, access_token: 'incomplete-credential' };
  const incomplete = make();
  await assert.rejects(incomplete.client(), { kind: 'invalid-read' });
  incomplete.guard();
  assert.equal(retired, 0);
  session = null;
  const signedOut = make();
  await assert.rejects(signedOut.client(), { kind: 'retired' });
  assert.throws(signedOut.guard, { kind: 'retired' });
  assert.equal(retired, 1);
});

test('review a failed credential read is an inconclusive Check or Apply and a retryable index read', async () => {
  const api = createSavedCollectionsApi(async () => { throw new SavedCollectionError('invalid-read'); });
  await assert.rejects(api.index(), { kind: 'invalid-read' });
  await assert.rejects(api.check(command), { kind: 'inconclusive' });
  await assert.rejects(api.apply(command), { kind: 'inconclusive' });
});

const service = 'https://fixture.invalid/project';
const key = 'local-publishable';
function savedSession(owner: string, session: string) {
  const payload = Buffer.from(JSON.stringify({sub:owner,session_id:session})).toString('base64url');
  return {user:{id:owner},access_token:'eyJhbGciOiJIUzI1NiJ9.'+payload+'.eA'};
}
async function savedFixture() {
  const owner = id(8), session = savedSession(owner,id(9));
  const storage = createGuardedAuthStorage({getItem:()=>null,setItem(){},removeItem(){}},'auth');
  await storage.storage.setItem('auth',JSON.stringify(session));
  const state = {session:session as typeof session|null,active:true,retired:0};
  const bind = (ownerId: string|null = owner) => bindSavedClient({
    ownerId,url:service,key,storage,getSession:async()=>({data:{session:state.session},error:null}),
    guard(){ if (!state.active) throw new SavedCollectionError('retired'); },
    onRetire(){ state.retired++; },
  });
  return {bind,owner,session,storage,state};
}

const allocationCase = 'Saved and plans HTTP bindings release without growing host listener counts';
test(allocationCase, async t => {
  // Phoenix captures window during import. Load this single case in a process with hosts already present.
  if (!(globalThis.window instanceof EventTarget && globalThis.document instanceof EventTarget)) {
    const hosts = 'globalThis.window=new EventTarget();globalThis.document=Object.assign(new EventTarget(),{visibilityState:"visible"});';
    const env = {...process.env};
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(hosts),'--import','tsx',
      '--test','--test-name-pattern',allocationCase,__filename],{env,stdio:'inherit'});
    return;
  }
  const events = ['pagehide','pageshow','visibilitychange'];
  const counts = () => [window,document].flatMap(host => events.map(event => getEventListeners(host,event).length));
  const before = counts(), active = new AbortController();
  window.addEventListener('pagehide',()=>{},{signal:active.signal});
  document.addEventListener('visibilitychange',()=>{},{signal:active.signal});
  const mounted = counts(), fixture = await savedFixture();
  let calls = 0;
  t.mock.method(globalThis,'fetch',async () => { calls++; return Response.json([]); });
  const authority = createPlanAuthority(fixture.owner);
  const db = {auth:{getSession:async()=>({data:{session:fixture.session},error:null})},
    transport:(token:string,current:()=>boolean)=>planTransport(service,key,token,current)};
  for (let i = 0; i < 3; i++) {
    const binding = fixture.bind(), client = await binding.client();
    assert.equal(await binding.client(),client);
    assert.deepEqual((await client.rpc('member_bookmarks')).data,[]);
    assert.throws(binding.retire,{kind:'retired'});
    assert.throws(binding.guard,{kind:'retired'});
    const current = authority.capture(()=>true);
    assert.deepEqual((await planRpc(db,fixture.owner,current,'informal_plans_page',{})).data,[]);
    authority.invalidate();
    await assert.rejects(planRpc(db,fixture.owner,current,'informal_plan',{}),/account changed/);
  }
  assert.equal(calls,6);
  const after = counts();
  active.abort();
  assert.deepEqual({after,unmounted:counts()},{after:mounted,unmounted:before});
});

test('Saved binding pins wire authority for collection RPCs, cleanup and the exact non-retried message GET',async t=>{
  const f=await savedFixture(), requests:string[]=[];
  let failMessage=false;
  t.mock.method(globalThis,'fetch',async(input: RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(String(input)),headers=new Headers(init?.headers),name=url.pathname.split('/').at(-1)!;
    requests.push(name);
    assert.equal(url.origin,'https://fixture.invalid');assert.equal(headers.get('apikey'),key);
    assert.equal(headers.get('authorization'),'Bearer '+f.session.access_token);
    if(name==='messages'){
      assert.equal(url.pathname,'/project/rest/v1/messages');assert.equal(init?.method,'GET');
      assert.equal(headers.get('accept-profile'),'public');assert.equal(url.searchParams.get('select'),POLL_FIELDS.replace(/\s/g,''));
      assert.equal(url.searchParams.get('id'),'eq.'+id(6));
      if(failMessage)return new Response('busy',{status:503});
      return Response.json([{id:id(6),conversation_id:id(5),author_id:id(4),body:'Current',created_at:'2026-12-04T00:00:00Z',
        removed_at:null,reply_to_id:null,message_media:[],message_reactions:[]}]);
    }
    assert.equal(url.pathname,'/project/rest/v1/rpc/'+name);assert.equal(init?.method,'POST');
    assert.equal(headers.get('content-profile'),'public');const args=JSON.parse(String(init.body));
    if(name==='set_member_bookmark'){assert.deepEqual(args,{p_kind:'route',p_target:id(6),p_saved:false});return Response.json(null);}
    if(name==='member_bookmarks')return Response.json([]);
    if(name==='member_saved_collections')return Response.json(index);
    assert.deepEqual(args,{p_command:command});
    return Response.json({requestId:command.requestId,collectionId:command.collectionId,outcome:'applied'});
  });
  const binding=f.bind(), client=await binding.client();
  const rpc:SavedRpc=async(name,args)=>await client.rpc(name,args);
  const ordinary=createBookmarksApi(async(name,args)=>await client.rpc(name,args));
  const collections=createSavedCollectionsApi(rpc,binding.guard);
  assert.deepEqual(await ordinary.list(),[]);
  assert.deepEqual(await collections.index(),index);
  assert.equal((await collections.apply(command)).outcome,'applied');assert.equal((await collections.check(command)).outcome,'applied');
  assert.equal((await readPinnedSavedMessageRow(client,id(6),binding.guard))?.body,'Current');
  failMessage=true;
  await assert.rejects(readPinnedSavedMessageRow(client,id(6),binding.guard),/could not be read/);
  const cleanup=await f.bind(null).client();
  assert.equal((await cleanup.rpc('set_member_bookmark',{p_kind:'route',p_target:id(6),p_saved:false})).error,null);
  const overriding=await client.rpc('member_bookmarks').setHeader('Authorization','Bearer other');
  assert.ok(overriding.error);
  assert.deepEqual(requests,['member_bookmarks','member_saved_collections','apply_saved_collection','check_saved_collection','messages','messages','set_member_bookmark']);
});

test('Saved queued and delayed requests retire on source change, session replacement and erasure',async t=>{
  const f=await savedFixture(),binding=f.bind();
  let entered!:()=>void,release!:()=>void,dispatches=0;
  const started=new Promise<void>(resolve=>{entered=resolve;}),reply=new Promise<void>(resolve=>{release=resolve;});
  t.mock.method(globalThis,'fetch',async()=>{dispatches++;entered();await reply;return Response.json(index);});
  const client=await binding.client();
  const api=createSavedCollectionsApi(async(name,args)=>await client.rpc(name,args),binding.guard);
  const read=api.index();await started;f.state.active=false;release();
  await assert.rejects(read,{kind:'retired'});
  f.state.active=true;
  const queued=client.rpc('member_bookmarks').then(result=>result);
  queueMicrotask(()=>f.storage.sessionIdentity.observe(f.owner,id(10)));
  assert.ok((await queued).error);assert.equal(dispatches,1);
  f.state.session=savedSession(f.owner,id(10));
  await f.storage.storage.setItem('auth',JSON.stringify(f.state.session));
  const renewed=await f.bind().client();
  const erased=renewed.rpc('member_bookmarks').then(result=>result);
  queueMicrotask(()=>f.storage.markErased(f.owner));
  assert.ok((await erased).error);assert.equal(dispatches,1);
  const mismatch=await savedFixture();mismatch.state.session=savedSession(id(7),id(9));
  await assert.rejects(mismatch.bind().client(),{kind:'retired'});assert.equal(mismatch.state.retired,1);
});
