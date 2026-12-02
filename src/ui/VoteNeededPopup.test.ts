import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test, type TestContext } from 'node:test';
import React, { act, createElement as el, useId, useLayoutEffect } from 'react';
import { DEMO_DATA } from '../data/demoStory.testkit';
import type { ClubContextValue } from '../data/clubContext';
import type { Member, Vote } from '../domain/types';

const req = createRequire(import.meta.url);
const { createRoot } = req('react-dom/client');
const windowStub = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: windowStub, activeElement: null });
const container = () => Object.assign(new EventTarget(), {
  ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml',
});
Object.assign(doc, { documentElement: container() });
Object.assign(globalThis, { window: windowStub, IS_REACT_ACT_ENVIRONMENT: true });

function substitute(name: string, exports: unknown) {
  const id = req.resolve(name);
  req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}

type Control = {
  children?: React.ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  onPress?: () => void;
};
const rendered = new Map<string, Control>();
function NativeControl(props: Control) {
  const id = useId();
  useLayoutEffect(() => {
    rendered.set(id, props);
    return () => { rendered.delete(id); };
  });
  return React.Children.toArray(props.children).filter(React.isValidElement);
}
const shouldPassChildren = ({ children }: { children?: React.ReactNode }) => children;

function eventSource<T>() {
  const handlers = new Set<(value: T) => unknown>();
  return {
    handlers,
    add(handler: (value: T) => unknown) {
      handlers.add(handler);
      return { remove: () => { handlers.delete(handler); } };
    },
    emit(value: T) {
      return Array.from(handlers, handler => handler(value));
    },
  };
}

const app = eventSource<string>();
const back = eventSource<void>();
const announcements: string[] = [];
const disk = new Map<string, string>();
let read = async (key: string) => disk.get(key) ?? null;
let write = async (key: string, value: string) => { disk.set(key, value); };
let remove = async (key: string) => { disk.delete(key); };
let club: Pick<ClubContextValue, 'mode' | 'me' | 'level' | 'data' | 'loading' | 'authEmail' | 'refresh' | 'castBallot'>;
substitute('../data/ClubStore', { useClub: () => club });
substitute('@react-native-async-storage/async-storage', {
  getItem: (key: string) => read(key),
  setItem: (key: string, value: string) => write(key, value),
  removeItem: (key: string) => remove(key),
});
substitute('@expo/vector-icons', { Ionicons: () => null });
for (const asset of ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc']) {
  substitute('../../assets/' + asset + '.png', asset);
}
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) });
substitute('react-native', {
  AccessibilityInfo: { announceForAccessibility: (message: string) => { announcements.push(message); } },
  AppState: { currentState: 'active', addEventListener: (_name: string, handler: (state: string) => void) => app.add(handler) },
  BackHandler: { addEventListener: (_name: string, handler: () => boolean) => back.add(handler) },
  Platform: { OS: 'android', select: (options: { default: unknown }) => options.default },
  Pressable: NativeControl,
  ScrollView: shouldPassChildren,
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles },
  Text: NativeControl,
  View: shouldPassChildren,
});

function startPopup() {
  delete req.cache[req.resolve('./VoteNeededPopup')];
  delete req.cache[req.resolve('../data/liveVoteSnooze')];
  const { VoteNeededPopup } = req('./VoteNeededPopup') as typeof import('./VoteNeededPopup');
  const { liveVoteSnooze } = req('../data/liveVoteSnooze') as typeof import('../data/liveVoteSnooze');
  return { VoteNeededPopup, liveVoteSnooze };
}
const journalKey = 'vote.snooze.v1';
const persisted = (ownerId: string, day = '2026-10-24', voteIds = ['v-1']) =>
  JSON.stringify({ version: 1, ownerId, day, voteIds });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
const spanner = DEMO_DATA.members.find(m => m.id === 'm-spanner')!;
const chook = DEMO_DATA.members.find(m => m.id === 'm-chook')!;
const first = DEMO_DATA.votes!.find(v => v.id === 'v-1')!;
const second = { ...first, id: 'another-vote', subjectMemberId: 'm-fang' };
const nearMidnight = new Date('2026-10-24T12:59:30Z'); // 23:59:30 AEDT

