import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planningClub, ROUTE, who } from '../domain/planning.testkit';
import type { BookmarkRecord } from '../domain/memberBookmarks';
import { createDemoBookmarksApi } from './memberBookmarksDemo';

test('demo uses current shared sources, keeps owner references and does not snapshot content', async () => {
  const records = { current: [] as BookmarkRecord[] };
  const data = planningClub({ routes: [ROUTE] });
  let me = who(data, 'rider');
  const sources = { club: data, conversations: [], messages: [], blocks: [], reportedMessageIds: [] };
  const api = createDemoBookmarksApi(records, async () => ({ me, sources }));
  const ref = { kind: 'route' as const, targetId: ROUTE.id };
  assert.equal(await api.resolve(ref), null);
  await api.set(ref, true);
  data.routes![0] = { ...ROUTE, name: 'Changed after saving' };
  assert.equal((await api.list())[0].target?.title, 'Changed after saving');
  assert.equal(JSON.stringify(records).includes('Changed'), false);
  me = who(data, 'sec');
  assert.deepEqual(await api.list(), []);
  assert.equal(await api.resolve(ref), null);
  await api.set(ref, false);
  me = who(data, 'rider');
  assert.equal((await api.list()).length, 1);
  data.routes = [];
  assert.equal((await api.list())[0].target, null);
  await api.set(ref, false);
  assert.deepEqual(await api.list(), []);
});

test('a delayed ordinary list decorates its own old record while simultaneous identical-time replacement gets a fresh ID',async()=>{
  const {createSavedCollectionsDemo}=await import('./savedCollectionsDemo');
  const {randomUUID}=await import('node:crypto');
  const data=planningClub({routes:[ROUTE]}),me=who(data,'rider');
  const sources={club:data,conversations:[],messages:[],blocks:[],reportedMessageIds:[]};
  const records={current:[] as BookmarkRecord[]};
  const store=createSavedCollectionsDemo({newId:randomUUID,digest:async()=> 'a'.repeat(64)});
  const ref={kind:'route' as const,targetId:ROUTE.id},now=()=> '2026-12-04T02:00:00Z';
  let pause:(()=>Promise<void>)|null=null;
  const api=createDemoBookmarksApi(records,async()=>{await pause?.();return {me,sources};},now,{ownerId:me.id,guard:()=>{},...store});
  await api.set(ref,true);const oldRecord=records.current[0],oldId=store.instanceFor(oldRecord);
  let release!:()=>void;pause=()=>new Promise(r=>{release=r;});
  const pending=api.list();pause=null;
  await api.set(ref,false);await api.set(ref,true);release();
  assert.equal((await pending)[0].instanceId,oldId);
  const replacement=(await api.list())[0];assert.notEqual(replacement.instanceId,oldId);assert.equal(replacement.savedAt,oldRecord.savedAt);
});
