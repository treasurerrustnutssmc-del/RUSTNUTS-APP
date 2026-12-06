const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const req = require('node:module').createRequire(path.join(process.cwd(), 'package.json'));
const React = req('react'), { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom'), ts = req('typescript');
const el = React.createElement, win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); globalThis.window = win;
const Club = React.createContext(null), Chat = React.createContext(null), Share = React.createContext(null), Nav = React.createContext(null), rendered = new Map();
const pass = ({ children }) => children;
const edge = kind => function Boundary(props) { const id = React.useId(); React.useLayoutEffect(() => { rendered.set(id, { ...props, kind }); return () => rendered.delete(id); }); return null; };
function evaluate(file, deps) { const m = { exports: {} }; const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'exports', 'module', code)(name => name in deps ? deps[name] : name.startsWith('.') ? req(path.resolve(path.dirname(file), name)) : req(name), m.exports, m); return m.exports; }
const rootPath = name => path.join(process.cwd(), 'src', name);
const domain = req(rootPath('domain/gallerySubmission.ts'));
const journalDomain = req(rootPath('domain/galleryUploadJournal.ts'));
const { createGalleryUploadLocalAdapters } = req(rootPath('data/galleryUploadJournal.ts'));
const { diskFixture, id, guard } = req(rootPath('data/galleryUploadLocal.testkit.ts'));
const { createShareInbox } = req(rootPath('domain/shareInbox.ts'));
const focus = evaluate(path.join(process.cwd(), 'node_modules/@react-navigation/core/src/useFocusEffect.tsx'), { './useNavigation': { useNavigation: () => React.useContext(Nav) } });
const ui = Object.fromEntries(['Small', 'Body', 'Notice', 'Button', 'ConfirmButton', 'Field', 'ListRow', 'SectionTitle', 'Toggle', 'Choices'].map(k => [k, edge(k)]));
Object.assign(ui, { Screen: pass, Card: pass, Row: pass, Ionicons: () => null });
const native = { View: pass, Text: edge('Text'), ActivityIndicator: edge('Loading'), KeyboardAvoidingView: pass, Pressable: edge('Pressable'), RefreshControl: edge('Refresh'),
  FlatList: p => el(React.Fragment, null, p.ListHeaderComponent, p.data.map((item, index) => el(React.Fragment, { key: p.keyExtractor(item) }, p.renderItem({ item, index }))), p.ListFooterComponent),
  StyleSheet: { create: x => x }, Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 390, height: 844 }) };
const shared = { 'react-native': native, '@react-navigation/native': { ...focus, useIsFocused: () => React.useContext(Nav).isFocused() },
  '../data/ClubStore': { useClub: () => React.useContext(Club) }, '../data/chat/ChatProvider': { useChat: () => React.useContext(Chat) },
  '../data/shareInbox': { useShareInbox: () => React.useContext(Share) }, '../ui/primitives': ui,
  '../theme': { colors: {}, fonts: {}, space: { lg: 20, xxl: 48 }, type: {}, rideColors: {}, MAX_CONTENT_WIDTH: 640 },
  '../domain/dates': { formatAuDate: x => x }, '../domain/rides': { melbourneDate: x => x } };
const add = evaluate(rootPath('screens/addToGallery.tsx'), { ...shared,
  '../data/chat/media': { pickMedia: async () => [], PickProblem: class extends Error {} },
  './sharedFiles': { PendingShareChoice: edge('PendingShareChoice'), SharedFiles: edge('SharedFiles') },
  './galleryDuplicateReview': { useGalleryDuplicateReview: () => ({ canPublish: () => true, checking: false, reviewed: true, status: 'ready', report: null, keepAll() {} }) },
  '../ui/galleryDuplicateNotice': { GalleryDuplicateNotice: () => null } });
