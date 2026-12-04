// Real route, hooks, report source and controllers mounted on synthetic React Native hosts.
const React = require('react'),
  { createRoot } = require('react-dom/client'),
  { flushSync } = require('react-dom');
const { Buffer } = require('node:buffer');
const fs = require('node:fs'),
  path = require('node:path'),
  { createRequire } = require('node:module'),
  ts = require('typescript');
function evaluate(name, deps) {
  const file = path.resolve(name),
    local = createRequire(file),
    out = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
    fileName: file,
  }).outputText;
  new Function('require', 'exports', 'module', js)((k) => (k in deps ? deps[k] : local(k)), out.exports, out);
  return out.exports;
}
const win = { HTMLIFrameElement: class {} };
globalThis.window = win;
async function mount(platform = 'android', largePhoto = false, liveBinding, phoneWidth) {
  const codec = require('jimp-compact');
  const original = largePhoto ? { width: 1600, height: 900 } : { width: 10, height: 20 };
  const pixels = await codec.create(original.width, original.height, 0x505050ff);
  const originalBytes = await pixels.getBufferAsync(codec.MIME_JPEG);
  const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
  const box = () =>
    Object.assign(new EventTarget(), {
      nodeType: 1,
      tagName: 'DIV',
      namespaceURI: 'http://www.w3.org/1999/xhtml',
      ownerDocument: doc,
    });
  doc.documentElement = box();
  const root = createRoot(box());
  const mounted = new Map(),
    events = new Map();
  function edge(kind) {
    return function Host(props) {
      const key = React.useId();
      React.useLayoutEffect(() => {
        mounted.set(key, { kind, ...props });
        return () => mounted.delete(key);
      });
      return React.Children.toArray(props.children).filter(React.isValidElement);
    };
  }
  const ui = Object.fromEntries(
    ['Body', 'Button', 'Card', 'Field', 'H2', 'Label', 'Notice', 'Screen', 'Small'].map((k) => [k, edge(k)]),
  );
  const subscribe = (k, fn) => {
    if (!events.has(k)) events.set(k, new Set());
    events.get(k).add(fn);
    return () => events.get(k).delete(fn);
  };
  let focused = true;
  const nav = { isFocused: () => focused, addListener: subscribe };
  const hooks = { useNavigation: () => nav };
  Object.assign(
    hooks,
    evaluate('node_modules/@react-navigation/core/src/useFocusEffect.tsx', { './useNavigation': hooks }),
  );
  const AppState = {
    currentState: 'active',
    addEventListener: (k, fn) => ({ remove: subscribe('os/' + k, fn) }),
  };
  const me = {
    id: 'keeper',
    chapterId: 'west',
    status: 'full',
    approval: 'approved',
    roadName: 'Scribe',
    fullName: 'Keeper Example',
  };
  const seat = {
    id: 'seat',
    memberId: me.id,
    chapterId: 'west',
    role: 'secretary',
    startedOn: '2019-01-01',
    endedOn: null,
  };
  const club = {
    me,
    mode: 'demo',
    today: '2026-12-04',
    loading: false,
    data: { members: [me], positions: [seat] },
  };
  const event = {
    id: 'entry',
    happenedOn: '2021-03-17',
    precision: 'month',
    title: 'March ride',
    story: 'An autumn ride',
    addedBy: 'keeper',
    archivedAt: null,
  };
  const ref = {
    scope: 'entry',
    galleryId: 'hidden-id',
    historyId: 'entry',
    ownerVersion: 'rev',
    placementVersion: 'link',
  };
  const detail = {
    ...ref,
    caption: 'Before the ride',
    date: { on: '1965-01-01', precision: 'year' },
    time: null,
    source: 'Family album',
    photoCredit: 'Photographer Example',
    account: null,
    accountKind: null,
    narrator: null,
  };
  const secondRef = { ...ref, galleryId: 'second-photo' };
  const secondDetail = { ...detail, ...secondRef, caption: 'After the ride' };
  let selectionLayout = 'single',
    secondAllowed = true,
    denyOnPage = false;
  const pageReads = [];
  let revision = 0,
    allowed = true,
    photoCalls = 0,
    opened = 0,
    shares = 0,
    disposed = 0,
    prior = async () => {},
    closed = async () => {};
  const archive = {
    get revision() {
      return String(revision);
    },
    begin(outer) {
      const token = revision;
      return {
        guard() {
          outer();
          if (token !== revision) throw Error('Retired');
        },
        async page(_query, after) {
          photoCalls++;
          pageReads.push(after ? 'second' : 'first');
          if (denyOnPage) secondAllowed = false;
          const next = {
            scope: 'yearbook',
            year: 2021,
            target: null,
            query: null,
            key: ['2021-03-17', 'entry', 'hidden-id'],
          };
          if (!allowed) return { rows: [], next: null };
          const first = { ref, detail },
            second = { ref: secondRef, detail: secondDetail };
          if (selectionLayout === 'pages')
            return { rows: after ? [second] : [first], next: after ? null : next };
          return { rows: selectionLayout === 'together' ? [first, second] : [first], next: null };
        },
        async checkYearbookEdition(y, digest, refs) {
          return this.check(y, refs);
        },
        async check(y, refs) {
          photoCalls++;
          return allowed && (secondAllowed || refs.every((r) => r.galleryId !== secondRef.galleryId))
            ? refs.map((r) => ({ ...r, ...(r.galleryId === secondRef.galleryId ? secondDetail : detail) }))
            : null;
        },
        async openFigure() {
          photoCalls++;
          return allowed ? { originalBytes: originalBytes.length } : null;
        },
        async readArchiveJpeg() {
          opened++;
          return { bytes: originalBytes, ...original };
        },
      };
    },
  };
  const social = {
    ready: true,
    history: [event],
    honours: [
      {
        id: 'award',
        name: 'Guest',
        memberId: null,
        honour: 'Service',
        year: 2021,
        note: null,
        addedBy: 'keeper',
        archivedAt: null,
      },
    ],
    archive: liveBinding?.archive ?? archive,
  };
  if (liveBinding) {
    Object.assign(me, liveBinding.me);
    club.mode = liveBinding.mode ?? 'live';
    club.data.positions = liveBinding.positions;
    if (liveBinding.annual) {
      club.data.members = liveBinding.annual.members;
      social.history = liveBinding.annual.history;
      social.honours = liveBinding.annual.honours;
    }
  }
  let issuedHtml = '';
  const native = {
    assets: async () => ({ logoSrc: null, fontSrc: null }),
    async prepare(_html, _name, guard, authorize) {
      issuedHtml = _html;
      await prior('prepare');
      guard();
      await authorize();
      return {
        dispose() {
          disposed++;
        },
        async share(g, last, start) {
          await prior('share');
          await last();
          g();
          start?.();
          g();
          shares++;
          await closed();
          g();
        },
      };
    },
  };
  const yearbook = { assets: native.assets, prepareIssue: (i, ...args) => native.prepare(i.html, ...args) };
  const deps = {
    'react-native': { AppState, Platform: { OS: platform } },
    'expo-image': { Image: edge('Image') },
    '@react-navigation/native': hooks,
    '../ui/primitives': ui,
    './primitives': ui,
    '../data/ClubStore': { useClub: () => club },
    '../data/social/SocialProvider': { useSocial: () => social },
    '../data/clubYearReportTransport': { clubYearReportTransport: native },
    '../data/archiveYearbookTransport': { archiveYearbookTransport: yearbook },
    '../data/supabase': {
      supabase: () => ({
        auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      }),
    },
    '../data/clubYearReportLiveSource': {
      createClubYearReportLiveSource: () =>
        liveBinding?.source ??
        require('../data/clubYearReportDemoSource').createClubYearReportDemoSource(
          me.id,
          () => ({
            me,
            positions: club.data.positions,
            members: club.data.members,
            history: social.history,
            honours: social.honours,
            ready: true,
          }),
          { validation: 'yearbook' },
        ),
    },
  };
  if (phoneWidth) {
    const hostButton = ui.Button;
    const { Button } = evaluate('src/ui/primitives.tsx', {
      'react-native': {
        ...deps['react-native'],
        StyleSheet: { create: (value) => value },
        ActivityIndicator: edge('Spinner'),
        Pressable: edge('NativeButton'),
        Text: edge('NativeText'),
        useWindowDimensions: () => ({ width: phoneWidth, height: 844, fontScale: 1.8 }),
      },
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      '@expo/vector-icons': { Ionicons: () => null },
      './noticeHook': { noticeErrors: { report() {} } },
      '../theme': evaluate('src/theme.ts', {
        'react-native': {
          Platform: { OS: platform, select: (options) => options[platform] ?? options.default },
        },
      }),
      ...Object.fromEntries(
        ['member-disc-west', 'member-disc-north', 'member-disc-national', 'member-disc'].map((name) => [
          '../../assets/' + name + '.png',
          1,
        ]),
      ),
    });
    ui.Button = function HostedButton(props) {
      return React.createElement(hostButton, props, React.createElement(Button, props));
    };
  }
  deps['../ui/useArchiveSession'] = evaluate('src/ui/useArchiveSession.ts', deps);
  deps['../ui/archivePhotoFigure'] = evaluate('src/ui/archivePhotoFigure.tsx', deps);
  if (fs.existsSync('src/screens/archiveYearbook.tsx'))
    deps['./archiveYearbook'] = evaluate('src/screens/archiveYearbook.tsx', deps);
  const { HistoryYearReportScreen } = evaluate('src/screens/clubYearReportScreen.tsx', deps);
  const render = () =>
    flushSync(() =>
      root.render(React.createElement(HistoryYearReportScreen, { route: { params: { year: 2021 } } })),
    );
  const settle = async () => {
    await new Promise((r) => setImmediate(r));
    flushSync(() => {});
    await new Promise((r) => setImmediate(r));
    flushSync(() => {});
  };
  const all = () => [...mounted.values()];
  const button = (label) => all().find((p) => p.label === label);
  const emit = (k, value) => {
    for (const f of events.get(k) ?? []) f(value);
  };
  render();
  await settle();
  function captureDecoder() {
    const image = all().find((p) => p.kind === 'Image');
    if (!image) throw Error('Missing scoped image');
    return async (values = {}) => {
      const decoded = await codec.read(Buffer.from(image.source.uri.split(',')[1], 'base64'));
      const { width, height } = decoded.bitmap;
      // Installed Android contain strategy and onLoad report the intrinsic pixels of the decoded drawable.
      const scale =
        platform === 'android' && image.allowDownscaling !== false
          ? Math.min(1, 320 / width, 460 / height)
          : 1;
      const source = {
        url: image.source.uri,
        width: Math.round(width * scale),
        height: Math.round(height * scale),
        mediaType: 'image/jpeg',
        isAnimated: false,
        ...values,
      };
      flushSync(() => image.onLoad({ cacheType: 'none', source }));
      await settle();
    };
  }
  return {
    selectionLayout(value) {
      selectionLayout = value;
    },
    pageReads,
    renameFirst(value) {
      detail.caption = value;
    },
    denySecondOnPage() {
      denyOnPage = true;
    },
    denySecond() {
      secondAllowed = false;
    },
    captureAction(label) {
      const row = button(label);
      if (!row || row.disabled || row.busy) throw Error('Missing action ' + label);
      return row.onPress;
    },
    inspectButton(label) {
      return all().find(
        (p) =>
          p.kind === 'NativeButton' &&
          React.Children.toArray(p.children).some(
            (c) => React.isValidElement(c) && c.props.children === label,
          ),
      );
    },
    captureDecoder,
    html: () => issuedHtml,
    async decodeAll() {
      for (const image of all().filter((p) => p.kind === 'Image')) {
        const { bitmap } = await codec.read(Buffer.from(image.source.uri.split(',')[1], 'base64'));
        flushSync(() =>
          image.onLoad({
            cacheType: 'none',
            source: {
              url: image.source.uri,
              width: bitmap.width,
              height: bitmap.height,
              mediaType: 'image/jpeg',
              isAnimated: false,
            },
          }),
        );
      }
      await settle();
    },
    all,
    button,
    settle,
    club,
    social,
    counts: () => ({ photoCalls, opened, shares, disposed }),
    async press(label, twice = false) {
      const p = button(label);
      if (!p || p.busy || p.disabled)
        throw Error(
          'Unavailable ' +
            label +
            ' in ' +
            all()
              .map((p) => p.label)
              .filter(Boolean),
        );
      flushSync(() => {
        p.onPress();
        if (twice) p.onPress();
      });
      await settle();
    },
    async year(value) {
      flushSync(() => button('Year').onChangeText(value));
      await settle();
    },
    async decode(values) {
      await captureDecoder()(values);
    },
    async change(what) {
      flushSync(() => {
        if (what === 'background') {
          AppState.currentState = 'background';
          emit('os/change', 'background');
        } else if (what === 'blur') emit('os/blur');
        else if (what === 'navigation') {
          focused = false;
          emit('blur');
        } else if (what === 'revoked') allowed = false;
        else if (what === 'relogin') {
          revision++;
          render();
        } else if (what === 'mode') {
          revision++;
          club.mode = 'live';
          render();
        } else if (what === 'local honour') {
          social.honours = social.honours.map((h) => ({ ...h, note: 'Updated honour' }));
          render();
        } else if (what === 'local recorder') {
          club.data.members = club.data.members.map((m) => ({ ...m, roadName: 'Updated recorder' }));
          render();
        } else if (what === 'local story') {
          social.history = social.history.map((h) => ({ ...h, story: 'Updated story' }));
          render();
        } else if (what === 'credit') me.roadName = 'Changed';
        else if (what === 'archive') event.archivedAt = '2026-12-04';
        else if (what === 'expired') seat.actingUntil = '2026-12-03';
      });
      await settle();
    },
    before(fn) {
      prior = fn;
    },
    closeHook(fn) {
      closed = fn;
    },
    close() {
      flushSync(() => root.unmount());
    },
  };
}

