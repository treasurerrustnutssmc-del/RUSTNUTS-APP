import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, stateFixture } from './maintenanceAttachmentsState.testkit';

test('prepare retains one immutable request but never uploads; selection bytes are cleared after capture', async () => {
  const f = await stateFixture(); await f.session.load(); assert.equal(f.session.snapshot().canAdd, true);
  assert.equal(await f.session.prepare('pdf'), true); const intent = f.session.snapshot().pending!.intent;
  assert.deepEqual(f.calls.upload, []); assert.equal(f.selected[0].every(b => b === 0), true);
  assert.equal(await f.session.prepare('photo'), false); assert.equal(f.calls.picks, 1);
  assert.equal(await f.session.add(), true); assert.deepEqual(f.calls.upload, [intent.requestId]); assert.equal(f.session.snapshot().list?.items.length, 1);
});

test('uncertain upload and absent check retain the original bytes/revisions/key across navigation and retry', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); const intent = f.session.snapshot().pending!.intent;
  f.lose(); assert.equal(await f.session.add(), false); f.session.setFocused(false); f.session.setFocused(true);
  f.absent(); assert.equal(await f.session.check(), false); assert.deepEqual(f.session.snapshot().pending!.intent, intent);
  assert.equal(f.session.cancelPrepared(), false); f.absent(false); f.lose(false);
  assert.equal(await f.session.retry(), true); assert.deepEqual(f.calls.upload, [intent.requestId, intent.requestId]);
});

test('parent revision change while a picker waits refuses its returned selection and creates no request', async () => {
  const f = await stateFixture(), wait = deferred(), entered = deferred();
  f.waitPick(async () => { entered.resolve(); await wait.promise; }); const picking = f.session.prepare('pdf'); await entered.promise;
  await f.base.editWork(f.entry.id, f.entry.revision, { ...f.input, summary: 'Parent changed' }); wait.resolve();
  assert.equal(await picking, false); assert.equal(f.session.snapshot().pending, null); assert.deepEqual(f.calls.upload, []);
  assert.equal(f.selected[0].every(b => b === 0), true);
});

test('retiring A to B to A cannot revive a delayed picker or upload callback', async () => {
  for (const boundary of ['picker', 'upload']) {
    const f = await stateFixture(), wait = deferred(), entered = deferred();
    if (boundary === 'picker') f.waitPick(async () => { entered.resolve(); await wait.promise; });
    else { await f.session.prepare('pdf'); f.waitUpload(async () => { entered.resolve(); await wait.promise; }); }
    const action = boundary === 'picker' ? f.session.prepare('pdf') : f.session.add(); await entered.promise;
    f.replace('other-owner'); f.replace('m-ben'); wait.resolve(); assert.equal(await action, false);
    assert.equal(f.session.snapshot().preview, null); assert.equal(f.demo.inspect().items.length, 0);
  }
});

test('a current PDF preview is prepared separately; handoff dispatch is explicit and synchronous before any await', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); await f.session.add(); const item = f.session.snapshot().list!.items[0];
  assert.equal(await f.session.handoff(item.id), false); assert.equal(f.calls.handoffs, 0);
  assert.equal(await f.session.preview(item.id), true); assert.equal(f.calls.handoffs, 0); assert.ok(f.session.snapshot().preview?.uri);
  const wait = deferred(); f.waitHandoff(() => wait.promise); const handing = f.session.handoff(item.id);
  assert.equal(f.calls.handoffs, 1); assert.equal(f.session.snapshot().obscured, true); assert.equal(f.session.snapshot().preview, null);
  wait.resolve(); assert.equal(await handing, true); assert.equal(f.calls.disposals, 1); assert.equal(f.session.snapshot().preview, null);
});