const photos = evaluate(rootPath('screens/photos.tsx'), { ...shared,
  '../data/galleryYears': {}, '../data/social/SocialProvider': {}, '../ui/useArchiveSession': {}, '../ui/GalleryResultCount': { GalleryResultCount: edge('Count') },
  'expo-image': { Image: edge('Image') }, 'expo-video': {}, '@react-navigation/elements': { useHeaderHeight: () => 50 }, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) },
  '../domain/afterRide': {}, '../domain/rideLabels': {}, '../domain/profile': { displayName: x => x.id }, '../data/saveMedia': {}, '../data/sitePhotos': { useSitePhotos: () => ({ crew: [] }) },
  '../ui/ChatBits': { useMediaSource: p => p, asImage: p => p, MediaTile: edge('Tile') }, '../ui/ZoomablePhoto': { ZoomablePhoto: pass },
  '../ui/GallerySearchForm': { GallerySearchForm: () => null }, './sitePhotos': { WebsitePhotosRow: () => null },
  '../domain/memberBookmarks': {}, '../ui/SaveItemButton': {}, '../ui/useSavedContent': {}, '../ui/useGalleryCurrentMedia': {} });
const tick = async () => { await new Promise(r => setImmediate(r)); flushSync(() => {}); };
async function until(predicate) { const limit = Date.now() + 4000; while (!predicate()) { if (Date.now() > limit) throw Error('UI did not settle'); await tick(); } }
const all = kind => [...rendered.values()].filter(r => r.kind === kind), button = label => all('Button').find(r => r.label === label);
const flatten = value => Array.isArray(value) ? value.map(flatten).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const text = () => [...rendered.values()].map(r => [r.title, flatten(r.children)].filter(Boolean).join(' ')).join('\n');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

