// Actual React roots and navigation focus effects; replace the native controls, private provider and OS ports.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { flushSync } = require('react-dom');
const { createRequire } = require('node:module');
const { createAlbumExportController } = require('../data/albumExportController.ts');
const { AlbumContentChanged } = require('../domain/albumExport.ts');
const { createAlbumExportLocalContent } = require('../data/albumExportLocalContent.tsx');
const { AlbumDownloadBlocked } = require('../data/albumExportFailures.ts');
const el = React.createElement;
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null, visibilityState: 'visible' });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
doc.documentElement = container();
globalThis.window = win;
globalThis.document = doc;
const Club = React.createContext(null), Chat = React.createContext(null), Nav = React.createContext(null);
const pass = ({ children }) => children;
const compiled = new Map();
function evaluate(filename, deps) {
  const file = path.resolve(filename);
  if (!compiled.has(file)) compiled.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText);
  const module = { exports: {} }, real = createRequire(file);
  new Function('require', 'module', 'exports', compiled.get(file))(name => name in deps ? deps[name] : real(name), module, module.exports);
  return module.exports;
}
const navHook = { useNavigation: () => React.useContext(Nav) };
Object.assign(navHook, evaluate('node_modules/@react-navigation/core/src/useFocusEffect.tsx', { './useNavigation': navHook }));
const tick = async () => { for (let i = 0; i < 4; i++) { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); } };
function fixture({ wall = false, os = 'web', pages = true, missing = [], initialRole = 'full', liveProvider, rideId = 'ride' } = {}) {
  const mounted = new Map(), calls = [], events = new Map(), timers = new Set(), holds = new Map(), rendered = [];
  const state = { owner: 'owner', role: initialRole, identity: 1, revision: 0, native: 'active', focused: true, blocked: false,
    tooLarge: '', zipBytes: 0, clock: 0, navigated: [], disposed: 0, handoffs: 0, backs: 0, fail: '', available: true, galleryRevision: 'stable', routeKey: 0 };
  const route = { params: { rideId } };
  const subscribe = (name, fn) => {
    if (!events.has(name)) events.set(name, new Set());
    events.get(name).add(fn);
    return () => events.get(name).delete(fn);
  };
  const emit = (name, value) => { for (const fn of [...(events.get(name) || [])]) fn(value); };
  const nav = { isFocused: () => state.focused, addListener: subscribe, setOptions() {}, navigate: (...args) => state.navigated.push(args), goBack: () => state.backs++ };
  function edge(kind, includeChildren = false) {
    return function Boundary(props) {
      const id = React.useId();
      if (typeof props.children === 'string') rendered.push(props.children);
      React.useLayoutEffect(() => { mounted.set(id, { ...props, hostType: kind }); return () => mounted.delete(id); });
      return includeChildren ? props.children : null;
    };
  }
  const flatList = p => el(React.Fragment, null, p.ListHeaderComponent, p.data.map((item, index) =>
    el(React.Fragment, { key: p.keyExtractor(item, index) }, p.renderItem({ item, index }))), p.ListFooterComponent);
  const host = { Text: edge('Text'), View: pass, Pressable: edge('Pressable', true), ActivityIndicator: edge('Spinner'),
    AccessibilityInfo: { announceForAccessibility: message => calls.push(message) },
    RefreshControl: edge('Refresh'), KeyboardAvoidingView: pass, FlatList: flatList, StyleSheet: { create: x => x, hairlineWidth: 1 },
    Platform: { OS: os }, useWindowDimensions: () => ({ width: 390, height: 844 }),
    AppState: { get currentState() { return state.native; }, addEventListener: (event, fn) => ({ remove: subscribe('os/' + event, fn) }) } };
  const ui = Object.fromEntries(['H1','H2','Body','Small','Label','Notice','Button','SectionTitle'].map(k => [k, edge(k)]));
  Object.assign(ui, { Screen: pass, Card: pass, Row: pass, Stack: pass, Ionicons: () => null });
  function hold(key) {
    let release;
    const promise = new Promise(r => { release = r; });
    holds.set(key, promise);
    return () => { holds.delete(key); release(); };
  }
  async function at(key) {
    calls.push(key);
    if (state.fail === key) { state.fail = ''; throw Error('synthetic-secret-path'); }
    if (holds.has(key)) await holds.get(key);
  }
  function row(id, createdAt, gallery) {
    return { ref: { kind: gallery ? 'gallery_media' : 'chat_media', targetId: id }, group: { createdAt, id, gallery },
      kind: 'photo', rideId: 'ride', conversationId: gallery ? null : 'chat', messageId: gallery ? null : id, position: 0,
      authorId: gallery ? 'author' : null, caption: gallery ? 'Private caption' : null, path: 'synthetic-secret/' + id };
  }
  const newer = row('new-id','2026-12-03T10:00:00Z',true), older = row('old-id','2026-12-01T10:00:00Z',false);
  let credit = 'Private credit';
  const directoryRows = () => ({ rides: [], members: [{ id: 'author', approval: 'approved', roadName: credit, fullName: 'Full name' }] });
  const directory = createAlbumExportLocalContent(directoryRows());
  function ownerGuard() {
    const id = state.identity;
    if (state.role === 'family') throw new AlbumContentChanged();
    return () => { if (state.identity !== id || state.role === 'family') throw new AlbumContentChanged(); };
  }
  function begin(_ride, screenGuard) {
    const who = ownerGuard(), content = state.revision, facts = directory.capture(_ride);
    const guard = () => { who(); screenGuard(); facts.guard(); if (state.revision !== content) throw new AlbumContentChanged(); };
    guard();
    return { guard,
      retainCredits(ids) { guard(); facts.retainCredits(ids); },
      async readContext(ids) { guard(); facts.watchCredits(ids); await at('context'); guard(); return { context: { mode: 'demo', ownerId: state.owner, approval: 'approved',
        memberStatus: 'full', rideId: 'ride', rideTitle: 'Private ride', rideStartsAt: '2026-12-01T14:00:00Z', rideChatId: 'chat' },
        credits: new Map(ids.map(id => [id, credit])) }; },
      async readPage(before) { await at(before ? 'older' : 'newest'); guard();
        return { before, candidates: before ? [older] : [newer], nextCursor: !before && pages ? newer.group : null }; },
      async readExact(ref) { await at('exact-' + ref.targetId); guard();
        return missing.includes(ref.targetId) ? null : ref.targetId === newer.ref.targetId ? newer : older; },
      async inspectOriginal(item) { facts.watchOriginal(item.authorId); const id = item.ref.targetId; await at('inspect-' + id); guard();
        return { kind: 'demo-bundled', objectId: id, revision: 'r', bytes: state.tooLarge === id ? 52428801 : 3, contentType: 'image/jpeg' }; },
      async acquireOriginal(_item, original) { guard(); return { kind: 'demo-bundled', original, asset: 1 }; },
    };
  }
  const files = { platform: os === 'web' ? 'web' : 'native',
    async openBytes(ticket, guard) { await at('bytes'); guard(); let sent = false;
      const bytes = new Uint8Array(ticket.original.bytes); bytes.set([255,216,255]);
      return { original: ticket.original, expectedBytes: bytes.length, contentType: 'image/jpeg', abort() {}, async close() {},
        async read() { if (sent) { await at('eof'); return null; } sent = true; return bytes; } }; },
    async newSink(guard) { await at('sink'); return { async write() {}, async dispose() {}, async finish(n) {
      state.zipBytes = n; return { bytes: n, async dispose() { state.disposed++; }, async handoff(_name, admit, mark) {
        if (os !== 'web') await at('preflight'); guard(); admit();
        if (state.blocked) throw new AlbumDownloadBlocked();
        mark(); state.handoffs++;
        if (os !== 'web') await at('sheet');
        return os === 'web' ? 'download-requested' : 'share-sheet-closed'; } };
    } }; },
    async canHandoff() { await at('sweep'); return state.available; } };
  const clock = { now: () => state.clock, isoNow: () => '2026-12-04T12:00:00.000Z',
    schedule(delay, run) { const timer = { at: state.clock + delay, run }; timers.add(timer); return () => timers.delete(timer); } };
  const useClub = liveProvider?.useClub ?? (() => React.useContext(Club));
  const useChat = liveProvider?.useChat ?? (() => React.useContext(Chat));
  const deps = { 'react-native': host, '@react-navigation/native': navHook,
    '../data/clubContext': {useClub}, '../data/ClubStore': {useClub}, '../data/chat/ChatProvider': {useChat}, '../data/chat/chatContext': {useChat},
    '../data/albumExportFiles': { createAlbumExportFiles: () => files },
    '../data/albumExportController': { createAlbumExportController: options => createAlbumExportController({ ...options, clock }) },
    '../theme': { colors: {}, type: {}, space: { sm: 8, md: 12, lg: 16, xl: 24 }, fonts: {}, MAX_CONTENT_WIDTH: 640, rideColors: {} },
    '../ui/primitives': ui };
  let screen;
  if (wall) {
    Object.assign(deps, { '../data/galleryYears': {}, '../data/social/SocialProvider': {}, '../ui/useArchiveSession': {}, '../ui/GalleryResultCount': {}, 'expo-image': {}, 'expo-video': {}, '@react-navigation/elements': {useHeaderHeight: () => 48},
      'react-native-safe-area-context': {useSafeAreaInsets: () => ({top: 0, bottom: 0})}, '../data/saveMedia': {}, '../data/sitePhotos': {},
      '../ui/ChatBits': {MediaTile: edge('Tile')}, '../ui/ZoomablePhoto': {}, '../ui/GallerySearchForm': {}, './sitePhotos': {},
      '../ui/SaveItemButton': {}, '../ui/useSavedContent': {}, '../ui/useGalleryCurrentMedia': {} });
    screen = evaluate('src/screens/photos.tsx', deps).RideWallScreen;
  } else screen = evaluate('src/screens/albumExportScreen.tsx', deps).AlbumExportScreen;
  const root = liveProvider ? null : createRoot(container());
  const Screen = () => el(screen, { navigation: nav, route });
  function render() {
    const me = { id: state.owner, approval: 'approved', status: state.role, fullName: 'Member' };
    const club = { me, data: { members: [me], positions: [], rideCalls: [], rides: [] }, today: '2026-12-02', mode: 'demo', isDemo: true };
    const chat = { ready: true, beginAlbumExport: (ride, guard) => begin(ride, guard), galleryRemoval: { begin: ownerGuard, sessionKey: state.identity },
      galleryRevision: state.galleryRevision, albumContentRevision: state.galleryRevision, blocks: [], list: [], reportedMessageIds: [], reportedGalleryIds: [], pages: {},
      async rideWall() { return { ride: {id: 'ride',title: 'Private ride',startsAt: '2026-12-02T10:00:00Z',cancelledAt:'earlier'}, chatId: 'chat',
        media: [{ id: 'vid', kind: 'video', authorId: 'owner', createdAt: '2026-12-01T10:00:00Z' }] }; } };
    flushSync(() => root.render(el(Club.Provider, {value: club}, el(Chat.Provider, {value: chat}, el(Nav.Provider, {value: nav},
      el(Screen, { key: state.routeKey }))))));
  }
  doc.visibilityState = 'visible'; if (root) render();
  const values = () => [...mounted.values()];
  const button = label => values().find(b => b.hostType === 'Button' && b.label === label);
  const checkbox = n => values().filter(p => p.accessibilityRole === 'checkbox')[n];
  return { state, calls, hold, render, button, checkbox, values, tick, rendered, Screen, appState: host.AppState,
    changeCredit(value) { credit = value; directory.publish(directoryRows()); },
    text: () => values().map(p => [p.title, p.label, Array.isArray(p.children) ? p.children.join('') : typeof p.children === 'string' || typeof p.children === 'number' ? p.children : ''].filter(Boolean).join(' ')).join('\n'),
    async tap(label) { const action = button(label); if (!action || action.disabled) throw Error('Missing enabled action: ' + label);
      flushSync(() => { action.onPress(); }); await tick(); },
    async check(n = 0) { flushSync(() => { checkbox(n).onPress(); }); await tick(); },
    time(ms) { state.clock += ms; flushSync(() => { for (const t of [...timers]) if (t.at <= state.clock && timers.delete(t)) t.run(); }); },
    event(name, value) { flushSync(() => { if (name === 'visibility') { doc.visibilityState = value; doc.dispatchEvent(new Event('visibilitychange')); }
      else if (name === 'nav') { state.focused = value; emit(value ? 'focus' : 'blur'); }
      else { if (name === 'change') state.native = value; emit('os/' + name, value); } }); },
    dispose() { if (root) flushSync(() => root.unmount()); doc.visibilityState = 'visible'; },
  };
}
module.exports = { fixture };