function fixture(t: TestContext, now = nearMidnight, member: Member | null = spanner, votes = [first]) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now });
  disk.clear();
  announcements.length = 0;
  read = async key => disk.get(key) ?? null;
  write = async (key, value) => { disk.set(key, value); };
  remove = async key => { disk.delete(key); };
  let appProcess = startPopup();
  let started = false;
  let refreshes = 0;
  let casts = 0;
  club = {
    me: member, mode: 'live', level: member ? 'member' : 'public', loading: !member, authEmail: null,
    data: { ...DEMO_DATA, votes },
    refresh: async () => { refreshes++; },
    castBallot: async () => { casts++; },
  };
  const state = eventSource<void>();
  const opened: { name: string; voteId: string }[] = [];
  let screen = 'Home';
  let routes = ['Home', 'Vote'];
  const showScreen = (name: string) => { screen = name; state.emit(); };
  const navigation = {
    isReady: () => true,
    getCurrentRoute: () => ({ name: screen }),
    getRootState: () => ({ routeNames: routes }),
    addListener: (_name: string, handler: () => void) => state.add(handler).remove,
    navigate: (name: string, { voteId }: { voteId: string }) => { opened.push({ name, voteId }); showScreen(name); },
  } as unknown as React.ComponentProps<typeof appProcess.VoteNeededPopup>['navigation'];

  let root: ReturnType<typeof createRoot> | undefined;
  const end = async () => { await act(async () => { root?.unmount(); }); root = undefined; };
  t.after(end);
  const render = async () => {
    root ??= createRoot(container());
    await act(async () => {
      if (!started && club.mode === 'live' && !club.loading) {
        started = true;
        void appProcess.liveVoteSnooze.setOwner(club.me?.id ?? null);
      }
      root!.render(el(appProcess.VoteNeededPopup, { navigation }));
    });
  };
  const authenticate = async (id: string | null) => {
    started = true;
    await act(async () => { void appProcess.liveVoteSnooze.setOwner(id); });
  };
  const restart = async () => {
    await end();
    appProcess = startPopup();
    started = false;
    await render();
  };
  return {
    render, end, opened, authenticate, restart,
    heading: () => Array.from(rendered.values()).find(el => el.accessibilityRole === 'header')?.children,
    control: (name: string) => Array.from(rendered.values()).find(el => el.accessibilityRole === 'button'
      && (el.accessibilityLabel?.startsWith(name) || React.Children.toArray(el.children).some(child =>
        React.isValidElement<Control>(child) && child.props.children === name))),
    patch: async (patch: Partial<typeof club>) => { club = { ...club, ...patch }; await render(); },
    votes: async (votes: Vote[]) => { club = { ...club, data: { ...club.data, votes } }; await render(); },
    foreground: async (now: Date) => { await act(async () => { app.emit('background'); t.mock.timers.setTime(now.getTime()); app.emit('active'); }); },
    tick: async (ms: number) => { await act(async () => { t.mock.timers.tick(ms); }); },
    screen: async (name: string) => { await act(async () => { showScreen(name); }); },
    removeVoteRoute: async () => { routes = ['Home']; await render(); },
    refreshes: () => refreshes,
    casts: () => casts,
  };
}

async function press(h: ReturnType<typeof fixture>, name: string) {
  const button = h.control(name);
  assert.ok(button?.onPress, `Expected the ${name} button`);
  await act(async () => button.onPress!());
}

test('Later keeps the shown vote snoozed on a same-day foreground', async t => {
  const h = fixture(t);
  await h.render();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await press(h, 'Later');
  assert.equal(h.heading(), undefined);
  await h.foreground(new Date(nearMidnight.getTime() + 1000));
  assert.equal(h.heading(), undefined);
  assert.equal(announcements.length, 1);
});

test('Later keeps the shown vote snoozed after a cold remount and storage read', async t => {
  const h = fixture(t);
  await h.render();
  await press(h, 'Later');
  assert.equal(disk.get(journalKey), persisted(spanner.id));
  await h.restart();
  assert.equal(h.heading(), undefined);
  assert.equal(announcements.length, 1);
});

test('a different eligible vote ID can still show after Later', async t => {
  const h = fixture(t);
  await h.render();
  await press(h, 'Later');
  await h.votes([first, second]);
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await press(h, 'Vote now');
  assert.deepEqual(h.opened, [{ name: 'Vote', voteId: second.id }]);
});

