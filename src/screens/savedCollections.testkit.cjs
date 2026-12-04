// Mount production screens, Saved provider, demo stores, and the two real navigator registrations.
// Only native controls, navigator mechanics, unrelated surfaces and external platform ports are synthetic.
const React = require('react');
const { createRoot } = require('react-dom/client');
const { flushSync } = require('react-dom');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { createRequire } = require('node:module');
const { randomUUID, createHash } = require('node:crypto');
const el = React.createElement;
const win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
doc.documentElement = container();
globalThis.window = win;
globalThis.location = new URL('https://synthetic.invalid/');
const empty = () => null, pass = ({ children }) => children;
const missing = new Proxy({}, { get: (_, k) => k === '__esModule' ? true : empty });
function substitute(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const activeRoute = React.createContext(null), parentHost = React.createContext(null);
let fixture;
function boundary(kind, textOnly = false) {
  return function Host(props) {
    const parent = React.useContext(parentHost), nav = React.useContext(activeRoute);
    const [node] = React.useState(() => ({ children: new Set(), kind }));
    React.useLayoutEffect(() => {
      node.props = props;
      node.nav = nav;
    });
    React.useLayoutEffect(() => {
      (parent ?? fixture.tree).children.add(node);
      return () => (parent ?? fixture.tree).children.delete(node);
    }, [node, parent]);
    return textOnly ? null : el(parentHost.Provider, { value: node }, props.children);
  };
}
const appEvents = new Map();
const native = {
  View: boundary('View'), Text: boundary('Text', true), TextInput: boundary('Input', true),
  Image: boundary('Image', true), ImageBackground: pass, Switch: empty, RefreshControl: empty, ScrollView: pass, KeyboardAvoidingView: pass,
  Pressable: boundary('Pressable'), ActivityIndicator: empty, Platform: { OS: 'web', select: o => o.web ?? o.default },
  useWindowDimensions: () => ({ width: fixture.width, height: 844, scale: 1, fontScale: fixture.fontScale }),
  StyleSheet: { create: s => s, hairlineWidth: 1 },
  AppState: {
    get currentState() { return fixture?.activity ?? 'active'; },
    addEventListener(event, receive) {
      if (!['change','memoryWarning'].includes(event)) throw Error('Unsupported web AppState event ' + event);
      if (!appEvents.has(event)) appEvents.set(event, new Set());
      appEvents.get(event).add(receive);
      return { remove: () => appEvents.get(event).delete(receive) };
    },
  },
};
const FlatHost = boundary('FlatList');
native.FlatList = function List(p) {
  return el(FlatHost, p, p.ListHeaderComponent, p.data.length ? p.data.map((item, index) =>
    el(React.Fragment, { key: p.keyExtractor(item, index) }, p.renderItem({ item, index }))) : p.ListEmptyComponent, p.ListFooterComponent);
};
substitute('react-native', native);
substitute('@expo/vector-icons', { Ionicons: empty });
substitute('react-native-safe-area-context', { useSafeAreaInsets: () => ({ top: 0, bottom: 12, left: 0, right: 0 }) });
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: async (_, value) => Uint8Array.from(createHash('sha256').update(value).digest()).buffer });
const memory = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
substitute('@react-native-async-storage/async-storage', memory);
substitute('../data/reviewMode', { appMode: require('../data/appMode').createAppMode(memory, true), demoSession: { now: (() => { const fixed = new Date('2026-12-04T03:00:00Z'); return () => fixed; })() }, liveDataOn: () => false });
substitute('../data/supabase', {});
substitute('../data/config', {});
substitute('../data/liveRideSource', { bindDemoLive() {} });
substitute('../data/chat/demoMedia', { DEMO_MEDIA: {} });
for (const mod of ['../data/chat/media','../data/guestCharityApi','../data/clearChatNotifications','../data/pushDevice','../data/reportPdfFile','../data/boardFilePick','expo-file-system']) substitute(mod, {});
function intercept(api, names) {
  return { ...api, ...Object.fromEntries(names.map(name => [name, async (...args) => {
    const call = { name, args };
    fixture.calls.push(call);
    const real = () => api[name](...args);
    return fixture.fault ? fixture.fault(call, real) : real();
  }])) };
}
const ordinary = require('../data/memberBookmarksDemo');
substitute('../data/memberBookmarksDemo', { ...ordinary, createDemoBookmarksApi: (...args) =>
  intercept(ordinary.createDemoBookmarksApi(args[0], args[1], () => '2026-12-04T04:00:00Z', args[3]), ['list', 'resolve']) });
