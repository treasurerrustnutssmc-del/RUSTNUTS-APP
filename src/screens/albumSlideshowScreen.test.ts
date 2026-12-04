// Execute the actual screen with native/data ports replaced; controller and access rules stay real.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

type Element = { type: any; props: any };
const flatten = (tree: any): Element[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(flatten) : [tree, ...flatten(tree.props?.children)];
const words = (tree: any): string => tree == null || typeof tree === 'boolean' ? '' : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree) ? tree.map(words).join('') : words(tree.props?.children);
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

function fixture(live = false, twoPhotos = false, platform = 'android') {
  let index = 0; const slots: any[] = []; const effects: (() => void)[] = []; const layout: (() => void)[] = [];
  let focused = true; let owner = 'owner'; let auth: (() => void) | null = null; const native = new Map<string, (value?: string) => void>();
  const member = { id: 'owner', approval: 'approved', status: 'full', fullName: 'Owner', roadName: 'Owner' };
  let club: any = { me: member, data: { members: [member] }, isDemo: !live, loading: false, loadError: null, refreshError: null, refresh: async () => {} };
  const item: any = { id: 'one', messageId: 'one', conversationId: null, authorId: 'owner', kind: 'photo', position: 0,
    path: 'private-photo', posterPath: null, width: 800, height: 600, durationMs: null, createdAt: '2026-12-01T10:00:00Z', gallery: { rideId: 'ride', caption: 'Private caption' } };
  let available = true; let release: (() => void) | null = null; let pending: Promise<void> | null = null;
  let releaseBytes: (() => void) | null = null; let pendingBytes: Promise<void> | null = null;
  const downloads: RequestInit[] = []; const revoked: string[] = []; let created = 0;
  let chat: any = { ready: true, searchPhotos: async () => ({ items: twoPhotos ? [item, { ...item, id: 'two' }] : [item], total: 500, nextCursor: null }),
    lookupMedia: async (ref: any) => { if (pending) await pending; return available ? { ...item, id: ref.targetId } : null; }, mediaUrl: async () => 'signed-private-photo' };
  const changed = (deps: any[], old?: any[]) => !old || deps.length !== old.length || deps.some((value, at) => !Object.is(value, old[at]));
  const effect = (queue: (() => void)[], fn: () => any, deps: any[]) => {
    const at = index++; const old = slots[at];
    if (!old || changed(deps, old.deps)) queue.push(() => { old?.cleanup?.(); slots[at] = { deps, cleanup: fn() }; });
  };
  const hooks = {
    Fragment: 'Fragment', createElement: (type: any, props: any, ...children: any[]) => ({ type, props: { ...props, children } }),
    useState(initial: any) { const at = index++; if (!(at in slots)) slots[at] = typeof initial === 'function' ? initial() : initial;
      return [slots[at], (value: any) => { slots[at] = typeof value === 'function' ? value(slots[at]) : value; }]; },
    useMemo(fn: () => any, deps: any[]) { const at = index++; if (!slots[at] || changed(deps, slots[at].deps)) slots[at] = { deps, value: fn() }; return slots[at].value; },
    useSyncExternalStore(_subscribe: any, snapshot: any) { return snapshot(); },
    useEffect: (fn: () => any, deps: any[]) => effect(effects, fn, deps),
    useLayoutEffect: (fn: () => any, deps: any[]) => effect(layout, fn, deps),
  };
  const primitives = Object.fromEntries(['Body', 'Button', 'Notice', 'Row', 'Screen', 'Small'].map(name => [name, name]));
  const real = createRequire(new URL('./albumSlideshowScreen.tsx', import.meta.url)); const exports: any = {};
  const require = (name: string) => name === 'react' ? { ...hooks, default: hooks } : name === 'react-native' ? {
    AppState: { currentState: 'active', addEventListener: (event: string, fn: (value?: string) => void) => { native.set(event, fn); return { remove() { native.delete(event); } }; } },
    ActivityIndicator: 'ActivityIndicator', Platform: { OS: platform }, StyleSheet: { create: (value: any) => value, absoluteFill: {} },
    Text: 'Text', View: 'View', useWindowDimensions: () => ({ width: 390, height: 844 }),
  } : name === 'expo-image' ? { Image: 'Image' } : name === 'expo-asset' ? { Asset: { fromModule: () => ({ uri: 'demo-bundled-asset' }) } }
    : name === '../data/albumSlideshowWebMedia' ? { createAlbumSlideshowWebMedia: (resolve: any) => real(name).createAlbumSlideshowWebMedia(resolve, {
      fetch: async (_uri: string, init: RequestInit) => { downloads.push(init); return { ok: true, blob: async () => { if (pendingBytes) await pendingBytes; return new Blob(['synthetic']); } }; },
      create: () => `blob:private-${++created}`, revoke: (uri: string) => { revoked.push(uri); },
    }) } : name === '@react-navigation/native' ? { useIsFocused: () => focused }
    : name === '../data/clubContext' ? { useClub: () => club } : name === '../data/chat/chatContext' ? { useChat: () => chat }
      : name === '../data/reviewMode' ? { demoSession: { now: () => new Date('2026-12-03T00:00:00Z') } }
        : name === '../data/supabase' ? { supabase: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: owner } } }, error: null }),
          onAuthStateChange: (fn: () => void) => { auth = fn; return { data: { subscription: { unsubscribe() { auth = null; } } } }; } } }) }
          : name === '../theme' ? { colors: { ink: '#111010', boneMute: '#96928a' }, space: { sm: 8 }, type: { name: {} } }
            : name === '../ui/primitives' ? primitives : real(name);
  const source = readFileSync(new URL('./albumSlideshowScreen.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  new Function('require', 'exports', compiled)(require, exports);
  const render = (flush = true) => { index = 0; const tree = exports.AlbumSlideshowScreen({ rideId: 'ride', onBack() {} });
    if (flush) { layout.splice(0).forEach(fn => fn()); effects.splice(0).forEach(fn => fn()); } return tree; };
  return { render, downloads, revoked, focused(value: boolean) { focused = value; }, event(name: string, value?: string) { native.get(name)?.(value); },
    hold() { pending = new Promise<void>(resolve => { release = resolve; }); }, release() { pending = null; release?.(); },
    revoke() { club = { ...club, me: { ...member, approval: 'suspended' } }; },
    sourceChanged() { available = false; chat = { ...chat }; },
    authAs(value: string) { owner = value; auth?.(); },
    holdBytes() { pendingBytes = new Promise<void>(resolve => { releaseBytes = resolve; }); },
    releaseBytes() { pendingBytes = null; releaseBytes?.(); },
    dispose() { pending = null; release?.(); pendingBytes = null; releaseBytes?.(); for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('actual screen clears on focus loss before effects and reloads paused on return', async () => {
  const h = fixture(); try {
    h.render(); await tick(); const shown = h.render(); assert.match(words(shown), /Private caption/);
    assert.equal(flatten(shown).find(node => node.type === 'Image')?.props.cachePolicy, 'none');
    assert.match(words(shown), /Photo 1 of 1 on this page/); assert.doesNotMatch(words(shown), /500/);
    h.focused(false); assert.equal(h.render(), null); h.hold(); h.focused(true);
    assert.doesNotMatch(words(h.render()), /Private caption/); await tick(); assert.doesNotMatch(words(h.render()), /Private caption/);
    h.release(); await tick(); assert.match(words(h.render()), /Private caption/);
  } finally { h.dispose(); }
});

test('actual screen hides immediately on known role or source removal changes', async () => {
  for (const kind of ['role', 'source']) {
    const h = fixture(); try {
      h.render(); await tick(); assert.match(words(h.render()), /Private caption/);
      if (kind === 'role') h.revoke(); else h.sourceChanged();
      assert.doesNotMatch(words(h.render()), /Private caption/); await tick(); assert.doesNotMatch(words(h.render()), /Private caption/);
    } finally { h.dispose(); }
  }
});

test('actual screen clears synchronously on Android blur and starts a fresh read on focus', async () => {
  const h = fixture(); try {
    h.render(); await tick(); assert.match(words(h.render()), /Private caption/);
    h.event('blur'); assert.equal(h.render(), null);
    h.hold(); h.event('focus'); assert.doesNotMatch(words(h.render()), /Private caption/);
    h.release(); await tick(); assert.match(words(h.render()), /Private caption/);
  } finally { h.dispose(); }
});

test('live account A-to-B-to-A invalidates an in-flight read even before club context changes', async () => {
  const h = fixture(true); try {
    h.hold(); h.render(); await tick(); h.authAs('different'); h.render(); await tick();
    h.release(); await tick(); assert.doesNotMatch(words(h.render()), /Private caption/);
    h.authAs('owner'); h.hold(); assert.doesNotMatch(words(h.render()), /Private caption/);
    h.release(); await tick(); assert.match(words(h.render()), /Private caption/);
  } finally { h.dispose(); }
});

test('actual screen waits for the photo to load before allowing timed play', async () => {
  const h = fixture(false, true); try {
    h.render(); await tick(); const shown = h.render();
    const play = flatten(shown).find(node => node.type === 'Button' && node.props.label === 'Play · 8 seconds');
    assert.equal(play?.props.disabled, true);
    flatten(shown).find(node => node.type === 'Image')?.props.onLoad();
    assert.equal(flatten(h.render()).find(node => node.type === 'Button' && node.props.label === 'Play · 8 seconds')?.props.disabled, false);
  } finally { h.dispose(); }
});

test('actual web screen only passes a temporary blob URI to Image and revokes it on lifecycle changes', async () => {
  for (const change of ['focus', 'background', 'auth', 'source']) {
    const h = fixture(true, false, 'web'); try {
      h.render(); await tick(); const shown = h.render();
      assert.deepEqual(flatten(shown).find(node => node.type === 'Image')?.props.source, { uri: 'blob:private-1' });
      assert.equal(h.downloads[0].cache, 'no-store');
      if (change === 'focus') { h.focused(false); h.render(); }
      if (change === 'background') h.event('change', 'background');
      if (change === 'auth') h.authAs('different');
      if (change === 'source') { h.sourceChanged(); h.render(); }
      assert.deepEqual(h.revoked, ['blob:private-1'], 'cleanup occurs without waiting for the next network response');
      assert.doesNotMatch(words(h.render()), /Private caption/);
    } finally { h.dispose(); }
  }
});

test('actual web screen aborts late byte loads and photo switches revoke the prior image', async () => {
  const pending = fixture(true, false, 'web'); try {
    pending.holdBytes(); pending.render(); await tick(); assert.equal(pending.downloads.length, 1);
    pending.event('change', 'background'); assert.equal(pending.downloads[0].signal?.aborted, true);
    pending.releaseBytes(); await tick(); assert.equal(pending.render(), null); assert.equal(pending.revoked.length, 0);
  } finally { pending.dispose(); }
  const h = fixture(false, true, 'web'); try {
    h.render(); await tick(); const shown = h.render();
    flatten(shown).find(node => node.type === 'Button' && node.props.label === 'Next')?.props.onPress();
    assert.deepEqual(h.revoked, ['blob:private-1']); await tick(); const next = h.render();
    assert.deepEqual(flatten(next).find(node => node.type === 'Image')?.props.source, { uri: 'blob:private-2' });
    flatten(next).find(node => node.type === 'Image')?.props.onError(); assert.deepEqual(h.revoked, ['blob:private-1', 'blob:private-2']);
  } finally { h.dispose(); }
});

test('native screen keeps its existing Image source and does not use the web byte loader', async () => {
  const h = fixture(); try {
    h.render(); await tick(); assert.deepEqual(flatten(h.render()).find(node => node.type === 'Image')?.props.source, { uri: 'signed-private-photo' });
    assert.equal(h.downloads.length, 0);
  } finally { h.dispose(); }
});

test('web auth invalidation aborts pending blob bytes before club context changes', async () => {
  const h = fixture(true, false, 'web'); try {
    h.holdBytes(); h.render(); await tick(); assert.equal(h.downloads.length, 1);
    h.authAs('different'); assert.equal(h.downloads[0].signal?.aborted, true);
    h.releaseBytes(); await tick(); const after = h.render();
    assert.equal(flatten(after).some(node => node.type === 'Image'), false);
    assert.doesNotMatch(words(after), /Private caption/); assert.equal(h.revoked.length, 0);
  } finally { h.dispose(); }
});

test('web display expiry revokes its blob before the replacement read finishes', async context => {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 3) });
  const h = fixture(false, false, 'web'); try {
    h.render(); await tick(); assert.match(words(h.render()), /Private caption/);
    h.hold(); context.mock.timers.tick(30_000);
    assert.deepEqual(h.revoked, ['blob:private-1']); assert.doesNotMatch(words(h.render()), /Private caption/);
    h.release(); await tick();
  } finally { h.dispose(); }
});
