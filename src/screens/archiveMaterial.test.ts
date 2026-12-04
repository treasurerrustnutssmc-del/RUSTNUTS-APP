import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { ArchiveProviderTestKit } from '../data/archiveProvider.test';
type Kit = typeof import('./archiveMaterial.testkit.cjs');
type LocalTree = Awaited<ReturnType<Kit['fixture']>>;
type Remote = Omit<ReturnType<ArchiveProviderTestKit['server']>, 'gallery' | 'history'> & {
  gallery: (ReturnType<ArchiveProviderTestKit['server']>['gallery'][number] & {
    websiteOk?: boolean;
    caption: string | null;
    kind: string;
    createdAt: string;
  })[];
  history: { id: string; title: string; happenedOn: string; archivedAt: string | null }[];
};
const { fixture, id } = createRequire(import.meta.url)('./archiveMaterial.testkit.cjs') as {
  fixture(options?: {
    width?: number;
    fontScale?: number;
    nativeControls?: boolean;
    realConfirm?: boolean;
    delayImage?: boolean;
    web?: boolean;
    nativeReviewFiles?: boolean;
    failNativeWrite?: boolean;
    prepare?: (remote: Remote) => void;
  }): Promise<
    Omit<LocalTree, 'remote' | 'provider'> & { remote: Remote; provider: ReturnType<ArchiveProviderTestKit['mount']> }
  >;
  id: Kit['id'];
};
const history =
  'Allow keepers to review this photo and its words and place them in Club History for members who can see the photo.';
const pdf = 'Allow this photo and its words in a private yearbook PDF';
const ride = 'Show on this ride’s timeline';
type Tree = Awaited<ReturnType<typeof fixture>>;
const owner = (t: Tree, galleryId = id(5)) => t.show('ArchivePhotoScreen', { galleryId });
const entry = (t: Tree, entryId = id(4)) => t.show('ArchiveTimelineScreen', { kind: 'entry', id: entryId });
const offers = (t: Tree) => t.show('ArchiveOffersScreen');
const text = 'I remember the first ride.';
const edited = 'We stopped beside the old hall.';
async function review(t: Tree) {
  await t.press('Review photo and sharing');
}
async function grant(t: Tree, scope = history) {
  await review(t);
  await t.press(scope);
  await t.press('Save reviewed details');
}
async function createOffer(t: Tree, galleryId = id(5)) {
  await owner(t, galleryId);
  await t.choose('Account type', 'recollection');
  await t.fill('Account', text);
  await grant(t);
}
async function keeper(t: Tree) {
  await t.select(t.remote.keeper.id);
  await offers(t);
  await t.press('Review archive photo 1');
}
async function link(t: Tree, title = 'Older entry') {
  await t.press('Find a History entry');
  await t.press('Choose ' + title);
  await t.press('Link to ' + title);
}
test('unsaved ordinary gallery ID retains owner actions, removal and ride entry; no Saved lookup', async () => {
  const t = await fixture();
  try {
    await t.show('MediaViewerScreen', { galleryId: id(5) });
    await t.press('Archive details');
    assert.deepEqual(t.navCalls.at(-1), ['ArchivePhoto', { galleryId: id(5) }]);
    assert.ok(t.control('Take down'));
    assert.deepEqual(t.galleryReads.at(-1), [id(5)]);
    await t.select(id(8));
    assert.equal(t.control('Archive details'), undefined);
    await t.press('Request removal');
    assert.equal(t.savedCalls, 0);
    await t.currentMedia({ items: [], loading: true });
    assert.match(t.words(), /Checking this item/);
    await t.currentMedia({ items: [], error: 'Offline' });
    assert.ok(t.control('Retry'));
    await t.currentMedia({ items: [] });
    assert.match(t.words(), /no longer available/);
    await t.show('RideWallScreen', { rideId: id(3) });
    await t.press('Event timeline');
    assert.deepEqual(t.navCalls.at(-1), ['ArchiveTimeline', { kind: 'ride', id: id(3) }]);
  } finally {
    t.close();
  }
});
test('private draft reopens across uploader sessions, fresh evidence gates explicit grants and keeper placement', async () => {
  const t = await fixture({
    width: 320,
    fontScale: 1.8,
    prepare(remote: Tree['remote']) {
      for (let n = 0; n < 26; n++)
        remote.history.push({
          id: id(100 + n),
          title: 'Ride record ' + String(n).padStart(2, '0'),
          happenedOn: '2025-01-04',
          archivedAt: null,
        });
    },
  });
  try {
    await owner(t);
    await t.choose('Account type', 'recollection');
    await t.fill('Account', text);
    await t.fill('Narrator credit', 'Original narrator');
    await t.press('Save private details');
    await t.select(t.remote.keeper.id);
    await offers(t);
    assert.ok(!t.control('Review archive photo 1'));
    await t.select(id(8));
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
    await owner(t);
    assert.ok(!t.words().includes(text));
    await t.select(t.remote.owner.id);
    t.provider.renew();
    await owner(t);
    assert.equal(t.find('Account').value, text);
    await t.fill('Account', edited);
    t.remote.objectMissing = true;
    await review(t);
    assert.ok(!t.control(history));
    assert.equal(t.find('Account').value, edited);
    t.remote.objectMissing = false;
    await review(t);
    for (const label of [ride, history, pdf]) assert.equal(t.find(label).accessibilityState.checked, false);
    assert.equal(t.find(ride).disabled, true);
    assert.equal(t.find(pdf).disabled, true);
    assert.match(t.words(), /People who receive a copy may keep it/);
    assert.match(t.words(), /Original narrator/);
    assert.match(t.words(), /Archive photo 0/);
    await t.press(history);
    assert.equal(t.find(pdf).accessibilityState.checked, false);
    await t.press('Save reviewed details');
    await t.select(id(8));
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
    await keeper(t);
    assert.ok(t.words().includes(edited));
    assert.ok(!t.control('Account'));
    await t.press('Find a History entry');
    await t.fill('Search recorded titles', 'The club is founded');
    await t.press('Search entries');
    assert.ok(!t.control('Choose The club is founded'));
    await t.fill('Search recorded titles', 'Ride record');
    await t.press('Search entries');
    await t.press('More entries');
    await t.press('Choose Ride record 25');
    await t.press('Link to Ride record 25');
    await t.select(id(8));
    await entry(t, id(125));
    await t.press('Open archive photo 1');
    assert.ok(t.words().includes(edited));
    assert.equal(t.all('Image').length, 1);
    t.remote.blocks.push({ blockerId: id(8), blockedId: t.remote.owner.id });
    await t.refresh();
    assert.ok(!t.words().includes(edited));
    assert.equal(t.all('Image').length, 0);
    t.remote.blocks.length = 0;
    await t.refresh();
    await t.press('Open archive photo 1');
    assert.ok(t.words().includes(edited));
    t.remote.reported.set(id(8), [id(5)]);
    await t.refresh();
    assert.ok(!t.control('Open archive photo 1'));
    t.remote.reported.clear();
    await t.select(t.remote.owner.id);
    await owner(t);
    await t.press('Withdraw Club History permission');
    await t.press('Withdraw permission');
    t.remote.version = 'changed';
    await t.refresh();
    assert.ok(!t.words().includes(edited));
    assert.equal(t.all('Image').length, 0);
    assert.ok(t.control('Clear archive details'));
  } finally {
    t.close();
  }
});
test('History windows mount 25 stored entries; reach the linked page-51 source row exactly once in order', async () => {
  const t = await fixture({
    prepare(remote: Tree['remote']) {
      remote.history.splice(0);
      for (let n = 0; n < 10001; n++)
        remote.history.push({
          id: id(100 + n),
          title: 'Entry ' + String(n).padStart(5, '0'),
          happenedOn: '2025-01-01',
          archivedAt: null,
        });
    },
  });
  try {
    await createOffer(t);
    await keeper(t);
    await t.press('Find a History entry');
    await t.fill('Search recorded titles', 'Entry 10000');
    await t.press('Search entries');
    await t.press('Choose Entry 10000');
    await t.press('Link to Entry 10000');
    const fetchedOffsets: number[] = [];
    t.remote.before = async (route, _args, url) => {
      if (route === 'club_history') {
        assert.equal(url.searchParams.get('limit'), '200');
        fetchedOffsets.push(Number(url.searchParams.get('offset')));
      }
    };
    await t.select(id(8));
    await t.show('HistoryScreen');
    assert.deepEqual(
      fetchedOffsets,
      Array.from({ length: 51 }, (_, page) => page * 200),
    );
    const reads = t.remote.calls.filter((c: { route: string }) => c.route === 'club_history').length;
    const titles: string[] = [];
    let founders = 0;
    for (let n = 0; n <= 400; n++) {
      const actions = t.all('Button').filter((x: { label: string }) => x.label === 'Archive photos');
      assert.equal(actions.length, n === 400 ? 1 : 25);
      titles.push(...actions.map((x: { accessibilityLabel: string }) => x.accessibilityLabel));
      founders += t.all('Text').filter((x: { children: string }) => x.children === 'The club is founded').length;
      if (n < 400) await t.press('Next entries');
    }
    assert.equal(founders, 1);
    assert.deepEqual(
      titles,
      Array.from({ length: 10001 }, (_, n) => 'Archive photos for Entry ' + String(n).padStart(5, '0')),
    );
    assert.equal(t.remote.calls.filter((c: { route: string }) => c.route === 'club_history').length, reads);
    await t.press('Archive photos for Entry 10000');
    assert.deepEqual(t.navCalls.at(-1), ['ArchiveTimeline', { kind: 'entry', id: id(10100) }]);
    await entry(t, id(10100));
    await t.press('Open archive photo 1');
    assert.ok(t.words().includes(text));
  } finally {
    t.close();
  }
});
test('History shows founder and honours during incomplete reads, retry, and confirmed empty', async () => {
  const t = await fixture();
  try {
    let retry = 0;
    for (const phase of ['loading', 'error', 'unavailable', 'ready']) {
      await t.social({
        history: [],
        ready: true,
        historyRead: {
          phase,
          retry() {
            retry++;
          },
        },
        honours: [{ id: 'honour', name: 'Club mate', honour: 'Good sport', year: 2025, archivedAt: null }],
      });
      await t.show('HistoryScreen');
      assert.ok(t.words().includes('The club is founded'));
      if (phase === 'error' || phase === 'unavailable') {
        await t.press('Retry History');
        assert.ok(!t.words().includes('No recorded entries yet'));
      }
      if (phase === 'unavailable') assert.match(t.words(), /Recorded entries are unavailable/);
      if (phase === 'error') assert.match(t.words(), /Recorded entries couldn’t be loaded/);
      if (phase === 'ready') assert.match(t.words(), /No recorded entries yet/);
      await t.all('Choices')[0].onChange('fame');
      await t.settle();
      assert.match(t.words(), /Good sport/);
      await t.all('Choices')[0].onChange('timeline');
      await t.settle();
    }
    assert.equal(retry, 2);
  } finally {
    t.close();
  }
});

