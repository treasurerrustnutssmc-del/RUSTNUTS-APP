import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred, mountedFixture, tick } from './maintenanceAttachmentsProvider.testkit';
import { nativeFilesHarness, webFilesHarness } from './maintenanceAttachmentFiles.testkit';

test('mounted Family provider uses canonical journal and keeps an exact prepared request across navigation and keyed journal refresh', async () => {
  const h = await mountedFixture(); try {
    const session = h.session(); assert.equal(await session.prepare('pdf'), true); const key = session.snapshot().pending!.intent.requestId;
    assert.equal(h.calls.startup, 1); assert.equal(h.calls.network.length, 0);
    h.navigate(false); h.navigate(true); await tick(); assert.equal(h.session(), session); await session.load();
    assert.equal(session.snapshot().pending!.intent.requestId, key); h.remount(); await tick(); await h.session().load();
    assert.equal(h.session().snapshot().pending!.intent.requestId, key); assert.equal(await h.session().add(), true);
    assert.equal(h.session().snapshot().list!.items.length, 1); assert.equal(h.journal.inspect().entries[0].revision, 2);
  } finally { h.end(); }
});

test('mounted source invalidation stops a delayed picker across A to B to A without clearing another account into it', async () => {
  const h = await mountedFixture(); try {
    const wait = deferred(), entered = deferred(), original = h.session(); h.waitPick(async () => { entered.resolve(); await wait.promise; });
    const work = original.prepare('pdf'); await entered.promise; h.switchOwner('m-other'); assert.equal(original.snapshot().pending, null);
    assert.notEqual(h.session(), original); assert.equal(h.session().snapshot().list, null); h.switchOwner(h.owner); wait.resolve();
    assert.equal(await work, false); assert.equal(original.snapshot().pending, null); assert.equal(h.calls.network.length, 0);
  } finally { h.end(); }
});

test('canonical parent removal immediately clears a mounted private preview and saved metadata', async () => {
  const h = await mountedFixture(); try {
    const s = h.session(); await s.prepare('pdf'); await s.add(); const item = s.snapshot().list!.items[0]; await s.preview(item.id);
    assert.ok(s.snapshot().preview); await h.api.removeEntry(h.entry.id, s.snapshot().entry!.revision);
    assert.equal(s.snapshot().preview, null); assert.equal(s.snapshot().list, null); assert.equal(h.calls.dispose, 1); assert.equal(await s.load(), false);
  } finally { h.end(); }
});

test('confirmed erase retires delayed materialization even while the old roster member remains mounted', async () => {
  const h = await mountedFixture(); try {
    const s = h.session(); await s.prepare('pdf'); await s.add(); const item = s.snapshot().list!.items[0];
    const entered = deferred(), wait = deferred(); h.waitRead(async () => { entered.resolve(); await wait.promise; });
    const read = s.preview(item.id); await entered.promise; h.erase(); wait.resolve(); assert.equal(await read, false);
    assert.equal(s.snapshot().preview, null); assert.equal(s.snapshot().list, null); assert.equal(await s.prepare('pdf'), false);
  } finally { h.end(); }
});

test('mounted AppState hides a preview, but explicit handoff is synchronous and returns no saved-copy claim', async () => {
  const h = await mountedFixture(); try {
    const s = h.session(); await s.prepare('pdf'); await s.add(); const item = s.snapshot().list!.items[0]; await s.preview(item.id);
    h.background('background'); assert.equal(s.snapshot().preview, null); assert.equal(h.calls.dispose, 1); h.background('active'); await s.preview(item.id);
    const wait = deferred(); h.waitHandoff(() => wait.promise); const handing = s.handoff(item.id); assert.equal(h.calls.handoff, 1);
    h.background('background'); assert.equal(s.snapshot().obscured, true); assert.equal(s.snapshot().preview, null);
    h.background('active'); wait.resolve(); assert.equal(await handing, true); assert.equal(s.snapshot().error, null); assert.equal(h.calls.dispose, 2);
  } finally { h.end(); }
});

test('actual live SDK and mounted provider stop before dispatch on session-only A to signed-out to A during token lookup', async () => {
  const h = await mountedFixture(true); try {
    const s = h.session(); assert.equal(await s.load(), true); assert.equal(s.snapshot().canAdd, true);
    assert.equal(h.authListenerCount(), 1, 'Only the existing canonical journal owns its auth subscription');
    const before = h.calls.network.length, entered = deferred(), wait = deferred(); h.waitToken(async () => { entered.resolve(); await wait.promise; });
    const loading = s.load(); await entered.promise; h.sessionCycle(); wait.resolve(); assert.equal(await loading, false);
    assert.equal(h.calls.network.length, before); assert.equal(s.snapshot().list, null);
  } finally { h.end(); }
});

test('a live upload committed before session replacement stays an exact pending request until a fresh explicit check', async () => {
  const h = await mountedFixture(true); try {
    const s = h.session(); assert.equal(await s.prepare('pdf'), true); const intent = s.snapshot().pending!.intent;
    const entered = deferred(), wait = deferred(); h.waitUpload(async () => { entered.resolve(); await wait.promise; });
    const adding = s.add(); await entered.promise; h.sessionCycle(); assert.equal(s.snapshot().pending, null); wait.resolve(); assert.equal(await adding, false);
    h.waitUpload(); await s.load(); assert.deepEqual(s.snapshot().pending!.intent, intent); assert.equal(s.snapshot().list!.items.length, 1);
    assert.equal(await s.check(), true); assert.equal(s.snapshot().pending, null);
    assert.equal(h.calls.network.filter(name => name === 'maintenance-attachment').length, 1);
  } finally { h.end(); }
});