test('Vote now opens the existing route, and returning can prompt again', async t => {
  const h = fixture(t);
  await h.render();
  await press(h, 'Vote now');
  assert.equal(h.heading(), undefined);
  assert.deepEqual(h.opened, [{ name: 'Vote', voteId: first.id }]);
  assert.equal(h.casts(), 0);
  assert.equal(disk.size, 0);
  await h.screen('Home');
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
});

test('a cold mount does not flash a stored same-day snooze or clear it while auth is unknown', async t => {
  const h = fixture(t, nearMidnight, null);
  disk.set(journalKey, persisted(spanner.id));
  const entered = deferred(), release = deferred();
  read = async key => {
    entered.resolve();
    await release.promise;
    return disk.get(key) ?? null;
  };

  await h.render();
  assert.equal(disk.get(journalKey), persisted(spanner.id));
  assert.equal(h.heading(), undefined);
  await h.patch({ me: spanner, level: 'member', loading: false });
  await entered.promise;
  assert.equal(h.heading(), undefined);
  assert.deepEqual(announcements, []);
  await act(async () => release.resolve());
  assert.equal(h.heading(), undefined);
  assert.deepEqual(announcements, []);
});

test('next Melbourne midnight brings back a snoozed vote on a minute tick', async t => {
  const h = fixture(t);
  await h.render();
  await press(h, 'Later');
  await h.tick(60_000);
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  assert.equal(disk.get(journalKey), undefined);
});

test('foreground rolls a snooze over after the 23-hour Melbourne daylight-saving day', async t => {
  const beforeDstChange = new Date('2026-10-03T14:00:10Z'); // 00:00:10 AEST on 4 October
  const nextMidnight = new Date('2026-10-04T13:00:10Z'); // 00:00:10 AEDT on 5 October
  const openAcrossDst = { ...first, openedAt: '2026-10-01T00:00:00Z' };
  const h = fixture(t, beforeDstChange, spanner, [openAcrossDst]);
  assert.equal(nextMidnight.getTime() - beforeDstChange.getTime(), 23 * 60 * 60_000);
  await h.render();
  await press(h, 'Later');
  await h.foreground(nextMidnight);
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  assert.equal(h.refreshes(), 1);
});

test('same-day foreground keeps the existing five-minute data-refresh throttle', async t => {
  const start = new Date('2026-10-24T12:00:00Z');
  const h = fixture(t, start);
  await h.render();
  await press(h, 'Later');
  await h.foreground(new Date(start.getTime() + 4 * 60_000));
  assert.equal(h.refreshes(), 0);
  await h.foreground(new Date(start.getTime() + 6 * 60_000));
  assert.equal(h.refreshes(), 1);
  await h.foreground(new Date(start.getTime() + 7 * 60_000));
  assert.equal(h.refreshes(), 1);
  assert.equal(h.heading(), undefined);
});

test('current vote data removes the reminder after voting, closure, ineligibility or removal', async t => {
  const h = fixture(t);
  await h.render();
  for (const changed of [
    [{ ...first, votedIds: [...first.votedIds, spanner.id] }],
    [{ ...first, closedAt: nearMidnight.toISOString(), result: 'lost' as const }],
    [{ ...first, electorIds: first.electorIds.filter(id => id !== spanner.id) }],
    [],
  ]) {
    assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
    await h.votes(changed);
    assert.equal(h.heading(), undefined);
    await h.votes([first]);
  }
});

test('the minute tick also removes a vote whose closing time passes', async t => {
  const h = fixture(t, nearMidnight, spanner, [{ ...first, closesAt: '2026-10-24T13:00:00Z' }]);
  await h.render();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await h.tick(60_000);
  assert.equal(h.heading(), undefined);
});

test('an old delayed journal read does not affect the replacement account or announce a stale vote', async t => {
  const h = fixture(t);
  const entered = deferred(), release = deferred();
  read = async key => {
    const captured = disk.get(key) ?? null;
    read = async nextKey => disk.get(nextKey) ?? null;
    entered.resolve();
    await release.promise;
    return captured;
  };
  disk.set(journalKey, persisted(spanner.id));
  await h.render();
  await entered.promise;
  assert.deepEqual(announcements, []);
  await h.authenticate(chook.id);
  await h.patch({ me: chook });
  assert.equal(h.heading(), undefined);
  await act(async () => release.resolve());
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  assert.equal(announcements.length, 1);
  assert.equal(disk.get(journalKey), undefined);
  await press(h, 'Later');
  assert.equal(disk.get(journalKey), persisted(chook.id));
});