test('renewed factual review clears all choices and rejects a changed nullable caption, ride or precise stop', async () => {
  const t = await fixture();
  try {
    const photo = t.remote.gallery[1];
    const plan: import('../domain/types').RidePlan = {
      rideId: id(3),
      updatedBy: null,
      updatedAt: '2026-12-03T09:00:00.123456Z',
      stops: [
        { name: 'Servo', kind: 'fuel', km: null, time: null },
        { name: 'Servo', kind: 'regroup', km: null, time: null },
      ],
    };
    t.remote.club.ridePlans = [plan];
    photo.websiteOk = true;
    await owner(t, photo.id);
    await t.choose('When was it taken?', 'day');
    await t.fill('Day', '04/12/2026');
    await t.fill('Capture time', '08:30');
    await t.fill('Contributor sequence', '2');
    await t.press('Choose a planned stop');
    await t.press('Stop 2 · Servo · regroup');
    await review(t);
    assert.match(t.words(), /08:30/);
    for (const label of [ride, history, pdf]) assert.equal(t.find(label).accessibilityState.checked, false);
    await t.press(ride);
    await t.press(history);
    await t.press(pdf);
    plan.updatedAt = '2026-12-03T09:00:00.123457Z';
    await t.press('Save reviewed details');
    assert.ok(!t.control('Withdraw Club History permission'));
    assert.ok(t.control('Reselect planned stop'));
    await t.press('Reselect planned stop');
    assert.equal(t.find('Contributor sequence').value, '2');
    assert.equal(t.find('Capture time').value, '08:30');
    await review(t);
    await t.press(history);
    photo.rideId = null;
    await t.press('Save reviewed details');
    assert.ok(!t.control('Withdraw Club History permission'));
    photo.rideId = id(3);
    await review(t);
    await t.press(history);
    photo.caption = null;
    await t.press('Save reviewed details');
    assert.ok(!t.control('Withdraw Club History permission'));
    await grant(t);
    assert.equal(photo.websiteOk, true);
    await review(t);
    for (const label of [ride, history, pdf]) assert.equal(t.find(label).accessibilityState.checked, false);
  } finally {
    t.close();
  }
});
test('offer loss, entry archival, changed owner version, source removal and focus retirement remove the exact figure', async () => {
  const t = await fixture({ realConfirm: true });
  try {
    await createOffer(t);
    await keeper(t);
    await link(t);
    await t.select(id(8));
    await entry(t);
    await t.press('Open archive photo 1');
    assert.ok(t.words().includes(text));
    await t.os('blur');
    assert.ok(!t.words().includes(text));
    assert.equal(t.all('Image').length, 0);
    await t.os('focus');
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((r) => {
      started = r;
    });
    const latch = new Promise<void>((r) => {
      release = r;
    });
    t.remote.eof = async () => {
      started();
      await latch;
    };
    const f = t.find('Open archive photo 1').onPress;
    f();
    await waiting;
    await t.blur();
    release();
    await t.settle();
    assert.equal(t.all('Image').length, 0);
    assert.ok(!t.words().includes(text));
    t.remote.eof = null;
    await t.focus();
    t.remote.history[0].archivedAt = '2026-12-04';
    await t.refresh();
    assert.ok(!t.control('Open archive photo 1'));
    t.remote.history[0].archivedAt = null;
    await t.select(t.remote.owner.id);
    await owner(t);
    await t.fill('Account', edited);
    await grant(t);
    await t.select(id(8));
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
    await keeper(t);
    await link(t);
    await t.select(id(8));
    await entry(t);
    await t.press('Open archive photo 1');
    await t.select(t.remote.keeper.id);
    assert.ok(!t.words().includes(edited));
    await offers(t);
    await t.press('Review archive photo 1');
    await t.press('Unlink from Club History');
    await t.press('Unlink this photograph');
    t.remote.gallery[0].removedAt = '2026-12-04';
    await t.refresh();
    assert.ok(!t.control('Review archive photo 1'));
  } finally {
    t.close();
  }
});
test('uncertain owner change retains frozen command across unsent/refused retry and checks receipt separately', async () => {
  const t = await fixture();
  try {
    const { ArchiveWriteUncertain, ArchiveWriteNotSent, ArchiveMutationRefused } = await import(
      '../data/archiveRepository'
    );
    const actual = t.provider.social.archive;
    const attempts: unknown[][] = [];
    let count = 0;
    await t.social({
      archive: {
        revision: actual.revision,
        begin(guard: () => void) {
          const session = actual.begin(guard);
          return {
            ...session,
            save(...args: unknown[]) {
              attempts.push(args.slice(0, 4));
              count++;
              if (count === 1) throw new ArchiveWriteUncertain();
              if (count === 2) throw new ArchiveWriteNotSent();
              throw new ArchiveMutationRefused();
            },
          };
        },
      },
    });
    await owner(t);
    await t.choose('Account type', 'document');
    await t.fill('Account', text);
    await t.press('Save private details');
    await t.press('Check this change');
    assert.equal(count, 1);
    await t.press('Retry same change');
    await t.press('Retry same change');
    assert.equal(count, 3);
    assert.deepEqual(attempts[0], attempts[1]);
    assert.deepEqual(attempts[1], attempts[2]);
    assert.ok(t.control('Check this change'));
    assert.ok(!t.control('Save private details'));
    await t.blur();
    assert.ok(!t.words().includes(text));
    assert.ok(!t.control('Retry same change'));
  } finally {
    t.close();
  }
});
test('failed timeline read differs from empty and older archive pages need a deliberate action', async () => {
  const t = await fixture();
  try {
    t.remote.bodyOverride = '{}';
    await entry(t);
    assert.ok(t.control('Retry archive photos'));
    assert.ok(!t.words().includes('No archive photos'));
    t.remote.bodyOverride = undefined;
    await t.press('Retry archive photos');
    assert.match(t.words(), /No archive photos/);
    const session = t.provider.social.archive;
    let pages = 0;
    await t.social({
      archive: {
        revision: session.revision + 'x',
        begin(guard: () => void) {
          const actual = session.begin(guard);
          return {
            ...actual,
            async page() {
              pages++;
              return {
                rows: [],
                next: pages === 1 ? { scope: 'entry', target: id(4), year: null, query: null, key: [id(5)] } : null,
              };
            },
          };
        },
      },
    });
    assert.equal(pages, 1);
    assert.ok(t.control('More photos'));
    await t.settle();
    assert.equal(pages, 1);
    await t.press('More photos');
    assert.equal(pages, 2);
    assert.ok(!t.control('More photos'));
    assert.ok(t.control('Previous photos'));
  } finally {
    t.close();
  }
});

