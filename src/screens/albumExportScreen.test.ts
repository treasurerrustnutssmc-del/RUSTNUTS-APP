import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { fixture } = createRequire(import.meta.url)('./albumExportScreen.testkit.cjs');

test('video-only ride wall opens a secondary export with the ride ID alone', async () => {
  const h = fixture({ wall: true });
  try {
    await h.tick();
    const entry = h.button('Export album');
    assert.ok(entry, 'Video-only album needs an export entry'); assert.equal(entry.kind, 'secondary');
    assert.equal(h.button('Photo slideshow'), undefined);
    entry.onPress();
    assert.deepEqual(h.state.navigated, [['AlbumExport', { rideId: 'ride' }]]);
    assert.deepEqual(h.calls, []);
  } finally { h.dispose(); }
});

for (const change of ['account cycle', 'same ID replaced', 'content', 'route', 'background', 'unmount']) {
  test('retained wall entry refuses ' + change, async () => {
    const h = fixture({ wall: true });
    let mounted = true;
    try {
      await h.tick(); const old = h.button('Export album').onPress;
      if (change === 'account cycle') { h.state.owner = 'B'; h.state.identity++; h.render(); h.state.owner = 'owner'; h.state.identity++; h.render(); }
      if (change === 'same ID replaced') h.state.identity++;
      if (change === 'content') h.state.revision++;
      if (change === 'route') { h.event('nav', false); h.event('nav', true); }
      if (change === 'background') { h.event('visibility', 'hidden'); h.event('visibility', 'visible'); }
      if (change === 'unmount') { h.dispose(); mounted = false; }
      old(); assert.equal(h.state.navigated.length, 0);
    } finally { if (mounted) h.dispose(); }
  });
}

test('direct Family entry has no private contents or discovery', async () => {
  const h = fixture({ initialRole: 'family' });
  try { await h.tick(); assert.equal(h.calls.length, 0); assert.doesNotMatch(h.text(), /Private/); assert.ok(h.button('Back to album')); }
  finally { h.dispose(); }
});

test('restoring a permitted role needs a fresh Refresh album tap', async () => {
  const h = fixture();
  try {
    await h.tick(); assert.match(h.text(), /Private/);
    h.state.role = 'family'; h.render(); await h.tick();
    const before = h.calls.length; h.state.role = 'full'; h.render(); await h.tick();
    assert.equal(h.calls.length, before); assert.doesNotMatch(h.text(), /Private/);
    await h.tap('Refresh album'); assert.match(h.text(), /Private ride/);
  } finally { h.dispose(); }
});

test('first nonterminal page prepares only an explicitly chosen file and needs a separate Download tap', async () => {
  const h = fixture();
  try {
    await h.tick(); assert.match(h.text(), /Private ride/); assert.match(h.text(), /02\/12\/2026/);
    assert.match(h.text(), /Private caption/); assert.match(h.text(), /Private credit/); assert.match(h.text(), /03\/12\/2026/);
    assert.match(h.text(), /Album upload/i); assert.match(h.text(), /More files to check/i); assert.match(h.text(), /Size is calculated during preparation/);
    assert.equal(h.button('Prepare full album').disabled, true); assert.equal(h.calls.includes('bytes'), false);
    assert(!h.values().some((node: {hostType: string}) => ['Tile', 'Image'].includes(node.hostType)));
    await h.tap('Choose files'); assert.equal(h.button('Prepare selected files').disabled, true);
    assert.equal(h.checkbox(0).accessibilityState.checked, false);
    await h.check(); assert.equal(h.checkbox(0).accessibilityState.checked, true); assert.match(h.checkbox(0).accessibilityLabel, /1.*Photo/i);
    const release = h.hold('eof'); await h.tap('Prepare selected files');
    assert.match(h.text(), /0 of 1 files packed/i); assert.match(h.text(), /3 bytes/i); assert.ok(h.button('Cancel'));
    const staleCancel = h.button('Cancel').onPress;
    const releaseSweep = h.hold('sweep'); release(); await h.tick(); assert.match(h.text(), /Checking access/i);
    assert(!h.button('Download ZIP')); releaseSweep(); await h.tick(); assert.ok(h.button('Download ZIP'));
    assert.match(h.text(), /Selected files/); assert.match(h.text(), new RegExp(h.state.zipBytes + ' bytes')); assert.match(h.text(), /MiB/);
    assert.equal(h.calls.includes('older'), false); assert.equal(h.state.handoffs, 0);
    const oldDownload = h.button('Download ZIP').onPress;
    h.time(10_000); assert.ok(h.button('Check access again')); await h.tap('Check access again');
    oldDownload(); staleCancel(); assert.equal(h.state.handoffs, 0);
    h.button('Download ZIP').onPress(); assert.equal(h.state.handoffs, 1, 'dispatch before the tap returns');
    await h.tick(); assert.match(h.text(), /Download requested/); assert.doesNotMatch(h.text(), /Private|delivered|download complete/i);
  } finally { h.dispose(); }
});

