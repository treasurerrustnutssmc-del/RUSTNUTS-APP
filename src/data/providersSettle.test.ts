// Both providers show the club as it stands today. They keep the stored rows as `raw` and hand every
// screen, guard and demo action `settleActing(raw, today)`, where `today` comes from useClubToday,
// which moves on at Melbourne midnight and whenever the app comes back to the front. So a stint that
// ends tonight ends on a phone left open, with no reload and no scheduled job (spec: "Ending on its
// own, with no scheduled job", 3). A mounted demo provider exercises real actions across midnight;
// the live wiring and the Melbourne clock's daylight-saving boundaries have separate checks.

import { mock, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createElement as el, useContext, useLayoutEffect } from 'react';
import { DemoGuestPassSource, type createDemoGuestPassSource } from './demoGuestPassSource';
import { useClub, type ClubContextValue } from './clubContext';
import { financesAsSeenBy } from '../domain/financePrivacy';
import { forFamily } from './familyData';
import { MONEY_ONLY } from '../domain/fees';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { everyClubDay } from '../domain/acting';

/** A file in src/data with its comment-only lines and block comments left out. */
const read = (file: string) => readFileSync(join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

/** The body of one action in a provider's value, from its key to the next action's key. */
function actionBody(src: string, name: string): string {
  const start = src.indexOf(`\n    ${name}: async (`);
  assert.ok(start >= 0, `${name} is on the club`);
  const rest = src.slice(start + 1);
  const next = rest.slice(1).search(/\n {4}[A-Za-z0-9]+: (async )?\(/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

test('both providers settle on the ticking today', () => {
  const storedRows = /^\s*const \[raw, ([A-Za-z_]\w*)\] = useState<ClubData>\(/m;
  const settledRows = /^\s*const data = useMemo\(\(\) => settleActing\(raw, today\), \[raw, today\]\);$/m;
  const demoLifetimeSeed = /^\s*const \[homeSafe\] = useState\(\(\) => createDemoHomeSafeLifetime\(raw\.members\.find\(m => m\.id === meId\) \?\? null, raw\.members\)\);$/;
  const demoPassSeed = /^\s*const \[guestPassSource\] = useState\(\(\) => createDemoGuestPassSource\(raw\)\);$/;
  const liveReloadCheck = /^\s*if \(!needsReloadAfterSettle\(raw, loadedOn\.current, today, userId\)\) return;$/;
  const liveReloadDependencies = /^\s*}, \[raw, today, userId, reload\]\);$/;
  for (const file of ['DemoClubProvider.tsx', 'LiveClubProvider.tsx']) {
    const src = read(file);
    const stored = src.match(storedRows);
    assert.ok(stored, `${file} keeps the stored rows as raw`);
    const writer = src.match(/^  const setData = [^\n]*React\.SetStateAction<ClubData>[^\n]*\n([\s\S]*?)^  }/m);
    assert.ok(writer, `${file} has a writer for the stored rows`);
    const demo = file === 'DemoClubProvider.tsx';
    assert.match(writer[1], new RegExp(`^\\s*${stored[1]}\\(${demo ? 'accepted' : 'next'}\\);$`, 'm'), `${file} publishes writes to the same raw state`);
    if (demo) {
      assert.match(writer[1], /const accepted = typeof next === 'function' \? next\(guestPassSource\.read\(\)\) : next;/, 'functional writes read the canonical unfiltered state');
      assert.match(writer[1], /guestPassSource\.publish\(accepted\);/, 'observers receive the same accepted write');
      assert.match(src, /useLayoutEffect\(\(\) => \{ guestPassSource\.publish\(data\); \}, \[data, guestPassSource\]\);/, 'the canonical source is settled for the current club day');
    }
    assert.match(src, /const today = useClubToday\(\);/, `${file} reads the ticking today`);
    assert.doesNotMatch(src, /const today = melbourneDate\(/, `${file} no longer reads the day once a render`);
    assert.match(src, settledRows, `${file} settles them`);
    // Only canonical demo seeds and the live reload check read raw outside settlement.
    const rawUses = [storedRows, settledRows, ...(demo ? [demoLifetimeSeed, demoPassSeed] : [liveReloadCheck, liveReloadDependencies])];
    for (const line of src.split(/\r?\n/).filter((l) => /\braw\b/.test(l))) {
      assert.ok(rawUses.some(pattern => pattern.test(line)), `${file} reads raw rows: ${line.trim()}`);
    }
    if (!demo) {
      assert.match(src, /const shown = useMemo\(\s*\(\) => financesAsSeenBy\(level === 'family' && visibleMe \? forFamily\(data, visibleMe\) : data, visibleMe\)/,
        'live provides the financially filtered member or Family view of settled data');
    }
    assert.match(src, /data: shown,/, `${file} provides the filtered, settled rows to screens`);
  }
  const demo = read('DemoClubProvider.tsx');
  assert.match(demo, /useEffect\(\(\) => bindDemoLive\(\(\) => \(\{ data, me \}\)\), \[data, me\]\);/);
  // Live: the access level, the action guards and the Family view read them too.
  const live = read('LiveClubProvider.tsx');
  assert.match(live, /const level = accessLevel\(visibleMe, data\.positions\);/);
  assert.match(live, /appointProblem\(visibleMe, target, chapterId, role, data, today\)/);
});

test('a mounted demo closes the acting treasurer’s authority at Melbourne midnight for retained actions', async t => {
  // The actual December 3 demo seed gives Crank the North treasurer seat through December 31.
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-12-31T12:59:59.999Z') });
  const req = createRequire(import.meta.url);
  const { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
  const win = { HTMLIFrameElement: class {} };
  const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
  const div = Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
  Object.assign(doc, { documentElement: div }); Object.assign(globalThis, { window: win });

  function substitute(name: string, exports: unknown) {
    const id = req.resolve(name); req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
  }
  substitute('expo-crypto', { randomUUID });
  substitute('react-native', { Platform: { OS: 'web', select: (v: { web?: unknown; default?: unknown }) => v.web ?? v.default },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
  substitute('./reviewMode', { appMode: { reviewing: () => false, onSwitch: () => () => {} },
    demoSession: { now: () => new Date('2026-12-03T00:00:00Z') } });
  substitute('./liveRideSource', { bindDemoLive() {} }); substitute('./guestCharityApi', {});
  const { DemoClubProvider } = req('./DemoClubProvider'), { LendingHubProvider } = req('./lending/LendingHub');
  const { LostPropertyHubProvider } = req('./lostPropertyHub');
  let club!: ClubContextValue, source!: ReturnType<typeof createDemoGuestPassSource>;
  function Probe() {
    const value = useClub(), canonical = useContext(DemoGuestPassSource);
    useLayoutEffect(() => { assert.ok(canonical); club = value; source = canonical; }); return null;
  }
  const root = createRoot(div);
  try {
    flushSync(() => root.render(el(LendingHubProvider, null, el(LostPropertyHubProvider, null, el(DemoClubProvider, null, el(Probe))))));
    flushSync(() => club.signInAs('m-crank'));
    const seat = () => club.data.positions.find(p => p.id === 'p-19')!;
    assert.equal(seat().actingUntil, '2026-12-31'); assert.equal(seat().endedOn, null);
    const { setPaymentDetails, setBikeRange } = club;
    const details = { chapterId: 'ch-north', payid: 'synthetic@example.test', payidName: null, bsb: null, accountNo: null };
    await setPaymentDetails(details);
    flushSync(() => t.mock.timers.tick(1));
    assert.equal(club.today, '2027-01-01'); assert.equal(seat().endedReason, 'lapsed');
    await assert.rejects(setPaymentDetails(details), { message: MONEY_ONLY });
    // A permitted, unrelated write must carry the settled seat forward in canonical data.
    let saved!: Promise<void>;
    flushSync(() => {
      saved = setBikeRange('b-13', 200);
      const accepted = source.read();
      assert.equal(accepted.bikes.find(b => b.id === 'b-13')!.rangeKm, 200);
      assert.equal(accepted.positions.find(p => p.id === 'p-19')!.endedOn, '2027-01-01', 'the write itself carries the lapsed seat');
    });
    await saved;
    assert.equal(seat().endedOn, '2027-01-01'); assert.equal(club.data.bikes.find(b => b.id === 'b-13')!.rangeKm, 200);

    const memberView = financesAsSeenBy(source.read(), club.me);
    assert.notDeepEqual(memberView.ledger, source.read().ledger, 'settled member has ledger names to hide');
    assert.deepEqual(club.data.ledger, memberView.ledger);
    assert.deepEqual(club.data.meetingReports, memberView.meetingReports);
    flushSync(() => club.signInAs('m-kerry'));
    assert.equal(club.level, 'family'); assert.ok(club.me);
    const familyView = financesAsSeenBy(forFamily(source.read(), club.me), club.me);
    assert.deepEqual(club.data, { ...familyView, notificationPrefs: null }, 'Family sees their filtered data and own unsaved preferences');

  } finally { root.unmount(); }
});

test('useClubToday re-reads at the next club day and on foreground', () => {
  const hook = read('useClubToday.ts');
  assert.match(hook, /export function useClubToday\(\): string/);
  assert.match(hook, /useEffect\(\(\) => everyClubDay\(setToday\), \[\]\);/, 'a timer for each Melbourne midnight, stopped on unmount');
  assert.match(hook, /AppState\.addEventListener\('change', \(state\) => \{\s*if \(state === 'active'\) setToday\(clubToday\(\)\);/);
  assert.match(hook, /return \(\) => sub\.remove\(\);/);

  // The clock: 11 pm in Melbourne on 3 October 2026, the night summer time starts.
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-10-03T13:00:00.000Z') });
  try {
    const days: string[] = [];
    const stop = everyClubDay((day) => days.push(day));
    mock.timers.tick(3_599_999);
    assert.deepEqual(days, [], 'not before midnight');
    mock.timers.tick(1);
    assert.deepEqual(days, ['2026-10-04'], 'at midnight');
    mock.timers.tick(82_799_999);
    assert.deepEqual(days, ['2026-10-04'], 'the 23-hour day isn’t over yet');
    mock.timers.tick(1);
    assert.deepEqual(days, ['2026-10-04', '2026-10-05'], 'and the next midnight after it');
    stop();
    mock.timers.tick(2 * 90_000_000);
    assert.deepEqual(days, ['2026-10-04', '2026-10-05'], 'stopped');
  } finally {
    mock.timers.reset();
  }

  // Half past midnight on 4 April 2027, the 25-hour day summer time ends.
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2027-04-03T13:30:00.000Z') });
  try {
    const days: string[] = [];
    const stop = everyClubDay((day) => days.push(day));
    mock.timers.tick(88_199_999);
    assert.deepEqual(days, [], 'twenty-four and a half hours on, it’s still the 4th');
    mock.timers.tick(1);
    assert.deepEqual(days, ['2027-04-05']);
    stop();
  } finally {
    mock.timers.reset();
  }
});

test('a failed reload after a settle drops the saved copy', () => {
  const live = read('LiveClubProvider.tsx');
  // reload says whether it failed; a newer load taking over isn't a failure.
  assert.match(live, /const reload = useCallback\(async \(uid: string \| null\): Promise<boolean> => \{/);
  // The day the rows on screen were loaded (or the saved copy saved), so only a stint that has ended
  // since then calls for a reload, and a fresh load of a row the database hasn't closed yet doesn't loop.
  assert.match(live, /loadedOn\.current = melbourneDate\(saved\.savedAt\);/);
  assert.match(live, /loadedOn\.current = loadedDay;/);
  // The decision itself is needsReloadAfterSettle's, tested in src/domain/acting.test.ts.
  const at = live.indexOf('needsReloadAfterSettle(');
  assert.ok(at >= 0, 'live checks whether a settle ends one of the viewer’s own rows');
  const effect = live.slice(at, at + 400);
  assert.match(effect, /^needsReloadAfterSettle\(raw, loadedOn\.current, today, userId\)/);
  assert.match(effect, /reload\(userId\)\.then\(\(loaded\) => \{\s*if \(!loaded\) clubCache\.clear\(\);/);
  assert.match(effect, /\}, \[raw, today, userId, reload\]\);/);
});

test('the club offers every acting action; live checks the settled rows first, the demo runs the writer', () => {
  const context = read('clubContext.ts');
  const live = read('LiveClubProvider.tsx');
  const demo = read('DemoClubProvider.tsx');
  const actions: [string, string, RegExp][] = [
    ['appointActing', 'appoint_acting', /appointActingProblem\(visibleMe, target, chapterId, role, until, why, data, today\)/],
    ['requestCover', 'request_cover', /requestCoverProblem\(visibleMe, data\.positions\.find\(\(p\) => p\.id === positionId\), target, until, why, data, today\)/],
    ['requestActing', 'request_acting', /requestActingProblem\(visibleMe, target, chapterId, role, covers, until, why, data, today\)/],
    ['withdrawActingRequest', 'withdraw_acting_request', /withdrawRequestProblem\(visibleMe, request, data, today\)/],
    ['confirmActing', 'confirm_acting', /confirmActingProblem\(visibleMe, request, data, today\)/],
    ['setActingUntil', 'set_acting_until', /setActingUntilProblem\(visibleMe, position, until, data, today\)/],
    ['openActingVote', 'open_acting_vote', /if \(request\) deny\(openActingVoteProblem\(visibleMe, request, quorum, closesAt, meetingId, data, new Date\(\)\.toISOString\(\)\)\)/],
  ];
  for (const [name, rpc, check] of actions) {
    assert.match(context, new RegExp(`\\n  ${name}: \\(`), `ClubContextValue has ${name}`);
    const body = actionBody(live, name);
    const checked = body.search(check);
    assert.ok(checked >= 0, `live ${name} checks first:\n${body}`);
    const called = body.indexOf(`supabase().rpc('${rpc}'`);
    assert.ok(called > checked, `live ${name} then calls ${rpc}`);
    assert.ok(body.indexOf('await after();') > called, `live ${name} loads again after`);
    assert.match(actionBody(demo, name), new RegExp(`acting\\.${name}\\(fresh\\(\\), `), `the demo's ${name} runs its writer on the latest rows`);
  }
});