test('review waits for the current decoded photo; a replaced review cannot submit or unlock its successor', async () => {
  const t = await fixture({ delayImage: true });
  try {
    await owner(t);
    await t.fill('Photo credit', 'First author');
    await review(t);
    const oldImage = t.all('Image')[0],
      oldSubmit = t.find('Save reviewed details').onPress;
    assert.equal(t.find('Save reviewed details').disabled, true);
    await t.press('Edit details');
    await t.fill('Photo credit', 'Second author');
    await review(t);
    oldImage.onLoad();
    await t.settle();
    assert.equal(t.find('Save reviewed details').disabled, true);
    t.all('Image')[0].onLoad();
    await t.settle();
    await t.press(history);
    oldSubmit();
    await t.settle();
    assert.ok(t.control('Save reviewed details'));
    await t.press('Save reviewed details');
    assert.equal(t.find('Photo credit').value, 'Second author');
  } finally {
    t.close();
  }
});
test('two-device conflict preserves authorized draft for explicit reconciliation; loss of own row erases it', async () => {
  const t = await fixture();
  try {
    await owner(t);
    await t.choose('Account type', 'document');
    await t.fill('Account', 'My unsaved words');
    const token = t.remote.calls.find((c) => c.route === 'archive_detail')!.token;
    const data = {
      date: null,
      time: null,
      photoCredit: null,
      source: null,
      accountKind: 'document',
      account: 'Second device words',
      narrator: null,
      historyOffer: false,
      pdfAllowed: false,
      rideVisible: false,
      order: null,
      stop: null,
    };
    const response = await t.remote.fetch('https://synthetic.invalid/rest/v1/rpc/archive_save', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token },
      body: JSON.stringify({
        p_gallery: id(5),
        p_expected: null,
        p_change: '00000000-0000-4000-8000-000000011111',
        p_command: { op: 'write', witness: null, input: data, affirmed: [] },
      }),
    });
    assert.equal(response.status, 200);
    await t.press('Save private details');
    assert.match(t.words(), /Second device words/);
    assert.equal(t.find('Account').value, 'My unsaved words');
    assert.equal(t.find('Save private details').disabled, true);
    await t.press('Use my draft with the current version');
    await t.press('Save private details');
    assert.equal(t.find('Account').value, 'My unsaved words');
    await t.fill('Account', 'Another private line');
    t.remote.gallery[0].removedAt = '2026-12-04';
    await t.press('Save private details');
    assert.ok(!t.control('Account'));
    assert.ok(!t.words().includes('Another private line'));
  } finally {
    t.close();
  }
});
test('denied expired keeper and report-only source get no review; a supported fallback keeps only current words', async () => {
  const t = await fixture();
  try {
    await createOffer(t);
    await keeper(t);
    await link(t);
    await t.select(id(8));
    await entry(t);
    const actual = t.provider.social.archive;
    const { UnsupportedArchivePhoto } = await import('../data/chat/archivePhotos');
    await t.social({
      archive: {
        revision: actual.revision + 'fallback',
        begin(guard: () => void) {
          return {
            ...actual.begin(guard),
            async readArchiveJpeg() {
              throw new UnsupportedArchivePhoto();
            },
          };
        },
      },
    });
    await t.press('Open archive photo 1');
    assert.ok(t.words().includes(text));
    assert.equal(t.all('Image').length, 0);
    await t.press('View original in Photos');
    assert.deepEqual(t.navCalls.at(-1), ['MediaViewer', { galleryId: id(5) }]);
    await t.social({});
    await t.select(t.remote.keeper.id);
    await t.show('HistoryScreen');
    await t.press('Photo offers');
    assert.deepEqual(t.navCalls.at(-1), ['ArchiveOffers']);
    t.remote.club.positions = t.remote.club.positions.map((p) =>
      p.memberId === t.remote.keeper.id ? { ...p, actingUntil: '2026-11-30' } : p,
    );
    t.provider.render();
    await offers(t);
    assert.ok(!t.control('Review archive photo 1'));
    await t.select(id(8));
    t.remote.reported.set(id(8), [id(5)]);
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
  } finally {
    t.close();
  }
});

