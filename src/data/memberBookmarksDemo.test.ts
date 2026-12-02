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
