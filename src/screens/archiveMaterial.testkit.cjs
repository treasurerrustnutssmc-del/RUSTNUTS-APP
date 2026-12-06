// Real component trees and archive repositories. React Native hosts and local platform I/O are synthetic.
const React = require('react');
const { Buffer } = require('node:buffer');
const { createRoot } = require('react-dom/client');
const { flushSync } = require('react-dom');
const fs = require('node:fs'),
  path = require('node:path'),
  ts = require('typescript');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const { server, mount, id } = require('../data/archiveProvider.testkit.cjs');
const { randomUUID } = require('node:crypto');
const el = React.createElement;
const compiled = new Map();
function evaluate(relative, deps) {
  const file = path.resolve(relative),
    real = createRequire(file);
  if (!compiled.has(file))
    compiled.set(
      file,
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
    );
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled.get(file))(
    (name) => (name in deps ? deps[name] : name.endsWith('.png') ? 1 : real(name)),
    mod,
    mod.exports,
  );
  return mod.exports;
}
async function fixture(options = {}) {
  const originalFetch = globalThis.fetch,
    remote = server();
  remote.club.members.push({ ...remote.owner, id: id(8) });
  options.prepare?.(remote);
  globalThis.fetch = remote.fetch;
  const provider = mount('live', remote);
  let me = remote.owner,
    component,
    params,
    focused = true,
    nativeState = 'active';
  let callbacks = new Map(),
    navCalls = [],
    mounted = new Map(),
    galleryReads = [],
    savedCalls = 0,
    currentRead = {},
    socialOverride = {};
  const subscribe = (name, fn) => {
    if (!callbacks.has(name)) callbacks.set(name, new Set());
    callbacks.get(name).add(fn);
    return () => callbacks.get(name).delete(fn);
  };
  const emit = (name) => {
    for (const fn of [...(callbacks.get(name) ?? [])]) fn(nativeState);
  };
  const nav = {
    isFocused: () => focused,
    addListener: subscribe,
    navigate: (...args) => navCalls.push(args),
    goBack() {},
    setOptions() {},
  };
  const hooks = { useNavigation: () => nav };
  Object.assign(
    hooks,
    evaluate('node_modules/@react-navigation/core/src/useFocusEffect.tsx', { './useNavigation': hooks }),
  );
  const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: globalThis.window, activeElement: null });
  const box = () =>
    Object.assign(new EventTarget(), {
      ownerDocument: doc,
      nodeType: 1,
      tagName: 'DIV',
      namespaceURI: 'http://www.w3.org/1999/xhtml',
    });
  doc.documentElement = box();
  const root = createRoot(box());
  const edge = (kind, children = false) =>
    function Boundary(props) {
      const key = React.useId();
      React.useLayoutEffect(() => {
        mounted.set(key, { ...props, host: kind });
        return () => mounted.delete(key);
      });
      return children ? props.children : null;
    };
  const pass = ({ children }) => children;
  const ui = Object.fromEntries(
    [
      'Field',
      'Button',
      'Body',
      'Small',
      'H1',
      'H2',
      'Label',
      'Notice',
      'SectionTitle',
      'ConfirmButton',
      'Choices',
      'ListRow',
    ].map((k) => [k, edge(k)]),
  );
  Object.assign(ui, {
    Card: pass,
    Screen: edge('Screen', true),
    Stack: pass,
    Row: pass,
    Ionicons: () => null,
    IconBadge: () => null,
  });
  const host = {
    View: pass,
    // RN's focusable Android ComponentDialog blurs the hosting activity until it is dismissed.
    Modal: function NativeDialog({ children, visible }) {
      React.useEffect(() => {
        if (options.web || !visible) return;
        emit('os/blur');
        return () => emit('os/focus');
      }, [visible]);
      return visible ? children : null;
    },
    BackHandler: { addEventListener: (name, fn) => ({ remove: subscribe(name, fn) }) },
    Text: edge('Text'),
    Pressable: edge('Pressable', true),
    ActivityIndicator: edge('Spinner'),
    StyleSheet: { create: (x) => x },
    Platform: { OS: options.web ? 'web' : 'android' },
    useWindowDimensions: () => ({ width: options.width ?? 390, height: 844, fontScale: options.fontScale ?? 1 }),
    AppState: {
      get currentState() {
        return nativeState;
      },
      addEventListener: (k, fn) => ({ remove: subscribe('os/' + k, fn) }),
    },
    KeyboardAvoidingView: pass,
    RefreshControl: () => null,
    FlatList: (p) =>
      el(
        React.Fragment,
        null,
        p.ListHeaderComponent,
        ...p.data.map((item, index) =>
          el(React.Fragment, { key: p.keyExtractor(item, index) }, p.renderItem({ item, index })),
        ),
        p.ListFooterComponent,
      ),
  };
  function feed(g) {
    return {
      id: g.id,
      kind: g.kind,
      authorId: g.uploadedBy,
      path: g.path,
      createdAt: g.createdAt,
      conversationId: null,
      gallery: { rideId: g.rideId, caption: g.caption },
    };
  }
  const chat = () => ({
    ...provider.chat,
    lookupMedia: async (ref) => {
      const g = remote.gallery.find((x) => x.id === ref.targetId && !x.removedAt);
      return g ? feed(g) : null;
    },
    mediaUrl: async () => 'synthetic-photo',
    rideWall: async () => ({ ride: remote.ride, chatId: null, media: [] }),
  });
  const actualClub = () => ({ me, data: provider.club, today: '2026-12-04', isDemo: false, mode: 'live' });
  const deps = {
    'react-native': host,
    '@react-navigation/native': hooks,
    '@react-navigation/elements': { useHeaderHeight: () => 48 },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'expo-image': { Image: edge('Image') },
    'expo-video': {},
    'expo-crypto': { randomUUID },
    '../data/ClubStore': { useClub: actualClub },
    '../data/chat/ChatProvider': { useChat: chat },
    '../data/social/SocialProvider': { useSocial: () => ({ ...provider.social, ...socialOverride }) },
    '../ui/primitives': ui,
    './primitives': ui,
    '../theme': {
      colors: {},
      type: {},
      space: { sm: 8, md: 12, lg: 16 },
      fonts: {},
      radius: {},
      rideColors: {},
      MAX_CONTENT_WIDTH: 640,
    },
    '../data/saveMedia': {},
    '../data/sitePhotos': { useSitePhotos: () => ({ crew: [] }) },
    '../ui/ChatBits': { useMediaSource: () => 'synthetic-photo', asImage: (s) => s, MediaTile: edge('MediaTile') },
    '../ui/ZoomablePhoto': { ZoomablePhoto: pass },
    '../ui/GallerySearchForm': {},
    './sitePhotos': {},
    '../ui/SaveItemButton': { SaveItemButton: edge('BookmarkButton') },
    '../ui/useSavedContent': {
      useSavedContent: () => {
        savedCalls++;
        throw Error('Unexpected Saved route');
      },
    },
    '../ui/useGalleryCurrentMedia': {
      useGalleryCurrentMedia: (ids) => {
        galleryReads.push(ids);
        return {
          items: remote.gallery.filter((x) => ids.includes(x.id) && !x.removedAt).map(feed),
          guard() {},
          retry() {},
          loading: false,
          error: null,
          ...currentRead,
        };
      },
    },
  };
  // Synthetic Expo cache for staging the ordinary native viewer. File reads still enter through the verified byte port.
  const reviewFiles = new Map();
  if (options.nativeReviewFiles) {
    class Directory {
      constructor(parent, name) {
        this.uri = parent.uri + '/' + name;
      }
      create() {}
      list() {
        return [...reviewFiles.keys()].map((uri) => new File(this, uri.slice(this.uri.length + 1)));
      }
    }
    class File {
      constructor(parent, name) {
        this.uri = parent.uri + '/' + name;
        this.name = name;
      }
      get exists() {
        return reviewFiles.has(this.uri);
      }
      get size() {
        return reviewFiles.get(this.uri)?.length ?? 0;
      }
      create() {
        assert.ok(!this.exists);
        reviewFiles.set(this.uri, Buffer.alloc(0));
      }
      open() {
        let closed = false;
        return {
          writeBytes: async (piece) => {
            assert.ok(!closed);
            if (options.failNativeWrite) throw Error('Synthetic cache write failure');
            reviewFiles.set(this.uri, Buffer.concat([reviewFiles.get(this.uri), piece]));
          },
          close() {
            closed = true;
          },
        };
      }
      delete() {
        assert.ok(this.exists);
        reviewFiles.delete(this.uri);
      }
    }
    deps['expo-file-system'] = {
      File,
      Directory,
      FileMode: { WriteOnly: 'write' },
      Paths: { cache: { uri: 'file:///synthetic-cache' } },
    };
  }
  const scrollCalls = [];
  let beforeLoad = () => {};
  if (options.nativeControls) {
    const nativeView = edge('NativeView', true),
      nativeScroll = edge('ScrollView', true);
    function layoutHost(Boundary) {
      return React.forwardRef(function Host(props, ref) {
        React.useImperativeHandle(
          ref,
          () => ({
            measureLayout(_content, done) {
              done(0, 360);
            },
            scrollTo(p) {
              scrollCalls.push(p);
            },
          }),
          [],
        );
        return el(Boundary, props);
      });
    }
    Object.assign(host, {
      View: layoutHost(nativeView),
      ScrollView: layoutHost(nativeScroll),
      TextInput: edge('TextInput'),
      Keyboard: { isVisible: () => true, addListener: (name, fn) => ({ remove: subscribe(name, fn) }) },
    });
    const realUI = evaluate('src/ui/primitives.tsx', {
      ...deps,
      '@expo/vector-icons': { Ionicons: () => null },
      './noticeHook': { noticeErrors: { report() {} } },
      '../theme': require('../theme.ts'),
    });
    deps['../ui/primitives'] = deps['./primitives'] = realUI;
  } else if (options.realConfirm) {
    const realUI = evaluate('src/ui/primitives.tsx', {
      ...deps,
      '@expo/vector-icons': { Ionicons: () => null },
      './noticeHook': { noticeErrors: { report() {} } },
      '../theme': require('../theme.ts'),
    });
    deps['../ui/primitives'] = deps['./primitives'] = {
      ...ui,
      ConfirmButton: realUI.ConfirmButton,
      Button(props) {
        const confirmation = /^(?:Clear archive details|Clear words and permissions|Withdraw |Unlink |Cancel$)/.test(props.label);
        return el(confirmation ? realUI.Button : ui.Button, props);
      },
    };
  }
  const imageBoundary = edge('Image');
  deps['expo-image'].Image = function TestImage(props) {
    const callback = React.useRef(props.onLoad);
    React.useLayoutEffect(() => {
      callback.current = props.onLoad;
    });
    const uri = props.source?.uri ?? props.source;
    React.useEffect(() => {
      if (!options.delayImage && callback.current) {
        beforeLoad();
        callback.current();
      }
    }, [uri]);
    return el(imageBoundary, props);
  };
  Object.assign(deps, { '../data/galleryYears': {}, '../ui/useArchiveSession': {}, '../ui/GalleryResultCount': {} });
  const screens = { ...evaluate('src/screens/history.tsx', deps), ...evaluate('src/screens/photos.tsx', deps) };
  if (fs.existsSync('src/ui/useArchiveSession.ts')) {
    deps['../ui/useArchiveSession'] = deps['./useArchiveSession'] = evaluate('src/ui/useArchiveSession.ts', deps);
    deps['./photos'] = screens;
    deps['../ui/archivePhotoFigure'] = evaluate('src/ui/archivePhotoFigure.tsx', deps);
    Object.assign(screens, evaluate('src/screens/archiveMaterial.tsx', deps));
  }
  function render() {
    if (component) flushSync(() => root.render(el(component, { route: { params }, navigation: nav })));
  }
  async function settle() {
    for (let i = 0; i < 4; i++) {
      await provider.settle();
      render();
    }
  }
  const all = (k) => [...mounted.values()].filter((x) => x.host === k);
  function contents(value) {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(contents).join('');
    return value?.props ? contents(value.props.children) : '';
  }
  const nativeControl = (label) =>
    all('Pressable').find((row) => (row.accessibilityLabel ?? contents(row.children)) === label);
  const control = (label) => [...mounted.values()].find((x) => (x.accessibilityLabel ?? x.label ?? x.title) === label);
  const find = (label) => {
    const x = control(label) ?? nativeControl(label);
    assert.ok(
      x,
      'Missing control: ' +
        label +
        '; visible: ' +
        [...mounted.values()]
          .map((x) => x.accessibilityLabel ?? x.label ?? x.title ?? x.children)
          .filter((x) => typeof x === 'string')
          .join(' | '),
    );
    return x;
  };
  await settle();
  return {
    remote,
    provider,
    navCalls,
    all,
    control,
    find,
    chat,
    id,
    feed,
    galleryReads,
    scrollCalls,
    reviewFiles,
    beforeImageLoad(fn) {
      beforeLoad = fn;
    },
    nativeControl,
    async hardwareBack() {
      const handled = [...(callbacks.get('hardwareBackPress') ?? [])].reverse().some((handler) => handler());
      await settle();
      return handled;
    },
    async keyboard(height) {
      for (const fn of callbacks.get('keyboardDidShow') ?? []) fn({ endCoordinates: { height } });
      await settle();
    },
    get savedCalls() {
      return savedCalls;
    },
    async show(name, p = {}) {
      assert.ok(screens[name], 'Missing screen ' + name);
      component = screens[name];
      params = p;
      render();
      await settle();
    },
    async select(actor) {
      me = provider.club.members.find((m) => m.id === actor);
      provider.select(actor);
      await settle();
    },
    async press(label) {
      const x = find(label);
      assert.ok(!x.disabled && !x.busy, label + ' disabled');
      flushSync(() => {
        (x.onPress ?? x.onConfirm)();
      });
      await settle();
    },
    async fill(label, value) {
      flushSync(() => find(label).onChangeText(value));
      await settle();
    },
    async choose(label, value) {
      flushSync(() => find(label).onChange(value));
      await settle();
    },
    async refresh() {
      focused = false;
      flushSync(() => emit('blur'));
      focused = true;
      flushSync(() => emit('focus'));
      await settle();
    },
    async blur() {
      focused = false;
      flushSync(() => emit('blur'));
      await settle();
    },
    async focus() {
      focused = true;
      flushSync(() => emit('focus'));
      await settle();
    },
    async os(event) {
      if (event === 'background' || event === 'active') nativeState = event;
      flushSync(() => emit('os/' + (event === 'blur' || event === 'focus' ? event : 'change')));
      await settle();
    },
    async currentMedia(state) {
      currentRead = state;
      await settle();
    },
    async social(state) {
      socialOverride = state;
      await settle();
    },
    settle,
    words() {
      return [...mounted.values()]
        .map((x) =>
          [x.title, x.label, x.value, typeof x.children === 'string' ? x.children : null]
            .filter((x) => typeof x === 'string')
            .join(' '),
        )
        .join('\n');
    },
    close() {
      flushSync(() => root.unmount());
      provider.close();
      globalThis.fetch = originalFetch;
    },
  };
}
module.exports = { fixture, id };