test('pending keeper placement disables dismissal, re-reads the offer ref and matches the committed receipt without retry', async () => {
  const t = await fixture();
  try {
    await createOffer(t);
    await keeper(t);
    await t.press('Find a History entry');
    await t.press('Choose Older entry');
    let writes = 0;
    let drop = true;
    t.remote.after = async (route) => {
      if (route === 'archive_place') {
        writes++;
        if (drop) {
          drop = false;
          throw Error('Reply lost after commit');
        }
      }
    };
    await t.press('Link to Older entry');
    assert.ok(t.control('Check this change'));
    assert.ok(!t.control('Close photograph') || t.find('Close photograph').disabled);
    assert.ok(!t.control('Refresh archive photos') || t.find('Refresh archive photos').disabled);
    assert.ok(!t.words().includes(text));
    await t.press('Check this change');
    assert.equal(writes, 1);
    assert.ok(!t.control('Retry same change'));
    await t.select(id(8));
    await entry(t);
    await t.press('Open archive photo 1');
    assert.match(t.words(), /first ride/);
  } finally {
    t.close();
  }
});
test('a keeper must see the checked image before a target may be chosen', async () => {
  const t = await fixture({ delayImage: true });
  try {
    await owner(t);
    await t.fill('Photo credit', 'Test photographer');
    await review(t);
    t.all('Image')[0].onLoad();
    await t.settle();
    await t.press(history);
    await t.press('Save reviewed details');
    await keeper(t);
    assert.ok(!t.control('Find a History entry'));
    t.all('Image')[0].onLoad();
    await t.settle();
    await t.press('Find a History entry');
    assert.ok(t.control('Choose Older entry'));
  } finally {
    t.close();
  }
});

for (const width of [320, 390])
  test(
    'shared form at synthetic ' + width + ' × 844, enlarged text and keyboard keeps all sharing actions reachable',
    async () => {
      const t = await fixture({ width, fontScale: 1.8, nativeControls: true });
      try {
        await owner(t);
        const account = t.find('Account');
        account.onFocus({});
        await t.keyboard(280);
        const scroll = t.all('ScrollView')[0];
        assert.equal(scroll.keyboardShouldPersistTaps, 'handled');
        scroll.onContentSizeChange();
        assert.ok(t.scrollCalls.some((p: { y: number }) => p.y > 0));
        assert.ok(
          t.all('NativeView').some((v: { style: unknown }) => JSON.stringify(v.style)?.includes('"paddingBottom":312')),
        );
        t.find('Photo credit').onChangeText('Synthetic photographer');
        await t.settle();
        const reviewButton = t.nativeControl('Review photo and sharing');
        assert.ok(reviewButton);
        reviewButton.onPress();
        await t.settle();
        for (const name of [ride, history, pdf]) {
          const action = t.nativeControl(name);
          assert.equal(action.accessibilityRole, 'checkbox');
          assert.equal(action.accessibilityState.checked, false);
          assert.equal(action.style.minHeight, 48);
        }
        t.nativeControl(history).onPress();
        await t.settle();
        assert.equal(t.nativeControl(history).accessibilityState.checked, true);
        assert.ok(
          t
            .all('Text')
            .every(
              (v: { allowFontScaling?: boolean; numberOfLines?: number }) =>
                v.allowFontScaling !== false && !v.numberOfLines,
            ),
        );
        const submit = t.nativeControl('Save reviewed details');
        assert.ok(submit.onPress);
        submit.onPress();
        await t.settle();
        assert.equal(t.find('Photo credit').value, 'Synthetic photographer');
      } finally {
        t.close();
      }
    },
  );
test('a contributor can keep a chosen planned stop for ride-only placement and grant History independently', async () => {
  const t = await fixture();
  try {
    const photo = t.remote.gallery[1];
    const plan: import('../domain/types').RidePlan = {
      rideId: id(3),
      updatedBy: null,
      updatedAt: '2026-12-03T09:00:00.123456Z',
      stops: [
        { kind: 'fuel', name: 'Same servo', km: 8, time: null },
        { kind: 'fuel', name: 'Same servo', km: 18, time: null },
      ],
    };
    t.remote.club.ridePlans = [plan];
    await owner(t, photo.id);
    await t.fill('Photo credit', 'Original photographer');
    await t.fill('Contributor sequence', '8');
    await t.press('Choose a planned stop');
    await t.press('Stop 2 · Same servo · fuel');
    await grant(t, ride);
    await t.select(id(8));
    await t.show('ArchiveTimelineScreen', { kind: 'ride', id: id(3) });
    await t.press('Open archive photo 1');
    assert.match(t.words(), /Planned stop 2 · Same servo/);
    assert.match(t.words(), /Contributor sequence · 8/);
    await t.select(t.remote.owner.id);
    await owner(t, photo.id);
    await grant(t);
    assert.ok(t.control('Withdraw Club History permission'));
    assert.ok(!t.control('Withdraw ride timeline permission'));
    await t.select(id(8));
    await t.show('ArchiveTimelineScreen', { kind: 'ride', id: id(3) });
    assert.ok(!t.control('Open archive photo 1'));
    await t.select(t.remote.keeper.id);
    await offers(t);
    assert.ok(t.control('Review archive photo 1'));
  } finally {
    t.close();
  }
});

test('previously bound stop survives reduction and a new all-off factual edit in place', async () => {
  const t = await fixture();
  try {
    const photo = t.remote.gallery[1];
    t.remote.club.ridePlans = [
      {
        rideId: id(3),
        updatedBy: null,
        updatedAt: '2026-12-03T09:00:00.123456Z',
        stops: [{ kind: 'fuel', name: 'Reviewed stop', km: 12, time: null }],
      },
    ];
    await owner(t, photo.id);
    await t.fill('Photo credit', 'Previously shared credit');
    await t.press('Choose a planned stop');
    await t.press('Stop 1 · Reviewed stop · fuel');
    await grant(t, ride);
    await t.press('Withdraw ride timeline permission');
    await t.press('Withdraw permission');
    await t.refresh();
    const capture = () => t.provider.social.archive.begin(() => {});
    const ownRef = { scope: 'own' as const, galleryId: photo.id },
      signal = new AbortController().signal;
    const prior = await capture().detail(ownRef, signal);
    await t.fill('Photo credit', 'Edited private credit');
    await review(t);
    await t.press('Save reviewed details');
    await t.refresh();
    assert.equal(t.find('Photo credit').value, 'Edited private credit');
    const after = await capture().detail(ownRef, signal);
    assert.notEqual(prior?.ownerVersion, after?.ownerVersion);
    assert.equal(after?.state, 'bound');
    assert.deepEqual(after?.controls, { rideVisible: false, historyOffer: false, pdfAllowed: false });
    t.remote.club.ridePlans[0].updatedAt = '2026-12-04T09:00:00.123457Z';
    await t.fill('Photo credit', 'Refuse stale plan');
    await review(t);
    await t.press('Save reviewed details');
    assert.equal((await capture().detail(ownRef, signal))?.ownerVersion, after?.ownerVersion);
    await t.refresh();
    assert.equal(t.find('Photo credit').value, 'Edited private credit');
    await t.select(t.remote.keeper.id);
    await offers(t);
    assert.ok(!t.control('Review archive photo 1'));
  } finally {
    t.close();
  }
});