/** The child accepts an honour while an older provider render is committing. */
async function demoProviderCommit() {
  const assert = require('node:assert/strict'),
    { randomUUID } = require('node:crypto');
  const infra = require('../data/archiveProvider.testkit.cjs');
  const fixture = infra.server(),
    me = fixture.keeper;
  const {
    DemoArchiveContext,
    DemoArchiveReadContext,
    createDemoArchiveStore,
  } = require('../data/archiveRepositoryDemo');
  const repo = require('../data/archiveRepository');
  const { demoAnnualReport } = require('../data/clubYearReportDemoSource');
  const { yearbookEdition, yearbookSelectionDigest } = require('../domain/archiveYearbook');
  const { SocialContext } = require('../data/social/socialContext'),
    { demoSocialData } = require('../data/social/demoSocialData');
  const { GalleryRemovalHubContext, createGalleryRemovalHub } = require('../data/galleryRemovalContext');
  const { LendingHubProvider } = require('../data/lending/LendingHub'),
    { LostPropertyHubProvider } = require('../data/lostPropertyHub');
  const day = require('../domain/rides').melbourneDate(new Date().toISOString()),
    year = 2021;
  const club = {
    ...fixture.club,
    members: [me],
    positions: [
      {
        id: 'seat-keeper',
        memberId: me.id,
        chapterId: me.chapterId,
        role: 'secretary',
        startedOn: '2019-01-01',
        endedOn: null,
      },
    ],
  };
  const chat = { gallery: [], blocks: [] },
    store = createDemoArchiveStore(randomUUID),
    calls = [];
  let backend,
    lifetime,
    visible,
    phase = 0,
    started = false,
    bReq,
    aReq,
    write,
    probeRead;
  const subs = [];
  const knowledgeShelfSource = require('../data/knowledgeShelf/controller').createUnavailableKnowledgeSource();
  const Provider = evaluate('src/data/social/DemoSocialProvider.tsx', {
    '../archiveRepository': {
      ...repo,
      createArchiveLifetime: () => (lifetime = repo.createArchiveLifetime()),
    },
    '../clubContext': { useClub: () => ({ data: club, me, today: day, knowledgeShelfSource }) },
    '../chat/ChatProvider': {
      useChat: () => ({ blocks: [], albumContentRevision: '1', beginArchivePhotos: () => ({ guard() {} }) }),
    },
    './demoSocialData': { demoSocialData: (d) => ({ ...demoSocialData(d), history: [], honours: [] }) },
  }).DemoSocialProvider;
  // Mount the actual illustrated consumer on the same provider commit as the child write.
  const readEditions = [];
  const nav = { isFocused: () => true, addListener: () => () => {} };
  const hooks = { useNavigation: () => nav };
  Object.assign(
    hooks,
    evaluate('node_modules/@react-navigation/core/src/useFocusEffect.tsx', { './useNavigation': hooks }),
  );
  const sourceModule = require('../data/clubYearReportDemoSource');
  const Host = ({ children }) => React.Children.toArray(children).filter(React.isValidElement);
  const primitives = Object.fromEntries(
    ['Body', 'Button', 'Card', 'H2', 'Label', 'Notice', 'Screen', 'Small'].map((k) => [k, Host]),
  );
  const consumerDeps = {
    'react-native': {
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      Platform: { OS: 'ios' },
    },
    'expo-image': { Image: Host },
    '@react-navigation/native': hooks,
    '../data/ClubStore': { useClub: () => ({ me, data: club, today: day, mode: 'demo', loading: false }) },
    '../data/social/SocialProvider': { useSocial: () => React.useContext(SocialContext) },
    '../data/clubYearReportDemoSource': {
      createClubYearReportDemoSource(...args) {
        const real = sourceModule.createClubYearReportDemoSource(...args);
        return {
          ...real,
          async readEdition(...callArgs) {
            const edition = await real.readEdition(...callArgs);
            readEditions.push(edition.digest);
            return edition;
          },
        };
      },
    },
    '../data/clubYearReportLiveSource': {},
    '../data/archiveYearbookTransport': { archiveYearbookTransport: {} },
    '../ui/archivePhotoFigure': { ArchiveWords: Host },
    '../ui/primitives': primitives,
  };
  consumerDeps['../ui/useArchiveSession'] = evaluate('src/ui/useArchiveSession.ts', consumerDeps);
  const { ArchiveYearbookScreen } = evaluate('src/screens/archiveYearbook.tsx', consumerDeps);
  const storeProbe = {
    ...store,
    bind(...args) {
      backend = store.bind(...args);
      return backend;
    },
  };
  const decide = (req) =>
    backend.call('archive_yearbook_check', { p_request: req }, new AbortController().signal);
  function edition(honours) {
    const data = { me, members: club.members, positions: club.positions, ready: true, history: [], honours };
    const r = demoAnnualReport(me.id, data, year, day, day, true);
    return {
      v: 1,
      year,
      edition: yearbookEdition(r, []).digest,
      selection: yearbookSelectionDigest(year, []),
      pairs: [],
    };
  }
  const input = { id: null, memberId: null, name: 'Fixture keeper', honour: 'Service', year, note: 'A' };
  function Child() {
    const social = React.useContext(SocialContext);
    React.useLayoutEffect(() => {
      visible = social;
      if (!phase || started || !social.honours.length) return;
      const a = social.honours.find((h) => h.note === 'A');
      if (!a) return;
      started = true;
      aReq = edition([a]);
      bReq = edition([{ ...a, note: 'B' }]);
      calls.push('child accepted B');
      write = social.saveHonour({ ...input, id: a.id, note: 'B' });
    });
    return null;
  }
  function Parent({ step }) {
    React.useLayoutEffect(() => {
      if (step && started) {
        calls.push('ancestor observed rendered ' + visible.honours[0].note);
        probeRead = Promise.all([decide(aReq), decide(bReq)]);
      }
    }, [step]);
    return React.createElement(
      Provider,
      { submissions: { pending: () => null } },
      React.createElement(Child),
      React.createElement(ArchiveYearbookScreen, { year, onExit() {} }),
    );
  }
  const doc = Object.assign(new EventTarget(), {
    nodeType: 9,
    defaultView: globalThis.window,
    activeElement: null,
  });
  const box = Object.assign(new EventTarget(), {
    nodeType: 1,
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument: doc,
  });
  doc.documentElement = box;
  const root = createRoot(box);
  const el = React.createElement,
    hub = createGalleryRemovalHub();
  const render = (step) =>
    root.render(
      el(
        LendingHubProvider,
        null,
        el(
          LostPropertyHubProvider,
          null,
          el(
            GalleryRemovalHubContext.Provider,
            { value: hub },
            el(
              DemoArchiveContext.Provider,
              { value: storeProbe },
              el(DemoArchiveReadContext.Provider, { value: () => [chat, club, me] }, el(Parent, { step })),
            ),
          ),
        ),
      ),
    );
  try {
    flushSync(() => render(0));
    visible.archive.begin(() => {});
    const unsubscribe = lifetime.subscribe(() => {
      if (bReq) subs.push(decide(bReq));
    });
    try {
      flushSync(() => {
        void visible.saveHonour(input);
        phase = 1;
        render(1);
      });
      await write;
      assert.deepEqual(calls, ['child accepted B', 'ancestor observed rendered A']);
      const [old, current] = await probeRead;
      assert.equal(old, null);
      assert.equal(current.edition, bReq.edition);
      assert.ok(subs.length > 0);
      assert.ok((await Promise.all(subs)).every((r) => r?.edition === bReq.edition));
      assert.equal(visible.honours[0].note, 'B');
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setImmediate(resolve));
        flushSync(() => {});
      }
      assert.ok(readEditions.includes(bReq.edition), 'mounted yearbook read the accepted B edition');
    } finally {
      unsubscribe();
    }
  } finally {
    flushSync(() => root.unmount());
  }
}

module.exports = { mount, demoProviderCommit };