async function fixture({ saved = true, screen = 'add', sharedBatchId, phase, rideId = null, albumTitle, cachedRide = true } = {}) {
  const disk = await diskFixture(), local = createGalleryUploadLocalAdapters(disk.disk, disk.preparation);
  const namespace = journalDomain.createGalleryUploadNamespace('https://synthetic.invalid', id(1));
  const authority = domain.createGalleryAuthority(); authority.update(namespace.ownerId, true, namespace.project);
  const draftId = id(2), source = await disk.source(), draft = { rideId, albumChosen: true, caption: 'Original saved caption', websiteOk: true, consent: true, requireRecentAlbum: false,
    files: [{ id: id(3), label: 'Original file', media: source }] };
  const calls = { validate: 0, stage: 0, publish: 0, verify: 0, albums: 0, acknowledgement: 0 }, navigation = [];
  let validateWait, verifyWait, focused = true, pause = false;
  const io = { begin: owner => authority.capture(owner), validate: async () => { calls.validate++; await validateWait?.(); }, stage: async () => { throw Error('Wrong uploader'); },
    publish: async attempt => { calls.publish++; return { count: attempt.items.length }; },
    durable: { namespace, ...local, validateRecovery: async check => { check(); calls.verify++; await verifyWait?.(); check(); },
      stage: { ensureObject: async (plan, object, check) => { calls.stage++; await local.files.read(namespace, plan.batchId, object.body, check); return pause ? { kind: 'paused', message: 'Offline' } : { kind: 'present' }; }, cleanupDiscarded: async () => ({ kind: 'complete' }) } } };
  if (saved) {
    const batchId = id(4), prepared = await local.files.prepare(namespace, batchId, draft.files[0], guard);
    let record = await local.journal.seal(journalDomain.createGalleryUploadPlan({ namespace, batchId, draftId, requestId: id(5), createdAt: '2026-12-03T00:00:00.000Z',
      rideId, caption: draft.caption, websiteOk: true, consent: true, requireRecentAlbum: false, files: [prepared], ...(albumTitle === undefined ? {} : { albumTitle }) }), guard);
    if (phase === 'check' || phase === 'confirmed') {
      for (const object of record.plan.objects) { record = await local.journal.checkpoint(record, { kind: 'object-started', path: object.remotePath }, guard); record = await local.journal.checkpoint(record, { kind: 'object-present', path: object.remotePath }, guard); }
      record = await local.journal.checkpoint(record, { kind: 'dispatch' }, guard);
      if (phase === 'confirmed') { record = await local.journal.checkpoint(record, { kind: 'receipt', receipt: { count: 1 } }, guard); await local.journal.cleanupLocal(record, guard); }
    }
    if (phase === 'deletion') await local.journal.prepareDeletion(namespace, id(9), guard);
  }
  const registry = domain.createGalleryRegistry(() => io), session = registry.get(namespace.ownerId, draftId, draft);
  const acknowledge = session.acknowledge;
  session.acknowledge = async () => { calls.acknowledgement++; navigation.push('ack'); return acknowledge(); };
  await registry.hydrate(namespace.ownerId);
  const inbox = createShareInbox(), owner = 'live:owner', club = { me: { id: namespace.ownerId, approval: 'approved', status: 'introduced' }, mode: 'live', isDemo: false,
    today: '2026-12-03', data: { members: [], positions: [], rides: rideId && cachedRide ? [{ id: rideId, title: 'Original Otways Ride', startsAt: '2026-12-02T00:00:00Z', cancelledAt: null }] : [] } };
  const listeners = { focus: new Set(), blur: new Set() };
  const nav = { isFocused: () => focused, addListener: (event, callback) => { listeners[event].add(callback); return () => listeners[event].delete(callback); },
    setParams() {}, navigate: (...args) => navigation.push(['navigate', ...args]), popTo: (...args) => navigation.push(['popTo', ...args]), replace: (...args) => navigation.push(['replace', ...args]) };
  const root = createRoot(container());
  function Bridge() {
    const recovery = React.useSyncExternalStore(registry.subscribe, registry.snapshot, registry.snapshot);
    const chat = { ready: true, blocks: [], reportedMessageIds: [], list: [], galleryRevision: '0', galleryRemoval: { sessionKey: 0 },
      galleryRecovery: { state: recovery, reload: async () => registry.hydrate(namespace.ownerId) }, galleryUnsettled: () => registry.unsettled(namespace.ownerId),
      gallerySession: (id, initial) => registry.get(namespace.ownerId, id, initial), galleryAlbums: async () => { calls.albums++; return []; },
      searchOptions: async () => ({ years: [], rides: [], members: [] }), searchPhotos: async () => ({ items: [], total: 0, nextCursor: null }) };
    const selected = screen === 'photos' ? photos.PhotosScreen : add.AddToGalleryScreen;
    return el(Club.Provider, { value: club }, el(Chat.Provider, { value: chat }, el(Share.Provider, { value: { inbox, owner, state: inbox.snapshot(owner) } }, el(Nav.Provider, { value: nav },
      el(selected, { navigation: nav, route: { params: screen === 'photos' ? {} : { draftId, sharedBatchId } } })))));
  }
  const render = () => flushSync(() => root.render(el(Bridge)));
  render();
  return { disk, local, namespace, registry, session, draft, draftId, calls, navigation, render,
    validate: fn => { validateWait = fn; }, verify: fn => { verifyWait = fn; }, pause: () => { pause = true; },
    blur() { focused = false; flushSync(() => { for (const callback of listeners.blur) callback(); }); render(); },
    async close() { disk.fault(); flushSync(() => root.unmount()); await tick(); await disk.close(); } };
}