test('changed bound original can be reviewed anew from blank fields and re-offered only by the uploader', async () => {
  const t = await fixture();
  try {
    await createOffer(t);
    t.remote.version = 'replacement';
    await t.refresh();
    assert.ok(!t.words().includes(text));
    assert.ok(t.control('Withdraw Club History permission'));
    assert.ok(t.control('Clear archive details'));
    await t.press('Review replacement photograph');
    assert.equal(t.find('Account').value, '');
    await t.fill('Photo credit', 'New photographer');
    await review(t);
    for (const label of [ride, history, pdf]) assert.equal(t.find(label).accessibilityState.checked, false);
    await t.press(history);
    await t.press('Save reviewed details');
    await keeper(t);
    assert.ok(t.words().includes('New photographer'));
    assert.ok(!t.words().includes(text));
  } finally {
    t.close();
  }
});
test('a later plan revision suppresses old stop and shows the uploader reselect on reopen, preserving time and order', async () => {
  const t = await fixture();
  try {
    const photo = t.remote.gallery[1],
      plan: import('../domain/types').RidePlan = {
        rideId: id(3),
        updatedAt: '2026-12-03T09:00:00.123456Z',
        updatedBy: null,
        stops: [{ kind: 'fuel', name: 'Original fuel stop', time: null, km: 8 }],
      };
    t.remote.club.ridePlans = [plan];
    await owner(t, photo.id);
    await t.choose('When was it taken?', 'day');
    await t.fill('Day', '03/12/2026');
    await t.fill('Capture time', '09:15');
    await t.fill('Contributor sequence', '4');
    await t.press('Choose a planned stop');
    await t.press('Stop 1 · Original fuel stop · fuel');
    await grant(t, ride);
    plan.updatedAt = '2026-12-03T09:00:00.123457Z';
    plan.stops[0].name = 'New plan at old index';
    await t.refresh();
    assert.ok(t.control('Reselect planned stop'));
    assert.ok(!t.words().includes('Original fuel stop'));
    await t.press('Reselect planned stop');
    assert.equal(t.find('Capture time').value, '09:15');
    assert.equal(t.find('Contributor sequence').value, '4');
    assert.ok(!t.control('Remove selected stop'));
    await t.select(id(8));
    await t.show('ArchiveTimelineScreen', { kind: 'ride', id: id(3) });
    await t.press('Open archive photo 1');
    assert.ok(!t.words().includes('New plan at old index'));
    assert.match(t.words(), /09:15/);
  } finally {
    t.close();
  }
});

test('Family has no archive entrance or scoped controls even when a private route is mounted directly', async () => {
  const t = await fixture();
  try {
    const earlier = t.provider.social.history;
    const member = t.remote.club.members.find((m) => m.id === id(8))!;
    member.status = 'family';
    await t.select(member.id);
    await t.social({ history: earlier, historyRead: { phase: 'ready', retry() {} } });
    await t.show('HistoryScreen');
    assert.ok(!t.control('Archive photos for Older entry'));
    assert.ok(!t.control('Photo offers'));
    await owner(t);
    assert.ok(!t.control('Account'));
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
  } finally {
    t.close();
  }
});

test('withdrawing an offer while a keeper is choosing its entry prevents the retained Link action', async () => {
  const t = await fixture();
  try {
    await createOffer(t);
    const own = await t.provider.social.archive
      .begin(() => {})
      .detail({ scope: 'own', galleryId: id(5) }, new AbortController().signal);
    assert.ok(own?.ownerVersion);
    const token = t.remote.calls.find((c) => c.route === 'archive_save')!.token;
    await keeper(t);
    await t.press('Find a History entry');
    await t.press('Choose Older entry');
    const withdrawal = await t.remote.fetch('https://synthetic.invalid/rest/v1/rpc/archive_save', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token },
      body: JSON.stringify({
        p_gallery: id(5),
        p_expected: own.ownerVersion,
        p_change: '00000000-0000-4000-8000-000000022222',
        p_command: { op: 'reduce', remove: ['history'] },
      }),
    });
    assert.equal(withdrawal.status, 200);
    await t.press('Link to Older entry');
    assert.ok(!t.control('Review archive photo 1'));
    assert.ok(!t.words().includes(text));
    await t.select(id(8));
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
  } finally {
    t.close();
  }
});

for (const when of ['before review', 'during acquisition', 'before decode', 'before submit'])
  test('open bound owner editor masks words on replacement ' + when, async () => {
    const t = await fixture();
    try {
      await createOffer(t);
      await t.fill('Account', 'Edited older photograph');
      const g = t.remote.gallery[0];
      // The editor stays mounted throughout each original replacement.
      if (when === 'before review') t.remote.version = 'v2';
      if (when === 'during acquisition') {
        let measures = 0;
        t.remote.after = null;
        t.remote.before = async (_route, _args, url) => {
          if (url.pathname.includes('/object/info/') && ++measures === 2) t.remote.version = 'v2';
        };
      }
      if (when === 'before decode') {
        let armed = true;
        t.beforeImageLoad(() => {
          if (armed) {
            armed = false;
            t.remote.version = 'v2';
          }
        });
      }
      await review(t);
      if (when === 'before submit') {
        await t.press(history);
        t.remote.version = 'v2';
        await t.press('Save reviewed details');
      }
      assert.ok(t.control('Review replacement photograph'));
      assert.ok(t.control('Withdraw Club History permission'));
      assert.ok(!t.words().includes(text));
      assert.ok(!t.words().includes('Edited older photograph'));
      assert.ok(!t.control(history));
      await t.select(t.remote.keeper.id);
      await offers(t);
      assert.ok(!t.control('Review archive photo 1'));
      assert.equal(g.removedAt, null);
    } finally {
      t.close();
    }
  });
test('no positive consent before decode and retained toggles cannot check a later review', async () => {
  const t = await fixture({ delayImage: true });
  try {
    await owner(t, id(6));
    await t.fill('Photo credit', 'First edit');
    await review(t);
    for (const label of [ride, history, pdf]) {
      assert.ok(t.find(label).disabled);
      assert.equal(t.find(label).accessibilityState.checked, false);
    }
    const oldImage = t.all('Image')[0];
    oldImage.onLoad();
    await t.settle();
    const oldToggle = t.find(history).onPress;
    await t.press('Edit details');
    await review(t);
    oldImage.onLoad();
    oldToggle();
    await t.settle();
    assert.ok(t.find(history).disabled);
    assert.equal(t.find(history).accessibilityState.checked, false);
    t.all('Image')[0].onLoad();
    await t.settle();
    oldToggle();
    await t.settle();
    assert.equal(t.find(history).accessibilityState.checked, false);
    await t.press(history);
    assert.equal(t.find(history).accessibilityState.checked, true);
    const earlierPdfChoice = t.find(pdf).onPress;
    await t.press(history);
    earlierPdfChoice();
    await t.settle();
    assert.equal(t.find(pdf).accessibilityState.checked, false);
    await t.press(history);
    await t.press('Save reviewed details');
    assert.ok(t.control('Withdraw Club History permission'));
  } finally {
    t.close();
  }
});
function oversize(remote: Remote, galleryId = id(5)) {
  const { bytes } = createRequire(import.meta.url)('../data/archiveProvider.testkit.cjs') as { bytes: Uint8Array };
  const comment = Buffer.alloc(65537);
  comment.set([255, 254, 255, 255]);
  remote.originals = new Map([
    [galleryId, Buffer.concat([bytes.subarray(0, 2), ...Array(33).fill(comment), bytes.subarray(2)])],
  ]);
  remote.platformBytes = true;
}
for (const fallback of [false, true])
  test(
    'expansion uses current ride facts after plan drift ' + (fallback ? 'ordinary fallback' : 'checked JPEG'),
    async () => {
      const t = await fixture({
        prepare(remote) {
          if (fallback) oversize(remote, id(6));
        },
      });
      try {
        const plan: import('../domain/types').RidePlan = {
          rideId: id(3),
          updatedBy: null,
          updatedAt: '2026-12-03T09:00:00.123456Z',
          stops: [{ name: 'Former stop', kind: 'fuel', km: null, time: null }],
        };
        t.remote.club.ridePlans = [plan];
        await owner(t, id(6));
        await t.fill('Photo credit', 'Kept credit');
        await t.fill('Contributor sequence', '9');
        await t.press('Choose a planned stop');
        await t.press('Stop 1 · Former stop · fuel');
        await grant(t, ride);
        await t.select(id(8));
        await t.show('ArchiveTimelineScreen', { kind: 'ride', id: id(3) });
        plan.updatedAt = '2026-12-03T09:00:00.123457Z';
        plan.stops[0].name = 'New stop';
        await t.press('Open archive photo 1');
        assert.ok(!t.words().includes('Former stop'));
        assert.ok(!t.words().includes('New stop'));
        assert.match(t.words(), /Kept credit/);
        assert.match(t.words(), /Contributor sequence · 9/);
        assert.equal(t.all('Image').length, fallback ? 0 : 1);
        assert.ok(t.control('View original in Photos'));
      } finally {
        t.close();
      }
    },
  );