for (const missing of ['new-id', 'old-id']) test('older control and full capture survive an ineligible page ' + missing, async () => {
  const h = fixture({ missing: [missing] });
  try {
    await h.tick(); await h.tap('Check older files'); assert.equal(!!h.button('Prepare full album').disabled, false);
    if (missing === 'new-id') { assert.match(h.text(), /Ride chat/); assert.match(h.text(), /Name unavailable/); }
    await h.tap('Prepare full album'); assert.match(h.text(), /Full captured album/); assert.ok(h.button('Download ZIP'));
  } finally { h.dispose(); }
});

for (const selected of [false, true]) test('size recovery reopens newest page after an older ' + (selected ? 'Selected' : 'Full') + ' attempt', async () => {
  const h = fixture();
  try {
    await h.tick(); if (selected) await h.tap('Choose files');
    await h.tap('Check older files'); if (selected) await h.check();
    h.state.tooLarge = 'old-id';
    await h.tap(selected ? 'Prepare selected files' : 'Prepare full album');
    assert.match(h.text(), /50 MiB/); assert.match(h.text(), /at least/i);
    assert.doesNotMatch(h.text(), /Private|old-id|synthetic-secret/);
    await h.tap('Choose fewer files'); assert.match(h.text(), /Private caption/); assert.ok(h.button('Check older files'));
    if (selected) {
      assert.match(h.text(), /Name unavailable/); assert.ok(h.button('Remove'));
      await h.tap('Remove'); assert(!h.button('Remove')); assert.equal(h.button('Prepare selected files').disabled, true);
    } else { assert.equal(h.button('Prepare selected files').disabled, true); assert(!h.button('Remove')); }
    await h.check(); await h.tap('Prepare selected files'); assert.match(h.text(), /Selected files/); assert.ok(h.button('Download ZIP'));
  } finally { h.dispose(); }
});

for (const change of ['account cycle', 'same ID replaced', 'content', 'role', 'route', 'background', 'Android blur', 'web hidden']) {
  test('Ready handler and private facts retire on ' + change, async () => {
    const h = fixture({pages: false, os: change === 'Android blur' ? 'android' : 'web'});
    try {
      await h.tick(); await h.tap('Prepare full album');
      const old = h.button(change === 'Android blur' ? 'Share ZIP' : 'Download ZIP').onPress;
      if (change === 'account cycle') { h.state.owner = 'B'; h.state.identity++; h.render(); h.state.owner = 'owner'; h.state.identity++; h.render(); }
      if (change === 'same ID replaced') { h.state.identity++; old(); h.render(); }
      if (change === 'content') { h.state.revision++; h.render(); }
      if (change === 'role') { h.state.role = 'family'; h.render(); }
      if (change === 'route') h.event('nav', false);
      if (change === 'background') h.event('change', 'background');
      if (change === 'Android blur') h.event('blur');
      if (change === 'web hidden') h.event('visibility', 'hidden');
      old(); assert.equal(h.state.handoffs, 0); assert.doesNotMatch(h.text(), /Private/);
      await h.tick(); assert.ok(h.state.disposed >= 1);
      if (change === 'content') { assert.ok(h.button('Refresh album')); await h.tap('Refresh album'); assert.match(h.text(), /Private ride/); }
    } finally { h.dispose(); }
  });
}

test('a cancelled progress handler cannot erase the next selection', async () => {
  const h = fixture({pages: false});
  try {
    await h.tick(); const release = h.hold('eof'); await h.tap('Prepare full album');
    const old = h.button('Cancel').onPress; await h.tap('Cancel'); release(); await h.tick();
    assert.doesNotMatch(h.text(), /Private/); await h.tap('Refresh album'); await h.tap('Choose files'); await h.check();
    old(); await h.tick(); assert.ok(h.button('Prepare selected files')); assert(!h.button('Prepare selected files').disabled);
  } finally { h.dispose(); }
});

test('a rendered provider revision masks the prior snapshot even in the first render before layout cleanup', async () => {
  const h = fixture();
  try {
    await h.tick(); const count = h.rendered.length;
    h.state.galleryRevision = 'accepted revision'; h.render();
    assert(!h.rendered.slice(count).includes('Private caption'), 'old caption entered the new render');
    assert.doesNotMatch(h.text(), /Private/);
  } finally { h.dispose(); }
});