test('blur/background retire delayed reads and dispose previews; background during explicit handoff does not claim a save', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); await f.session.add(); const item = f.session.snapshot().list!.items[0];
  await f.session.preview(item.id); f.session.setActive(false); assert.equal(f.session.snapshot().preview, null); assert.equal(f.calls.disposals, 1);
  f.session.setActive(true); const wait = deferred(), entered = deferred(); f.waitRead(async () => { entered.resolve(); await wait.promise; });
  const reading = f.session.preview(item.id); await entered.promise; f.session.setFocused(false); wait.resolve(); assert.equal(await reading, false); assert.equal(f.session.snapshot().preview, null);
});

test('confirmed parent erasure disposes captured attempt and cannot recreate it on a fresh load', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); f.erase();
  assert.equal(f.session.snapshot().pending, null); assert.equal(await f.session.add(), false); assert.equal(await f.session.load(), false);
  assert.equal(f.session.snapshot().list, null); assert.equal(f.demo.inspect().bodyBytes, 0);
});

test('remove does not adopt parent revisions changed since the owner viewed the receipt', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); await f.session.add();
  const item = f.session.snapshot().list!.items[0], before = f.session.snapshot().entry!;
  await f.base.editWork(before.id, before.revision, { ...f.input, summary: 'Changed after viewing' });
  assert.equal(await f.session.remove(item.id), false); assert.equal(f.demo.inspect().items.length, 1);
});

test('cancelling an unsubmitted selection does not restore add authority after approval is lost', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); f.approval('pending'); await f.session.load();
  assert.equal(f.session.snapshot().canAdd, false); assert.equal(f.session.cancelPrepared(), true);
  assert.equal(f.session.snapshot().canAdd, false);
});

test('account retirement during an explicit handoff disposes the file and refuses its late result', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); await f.session.add(); const item = f.session.snapshot().list!.items[0];
  await f.session.preview(item.id); const wait = deferred(); f.waitHandoff(() => wait.promise);
  const handing = f.session.handoff(item.id); f.replace('other'); f.replace('m-ben');
  assert.equal(f.calls.disposals, 1); wait.resolve(); assert.equal(await handing, false); assert.equal(f.session.snapshot().preview, null);
});

test('a retained cancel callback cannot clear another current account owner\'s prepared bytes', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); const intent = f.session.snapshot().pending!.intent;
  f.replace('other'); assert.equal(f.session.cancelPrepared(), false); f.replace('m-ben'); await f.session.load();
  assert.deepEqual(f.session.snapshot().pending!.intent, intent); assert.equal(f.session.cancelPrepared(), true);
});

test('confirmed erasure clears selected transient bytes while preparation is still awaiting its digest', async () => {
  const f = await stateFixture(), wait = deferred(), entered = deferred(); f.waitDigest(async () => { entered.resolve(); await wait.promise; });
  const preparing = f.session.prepare('pdf'); await entered.promise; assert.ok(f.selected[0].some(byte => byte !== 0)); f.erase();
  assert.equal(f.selected[0].every(byte => byte === 0), true); wait.resolve(); assert.equal(await preparing, false); assert.equal(f.session.snapshot().pending, null);
});

test('a failed local dispose hides the preview, reports cleanup honestly and retains the handle for retry', async () => {
  const f = await stateFixture(); await f.session.prepare('pdf'); await f.session.add(); const item = f.session.snapshot().list!.items[0]; await f.session.preview(item.id);
  f.refuseDispose(); await f.session.closePreview(); assert.equal(f.session.snapshot().preview, null);
  assert.match(f.session.snapshot().error ?? '', /cleanup/i); assert.equal(f.calls.disposals, 0);
  f.refuseDispose(false); await f.session.closePreview(); assert.equal(f.calls.disposals, 1); assert.equal(f.session.snapshot().error, null);
});

test('a loaded entry invokes the picker synchronously within its explicit gesture before parent network awaits', async () => {
  const f = await stateFixture(); await f.session.load(); const wait = deferred(); f.waitPick(() => wait.promise);
  const picking = f.session.prepare('pdf'); assert.equal(f.calls.picks, 1); wait.resolve(); assert.equal(await picking, true);
});