test('explicit receipt check follows displaced offer to row 26 and does not reissue the committed write', async () => {
  const t = await fixture();
  try {
    const origin = t.remote.gallery[0],
      ids = Array.from({ length: 26 }, (_, i) => id(100 + i));
    t.remote.gallery.push(
      ...ids.map((key, i) => ({
        ...origin,
        id: key,
        path: origin.path.replace('photo0', 'p' + i),
        caption: 'Recovery ' + i,
      })),
    );
    for (const galleryId of ids) {
      await owner(t, galleryId);
      await grant(t);
    }
    t.remote.reported.set(t.remote.keeper.id, [ids[0]]);
    await t.select(t.remote.keeper.id);
    await offers(t);
    await t.press('Review archive photo 25');
    assert.match(t.words(), /Recovery 25/);
    await t.press('Find a History entry');
    await t.press('Choose Older entry');
    let lost = false;
    t.remote.after = async (route) => {
      if (route === 'archive_place' && !lost) {
        lost = true;
        throw Error('Synthetic lost response');
      }
    };
    await t.press('Link to Older entry');
    assert.ok(t.control('Check this change'));
    t.remote.reported.set(t.remote.keeper.id, []);
    const writes = () => t.remote.calls.filter((c) => c.route === 'archive_place').length;
    assert.equal(writes(), 1);
    await t.press('Check this change');
    assert.ok(!t.control('Retry same change'));
    assert.equal(writes(), 1);
    await t.select(id(8));
    await entry(t);
    await t.press('Open archive photo 1');
    assert.match(t.words(), /Recovery 25/);
  } finally {
    t.close();
  }
});
for (const result of [
  'seen',
  'seen PNG',
  'skip',
  'decode failure',
  'changed before decode',
  'return after change',
  'retired callback',
  'changed before placement',
])
  test('ordinary Photos fallback keeper review ' + result, async () => {
    const t = await fixture({
      prepare(remote) {
        if (result !== 'seen PNG') return oversize(remote);
        const png = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=',
          'base64',
        );
        remote.originals = new Map([[id(5), png]]);
        remote.contentTypes = new Map([[id(5), 'image/png']]);
        remote.platformBytes = true;
      },
      delayImage: true,
      web: true,
    });
    try {
      await owner(t);
      await t.fill('Photo credit', 'Original credit');
      await review(t);
      t.all('Image')[0].onLoad();
      await t.settle();
      await t.press(history);
      await t.press('Save reviewed details');
      await keeper(t);
      assert.equal(t.all('Image').length, 0);
      assert.ok(!t.control('Find a History entry'));
      assert.ok(!t.control('I reviewed the original in Photos'));
      await t.press('Review original photograph');
      const original = t.all('Image')[0];
      assert.ok(original, 'ordinary Photos viewer received a checked original');
      assert.ok(t.find('Return to photo offer').disabled);
      assert.ok(!t.control('Find a History entry'));
      const { resolveObjectURL } = createRequire(import.meta.url)('node:buffer') as typeof import('node:buffer');
      const uri = original.source?.uri ?? original.source;
      assert.equal(resolveObjectURL(uri)?.size, t.remote.originals?.get(id(5))?.length);
      if (result === 'skip') {
        await t.press('Cancel original review');
        original.onLoad();
        await t.settle();
        assert.ok(!t.control('Find a History entry'));
        assert.equal(resolveObjectURL(uri), undefined);
        return;
      }
      if (result === 'retired callback') {
        await t.blur();
        await t.focus();
        original.onLoad();
        await t.settle();
        assert.ok(!t.control('Find a History entry'));
        assert.equal(resolveObjectURL(uri), undefined);
        return;
      }
      if (result === 'decode failure') {
        original.onError();
        await t.settle();
        assert.ok(!t.control('Find a History entry'));
        assert.equal(resolveObjectURL(uri), undefined);
        return;
      }
      if (result === 'changed before decode') t.remote.version = 'v2';
      original.onLoad();
      await t.settle();
      if (result === 'changed before decode') {
        assert.ok(!t.control('Return to photo offer'));
        assert.ok(!t.control('Find a History entry'));
        assert.equal(resolveObjectURL(uri), undefined);
        return;
      }
      if (result === 'return after change') t.remote.version = 'v2';
      await t.press('Return to photo offer');
      assert.equal(resolveObjectURL(uri), undefined);
      if (result === 'return after change') {
        assert.ok(!t.control('Find a History entry'));
        assert.ok(!t.words().includes('Original credit'));
        return;
      }
      assert.ok(t.control('Find a History entry'));
      await t.press('Find a History entry');
      await t.press('Choose Older entry');
      if (result === 'changed before placement') t.remote.version = 'v2';
      await t.press('Link to Older entry');
      const linked = result === 'seen' || result === 'seen PNG';
      assert.equal(t.remote.calls.filter((c) => c.route === 'archive_place').length, linked ? 1 : 0);
      if (linked) {
        await t.select(id(8));
        await entry(t);
        await t.press('Open archive photo 1');
        assert.ok(t.words().includes('Original credit'));
      }
    } finally {
      t.close();
    }
  });

test('a second device re-offering replacement bytes cannot carry the earlier bound draft through a conflict', async () => {
  const t = await fixture();
  try {
    await createOffer(t);
    await t.fill('Account', 'Draft from the first image');
    const session = t.provider.social.archive.begin(() => {}),
      signal = new AbortController().signal;
    const ref = { scope: 'own' as const, galleryId: id(5) },
      prior = await session.detail(ref, signal);
    assert.ok(prior?.input);
    t.remote.version = 'replacement';
    const replacement = await session.reviewOwn(id(5), prior.ownerVersion, null, signal);
    assert.ok(replacement);
    const ownerToken = t.remote.calls.find(
      (c) => c.route === 'archive_detail' && c.subject === t.remote.owner.id,
    )!.token;
    const response = await t.remote.fetch('https://synthetic.invalid/rest/v1/rpc/archive_save', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + ownerToken },
      body: JSON.stringify({
        p_gallery: id(5),
        p_expected: prior.ownerVersion,
        p_change: id(123456),
        p_command: {
          op: 'write',
          witness: replacement,
          affirmed: ['history'],
          input: { ...prior.input, account: 'Words about the replacement' },
        },
      }),
    });
    assert.equal(response.status, 200);
    await review(t);
    assert.ok(!t.control('Use my draft with the current version'));
    assert.equal(t.find('Account').value, 'Words about the replacement');
    assert.ok(!t.words().includes('Draft from the first image'));
  } finally {
    t.close();
  }
});