test('a retained Refresh and Back from a cancelled view cannot act after leaving and returning', async () => {
  const h = fixture();
  try {
    await h.tick(); await h.tap('Cancel'); const refresh = h.button('Refresh album').onPress, back = h.button('Back to album').onPress;
    h.event('visibility', 'hidden'); h.event('visibility', 'visible'); await h.tick();
    const before = h.calls.length; refresh(); back(); await h.tick();
    assert.equal(h.calls.length, before); assert.equal(h.state.backs, 0); assert.match(h.text(), /Export cancelled/);
    await h.tap('Refresh album'); assert.match(h.text(), /Private caption/);
  } finally { h.dispose(); }
});

test('changed and restored off-page selected credit retires the removable selection', async () => {
  const h = fixture();
  try {
    await h.tick(); await h.tap('Choose files'); await h.check(); await h.tap('Check older files');
    assert.match(h.text(), /Private credit/); assert.ok(h.button('Remove'));
    const oldPrepare = h.button('Prepare selected files').onPress;
    h.changeCredit('Changed display credit'); h.changeCredit('Private credit'); h.render();
    assert.doesNotMatch(h.text(), /Private/); assert(!h.button('Remove'));
    oldPrepare(); await h.tick(); assert(!h.calls.includes('bytes')); assert.ok(h.button('Refresh album'));
  } finally { h.dispose(); }
});

test('native blur before actual invocation stops sharing, while the invoked sheet owns its blur', async () => {
  for (const actual of [false, true]) {
    const h = fixture({pages: false, os: 'android'});
    try {
      await h.tick(); await h.tap('Prepare full album'); const release = h.hold(actual ? 'sheet' : 'preflight');
      await h.tap('Share ZIP'); h.event('blur'); assert.doesNotMatch(h.text(), /Private/); release(); await h.tick(); h.event('focus'); await h.tick();
      assert.equal(h.state.handoffs, actual ? 1 : 0); assert.match(h.text(), actual ? /Share sheet closed/ : /cancelled/i);
    } finally { h.dispose(); }
  }
});

for (const wall of [false, true]) for (const change of ['account', 'provider', 'whole route']) {
  test(`Android window stays blurred on the ${wall ? 'wall' : 'screen'} across ${change} replacement`, async () => {
    const h = fixture({ os: 'android', pages: false, wall });
    try {
      await h.tick();
      const old = h.button(wall ? 'Export album' : 'Prepare full album').onPress;
      h.event('blur');
      if (change === 'account') { h.state.owner = 'second'; h.state.identity++; }
      if (change === 'whole route') h.state.routeKey++;
      h.render(); await h.tick(); h.event('nav', false); h.event('nav', true); h.event('change', 'active'); await h.tick();
      assert.equal(h.button('Export album'), undefined);
      if (!wall) assert.equal(h.text(), '', 'no actions or private text before Android focus');
      const calls = h.calls.length; old(); await h.tick();
      assert.equal(h.calls.length, calls); assert.equal(h.state.navigated.length, 0);
      h.event('focus'); await h.tick();
      old(); assert.equal(h.calls.includes('bytes'), false); assert.equal(h.state.navigated.length, 0);
      if (wall) { await h.tap('Export album'); assert.deepEqual(h.state.navigated, [['AlbumExport', { rideId: 'ride' }]]); }
      else { await h.tap('Refresh album'); assert.match(h.text(), /Private caption/); }
    } finally { h.dispose(); }
  });
}

test('unmount during an invoked native sheet retires the artifact and the old Back callback', async () => {
  const h = fixture({pages: false, os: 'ios'});
  await h.tick(); await h.tap('Prepare full album'); const back = h.button('Back to album').onPress;
  const release = h.hold('sheet'); await h.tap('Share ZIP'); h.dispose(); release(); await h.tick();
  back(); assert.equal(h.state.backs, 0); assert.equal(h.state.disposed, 1);
});

test('transport, blocked download and unavailable handoff each offer an explicit rebuild', async () => {
  for (const problem of ['transfer', 'blocked', 'share']) {
    const h = fixture({pages:false, os: problem === 'share' ? 'ios' : 'web'});
    try {
      await h.tick(); if (problem === 'transfer') h.state.fail = 'bytes';
      if (problem === 'share') h.state.available = false;
      await h.tap('Prepare full album');
      if (problem === 'blocked') { h.state.blocked = true; await h.tap('Download ZIP'); }
      assert.match(h.text(), problem === 'blocked' ? /blocked/i : problem === 'share' ? /sharing.*unavailable/i : /try again/i);
      assert.doesNotMatch(h.text(), /Private|synthetic-secret/); h.state.available = true; h.state.blocked = false;
      await h.tap('Try again'); assert.match(h.text(), /Full captured album/); assert.equal(h.state.handoffs, 0);
    } finally { h.dispose(); }
  }
});