const scenarios = {
  async 'uncached-restored-ride'() {
    const h = await fixture({ rideId: id(42), albumTitle: 'Past High Country Ride', cachedRide: false, sharedBatchId: 'inbox-was-destroyed' });
    try { await tick(); assert.ok(text().includes('Past High Country Ride')); assert.equal(text().includes('Selected ride'), false);
      assert.equal(h.calls.albums, 0); assert.equal(h.calls.stage, 0); assert.equal(h.calls.publish, 0);
    } finally { await h.close(); }
  },
  async 'restored-ride'() {
    const h = await fixture({ rideId: id(42), sharedBatchId: 'inbox-was-destroyed' });
    try { await tick(); assert.ok(text().includes('Original Otways Ride')); assert.equal(text().includes('Selected ride'), false);
      assert.equal(h.calls.albums, 0); assert.equal(h.calls.stage, 0); assert.equal(h.calls.publish, 0);
    } finally { await h.close(); }
  },
  async 'blocked-read'() {
    const loading = await fixture({ saved: false, sharedBatchId: 'missing-share' }), wait = deferred(), entered = deferred();
    try {
      loading.disk.fault(async (op, name) => { if (op === 'list' && name.endsWith('/journal')) { entered.resolve(); await wait.promise; } });
      const reading = loading.registry.hydrate(loading.namespace.ownerId); await entered.promise; await tick();
      assert.ok(text().includes('Reading your saved upload')); assert.equal(all('Field').length, 0); assert.equal(text().includes('This share is no longer open'), false);
      assert.equal(loading.calls.stage, 0); assert.equal(loading.calls.publish, 0); wait.resolve(); await reading;
    } finally { wait.resolve(); await loading.close(); }
    for (const kind of ['unreadable', 'quarantined']) {
      const h = await fixture({ saved: false, sharedBatchId: 'missing-share' });
      try {
        const key = await journalDomain.galleryUploadNamespaceKey(h.namespace, h.disk.disk.digestText);
        if (kind === 'unreadable') h.disk.fault((op, name) => { if (op === 'list' && name.endsWith('/journal')) throw Error('Read unavailable'); });
        else { await h.disk.disk.mkdir(`${key}/journal`); await h.disk.disk.writeNew(`${key}/journal/b-0000000001-${id(80)}.json`, '{broken'); }
        await h.registry.hydrate(h.namespace.ownerId); await tick();
        assert.ok(text().includes('Saved upload needs attention')); assert.ok(button('Read saved upload again')); assert.equal(all('Field').length, 0);
        assert.equal(h.calls.stage, 0); assert.equal(h.calls.publish, 0); assert.equal(text().includes('This share is no longer open'), false);
      } finally { await h.close(); }
    }
  },
  async 'restored-share'() {
    const h = await fixture({ sharedBatchId: 'inbox-was-destroyed' });
    try { await tick(); assert.ok(button('Resume upload')); assert.ok(text().includes('Saved on this phone')); assert.equal(text().includes('This share is no longer open'), false);
      assert.equal(h.calls.publish, 0); assert.equal(h.calls.stage, 0); assert.equal(h.calls.albums, 0);
      assert.equal(all('Field').length, 0); assert.ok(text().includes(h.draft.caption)); assert.equal(all('Toggle').length, 0); assert.equal(all('SharedFiles').length, 0);
      assert.ok(all('ListRow').some(row => row.title === 'Original file')); assert.equal(button('From your phone'), undefined);
      h.pause(); button('Resume upload').onPress(); await until(() => h.session.snapshot().error === 'Offline'); assert.equal(h.calls.stage, 1); assert.equal(h.calls.publish, 0);
    } finally { await h.close(); }
  },
  async 'uncertain-check'() {
    const h = await fixture({ phase: 'check', sharedBatchId: 'gone' });
    try { await tick(); assert.ok(button('Check or retry this upload')); assert.ok(text().includes('may complete your Add')); assert.equal(all('ConfirmButton').length, 0);
      assert.equal(h.calls.publish, 0); button('Check or retry this upload').onPress(); await until(() => !!button('View Photos'));
      assert.equal(h.calls.publish, 1); assert.equal(h.calls.stage, 0); assert.equal(h.calls.validate, 0);
    } finally { await h.close(); }
  },
  async 'confirmed-navigation'() {
    const h = await fixture({ phase: 'confirmed', sharedBatchId: 'gone' });
    try { await tick(); assert.ok(button('View Photos')); assert.deepEqual(h.navigation, []); assert.equal(h.calls.publish, 0);
      assert.equal(typeof all('Notice').find(n => n.title === 'Added to the gallery').children, 'string', 'Notice needs one styled text child on native');
      button('View Photos').onPress(); await until(() => h.registry.unsettled(h.namespace.ownerId) === null);
      assert.equal(h.navigation[0][0], 'popTo'); assert.equal(h.navigation[0][1], 'Photos'); assert.equal(h.navigation[1], 'ack'); assert.equal(h.calls.acknowledgement, 1);
      assert.equal(h.calls.publish, 0);
    } finally { await h.close(); }
    const retired = await fixture({ phase: 'confirmed' });
    try { await tick(); const stale = button('View Photos').onPress; retired.blur(); stale(); await tick(); assert.deepEqual(retired.navigation, []); } finally { await retired.close(); }
  },
  async 'cleanup-success'() {
    const h = await fixture();
    try { h.disk.fault((op, name) => { if (op === 'remove' && name.endsWith('-main.jpg')) throw Error('Phone busy'); });
      await h.session.resume(); await tick(); assert.ok(text().includes('Your gallery upload has already succeeded')); assert.ok(button('Finish phone cleanup')); assert.ok(button('View Photos'));
      button('View Photos').onPress(); assert.equal(h.calls.acknowledgement, 0); assert.ok(h.registry.unsettled(h.namespace.ownerId));
      h.disk.fault(); button('Finish phone cleanup').onPress(); await until(() => h.session.snapshot().durable.record.progress.localCleaned);
      await tick(); button('View Photos').onPress(); await until(() => h.registry.unsettled(h.namespace.ownerId) === null); assert.equal(h.calls.publish, 1);
    } finally { await h.close(); }
  },
  async 'account-check'() {
    const h = await fixture({ phase: 'deletion', sharedBatchId: 'missing-inbox' });
    try { await tick(); assert.ok(button('Check account to recover upload')); assert.equal(all('Field').length, 0); assert.equal(text().includes(h.draft.caption), false); assert.equal(h.calls.verify, 0);
      button('Check account to recover upload').onPress(); await until(() => !!button('Resume upload')); assert.equal(h.calls.verify, 1); assert.equal(h.calls.stage, 0); assert.equal(h.calls.publish, 0);
    } finally { await h.close(); }
  },
  async preparing() {
    const h = await fixture({ saved: false }), wait = deferred(), entered = deferred();
    try { await until(() => !!button('Add 1 to Club life') && !button('Add 1 to Club life').disabled);
      h.validate(async () => { entered.resolve(); await wait.promise; }); button('Add 1 to Club life').onPress(); await entered.promise; await tick();
      assert.ok(text().includes('Preparing on your phone')); assert.ok(text().includes('not ready to recover yet')); assert.equal(text().includes('Saved on this phone'), false);
      assert.equal(h.session.snapshot().draft.albumTitle, 'Club life');
      assert.equal(h.calls.stage, 0); assert.equal(h.calls.publish, 0); wait.resolve(); await until(() => !!button('View Photos'));
    } finally { wait.resolve(); await h.close(); }
  },
  async 'photos-row'() {
    const h = await fixture({ screen: 'photos' });
    try { await tick(); const row = all('ListRow').find(r => r.title === 'Saved upload on this phone'); assert.ok(row); row.onPress();
      assert.deepEqual(h.navigation[0], ['navigate', 'AddToGallery', { draftId: h.draftId }]); assert.equal(h.calls.publish, 0); assert.equal(h.calls.stage, 0);
    } finally { await h.close(); }
  },
};
(async () => { const scenario = process.argv[2]; assert.ok(scenarios[scenario]); await scenarios[scenario](); console.log('Gallery upload recovery lifecycle passed:', scenario); })()
  .catch(error => { console.error(error); process.exitCode = 1; });