for (const loss of ['withdrawn', 'expired keeper'])
  test('lost keeper receipt stays private after ' + loss, async () => {
    const t = await fixture();
    try {
      await createOffer(t);
      const own = await t.provider.social.archive
        .begin(() => {})
        .detail({ scope: 'own', galleryId: id(5) }, new AbortController().signal);
      const ownerToken = t.remote.calls.find(
        (c) => c.route === 'archive_detail' && c.subject === t.remote.owner.id,
      )!.token;
      await keeper(t);
      t.remote.after = async (route) => {
        if (route === 'archive_place') {
          t.remote.after = null;
          throw Error('Synthetic response loss');
        }
      };
      await link(t);
      const stale = t.find('Check this change').onPress;
      if (loss === 'withdrawn') {
        const response = await t.remote.fetch('https://synthetic.invalid/rest/v1/rpc/archive_save', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + ownerToken },
          body: JSON.stringify({
            p_gallery: id(5),
            p_expected: own?.ownerVersion,
            p_change: id(98765),
            p_command: { op: 'reduce', remove: ['history'] },
          }),
        });
        assert.equal(response.status, 200);
        await t.press('Check this change');
        await t.press('Retry same change');
        assert.ok(t.control('Check this change'));
        assert.ok(!t.words().includes(text));
      } else {
        t.provider.club.positions = t.provider.club.positions.map((p) =>
          p.memberId === t.remote.keeper.id ? { ...p, actingUntil: '2025-01-01' } : p,
        );
        await t.refresh();
        stale();
        await t.settle();
        assert.ok(!t.control('Check this change'));
        assert.ok(!t.words().includes(text));
      }
      assert.equal(t.remote.calls.filter((c) => c.route === 'archive_place').length, 1);
    } finally {
      t.close();
    }
  });

for (const failNativeWrite of [false, true])
  test('ordinary native viewer staging cleans its temporary image, write failure ' + failNativeWrite, async () => {
    const t = await fixture({ prepare: oversize, delayImage: true, nativeReviewFiles: true, failNativeWrite });
    try {
      await owner(t);
      await t.fill('Photo credit', 'Checked source');
      await review(t);
      t.all('Image')[0].onLoad();
      await t.settle();
      await t.press(history);
      await t.press('Save reviewed details');
      await keeper(t);
      const dir = 'file:///synthetic-cache/archive-original-review/';
      const abandoned = dir + 'review-00000000-0000-4000-8000-000000000005.jpg',
        unrelated = dir + 'ordinary.jpg';
      t.reviewFiles.set(abandoned, Buffer.alloc(1));
      t.reviewFiles.set(unrelated, Buffer.from([2]));
      await t.press('Review original photograph');
      assert.ok(!t.reviewFiles.has(abandoned));
      if (!failNativeWrite) {
        const image = t.all('Image')[0],
          uri = image.source?.uri ?? image.source;
        assert.deepEqual(t.reviewFiles.get(uri), t.remote.originals?.get(id(5)));
        assert.ok(t.find('Return to photo offer').disabled);
        image.onLoad();
        await t.settle();
        await t.press('Return to photo offer');
        assert.ok(t.control('Find a History entry'));
      } else {
        assert.equal(t.all('Image').length, 0);
        assert.ok(!t.control('Find a History entry'));
      }
      assert.deepEqual([...t.reviewFiles.keys()], [unrelated]);
      assert.deepEqual(t.reviewFiles.get(unrelated), Buffer.from([2]));
    } finally {
      t.close();
    }
  });

for (const end of ['return', 'Back', 'external window blur', 'background', 'navigation blur']) {
  test('same-window Android original review handles ' + end, async () => {
    const t = await fixture({ prepare: oversize, nativeReviewFiles: true, delayImage: true });
    try {
      await owner(t);
      await t.fill('Photo credit', 'Android original');
      await review(t);
      t.all('Image')[0].onLoad();
      await t.settle();
      await t.press(history);
      await t.press('Save reviewed details');
      await keeper(t);
      await t.press('Review original photograph');
      const shown = t.all('Image')[0];
      assert.ok(shown, 'the original review must stay in the focused activity');
      assert.equal(t.reviewFiles.size, 1);
      const returned = t.find('Return to photo offer');
      assert.ok(returned.disabled);
      shown.onLoad();
      await t.settle();
      const verifiedReturn = t.find('Return to photo offer').onPress;
      if (end === 'return') {
        await t.press('Return to photo offer');
        await link(t);
        assert.equal(t.remote.calls.filter((c) => c.route === 'archive_place').length, 1);
        await t.select(id(8));
        await entry(t);
        await t.press('Open archive photo 1');
        assert.match(t.words(), /Android original/);
      } else if (end === 'Back') {
        assert.equal(await t.hardwareBack(), true);
        assert.ok(t.control('Review original photograph'));
        assert.ok(!t.control('Find a History entry'));
        assert.equal(await t.hardwareBack(), false);
      } else {
        if (end === 'navigation blur') await t.blur();
        else await t.os(end === 'background' ? 'background' : 'blur');
        assert.ok(!t.control('Return to photo offer'));
        assert.equal(t.reviewFiles.size, 0);
        if (end === 'navigation blur') await t.focus();
        else await t.os(end === 'background' ? 'active' : 'focus');
        assert.ok(t.control('Review archive photo 1'));
        assert.ok(!t.control('Find a History entry'));
      }
      shown.onLoad();
      verifiedReturn();
      await t.settle();
      assert.equal(t.reviewFiles.size, 0);
      assert.equal(t.remote.calls.filter((c) => c.route === 'archive_place').length, end === 'return' ? 1 : 0);
    } finally {
      t.close();
    }
  });
}