test('lost member data does not clear the journal, and a known sign-out does', async t => {
  const h = fixture(t);
  await h.render();
  await press(h, 'Later');
  await h.patch({ me: null, level: 'public', loading: true });
  assert.equal(disk.get(journalKey), persisted(spanner.id));
  await h.patch({ me: spanner, level: 'member', loading: false });
  assert.equal(h.heading(), undefined);
  await h.authenticate(null);
  await h.patch({ me: null, level: 'public' });
  assert.equal(disk.get(journalKey), undefined);
  assert.equal(h.heading(), undefined);
});

test('malformed reads fail open and a failed disk write still hides the vote immediately', async t => {
  const h = fixture(t);
  disk.set(journalKey, '{partial');
  await h.render();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  assert.equal(disk.get(journalKey), undefined);

  read = async () => { throw new Error('unavailable'); };
  await h.restart();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await h.foreground(new Date(nearMidnight.getTime() + 1000));
  write = async () => { throw new Error('out of storage'); };
  await press(h, 'Later');
  assert.equal(h.heading(), undefined);
  assert.equal(disk.get(journalKey), undefined);
  await h.restart();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
});

test('Android Back snoozes all currently shown votes and leaves later arrivals eligible', async t => {
  const h = fixture(t, nearMidnight, spanner, [first, second]);
  await h.render();
  assert.equal(h.heading(), '2 VOTES NEED YOU');
  assert.match(h.control('Later')?.accessibilityLabel ?? '', /tomorrow if my vote is still needed/i);
  await act(async () => { assert.deepEqual(back.emit(), [true]); });
  assert.equal(h.heading(), undefined);
  assert.equal(back.handlers.size, 0);
  assert.equal(disk.get(journalKey), persisted(spanner.id, '2026-10-24', [first.id, second.id]));
  await h.votes([first, second, { ...second, id: 'third-vote' }]);
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
});

test('protected routes and a missing Vote route suppress the popup and its Back handling', async t => {
  const h = fixture(t);
  await h.render();
  for (const screen of ['Vote', 'LiveRide', 'RunCheckin', 'MediaViewer']) {
    await h.screen(screen);
    assert.equal(h.heading(), undefined);
    assert.equal(back.handlers.size, 0);
  }
  await h.screen('Home');
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await h.removeVoteRoute();
  assert.equal(h.heading(), undefined);
  assert.equal(back.handlers.size, 0);
});

test('demo/review snoozing stays ephemeral and leaves the live journal untouched', async t => {
  const h = fixture(t);
  disk.set(journalKey, persisted(spanner.id));
  await h.render();
  assert.equal(h.heading(), undefined);
  await h.patch({ mode: 'demo' });
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await press(h, 'Later');
  assert.equal(h.heading(), undefined);
  assert.equal(disk.get(journalKey), persisted(spanner.id));
  await h.restart();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
});

test('a cold restart on the next Melbourne date shows the outstanding vote and prunes yesterday', async t => {
  const h = fixture(t);
  await h.render();
  await press(h, 'Later');
  await h.end();
  t.mock.timers.setTime(nearMidnight.getTime() + 60_000);
  await h.restart();
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  assert.equal(disk.get(journalKey), undefined);
});

test('a delayed write from Later finishes before replacing its owner in the mounted popup', async t => {
  const h = fixture(t);
  const entered = deferred(), release = deferred();
  const save = write;
  write = async (key, value) => {
    write = save;
    entered.resolve();
    await release.promise;
    await save(key, value);
  };

  await h.render();
  const retainedLater = h.control('Later')?.onPress;
  assert.ok(retainedLater);
  await press(h, 'Later');
  await entered.promise;
  assert.equal(h.heading(), undefined);
  await h.authenticate(chook.id);
  await h.patch({ me: chook });
  assert.equal(h.heading(), undefined);
  await act(async () => release.resolve());
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  assert.equal(disk.get(journalKey), undefined);
  await act(async () => retainedLater());
  assert.equal(h.heading(), 'YOUR VOTE IS NEEDED');
  await press(h, 'Later');
  assert.equal(disk.get(journalKey), persisted(chook.id));
});