const collections = require('../data/savedCollectionsDemo');
substitute('../data/savedCollectionsDemo', { ...collections, createSavedCollectionsDemo: options => {
  const store = collections.createSavedCollectionsDemo(options);
  return { ...store, bind: args => intercept(store.bind(args), ['index','apply','check']) };
} });
const { DemoClubProvider } = require('../data/DemoClubProvider'), club = require('../data/clubContext');
const { ChatProvider } = require('../data/chat/ChatProvider'), chat = require('../data/chat/chatContext');
const { SocialProvider } = require('../data/social/SocialProvider'), social = require('../data/social/socialContext');
const { LendingHubProvider } = require('../data/lending/LendingHub');
const { LostPropertyHubProvider } = require('../data/lostPropertyHub');
const feature = require('../data/MemberBookmarksProvider');
const compiled = new Map();
function evaluate(file, get) {
  const from = createRequire(path.resolve(file));
  if (!compiled.has(file)) compiled.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText);
  const module = { exports: {} };
  new Function('require','exports','module', compiled.get(file))(name => get(name, from), module.exports, module);
  return module.exports;
}
const navHooks = { useNavigation: () => React.useContext(activeRoute) };
require.extensions['.png'] = m => { m.exports = 1; };
// useFocusEffect imports real React and reads only the synthetic screen navigator.
navHooks.useFocusEffect = evaluate('node_modules/@react-navigation/core/src/useFocusEffect.tsx', (n, from) => n === './useNavigation' ? navHooks : from(n)).useFocusEffect;