for (const transition of [
  'close and reopen',
  'switch row',
  'page',
  'refresh',
  'replacement placement',
  'cancel and rearm',
  'active unsupported',
]) {
  test('expanded offer unlink confirmation handles ' + transition, async () => {
    const t = await fixture({
      realConfirm: true,
      web: true,
      prepare: transition === 'active unsupported' ? oversize : undefined,
    });
    try {
      await createOffer(t);
      if (transition === 'switch row') await createOffer(t, id(6));
      if (transition === 'page') {
        const source = t.remote.gallery[0];
        for (let i = 0; i < 25; i++) {
          const galleryId = id(200 + i);
          t.remote.gallery.push({ ...source, id: galleryId, path: source.path.replace('photo0', 'window' + i) });
          await owner(t, galleryId);
          await grant(t);
        }
      }
      await keeper(t);
      if (transition === 'active unsupported') {
        await t.press('Review original photograph');
        await t.press('Return to photo offer');
      }
      await link(t);
      await t.press('Review archive photo 1');
      if (transition === 'active unsupported') assert.ok(!t.control('Change History entry'));
      await t.press('Unlink from Club History');
      const confirm = t.nativeControl('Unlink this photograph').onPress;
      if (transition === 'close and reopen') {
        await t.press('Close photograph');
        await t.press('Review archive photo 1');
      }
      if (transition === 'switch row') await t.press('Review archive photo 2');
      if (transition === 'page') await t.press('More photos');
      if (transition === 'refresh') {
        await t.press('Refresh archive photos');
        await t.press('Review archive photo 1');
      }
      let linkedEntry = id(4);
      if (transition === 'replacement placement') {
        linkedEntry = id(567);
        t.remote.history.push({ id: linkedEntry, title: 'Moved entry', happenedOn: '2025-01-01', archivedAt: null });
        const page = await t.provider.social.archive
          .begin(() => {})
          .page({ scope: 'offers', target: null, year: null }, null, new AbortController().signal);
        const ref = page.rows[0].ref;
        assert.ok(ref.scope === 'offer' && ref.placementVersion);
        const keeperToken = t.remote.calls.find(
          (c) => c.subject === t.remote.keeper.id && c.route === 'archive_place',
        )!.token;
        const moved = await t.remote.fetch('https://synthetic.invalid/rest/v1/rpc/archive_place', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + keeperToken },
          body: JSON.stringify({
            p_gallery: ref.galleryId,
            p_owner_version: ref.ownerVersion,
            p_expected: ref.placementVersion,
            p_change: id(576),
            p_history: linkedEntry,
          }),
        });
        assert.equal(moved.status, 200);
        await t.press('Refresh archive photos');
        await t.press('Review archive photo 1');
      }
      if (transition === 'cancel and rearm') {
        await t.press('Cancel');
        await t.press('Unlink from Club History');
      }
      if (transition !== 'active unsupported' && transition !== 'cancel and rearm')
        assert.ok(!t.nativeControl('Unlink this photograph'));
      const writes = () => t.remote.calls.filter((c) => c.route === 'archive_place').length;
      const before = writes();
      confirm();
      await t.settle();
      const active = transition === 'active unsupported';
      assert.equal(writes(), before + Number(active), 'writes after confirmation delivery');
      if (transition === 'cancel and rearm') assert.ok(t.nativeControl('Unlink this photograph'));
      await t.select(id(8));
      await entry(t, linkedEntry);
      if (active) assert.ok(!t.control('Open archive photo 1'));
      else {
        await t.press('Open archive photo 1');
        assert.match(t.words(), /I remember the first ride/);
      }
    } finally {
      t.close();
    }
  });
}
for (const action of [
  ['Clear archive details', 'Clear words and permissions'],
  ['Withdraw ride timeline permission', 'Withdraw permission'],
  ['Withdraw Club History permission', 'Withdraw permission'],
  ['Withdraw PDF permission', 'Withdraw permission'],
  ['Unlink from Club History', 'Unlink this photograph'],
] as const)
  for (const timing of ['same turn', 'settled']) {
    test('cancelled archive intent ' + action[0] + ' ' + timing, async () => {
      const t = await fixture({ realConfirm: true, width: timing === 'same turn' ? 320 : 390, web: true });
      const unlink = action[0] === 'Unlink from Club History';
      try {
        await owner(t, id(6));
        await t.choose('Account type', 'recollection');
        await t.fill('Account', text);
        await review(t);
        await t.press(ride);
        await t.press(history);
        await t.press(pdf);
        await t.press('Save reviewed details');
        if (unlink) {
          await keeper(t);
          await link(t);
          await t.press('Review archive photo 1');
        }
        const count = () =>
          t.remote.calls.filter((c) => c.route === (unlink ? 'archive_place' : 'archive_save')).length;
        const before = count();
        await t.press(action[0]);
        const confirmed = t.find(action[1]);
        assert.equal(confirmed.accessibilityRole, 'button');
        const yes = confirmed.onPress;
        if (timing === 'same turn') t.find('Cancel').onPress();
        else await t.press('Cancel');
        yes();
        await t.settle();
        assert.equal(count(), before);
        await t.press(action[0]);
        yes();
        await t.settle();
        assert.equal(count(), before);
        const current = t.find(action[1]).onPress;
        current();
        current();
        await t.settle();
        assert.equal(count(), before + 1);
      } finally {
        t.close();
      }
    });
  }
test('a superseded keeper target is inert while the current exact entry can be linked once', async () => {
  const t = await fixture({
    prepare(remote) {
      remote.history[0].happenedOn = '2021-03-17';
      remote.history.push({ id: id(81), title: 'Newer entry', happenedOn: '2021-04-14', archivedAt: null });
    },
  });
  try {
    await createOffer(t);
    await keeper(t);
    await t.press('Find a History entry');
    await t.press('Choose Older entry');
    const linkA = t.find('Link to Older entry').onPress;
    await t.press('Choose Newer entry');
    const linkB = t.find('Link to Newer entry').onPress;
    const count = () => t.remote.calls.filter((c) => c.route === 'archive_place').length;
    linkA();
    await t.settle();
    assert.equal(count(), 0);
    linkB();
    linkB();
    await t.settle();
    assert.equal(count(), 1);
    await t.select(id(8));
    await entry(t);
    assert.ok(!t.control('Open archive photo 1'));
    await entry(t, id(81));
    assert.ok(t.control('Open archive photo 1'));
  } finally {
    t.close();
  }
});
test('the keeper target labels the supported year for a stored partial-precision date', async () => {
  const t = await fixture({
    prepare(remote) {
      Object.assign(remote.history[0], { happenedOn: '2021-03-17', precision: 'month' });
    },
  });
  try {
    await createOffer(t);
    await keeper(t);
    await t.press('Find a History entry');
    await t.press('Choose Older entry');
    assert.match(t.words(), /Recorded year · 2021/);
    assert.doesNotMatch(t.words(), /17\/03\/2021/);
  } finally {
    t.close();
  }
});
test('arming another owner confirmation retires the first one before React renders', async () => {
  const t = await fixture({ realConfirm: true });
  try {
    await createOffer(t);
    await t.press('Clear archive details');
    const clear = t.find('Clear words and permissions').onPress;
    const writes = () => t.remote.calls.filter((c) => c.route === 'archive_save').length;
    const before = writes();
    t.find('Withdraw Club History permission').onPress();
    clear();
    await t.settle();
    assert.equal(writes(), before);
    await t.press('Withdraw permission');
    assert.equal(writes(), before + 1);
  } finally {
    t.close();
  }
});
for (const replaceChoice of ['search', 'close', 'same entry again', 'page']) {
  test('retired keeper Link after ' + replaceChoice + ' cannot write', async () => {
    const t = await fixture({
      prepare(remote) {
        for (let i = 0; i < 26; i++)
          remote.history.push({
            id: id(500 + i),
            happenedOn: '2021-03-17',
            title: 'Entry ' + i,
            archivedAt: null,
          });
      },
    });
    try {
      await createOffer(t);
      await keeper(t);
      await t.press('Find a History entry');
      await t.press('Choose Entry 0');
      const old = t.find('Link to Entry 0').onPress;
      if (replaceChoice === 'search') t.find('Search recorded titles').onChangeText('new search');
      if (replaceChoice === 'close') t.find('Close photograph').onPress();
      if (replaceChoice === 'same entry again') t.find('Choose Entry 0').onPress();
      if (replaceChoice === 'page') t.find('More entries').onPress();
      old();
      await t.settle();
      assert.equal(t.remote.calls.filter((c) => c.route === 'archive_place').length, 0);
    } finally {
      t.close();
    }
  });
}
