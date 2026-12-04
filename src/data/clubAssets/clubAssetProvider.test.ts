import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import React, { createElement as el } from 'react';
import { ClubContext, EMPTY_DATA, useClub, type ClubContextValue } from '../clubContext';
import { ChatContext, type ChatContextValue } from '../chat/chatContext';
import { createLiveSessionIdentity } from '../liveSessionIdentity';
import { createDemoHomeSafeLifetime, createLiveHomeSafeLifetime, DemoHomeSafeLifetime, LiveHomeSafeLifetime } from '../homeSafeLifetime';
import { DemoBlockContext } from '../chat/demoBlockContext';
import type { Member, Position } from '../../domain/types';
import { BUS_ID, pageOf, type AssetCard, type AssetDraft, type Guard } from './clubAssetContract';
import { useChat } from '../chat/chatContext';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) {
  const id = req.resolve(name); req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const id = (n: number) => '22000000-0000-4000-8000-' + String(n).padStart(12, '0');
const A = id(1), B = id(2), kit = id(3), day = '2026-12-04';
const noop = () => {};
const appListeners = new Set<(s: string) => void>(), modeListeners = new Set<() => void>();
const app = { currentState: 'active', addEventListener: (_: string, fn: (s: string) => void) => { appListeners.add(fn); return { remove: () => appListeners.delete(fn) }; } };
const identity = createLiveSessionIdentity();
const token = (actor: string) => [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: actor, session_id: actor })).toString('base64url'), 'sig'].join('.');
let credentials = async () => ({ data: { session: { user: { id: A }, access_token: token(A) } }, error: null });
substitute('expo-crypto', { randomUUID });
substitute('react-native', { AppState: app, Platform: { OS: 'web', select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default } });
substitute('../chat/media', {}); substitute('../clearChatNotifications', {});
substitute('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} });
substitute('../config', { SUPABASE_URL: 'https://fictional.invalid', SUPABASE_PUBLISHABLE_KEY: 'test-only' });
type BlockReply = { data: { blocker_id: string; blocked_id: string }[]; error: null } | { data: null; error: Error };
const blockReads: ReturnType<typeof deferred<BlockReply>>[] = [];
const authListeners = new Set<(event: string, session: { user: { id: string }; access_token: string }) => void>();
const client = { auth: { getSession: () => credentials(), onAuthStateChange(fn: (event: string, session: { user: { id: string }; access_token: string }) => void) {
  authListeners.add(fn); return { data: { subscription: { unsubscribe: () => authListeners.delete(fn) } } };
} }, rpc: async () => ({ data: [], error: null }),
  from: (name: string) => ({ select: () => { if (name !== 'member_blocks') return Promise.resolve({ data: [], error: null });
    const wait = deferred<BlockReply>(); blockReads.push(wait); return wait.promise; } }),
  channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
const storage = { sessionIdentity: identity, capture: () => noop, observeAuthSession: noop, markErased: noop, captureActor: async () => null,
  trackAuthCleanup: (_id: string, run: () => Promise<unknown>) => run(), trackCacheCleanup: (_id: string, run: () => Promise<boolean>) => run() };
substitute('../supabase', { supabase: () => client, accountAuthStorage: () => storage, friendlyError: (e: unknown) => e });
for (const path of ['../pushDevice','../reportPdfFile','../boardFilePick','../guestCharityApi']) substitute(path,{});
substitute('../notificationsApi',{loadNotificationPrefs: async () => null});
const uploads = req('../galleryUploadRuntime') as typeof import('../galleryUploadRuntime');
substitute('../galleryUploadRuntime',{ ...uploads, galleryUploadRuntime: () => ({ ...uploads.galleryUploadRuntime(), deletion: () => undefined }) });
substitute('../useClubToday',{useClubToday: () => day});
substitute('../reviewMode', { demoSession: { now: () => new Date(day + 'T02:00Z') }, appMode: { reviewing: () => false, onSwitch: (fn: () => void) => { modeListeners.add(fn); return () => modeListeners.delete(fn); } } });
const { ClubAssetsHubProvider, createClubAssetsHub, ClubAssetSource } = req('./ClubAssetsHub') as typeof import('./ClubAssetsHub');
const { ClubAssetsProvider, useClubAssets } = req('./ClubAssetsProvider') as typeof import('./ClubAssetsProvider');
const { assetTargetKey, assetEvidenceCurrent, releaseAssetBinding } = req('./clubAssetSession') as typeof import('./clubAssetSession');
const turn = async () => { await new Promise(resolve => setImmediate(resolve)); flushSync(noop); };
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function fixture(mode: 'demo' | 'live' = 'live', actualChat = false, screen?: React.ReactNode) {
  const root = createRoot(container());
  let t = 0, wall = Date.parse(day + 'T02:00:00Z'), timer = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock = { now: () => t, at: () => new Date(wall + t).toISOString(), schedule: (fn: () => void, ms: number) => {
    const key = ++timer; timers.set(key, { at: t + ms, fn }); return () => { timers.delete(key); };
  } };
  const hub = createClubAssetsHub(clock);
  const members: Member[] = [A,B].map(id => ({ id, fullName: 'Member ' + id, roadName: null, chapterId: 'club', status: 'full', approval: 'approved',
    joinedOn: null, patchedOn: null, fngStartedOn: null, bio: null, sharePhone: false, appliedOn: null, onHiatus: false }));
  let data = { ...EMPTY_DATA, members, positions: [] as Position[] };
  const live = createLiveHomeSafeLifetime(identity), demo = createDemoHomeSafeLifetime(members[0], members);
  const off = live.connectSessionIdentity();
  let owner = A, trusted = true, today = day, blockGeneration = 0, blocks: { blockerId: string; blockedId: string }[] = [];
  let api!: ReturnType<typeof useClubAssets>;
  const source = { read: () => data, trusted: () => trusted };
  let chat!: ChatContextValue;
  function Probe() { api = useClubAssets(); chat = useChat(); return screen ?? null; }
  const { GalleryRemovalHubContext, createGalleryRemovalHub } = req('../galleryRemovalContext');
  const { GalleryRegistryContext } = req('../chat/useGallerySessions');
  const gallery = req('../../domain/gallerySubmission').createGalleryRegistryHub(), removal = createGalleryRemovalHub();
  const Chat = actualChat ? ({ children }: React.PropsWithChildren) => el(GalleryRegistryContext.Provider, { value: gallery },
    el(GalleryRemovalHubContext.Provider, { value: removal }, el(req('../chat/LiveChatProvider').LiveChatProvider, null, children))) : ChatContext.Provider;
  function render(show = true) {
    const club = { data, me: data.members.find(m => m.id === owner), today, isDemo: mode === 'demo', loading: false, refreshError: trusted ? null : 'offline', refresh: async () => {} } as ClubContextValue;
    flushSync(() => root.render(el(ClubAssetsHubProvider, { hub }, el(ClubAssetSource.Provider, { value: source },
      el(mode === 'live' ? LiveHomeSafeLifetime.Provider as React.Provider<unknown> : DemoHomeSafeLifetime.Provider as React.Provider<unknown>, { value: mode === 'live' ? live : demo },
      el(ClubContext.Provider, { value: club }, el(Chat as React.ComponentType<React.PropsWithChildren<{ value: ChatContextValue }>>, { value: { ready: true, blocks,
        captureAssetBlockEvidence: () => { const at = blockGeneration; return () => at === blockGeneration; } } as ChatContextValue },
      el(DemoBlockContext.Provider, { value: blocks as ChatContextValue['blocks'] }, show && el(ClubAssetsProvider, null, el(Probe))))))))));
  }
  function login(actor: string) {
    owner = actor; identity.observe(actor, actor); live.session(actor); live.publishDirectory(data.members, actor);
    demo.select(actor); credentials = async () => ({ data: { session: { user: { id: actor }, access_token: token(actor) } }, error: null }); render();
  }
  function advance(ms: number) {
    const end = t + ms;
    while (true) {
      const next = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      t = next[1].at; timers.delete(next[0]); next[1].fn();
    }
    t = end;
  }
  const original = globalThis.fetch;
  const sent: { name: string; args: Record<string, any>; bearer: string | null; reply: (r: Response) => void }[] = [];
  globalThis.fetch = async (url, init) => {
    const wait = deferred<Response>(); sent.push({ name: String(url).split('/').at(-1)!, args: JSON.parse(String(init?.body)), bearer: new Headers(init?.headers).get('Authorization'), reply: wait.resolve });
    return wait.promise;
  };
  login(owner);
  return { hub, api: () => api, chat: () => chat, render, login, advance, sent, data: () => data,
    update(next: typeof data) { data = next; live.publishDirectory(next.members, owner); demo.updateMembers(next.members); render(); },
    block() { blocks = [{ blockerId: owner, blockedId: B }]; render(); },
    replaceBlockEvidence() { blockGeneration++; render(); },
    trust(value: boolean) { trusted = value; render(); },
    nextDay() { wall += 86400000; today = '2026-12-05'; render(); },
    foreground(s: string) { app.currentState = s; flushSync(() => appListeners.forEach(l => l(s))); },
    bind(asset: string | null, reread: (gen: string, guard: Guard) => Promise<'published'>, focus = noop) {
      return api.capture(focus, { key: assetTargetKey(asset, 'fixture'), reread });
    },
    switchMode(next: 'demo'|'live') { render(false); mode = next; render(); },
    end() { flushSync(() => root.unmount()); off(); globalThis.fetch = original; app.currentState = 'active'; }
  };
}
const rename = { op: 'rename', expected: 1, assetId: kit, input: { label: 'Practice kit' } } as const;
const ack = (a: Record<string, any>) => ({ v: 1, requestId: a.p_request, op: a.p_op, ok: true, assetId: a.p_asset, revision: 2 });
function detailTarget(h: ReturnType<typeof fixture>, accept = (_: string) => {}) {
  return h.bind(kit, async (read, guard) => {
    await h.api().port.detail(kit, read, guard); guard(); accept(read); return 'published';
  });
}
function replyDetail(h: ReturnType<typeof fixture>, index: number) {
  const { args, reply } = h.sent[index]; reply(Response.json({ v: 1, read: args.p_read, assetId: args.p_asset, day, asset: null }));
}
async function prime(h: ReturnType<typeof fixture>, binding: ReturnType<typeof detailTarget>) {
  const first = h.api().refresh(binding); await turn(); replyDetail(h,0); await first; h.sent.length = 0;
}
type Fixture = ReturnType<typeof fixture>;
const costDraft = {op:'set_work_cost',expected:null,assetId:kit,input:{workId:id(6),expectedCostVersion:2,costCents:0}} as const;
const operatorSeat: Position = {id:id(5),memberId:A,chapterId:'club',role:'treasurer',startedOn:day,endedOn:null};
const costReply = (requestId: string) => ({v:1,requestId,op:'set_work_cost',assetId:kit,workId:id(6),costVersion:3,ok:true});
function replyOperatorDetail(h: Fixture, index: number) {
  const {args,reply} = h.sent[index];
  reply(Response.json({v:1,read:args.p_read,day,assetId:kit,asset:{id:kit,source:'managed',kind:'equipment',label:'Practice stand',revision:4,
    status:'active',custodianLabel:'Member',holderLabel:'Club storage',mine:false,canReadHeldReturn:true,attention:false,leadCue:null,place:'store',
    held:false,returnOn:null,meter:null,pending:null,actions:['appoint'],streams:['open','closed','work','custody'],openFlags:0,dueServices:0,needsReading:0,
    viewer:{operator:true,staff:true,holder:false,pendingRole:'none'}}}));
}
function replyRegister(h: Fixture, index: number, owner: string, label: string) {
  const {args,reply} = h.sent[index];
  assert.equal(h.sent[index].name,'club_assets_page_v1');
  reply(Response.json(pageOf({kind:'assets',mode:'live',actorId:owner,read:args.p_read,cursor:null,limit:20,day,filter:'all',canAdd:false,canReadRetired:false},[
    {id:kit,source:'managed',kind:'equipment',label:'Practice stand',revision:1,status:'active',custodianLabel:label,
      holderLabel:'Club storage',mine:false,canReadHeldReturn:false,attention:false,leadCue:null}
  ])));
}
function registerTarget(h: Fixture, publish = (_generation: string,_label: string) => {}) {
  return h.bind(null,async(read,guard)=>{
    const page=await h.api().port.page('all',{read,cursor:null,limit:20},guard);
    guard(); publish(read,page.items[0].custodianLabel!); return 'published';
  });
}
test('a current successful poll following a completed public acknowledgement keeps the register usable',async()=>{
  const h=fixture();
  try {
    const b=detailTarget(h); await prime(h,b);
    const write=h.api().apply(rename,b); await turn(); h.sent[0].reply(Response.json(ack(h.sent[0].args))); await turn();
    replyDetail(h,1); assert.ok(await write); await turn(); assert.equal(h.api().phase,'ready');
    h.advance(20000); await turn(); replyDetail(h,2); await turn(); h.render();
    assert.ok(['idle','ready'].includes(h.api().phase)); assert.equal(h.api().problem,null); assert.equal(h.api().pending,null);
    assert.equal(h.sent.filter(c=>c.name==='club_asset_apply_v1').length,1);
  } finally {h.end();}
});
test('a completed private success is withdrawn when a later successful poll removes operator detail',async()=>{
  const h=fixture();
  try {
    h.update({...h.data(),positions:[operatorSeat]});
    const b=detailTarget(h); await prime(h,b);
    const write=h.api().apply(costDraft,b); await turn(); h.sent[0].reply(Response.json(costReply(h.sent[0].args.p_request)));
    await turn(); replyOperatorDetail(h,1); assert.deepEqual(await write,costReply(h.sent[0].args.p_request)); await turn(); assert.equal(h.api().phase,'ready');
    h.advance(20000); await turn(); replyDetail(h,2); await turn(); h.render();
    assert.equal(h.api().phase,'check_history'); assert.equal(h.api().pending,null); assert.doesNotMatch(h.api().problem??'',/saved|cost/i);
    assert.equal(await h.api().check(b),null); assert.equal(h.sent.length,3);
  } finally {h.end();}
});
for(const revoke of ['local','remote'] as const) test('a prior typed private refusal becomes opaque after '+revoke+' loss of authority',async()=>{
  const h=fixture();
  try {
    h.update({...h.data(),positions:[operatorSeat]});
    const b=detailTarget(h); await prime(h,b);
    const verified=h.api().refresh(b);await turn();replyOperatorDetail(h,0);await verified;h.sent.length=0;
    const write=h.api().apply(costDraft,b); await turn();
    const refusal={v:1,requestId:h.sent[0].args.p_request,op:'set_work_cost',ok:false,code:'STALE'};
    h.sent[0].reply(Response.json(refusal)); assert.deepEqual(await write,refusal); await turn(); assert.equal(h.api().phase,'refused');
    if(revoke==='local')h.update({...h.data(),positions:[]});
    else {h.advance(20000);await turn();replyDetail(h,1);await turn();}
    assert.equal(h.api().phase,'check_history'); assert.equal(h.api().pending,null); assert.doesNotMatch(h.api().problem??'',/changed|stale|cost/i);
    if(revoke==='local'){h.update({...h.data(),positions:[operatorSeat]});assert.equal(h.api().phase,'check_history');}
  } finally {h.end();}
});
for(const regain of [true,false]) test('an isolated private acknowledgement waits for the initiating actor authoritative reread, operator '+regain,async()=>{
  const h=fixture();
  try {
    h.update({...h.data(),positions:[operatorSeat]}); const original=h.data();
    const b=detailTarget(h);await prime(h,b);
    const write=h.api().apply(costDraft,b);await turn();const receipt=costReply(h.sent[0].args.p_request);
    h.render(false); h.login(B); h.update({...original,members:original.members.filter(m=>m.id===B),positions:[]});
    h.sent[0].reply(Response.json(receipt)); assert.equal(await write,null); await turn();
    assert.equal(h.api().phase,'idle');assert.equal(h.api().pending,null);assert.equal(h.sent.length,1);
    h.update(original);h.login(A);
    assert.equal(h.api().pending,null);assert.doesNotMatch(h.api().problem??'',/saved|cost/i);
    const check=h.api().check(detailTarget(h));await turn();
    assert.equal(h.sent.length,2);assert.equal(h.sent[1].name,'club_asset_detail_v1');
    if(regain)replyOperatorDetail(h,1);else replyDetail(h,1);
    const result=await check;await turn();
    if(regain){assert.deepEqual(result,receipt);assert.equal(h.api().phase,'ready');}
    else{assert.ok(result===null||'settled' in result);assert.equal(h.api().phase,'check_history');}
    assert.equal(h.sent.filter(c=>c.name==='club_asset_apply_v1').length,1);
  } finally {h.end();}
});
test('fresh registration is bound to its originating register list before dispatch and before navigation',async()=>{
  const h=fixture();const draft={op:'register',expected:null,assetId:kit,input:{label:'Practice stand',kind:'equipment'}} as const;
  try {
    const detail=detailTarget(h);await prime(h,detail);
    const rejected=h.api().apply(draft,detail).then(()=>false,()=>true);await turn();
    assert.deepEqual(h.sent.map(c=>c.name),[]);assert.equal(await rejected,true);
    const list=registerTarget(h);const initial=h.api().refresh(list);await turn();replyRegister(h,0,A,'Member');await initial;h.sent.length=0;
    let done=false;
    const write=h.api().apply(draft,list).then(r=>{done=true;return r;});await turn();
    const receipt={v:1,requestId:h.sent[0].args.p_request,op:'register',ok:true,assetId:kit,revision:1};
    h.sent[0].reply(Response.json(receipt));await turn();
    assert.deepEqual(h.sent.map(r=>r.name),['club_asset_apply_v1','club_assets_page_v1']);assert.equal(done,false);
    replyRegister(h,1,A,'Member');assert.deepEqual(await write,receipt);
  } finally {h.end();}
});
test('current verified cost save retains its genuine reload failure and can reconcile without a second write',async()=>{
  const h=fixture();
  try{
    h.update({...h.data(),positions:[operatorSeat]});
    const b=detailTarget(h); const current=h.api().refresh(b);await turn();replyOperatorDetail(h,0);await current;h.sent.length=0;
    const write=h.api().apply(costDraft,b);await turn();const receipt=costReply(h.sent[0].args.p_request);
    h.sent[0].reply(Response.json(receipt));await turn();h.sent[1].reply(Response.error());assert.equal(await write,null);h.render();
    assert.equal(h.api().phase,'saved_refresh_failed');
    const check=h.api().check(b);await turn();assert.equal(h.sent[2].name,'club_asset_detail_v1');
    replyOperatorDetail(h,2);assert.deepEqual(await check,receipt);h.render();assert.equal(h.api().phase,'ready');
    assert.equal(h.sent.filter(r=>r.name==='club_asset_apply_v1').length,1);
  }finally{h.end();}
});
for (const accepted of [true, false]) test('failed private reread bounds the ' + (accepted ? 'success' : 'refusal') + ' to its last operator evidence', async () => {
  const h = fixture();
  try {
    h.update({ ...h.data(), positions: [operatorSeat] });
    const binding = detailTarget(h);
    const first = h.api().refresh(binding);
    await turn(); replyOperatorDetail(h, 0); await first;
    h.sent.length = 0;
    h.advance(7000);
    const write = h.api().apply(costDraft, binding);
    await turn();
    const requestId = h.sent[0].args.p_request;
    const outcome = accepted ? costReply(requestId) : { v: 1, requestId, op: 'set_work_cost', ok: false, code: 'STALE' };
    h.sent[0].reply(Response.json(outcome));
    if (!accepted) assert.deepEqual(await write, outcome);
    const reading = accepted ? write : h.api().check(binding);
    await turn();
    assert.equal(h.sent[1].name, 'club_asset_detail_v1');
    h.sent[1].reply(Response.error());
    assert.equal(await reading, null);
    h.render();
    const status = () => {
      const { phase, problem, pending } = h.api();
      return { phase, problem, pending };
    };
    const qualified = accepted ? { phase: 'saved_refresh_failed', problem: 'The action was saved. Refresh the register to see its current state.',
      pending: { assetId: kit, op: 'set_work_cost' } } : { phase: 'refused',
      problem: 'The equipment record has changed. Refresh it before recording another action.', pending: null };
    const opaque = { phase: 'check_history', problem: 'Check the current register and its history before recording another action.', pending: null };
    const atFailure = status();
    h.advance(13000); await turn();
    assert.equal(h.sent[2].name, 'club_asset_detail_v1');
    flushSync(() => h.advance(9999));
    const beforeDeadline = status();
    flushSync(() => h.advance(1));
    const atDeadline = status();
    const recover = h.api().check(binding);
    await turn(); h.render();
    const waitingForProof = status();
    assert.deepEqual([atFailure, beforeDeadline, atDeadline, waitingForProof], [qualified, qualified, opaque, opaque]);
    assert.equal(h.sent[3].name, 'club_asset_detail_v1');
    replyOperatorDetail(h, 2); // The explicit check superseded this poll.
    replyOperatorDetail(h, 3);
    assert.deepEqual(await recover, outcome);
    h.render();
    assert.equal(h.api().phase, accepted ? 'ready' : 'refused');
    assert.equal(h.api().pending, null);
    assert.equal(h.sent.filter(request => request.name === 'club_asset_apply_v1').length, 1);
  } finally { h.end(); }
});
test('a later screen for the pending registered subject can recover its exact original action',async()=>{
  const h=fixture(); const draft={op:'register',assetId:kit,expected:null,input:{kind:'equipment',label:'Practice stand'}} as const;
  try {
    const list=registerTarget(h); const initial=h.api().refresh(list); await turn();replyRegister(h,0,A,'Member');await initial;h.sent.length=0;
    const send=h.api().apply(draft,list);await turn();h.sent[0].reply(Response.error());await send;
    releaseAssetBinding(list);const later=detailTarget(h);
    const check=h.api().check(later);await turn();assert.deepEqual(h.sent[1].args,h.sent[0].args);
    const receipt={v:1,requestId:h.sent[0].args.p_request,op:'register',ok:true,assetId:kit,revision:1};
    h.sent[1].reply(Response.json(receipt));await turn();assert.equal(h.sent[2].name,'club_asset_detail_v1');
    replyDetail(h,2);assert.deepEqual(await check,receipt);
  }finally{h.end();}
});
test('a completed private refusal is hidden at hard expiry while its replacement poll still lacks evidence',async()=>{
  const h=fixture();
  try {
    h.update({...h.data(),positions:[operatorSeat]});
    const b=detailTarget(h);const initial=h.api().refresh(b);await turn();replyOperatorDetail(h,0);await initial;h.sent.length=0;
    const write=h.api().apply(costDraft,b);await turn();
    const refusal={v:1,requestId:h.sent[0].args.p_request,op:'set_work_cost',ok:false,code:'STALE'};
    h.sent[0].reply(Response.json(refusal));assert.deepEqual(await write,refusal);
    h.advance(20000);await turn();h.advance(10000);h.render();
    assert.equal(h.api().phase,'check_history');assert.equal(h.api().pending,null);
    const check=h.api().check(b);await turn();h.render();
    assert.equal(h.api().phase,'check_history');assert.equal(h.api().pending,null);
    replyOperatorDetail(h,1);replyOperatorDetail(h,2);
    assert.deepEqual(await check,refusal);h.render();assert.equal(h.api().phase,'refused');
  }finally{h.end();}
});
test('a callback claiming publication without a validated read cannot establish current evidence', async () => {
  const h = fixture();
  try {
    const b = h.bind(kit, async () => 'published');
    await assert.rejects(h.api().refresh(b));
    assert.equal(h.sent.length,0);
  } finally { h.end(); }
});
test('live chat accepted block fences a mounted register before list reload or React publication', async () => {
  blockReads.length = 0;
  const h = fixture('live', true);
  try {
    await turn(); assert.equal(h.api().allowed, false);
    blockReads[0].resolve({ data: [], error: null }); await turn(); h.render(); assert.equal(h.api().allowed, true);
    const b = detailTarget(h); await prime(h,b);
    const auth = credentials, waiting = deferred<void>(); credentials = async () => { await waiting.promise; return auth(); };
    const returnItem = h.api().apply({op:'receive_store',assetId:kit,expected:1,input:{}},b);
    const ordinary = h.chat().refresh(); await turn();
    const mutation = h.chat().setBlock(B, true); await turn(); assert.equal(blockReads.length, 3);
    assert.throws(b.guard);
    waiting.resolve(); assert.equal(await returnItem,null); assert.equal(h.sent.length,0);
    blockReads[1].resolve({ data: [], error: null }); await ordinary; h.render(); assert.equal(h.api().allowed, false);
    blockReads[2].resolve({ data: [{ blocker_id: A, blocked_id: B }], error: null }); await mutation; h.render();
    assert.equal(h.api().allowed, true); assert.throws(b.guard);
    const after = detailTarget(h); const same = h.chat().refresh(); await turn();
    blockReads[3].resolve({ data: [{ blocker_id: A, blocked_id: B }], error: null }); await same; h.render(); assert.doesNotThrow(after.guard);
  } finally { h.end(); }
});
test('mounted traversal coalesces its twenty second tick and expires evidence at the first page deadline', async () => {
  const h = fixture(); let published = '';
  try {
    const b = detailTarget(h, g => { published = g; });
    const pending = h.api().refresh(b); await turn();
    h.advance(20000); await turn(); assert.equal(h.sent.length, 1);
    h.advance(1000); replyDetail(h, 0); await pending;
    assert.equal(published, h.sent[0].args.p_read); assert.ok(assetEvidenceCurrent(b, published));
    assert.equal(h.sent.length, 1); h.advance(9000); assert.equal(assetEvidenceCurrent(b, published), false);
  } finally { h.end(); }
});
test('mounted hung reads are replaced exactly once, reject the late reply and accept the new one', async () => {
  const h = fixture(); const shown: string[] = [];
  try {
    const b = detailTarget(h, g => shown.push(g));
    const first = h.api().refresh(b).catch(() => {}); await turn(); h.advance(30000); await turn();
    assert.equal(h.sent.length, 2); replyDetail(h,0); await first; assert.deepEqual(shown, []);
    replyDetail(h,1); await turn(); assert.deepEqual(shown,[h.sent[1].args.p_read]);
    assert.equal(assetEvidenceCurrent(b,shown[0]),true);
  } finally { h.end(); }
});
test('blur before auth dispatch releases the original slot; a stale callback cannot dispatch as B', async () => {
  const h = fixture(); let focused = true; const auth = credentials, waiting = deferred<void>();
  try {
    const b = h.bind(kit, async (read, g) => { await h.api().port.detail(kit,read,g); g(); return 'published'; }, () => { if (!focused) throw Error('blur'); });
    await prime(h,b); credentials = async () => { await waiting.promise; return auth(); };
    const send = h.api().apply(rename,b); focused = false; waiting.resolve(); assert.equal(await send,null); await turn();
    assert.equal(h.sent.length,0); assert.equal(h.api().phase,'idle');
    h.login(B); await assert.rejects(async () => h.api().apply(rename,b)); assert.equal(h.sent.length,0);
  } finally { h.end(); }
});
test('confirmed A response during B login reconciles only on A explicit check with a published reread', async () => {
  const h = fixture();
  try {
    const b = detailTarget(h); await prime(h,b); const send = h.api().apply(rename,b); await turn();
    assert.equal(h.sent[0].bearer,'Bearer ' + token(A)); h.login(B);
    h.sent[0].reply(Response.json(ack(h.sent[0].args))); assert.equal(await send,null); await turn();
    assert.equal(h.api().phase,'idle'); assert.equal(h.sent.length,1); h.login(A);
    const check = h.api().check(detailTarget(h)); await turn();
    assert.equal(h.sent[1].name,'club_asset_detail_v1'); replyDetail(h,1);
    assert.deepEqual(await check,ack(h.sent[0].args)); await turn(); assert.equal(h.api().phase,'ready');
  } finally { h.end(); }
});
test('expired display cannot send a new operation while a fresh generation is pending', async () => {
  const h = fixture();
  try {
    const b = detailTarget(h); await prime(h,b); h.advance(30000); await turn();
    assert.equal(h.sent.length,1);
    const tryWrite = h.api().apply(rename,b).then(() => false, () => true);
    await turn(); assert.deepEqual(h.sent.map(r => r.name), ['club_asset_detail_v1']);
    assert.equal(await tryWrite,true);
  } finally { h.end(); }
});
test('explicit current refresh supersedes a post-save reload, without replacing the acknowledgement or sending twice', async () => {
  const h = fixture();
  try {
    const b = detailTarget(h); await prime(h,b);
    const send = h.api().apply(rename,b); await turn(); h.sent[0].reply(Response.json(ack(h.sent[0].args))); await turn();
    const replacement = h.api().refresh(b); await turn(); replyDetail(h,2); await replacement;
    replyDetail(h,1); assert.equal(await send,null); await turn(); assert.equal(h.api().phase,'ready');
    assert.equal(h.sent.filter(s => s.name === 'club_asset_apply_v1').length,1);
  } finally { h.end(); }
});
test('an expired saved reload releases the caller while the replacement read is still in flight', async () => {
  const h = fixture();
  try {
    const b = detailTarget(h); await prime(h,b); let finished = false;
    const send = h.api().apply(rename,b).then(result => { finished = true; return result; });
    await turn(); h.sent[0].reply(Response.json(ack(h.sent[0].args))); await turn();
    h.advance(30000); await turn();
    assert.equal(finished,true); assert.equal(await send,null); assert.equal(h.api().phase,'saved_refresh_failed');
    assert.deepEqual(h.sent.map(r => r.name), ['club_asset_apply_v1','club_asset_detail_v1','club_asset_detail_v1']);
  } finally { h.end(); }
});
for (const finish of [24000,30000]) test('two visible pages from t=0 and t=12 settle at t=' + finish/1000 + ' against the earliest deadline', async () => {
  const h = fixture(); const second = deferred<string>(); let published = '';
  const card: AssetCard = { id: kit, source: 'managed', kind: 'equipment', label: 'Fictional kit', revision: 1, status: 'active',
    custodianLabel: 'Not recorded', holderLabel: 'Club storage', mine: false, canReadHeldReturn: false, attention: false, leadCue: null };
  const rows = [card, { ...card, id: id(4) }];
  const b = h.bind(null, async (read,g) => {
    const first = h.api().port.page('all',{read,cursor:null,limit:1},g);
    const following = second.promise.then(cursor => h.api().port.page('all',{read,cursor,limit:1},g));
    await Promise.all([first,following]); g(); published = read; return 'published';
  });
  try {
    const result = h.api().refresh(b).then(() => true, () => false); await turn();
    const q = { kind:'assets',mode:'live',actorId:A,read:h.sent[0].args.p_read,cursor:null,limit:1,day,filter:'all',canAdd:false,canReadRetired:false } as const;
    const first = pageOf(q,rows), next = pageOf({...q,cursor:first.nextCursor},rows);
    h.advance(12000); second.resolve(first.nextCursor!); await turn(); assert.equal(h.sent.length,2);
    h.advance(finish-12000); h.sent[0].reply(Response.json(first)); h.sent[1].reply(Response.json(next)); await turn();
    assert.equal(await result,finish===24000);
    if (finish===24000) { assert.ok(assetEvidenceCurrent(b,published)); h.advance(6000); assert.equal(assetEvidenceCurrent(b,published),false); }
    else assert.equal(published,'');
  } finally { h.end(); }
});
test('display expiry during an independent poll permits only the replacement generation to republish', async () => {
  const h = fixture(); let displayed = '';
  try {
    const b = detailTarget(h,g => { displayed=g; }); await prime(h,b); const initial = displayed;
    h.advance(20000); await turn(); assert.equal(h.sent.length,1); assert.ok(assetEvidenceCurrent(b,initial));
    h.advance(10000); assert.equal(assetEvidenceCurrent(b,initial),false); assert.equal(h.sent.length,1);
    h.advance(4000); replyDetail(h,0); await turn(); assert.ok(assetEvidenceCurrent(b,displayed)); assert.notEqual(displayed,initial);
    h.advance(16000); assert.equal(assetEvidenceCurrent(b,displayed),false);
  } finally { h.end(); }
});
test('wrong read echo, forbidden fetch, and remote member deletion revoke displayed evidence on the polling traversal', async () => {
  for (const response of ['wrong-echo','remote-denial','deletion'] as const) {
    const h = fixture(); let displayed = '';
    try {
      const b = detailTarget(h,g => { displayed=g; }); await prime(h,b); const previous = displayed;
      h.advance(20000); await turn(); const call = h.sent[0];
      call.reply(response==='wrong-echo' ? Response.json({v:1,read:id(9),assetId:kit,day,asset:null}) :
        Response.json({ message:'UNAVAILABLE',code:'42501' }, { status:response==='deletion'?401:403 }));
      await turn(); assert.equal(assetEvidenceCurrent(b,previous),false); assert.equal(displayed,previous);
    } finally { h.end(); }
  }
});
test('current page newly redacts a remote incoming block without a local mutation', async () => {
  const h = fixture(); let label: string | null = null;
  try {
    const b = h.bind(null, async (read,g) => {
      const page = await h.api().port.page('all',{read,cursor:null,limit:20},g); g(); label = page.items[0].custodianLabel; return 'published';
    });
    const read = h.api().refresh(b); await turn();
    const respond = (index: number, custodianLabel: string) => h.sent[index].reply(Response.json(pageOf({
      kind:'assets',mode:'live',actorId:A,read:h.sent[index].args.p_read,cursor:null,limit:20,day,filter:'all',canAdd:false,canReadRetired:false
    }, [{ id:kit,source:'managed',kind:'equipment',label:'Fictional kit',revision:2,status:'active',custodianLabel,
      holderLabel:'Club storage',mine:false,canReadHeldReturn:false,attention:false,leadCue:null }])));
    respond(0,'Practice keeper'); await read; assert.equal(label,'Practice keeper');
    h.advance(20000); await turn(); respond(1,'Member'); await turn(); assert.equal(label,'Member');
  } finally { h.end(); }
});
test('focus, trust, mode, mount, foreground, Melbourne day, outgoing block and acting changes invalidate prior guard and late reads', async () => {
  for (const change of ['focus','trust','mode','unmount','app','day','block','acting','end acting'] as const) {
    const h = fixture(); let focused = true, displayed = '';
    try {
      const positions: Position[] = [
        {id:id(8),memberId:B,chapterId:'club',role:'treasurer',startedOn:day,endedOn:null},
        {id:id(9),memberId:A,chapterId:'club',role:'treasurer',startedOn:day,endedOn:null,covers:id(8),actingUntil:day},
      ];
      if (change==='end acting') h.update({...h.data(),positions});
      const b = h.bind(kit,async (g,guard) => { await h.api().port.detail(kit,g,guard); guard(); displayed=g; return 'published'; },
        () => { if (!focused) throw Error('blur'); });
      const first = h.api().refresh(b).then(() => true,() => false); await turn(); h.advance(20000);
      if (change==='focus') focused=false;
      if (change==='trust') h.trust(false);
      if (change==='mode') flushSync(() => modeListeners.forEach(fn => fn()));
      if (change==='unmount') h.render(false);
      if (change==='app') { h.foreground('background'); h.foreground('active'); }
      if (change==='day') { h.foreground('background'); h.nextDay(); h.foreground('active'); }
      if (change==='block') h.block();
      if (change==='acting' || change==='end acting') h.update({...h.data(),positions:change==='acting'?positions:[]});
      assert.throws(b.guard); h.advance(1000); replyDetail(h,0); assert.equal(await first,false); assert.equal(displayed,'');
    } finally { h.end(); }
  }
});
test('credential selection followed by an account change cannot pass through the SDK fetch callback', async () => {
  const h = fixture(), matches = identity.matches;
  try {
    const b = detailTarget(h); await prime(h,b);
    let scheduled = false;
    identity.matches = (owner, sid) => { const ok = matches(owner,sid);
      if (!scheduled) { scheduled=true; queueMicrotask(() => h.login(B)); } return ok; };
    const send = h.api().apply(rename,b); await turn();
    assert.equal(h.sent.length,0); assert.equal(await send,null); assert.equal(h.api().phase,'idle');
  } finally { identity.matches=matches; h.end(); }
});
test('same actor wrong credentials, anonymous identity, malformed body, HTTP errors and KEY_REUSED never produce success', async () => {
  for (const kind of ['wrong-user','wrong-session','anonymous','wrong-key','http','key-reused','refused'] as const) {
    const h = fixture();
    try {
      const b = detailTarget(h); await prime(h,b);
      const readAuth = credentials;
      if (kind==='wrong-user' || kind==='wrong-session' || kind==='anonymous') credentials = async () => {
        const r = await readAuth(); return {...r,data:{session:{user:{ id:kind==='wrong-user'?B:A,is_anonymous:kind==='anonymous' },access_token:token(kind==='wrong-session'?B:A)}}};
      };
      const send = h.api().apply(rename,b); await turn();
      if (h.sent.length) {
        const call = h.sent[0];
        call.reply(kind==='http' ? Response.json(ack(call.args),{status:500}) :
          Response.json(kind==='wrong-key' ? {...ack(call.args),requestId:id(100)} : {v:1,op:'rename',ok:false,requestId:call.args.p_request,code:kind==='key-reused'?'KEY_REUSED':'STALE'}));
      }
      const result = await send; await turn();
      assert.equal(h.api().phase,kind==='refused'?'refused':kind==='key-reused'?'check_history':kind==='wrong-key'||kind==='http'?'uncertain':'idle');
      assert.ok(result===null || 'settled' in result || !result.ok);
      assert.equal(h.sent.length,['wrong-user','wrong-session','anonymous'].includes(kind)?0:1);
    } finally { h.end(); }
  }
});
test('successful return survives failed reload, independent reread and published reconciliation without resending', async () => {
  const h = fixture();
  try {
    const b = detailTarget(h); await prime(h,b);
    const send = h.api().apply({op:'receive_store',assetId:kit,expected:1,input:{}},b); await turn();
    const call = h.sent[0]; call.reply(Response.json(ack(call.args))); await turn();
    h.sent[1].reply(Response.json({message:'unavailable'},{status:502})); assert.equal(await send,null); await turn();
    assert.equal(h.api().phase,'saved_refresh_failed');
    assert.deepEqual(h.api().pending,{assetId:kit,op:'receive_store'});
    const fresh = detailTarget(h); const check = h.api().check(fresh); await turn(); replyDetail(h,2);
    assert.deepEqual(await check,ack(call.args)); await turn(); assert.equal(h.api().phase,'ready');
    assert.deepEqual(h.sent.map(row=>row.name),['club_asset_apply_v1','club_asset_detail_v1','club_asset_detail_v1']);
  } finally { h.end(); }
});
test('live and demo refuse embedded NUL before transport or a change to the register', async () => {
  for (const mode of ['live','demo'] as const) {
    const h = fixture(mode);
    try {
      const b = h.bind(null, async (read,g) => { await h.api().port.page('all',{read,cursor:null,limit:20},g); g(); return 'published'; });
      const first = h.api().refresh(b);
      if(mode==='live') { await turn(); const call = h.sent[0]; call.reply(Response.json(pageOf({kind:'assets',mode,actorId:A,read:call.args.p_read,cursor:null,limit:20,day,filter:'all',canAdd:false,canReadRetired:false},[]))); }
      await first;
      await assert.rejects(h.api().apply({op:'register',assetId:kit,expected:null,input:{kind:'equipment',label:'bad\0label'}},b),/INVALID/);
      const detail=detailTarget(h); const ready=h.api().refresh(detail); if(mode==='live'){await turn();replyDetail(h,1);} await ready;
      for(const draft of [
        {op:'add_task',expected:1,assetId:kit,input:{type:'routine',dueOn:day,dueKm:null,instruction:'bad\0instruction'}},
        {op:'finish_task',expected:1,assetId:kit,input:{taskId:id(5),performedOn:day,costCents:0,note:'bad\0note'}},
      ] as const) await assert.rejects(h.api().apply(draft,detail),/INVALID/);
      assert.equal(h.sent.filter(x=>x.name==='club_asset_apply_v1').length,0);
    } finally { h.end(); }
  }
});
test('private acknowledgement loses its display authority when the bound server detail is no longer visible', async () => {
  const h = fixture();
  try {
    h.update({...h.data(),positions:[{id:id(5),memberId:A,chapterId:'club',role:'treasurer',startedOn:day,endedOn:null}]});
    const b = detailTarget(h); await prime(h,b);
    const send = h.api().apply({op:'set_work_cost',expected:null,assetId:kit,input:{workId:id(6),expectedCostVersion:2,costCents:0}},b);
    await turn(); const call = h.sent[0];
    call.reply(Response.json({v:1,requestId:call.args.p_request,op:'set_work_cost',assetId:kit,workId:id(6),costVersion:3,ok:true}));
    await turn(); replyDetail(h,1); const result = await send; await turn();
    assert.ok(result===null || 'settled' in result); assert.equal(h.api().phase,'check_history'); assert.equal(h.api().pending,null);
  } finally { h.end(); }
});
for (const confirmed of [false,true]) test('mounted account deletion ' + (confirmed ? 'scrubs' : 'retains') + ' only original live evidence after replacement', async () => {
  const h = fixture(), root = createRoot(container());
  substitute('../liveData',{loadClub: async () => h.data()});
  const { LiveClubProvider } = req('../LiveClubProvider');
  const { LendingHubProvider } = req('../lending/LendingHub'), { LostPropertyHubProvider } = req('../lostPropertyHub');
  let club!: ClubContextValue;
  function Probe() { club=useClub(); return null; }
  try {
    flushSync(() => root.render(el(ClubAssetsHubProvider,{hub:h.hub},el(LendingHubProvider,null,el(LostPropertyHubProvider,null,el(LiveClubProvider,null,el(Probe)))))));
    for (let i=0;i<10 && club.me?.id!==A;i++) await turn();
    assert.equal(club.me?.id,A);
    const a = detailTarget(h); await prime(h,a); const pendingA = h.api().apply(rename,a); await turn();
    h.sent[0].reply(Response.error()); await pendingA; await turn(); assert.equal(h.api().phase,'uncertain');
    const deletion = club.deleteMyAccount().then(() => true, () => false); await turn();
    const call = h.sent[1]; assert.equal(call.name,'delete_my_account'); h.sent.length=0;
    h.login(B); authListeners.forEach(fn=>fn('SIGNED_IN',{user:{id:B},access_token:token(B)}));
    const b = detailTarget(h); await prime(h,b);
    const other = h.api().apply(rename,b); await turn(); h.sent[0].reply(Response.error()); await other;
    releaseAssetBinding(b); h.sent.length=0;
    const publications: {read:string; label:string}[]=[];
    const list=registerTarget(h,(read,label)=>publications.push({read,label}));
    const first=h.api().refresh(list);await turn();replyRegister(h,0,B,'Fictional original holder');await first;
    const displayed=publications[0].read;assert.ok(assetEvidenceCurrent(list,displayed));
    h.advance(20000);await turn();assert.equal(h.sent.length,2);
    call.reply(confirmed ? new Response('null',{status:200}) : Response.json({message:'refused'},{status:400}));
    assert.equal(await deletion,confirmed);
    assert.equal(assetEvidenceCurrent(list,displayed),!confirmed);
    replyRegister(h,1,B,'Fictional original holder');await turn();
    assert.equal(publications.length,confirmed?1:2);
    if(confirmed){
      const fresh=registerTarget(h,(read,label)=>publications.push({read,label}));
      const reread=h.api().refresh(fresh);await turn();replyRegister(h,2,B,'Member');await reread;
      const last=publications.at(-1)!;assert.equal(last.label,'Member');assert.ok(assetEvidenceCurrent(fresh,last.read));
    }
    assert.equal(h.api().actor,B); assert.equal(h.api().phase,'uncertain');
    assert.equal(h.hub.erased('live',A),confirmed); assert.equal(h.hub.erased('demo',A),false);
    h.login(A); assert.equal(h.api().allowed,!confirmed); assert.equal(h.api().phase,confirmed?'idle':'uncertain');
  } finally { flushSync(() => root.unmount()); h.end(); }
});
test('erasing an explicitly named target drops only matching frozen commands and ignores their late replies', async () => {
  for (const op of ['offer','rename'] as const) {
    const h = fixture();
    try {
      const b = detailTarget(h); await prime(h,b);
      const draft: AssetDraft = op==='offer'?{op,expected:1,assetId:kit,input:{recipientId:B,dueOn:null}}:rename;
      const send = h.api().apply(draft,b); await turn(); h.hub.erase('live',B);
      h.sent[0].reply(Response.error()); await send; await turn();
      assert.equal(h.api().phase,op==='offer'?'check_history':'uncertain');
      assert.equal(h.api().pending===null,op==='offer');
      if(op==='offer') { assert.throws(b.guard); assert.equal(await h.api().check(detailTarget(h)),null); assert.equal(h.sent.length,1); }
    } finally { h.end(); }
  }
});
test('mounted demo validates draft, commits and rereads actual register, then disposes its observer on remount', async () => {
  const h = fixture('demo');
  try {
    h.update({...h.data(),positions:[{id:id(8),memberId:A,role:'treasurer',chapterId:'club',startedOn:day,endedOn:null}]});
    const visible: string[][] = [];
    const list = h.bind(null,async (read,g) => { const r=await h.api().port.page('all',{read,cursor:null,limit:20},g); g(); visible.push(r.items.map(i=>i.label)); return 'published'; });
    await h.api().refresh(list); assert.deepEqual(visible,[['Rusty Bus']]);
    const draft = {op:'register',assetId:kit,expected:null,input:{kind:'equipment',label:'Practice recovery stand'}} as const;
    assert.ok(await h.api().apply(draft,list)); await turn();
    assert.deepEqual(visible.at(-1),['Rusty Bus','Practice recovery stand']);
    h.render(false); assert.throws(list.guard); h.render(true); h.login(B);
    assert.equal(h.api().phase,'idle'); assert.equal(h.sent.length,0);
    const other = h.bind(null,async (read,g) => { const r=await h.api().port.page('all',{read,cursor:null,limit:20},g); g(); assert.equal(r.canAdd,false); return 'published'; });
    await h.api().refresh(other); assert.equal(visible.length,2);
  } finally { h.end(); }
});
test('a changed continuation restarts from page one with a fresh read UUID before the next poll', async () => {
  const h = fixture(); let seen: string[] = [];
  const rows: AssetCard[] = [kit,id(8)].map(id => ({id,source:'managed',kind:'equipment',label:'Fictional stand',revision:1,status:'active',custodianLabel:'Member',holderLabel:'Club storage',mine:false,canReadHeldReturn:false,attention:false,leadCue:null}));
  try {
    const b = h.bind(null,async(read,g) => {
      const first = await h.api().port.page('all',{read,cursor:null,limit:1},g);
      const last = first.nextCursor ? await h.api().port.page('all',{read,cursor:first.nextCursor,limit:1},g) : null;
      g(); seen = [...first.items,...last?.items ?? []].map(r=>r.id); return 'published';
    });
    const pending = h.api().refresh(b).then(() => true,() => false); await turn(); const first = h.sent[0];
    const q = {kind:'assets',mode:'live',actorId:A,read:first.args.p_read,cursor:null,limit:1,day,filter:'all',canAdd:false,canReadRetired:false} as const;
    first.reply(Response.json(pageOf(q,rows))); await turn();
    h.sent[1].reply(Response.json({code:'40001',message:'VIEW_CHANGED',details:'VIEW_CHANGED'},{status:409})); await turn();
    assert.equal(h.sent.length,3); assert.equal(h.sent[2].args.p_cursor,null); assert.notEqual(h.sent[2].args.p_read,q.read);
    h.sent[2].reply(Response.json(pageOf({...q,read:h.sent[2].args.p_read},rows.slice(1)))); assert.equal(await pending,true);
    assert.deepEqual(seen,[id(8)]);
  } finally { h.end(); }
});
test('a new provider instance has a distinct read scope after same actor remount', () => {
  const h=fixture();
  try { const scope=h.api().scope; h.render(false); h.render(); assert.notEqual(h.api().scope,scope); } finally { h.end(); }
});
test('detail, records and picker reads use one bound subject revision and decode each endpoint with current operator authority', async () => {
  const h=fixture();
  try {
    h.update({...h.data(),positions:[{id:id(8),memberId:A,role:'treasurer',chapterId:'club',startedOn:day,endedOn:null}]});
    let label='';
    const b=h.bind(kit,async(read,g)=>{
      const q={read,cursor:null,limit:1};
      await h.api().port.detail(kit,read,g);
      const [rows,people]=await Promise.all([h.api().port.records(kit,'work',q,g),h.api().port.people(kit,'custodian','prac',q,g)]);
      g(); assert.equal(rows.items.length,0); label=people.items[0].label; return 'published';
    });
    const first=h.api().refresh(b); await turn(); const read=h.sent[0].args.p_read;
    h.sent[0].reply(Response.json({v:1,read,day,assetId:kit,asset:{id:kit,source:'managed',kind:'equipment',label:'Practice stand',revision:4,
      status:'active',custodianLabel:'Member',holderLabel:'Club storage',mine:false,canReadHeldReturn:true,attention:false,leadCue:null,place:'store',
      held:false,returnOn:null,meter:null,pending:null,actions:['appoint'],streams:['open','closed','work','custody'],openFlags:0,dueServices:0,needsReading:0,
      viewer:{operator:true,staff:true,holder:false,pendingRole:'none'}}})); await turn();
    assert.deepEqual(h.sent.slice(1).map(r=>r.name),['club_asset_records_v1','club_asset_people_v1']);
    const common={mode:'live',day,actorId:A,assetId:kit,assetRevision:4,read,cursor:null,limit:1} as const;
    h.sent[1].reply(Response.json(pageOf({...common,kind:'records',stream:'work'},[])));
    h.sent[2].reply(Response.json(pageOf({...common,kind:'people',purpose:'custodian',query:'prac'},[{id:B,label:'Practice rider'}])));
    await first; assert.equal(label,'Practice rider');
    const wrong=h.bind(BUS_ID,async(g,guard)=>{ await h.api().port.detail(kit,g,guard); return 'published'; });
    await assert.rejects(h.api().refresh(wrong)); assert.equal(h.sent.length,3);
  } finally { h.end(); }
});
test('demo queued commit checks focus after its digest and permits a fresh action after positively known cancellation', async () => {
  const h=fixture('demo'); let focused=true, cards:string[]=[];
  try {
    h.update({...h.data(),positions:[{id:id(8),memberId:A,role:'treasurer',chapterId:'club',startedOn:day,endedOn:null}]});
    const bind=()=>h.bind(null,async(read,g)=>{const page=await h.api().port.page('all',{read,cursor:null,limit:20},g);g();cards=page.items.map(r=>r.label);return 'published';},
      ()=>{if(!focused)throw Error('blur');});
    const first=bind(); await h.api().refresh(first);
    const draft={op:'register',assetId:kit,expected:null,input:{kind:'equipment',label:'Practice stand'}} as const;
    const send=h.api().apply(draft,first); queueMicrotask(()=>{focused=false;}); assert.equal(await send,null); await turn(); assert.equal(h.api().phase,'idle');
    focused=true; const valid=bind(); await h.api().refresh(valid); assert.deepEqual(cards,['Rusty Bus']);
    assert.ok(await h.api().apply(draft,valid)); assert.deepEqual(cards,['Rusty Bus','Practice stand']);
  } finally { h.end(); }
});
test('a blur after actual dispatch saves only to the same actor and forbids refresh/navigation on the old screen', async () => {
  const h=fixture(); let focused=true,published=0;
  try {
    const b=h.bind(kit,async(read,g)=>{await h.api().port.detail(kit,read,g);g();published++;return 'published';},()=>{if(!focused)throw Error('blur');});
    await prime(h,b); const send=h.api().apply(rename,b); await turn(); focused=false;
    h.sent[0].reply(Response.json(ack(h.sent[0].args))); assert.equal(await send,null); assert.equal(published,1); assert.equal(h.sent.length,1);
    h.render(false); h.render(); const retry=h.api().check(detailTarget(h)); await turn(); replyDetail(h,1);
    assert.deepEqual(await retry,ack(h.sent[0].args)); assert.equal(h.sent.length,2);
  } finally {h.end();}
});
test('unechoed server-only fence settles an exact uncertain nomination after actor replacement and never retries automatically', async () => {
  const h=fixture();
  try {
    const b=detailTarget(h); await prime(h,b);
    const send=h.api().apply({op:'offer',assetId:kit,expected:1,input:{recipientId:B,dueOn:day}},b); await turn();
    const original=h.sent[0].args; h.sent[0].reply(Response.error()); await send; h.login(B); await turn();
    assert.equal(h.sent.length,1); h.login(A); const checked=h.api().check(detailTarget(h)); await turn();
    assert.deepEqual(h.sent[1].args,original); h.sent[1].reply(Response.json({v:1,settled:true})); await checked; await turn();
    assert.equal(h.api().phase,'check_history'); assert.equal(h.api().pending,null); h.advance(60000); await turn(); assert.equal(h.sent.length,2);
  } finally {h.end();}
});
test('batched block changes restoring identical rows still give the surviving screen a new scope', () => {
  const h=fixture();
  try {
    const before=h.api().scope, b=detailTarget(h); h.replaceBlockEvidence();
    assert.throws(b.guard); assert.notEqual(h.api().scope,before); assert.doesNotThrow(detailTarget(h).guard);
  } finally {h.end();}
});
test('releasing an already acknowledged and published screen frees the slot for another physical action', async () => {
  const h=fixture();
  try {
    const first=detailTarget(h); await prime(h,first);
    const send=h.api().apply(rename,first); await turn(); h.sent[0].reply(Response.json(ack(h.sent[0].args))); await turn(); replyDetail(h,1);
    assert.ok(await send); releaseAssetBinding(first); await turn(); assert.equal(h.api().phase,'idle');
    h.sent.length=0; const next=detailTarget(h); await prime(h,next); const action=h.api().apply({...rename,expected:2},next);
    await turn(); assert.equal(h.sent.length,1); h.sent[0].reply(Response.error()); await action;
  } finally {h.end();}
});
test('a delayed live write settles in its original source while the same actor uses the independent demo register', async () => {
  const h=fixture();
  try {
    const b=detailTarget(h); await prime(h,b); const send=h.api().apply(rename,b); await turn(); const call=h.sent[0];
    h.switchMode('demo'); call.reply(Response.json(ack(call.args))); assert.equal(await send,null); await turn(); assert.equal(h.api().phase,'idle');
    const demo=detailTarget(h); await h.api().refresh(demo); assert.equal(h.sent.length,1);
    h.switchMode('live'); const read=h.api().check(detailTarget(h)); await turn(); replyDetail(h,1);
    assert.deepEqual(await read,ack(call.args)); assert.equal(h.sent.length,2);
  } finally {h.end();}
});
test('a private lost reply checked after the acting operator leaves office settles without exposing cost or resending again', async () => {
  const h=fixture();
  try {
    const covered={id:id(10),role:'treasurer' as const,memberId:B,chapterId:'club',startedOn:day,endedOn:null};
    const acting={...covered,id:id(11),memberId:A,covers:covered.id,actingUntil:day};
    h.update({...h.data(),positions:[covered,acting]});
    const b=detailTarget(h); await prime(h,b);
    const send=h.api().apply({op:'set_work_cost',expected:null,assetId:kit,input:{workId:id(6),expectedCostVersion:2,costCents:0}},b);
    await turn(); h.sent[0].reply(Response.error()); await send;
    h.update({...h.data(),positions:[covered,{...acting,memberId:B}]}); assert.throws(b.guard);
    h.update({...h.data(),positions:[covered]});
    const check=h.api().check(detailTarget(h)); await turn(); assert.deepEqual(h.sent[1].args,h.sent[0].args);
    h.sent[1].reply(Response.json({v:1,settled:true})); assert.deepEqual(await check,{v:1,settled:true}); await turn();
    assert.equal(h.api().phase,'check_history'); assert.equal(h.api().pending,null); assert.equal(h.sent.length,2);
  } finally {h.end();}
});
test('lost reply reuses immutable input and key only on deliberate same-subject check', async () => {
  const h = fixture(); const draft = { ...rename, input: { label: 'Fictional original' } };
  try {
    const b = detailTarget(h); await prime(h,b); const send = h.api().apply(draft,b); draft.input.label = 'Changed later'; await turn();
    h.sent[0].reply(Response.json({ malformed: true })); await send; await turn(); assert.equal(h.api().phase,'uncertain');
    assert.match(h.api().problem ?? '',/finish the original action/i);
    h.update({ ...h.data(), members: h.data().members.map(m => ({ ...m, bio: 'Profile refresh' })) });
    await assert.rejects(async () => h.api().check(h.bind(BUS_ID, async () => 'published')));
    const retry = h.api().check(b); await turn(); assert.deepEqual(h.sent[1].args,h.sent[0].args);
    assert.equal(h.sent[1].args.p_input.label,'Fictional original'); h.sent[1].reply(Response.json({ v:1,settled:true }));
    await retry; await turn(); assert.equal(h.api().phase,'check_history'); assert.equal(h.api().pending,null);
    assert.match(h.api().problem ?? '',/current register/i);
  } finally { h.end(); }
});

test('final equipment Refresh club reacquires failed live block evidence and fences an account change during retry', async () => {
  blockReads.length = 0;
  const controls = new Map<string, () => void>(), labels = new Set<string>();
  const navigation = { isFocused: () => true };
  substitute('@react-navigation/native', { useFocusEffect: (fn: () => void) => React.useEffect(fn, [fn]),
    useIsFocused: () => true, useNavigation: () => navigation });
  const Wrap = ({ children }: React.PropsWithChildren) => React.Children.toArray(children).filter(React.isValidElement);
  function Button({ label, onPress }: {label: string; onPress: () => void}) {
    React.useLayoutEffect(() => { controls.set(label, onPress); return () => { controls.delete(label); }; }, [label, onPress]);
    return null;
  }
  function ListRow({ title }: {title: string}) {
    React.useLayoutEffect(() => { labels.add(title); return () => { labels.delete(title); }; }, [title]);
    return null;
  }
  substitute('../../ui/primitives', { Screen: Wrap, Stack: Wrap, Card: Wrap, Small: Wrap, H1: Wrap, Body: Wrap, Choices: () => null, Button, ListRow });
  Object.assign(req('react-native'), { View: Wrap, Text: Wrap });
  const Register = req('../../screens/clubAssets').ClubAssetsScreen;
  const h = fixture('live', true, el(Register, { route: { key: 'register' }, navigation }));
  try {
    await turn();
    blockReads[0].resolve({ data: null, error: Error('transient fixture outage') });
    await turn(); h.render();
    assert.equal(h.api().allowed, false); assert.equal(h.sent.length, 0);
    const retry = controls.get('Refresh club');
    assert.ok(retry); retry(); await turn();
    assert.equal(blockReads.length, 2, 'equipment must retry the failed live outgoing block query');
    assert.equal(h.sent.length, 0);
    blockReads[1].resolve({ data: [], error: null });
    await turn(); h.render(); await turn();
    assert.equal(h.api().allowed, true);
    assert.equal(h.sent.length, 1);
    replyRegister(h, 0, A, 'Current custodian'); await turn(); h.render();
    assert.ok(labels.has('Practice stand'));
    const loss = h.chat().refresh().catch(noop); await turn();
    blockReads[2].resolve({ data: null, error: Error('second fixture outage') }); await loss; await turn(); h.render();
    assert.equal(labels.size, 0);
    const oldRetry = controls.get('Refresh club'); assert.ok(oldRetry);
    oldRetry(); await turn();
    assert.equal(blockReads.length, 4);
    h.login(B); await turn();
    const afterLogin = blockReads.length;
    oldRetry(); await turn(); assert.equal(blockReads.length, afterLogin, 'stale control retried for replacement account');
    blockReads[3].resolve({ data: [{ blocker_id: A, blocked_id: B }], error: null });
    await turn(); h.render();
    assert.equal(h.api().allowed, false); assert.equal(labels.size, 0); assert.equal(h.sent.length, 1);
    blockReads.at(-1)!.resolve({ data: [], error: null }); await turn(); h.render(); await turn();
    assert.equal(h.api().allowed, true); assert.equal(h.sent.length, 2);
    assert.equal(h.sent[1].bearer, 'Bearer ' + token(B));
  } finally { h.end(); }
});