substitute('@react-navigation/native', navHooks);
const primitives = require('../ui/primitives');
const meUi = { Screen: pass, Card: pass, Row: pass, Flannel: empty, ListRow: primitives.ListRow };
const meBits = new Proxy(meUi, { get: (t,k) => k in t ? t[k] : empty });
function meDeps(n, from) {
  if (n === '../data/ClubStore') return club;
  if (n === '../ui/primitives') return meBits;
  if (n === '../ui/MemberBits') return { sortedPositions: () => [] };
  if (n.startsWith('../domain/') || n.startsWith('react') || n === '../theme') return from(n);
  return missing;
}
const me = evaluate('src/screens/me.tsx', meDeps), family = evaluate('src/screens/family.tsx', meDeps);
substitute('../data/ClubStore', club);
for (const n of ['../ui/ChatBits','../ui/VoiceBits']) substitute(n, missing);
function entries(children) {
  return React.Children.toArray(children).flatMap(child => child.type === React.Fragment ? entries(child.props.children) : [child.props]);
}
function StackNavigator({children}) {
  const h = fixture;
  const [, update] = React.useReducer(n => n + 1, 0);
  React.useLayoutEffect(() => { h.update = update; }, [h, update]);
  const registered = entries(children);
  return h.stack.map(route => {
    const selected = registered.find(p => p.name === route.name);
    if (!selected) throw Error('Unregistered ' + route.name);
    return el(activeRoute.Provider, { value: route.nav, key: route.key },
      el(selected.component, { navigation: route.nav, route }));
  });
}
function TabNavigator({children}) {
  const nav = React.useContext(activeRoute);
  const selected = entries(children).find(p => p.name === 'Me');
  return el(selected.component, { navigation: nav, route: { name: 'Me' } });
}
const rootNav = evaluate('src/navigation/RootNavigator.tsx', (n, from) => {
  if (n === '@react-navigation/native-stack') return { createNativeStackNavigator: () => ({ Navigator: StackNavigator, Screen: empty }) };
  if (n === '@react-navigation/bottom-tabs') return { createBottomTabNavigator: () => ({ Navigator: TabNavigator, Screen: empty }) };
  if (n === '@react-navigation/native') return { ...navHooks, DarkTheme: { colors: {} }, NavigationContainer: pass, createNavigationContainerRef: () => ({ isReady: () => false }) };
  if (n === '../data/ClubStore') return club;
  if (n === '../data/chat/ChatProvider') return chat;
  if (n === '../screens/me') return me;
  if (n === '../screens/family') return family;
  if (n === '../screens/savedItems' || n === '../screens/savedCollections' || n === '../theme' || n.startsWith('react') || n.startsWith('../domain/')) return from(n);
  return missing;
});
async function tick() { for (let i=0; i<6; i++) { await new Promise(r => setImmediate(r)); flushSync(() => {}); } }
async function mount(owner = 'm-torque', width = 390, fontScale = 1) {
  const h = { width, fontScale, activity:'active', tree:{ children:new Set() }, calls:[], stack:[], history:[], update:() => {} };
  fixture = h;
  let serial = 0;
  function route(name, params) {
    const events = new Map();
    const r = { name, params, key: String(++serial), emit: n => { for (const fn of events.get(n) ?? []) fn(); } };
    r.nav = { isFocused: () => h.stack.at(-1) === r, addListener(n, fn) {
      if (!events.has(n)) events.set(n, new Set());
      events.get(n).add(fn);
      return () => events.get(n).delete(fn);
    }, push, navigate: push, goBack: back, popTo(name) { while (h.stack.length > 1 && h.stack.at(-1).name !== name) back(); }, setOptions() {} };
    return r;
  }
  function push(name, params) {
    const previous = h.stack.at(-1);
    h.stack.push(route(name, params));
    h.history.push([name,params]);
    previous?.emit('blur'); h.update();
  }
  function back() {
    if (h.stack.length < 2) return;
    h.stack.pop().emit('blur'); h.stack.at(-1).emit('focus'); h.update();
  }
  h.stack.push(route('Tabs'));
  function Probe() {
    const c = club.useClub(), ch = chat.useChat(), s = feature.useMemberBookmarks(), so = social.useSocial();
    React.useLayoutEffect(() => { Object.assign(h, { club:c, chat:ch, saved:s, social:so }); });
    return c.me && c.me.approval === 'approved' && !c.needsApplication ? el(rootNav.RootNavigator) : null;
  }
  const root = createRoot(container());
  flushSync(() => root.render([LendingHubProvider, LostPropertyHubProvider, DemoClubProvider, ChatProvider, SocialProvider, feature.MemberBookmarksProvider]
    .reduceRight((child, Component) => el(Component, null, child), el(Probe))));
  const signIn = async id => { flushSync(() => h.club.signInAs(id)); await tick(); };
  await signIn(owner);
  function walk(node, result) {
    for (const child of node.children) {
      if (!child.nav || child.nav.isFocused()) result.push(child);
      walk(child, result);
    }
    return result;
  }
  const hosts = () => walk(h.tree, []);
  const nodeText = n => n.kind === 'Text' ? React.Children.toArray(n.props.children).filter(v => typeof v === 'string' || typeof v === 'number').join('') :
    [...n.children].map(nodeText).filter(Boolean).join(' ');
  const controls = () => hosts().filter(n => n.kind === 'Pressable' || n.kind === 'Input').map(n =>
    ({ ...n.props, label:n.props.accessibilityLabel ?? nodeText(n), text:nodeText(n) }));
  const control = label => controls().find(p => p.label === label || p.text === label);
  const tap = async label => {
    const p = control(label);
    if (!p?.onPress || p.disabled) throw Error('Missing enabled control ' + label + ': ' + controls().map(p => p.label));
    flushSync(() => { p.onPress(); }); await tick();
  };
  return Object.assign(h, { hosts, controls, control, tap, tick, signIn,
    text: () => hosts().filter(n => n.kind === 'Text').map(nodeText).join('\n'),
    input: async value => { flushSync(() => control('Collection name').onChangeText(value)); await tick(); },
    back: async () => { flushSync(back); await tick(); },
    push: async (n,p) => { flushSync(() => push(n,p)); await tick(); },
    params: async params => { flushSync(() => { h.stack.at(-1).params = params; h.update(); }); await tick(); },
    activityChange: async value => { flushSync(() => { h.activity = value; for (const fn of appEvents.get('change') ?? []) fn(value); }); await tick(); },
    close: () => flushSync(() => root.unmount()),
  });
}
module.exports = { mount, tick };