test('mounted archive and loss of approval retain private read/remove access for a Family owner', async () => {
  const h = await mountedFixture(); try {
    const s = h.session(); await s.prepare('pdf'); await s.add(); h.archive(); h.approval('pending'); await tick(); await h.session().load();
    const current = h.session(); assert.equal(current.snapshot().canAdd, false); assert.equal(current.snapshot().canRemove, true);
    const item = current.snapshot().list!.items[0]; assert.equal(await current.preview(item.id), true); await current.closePreview();
    assert.equal(await current.remove(item.id), true); assert.equal(current.snapshot().list!.items.length, 0);
  } finally { h.end(); }
});

test('mounted parent invalidation hook retires pending bytes before any later upload call', async () => {
  const h = await mountedFixture(); try {
    const s = h.session(); await s.prepare('pdf'); h.value().invalidateParent(h.book.id, h.entry.id);
    assert.equal(s.snapshot().pending, null); assert.equal(await s.add(), false); assert.equal(await s.prepare('pdf'), false);
  } finally { h.end(); }
});

test('loaded mounted provider forwards an explicit picker gesture synchronously after startup cleanup', async () => {
  const h = await mountedFixture(); try {
    const s = h.session(); await s.load(); const wait = deferred(); h.waitPick(() => wait.promise);
    const picking = s.prepare('pdf'); assert.equal(h.calls.pick, 1); wait.resolve(); assert.equal(await picking, true);
  } finally { h.end(); }
});

test('mounted web provider subscribes only to supported AppState events', async () => {
  const h = await mountedFixture(false, true); try { assert.equal(await h.session().load(), true); } finally { h.end(); }
});

test('mounted demo passes the original browser artifact through preview and explicit download', async () => {
  const platform = webFilesHarness(), h = await mountedFixture(false, true, platform.api);
  try {
    const s = h.session(); assert.equal(await s.load(), true);
    const picking = s.prepare('pdf'); platform.selected(); assert.equal(await picking, true);
    assert.equal(await s.add(), true); const item = s.snapshot().list!.items[0];
    assert.equal(await s.preview(item.id), true); assert.equal(await s.handoff(item.id), true);
    assert.equal(platform.state.calls.filter(call => call === 'download').length, 1);
    assert.equal(platform.state.urls.size, 0); assert.equal(s.snapshot().preview, null);
  } finally { h.end(); }
});

test('mounted demo passes the original native artifact to the share adapter and removes its temporary copy', async () => {
  const platform = nativeFilesHarness(), h = await mountedFixture(false, false, platform.api);
  try {
    const s = h.session(); assert.equal(await s.prepare('pdf'), true); assert.equal(await s.add(), true);
    const item = s.snapshot().list!.items[0]; assert.equal(await s.preview(item.id), true);
    const uri = s.snapshot().preview!.uri; assert.equal(await s.handoff(item.id), true);
    assert.equal(platform.state.calls.filter(call => call === `share:${uri}`).length, 1);
    assert.equal(platform.files.has(uri), false); assert.equal(s.snapshot().preview, null);
  } finally { h.end(); }
});

test('a live refresh closes and disposes a receipt whose parent was removed elsewhere', async () => {
  const h = await mountedFixture(true); try {
    const s = h.session(); await s.prepare('pdf'); await s.add(); const item = s.snapshot().list!.items[0];
    assert.equal(await s.preview(item.id), true); assert.ok(s.snapshot().preview);
    await h.api.removeEntry(h.entry.id, s.snapshot().entry!.revision);
    assert.equal(await s.load(), false); assert.equal(s.snapshot().list, null);
    assert.equal(s.snapshot().preview, null); assert.equal(h.calls.dispose, 1);
    assert.equal(await s.handoff(item.id), false);
  } finally { h.end(); }
});

for (const operation of ['add', 'check', 'remove'] as const) {
  test(`live ${operation} refuses a retired callback during its final parent refresh`, { timeout: 10_000 }, async () => {
    const h = await mountedFixture(true), wait = deferred(); try {
      const s = h.session(); await s.prepare('pdf');
      if (operation === 'check') {
        h.waitUpload(async () => { throw Error('Synthetic lost upload reply'); });
        assert.equal(await s.add(), false); h.waitUpload();
      } else if (operation === 'remove') assert.equal(await s.add(), true);
      const item = s.snapshot().list?.items[0], before = h.calls.network.length, entered = deferred();
      const mutation = operation === 'add' ? 'maintenance-attachment' : operation === 'check'
        ? 'bike_maintenance_attachment_request' : 'remove_bike_maintenance_attachment';
      let paused = false;
      h.waitToken(async () => {
        if (!paused && s.snapshot().pending === null && h.calls.network.slice(before).includes(mutation)) {
          paused = true; entered.resolve(); await wait.promise;
        }
      });
      const working = operation === 'add' ? s.add() : operation === 'check' ? s.check() : s.remove(item!.id);
      await entered.promise; h.sessionCycle(); wait.resolve();
      assert.equal(await working, false); assert.equal(s.snapshot().list, null); assert.equal(s.snapshot().pending, null);
      assert.equal(h.calls.network.slice(before).filter(name => name === mutation).length, 1);
    } finally { wait.resolve(); h.end(); }
  });
}
