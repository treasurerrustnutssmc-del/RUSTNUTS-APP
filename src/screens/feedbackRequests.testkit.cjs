// Mount the real screen and primitives in React. Replace the native hosts, picker, and data ports.
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const fromScreen = createRequire(module.filename);
const ts = require('typescript');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { flushSync } = require('react-dom');
const { buildDemoData } = require('../data/demoData.ts');
const { demoAnswerFeedback, demoSendFeedback } = require('../data/feedbackData.ts');
const el = React.createElement;
const window = { HTMLIFrameElement: class {} };
const document = Object.assign(new EventTarget(), { nodeType: 9, defaultView: window, activeElement: null });
const container = () => Object.assign(new EventTarget(), {
  ownerDocument: document, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml',
});
document.documentElement = container();
globalThis.window = window;

const compiled = new Map();
function evaluate(path, ports) {
  const file = fromScreen.resolve(path);
  if (!compiled.has(file)) compiled.set(file, ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText);
  const module = { exports: {} };
  const req = createRequire(file);
  new Function('require', 'module', 'exports', compiled.get(file))(name => name in ports ? ports[name] : req(name), module, module.exports);
  return module.exports;
}

class PickProblem extends Error {}
const photo = { uri: 'synthetic:photo', kind: 'photo', width: 50, height: 100, durationMs: null, fileSize: 8, mimeType: 'image/jpeg' };
const tick = async () => {
  await new Promise(resolve => setImmediate(resolve));
  flushSync(() => {});
  await new Promise(resolve => setImmediate(resolve));
  flushSync(() => {});
};
const words = value => Array.isArray(value) ? value.map(words).join('') :
  React.isValidElement(value) ? words(value.props.children) : typeof value === 'string' || typeof value === 'number' ? String(value) : '';

function fixture(livePorts = {}) {
  const seed = buildDemoData(new Date('2026-12-04T00:00:00Z'));
  const approved = seed.members.find(member => member.approval === 'approved' && member.status === 'full');
  const owner = { ...approved, id: 'keeper', fullName: 'Member Keeper', roadName: null };
  const family = { ...approved, id: 'family', fullName: 'Member Family', roadName: null, status: 'family' };
  const positions = [{ id: 'seat', memberId: owner.id, chapterId: null, role: 'nec_chair', startedOn: '2025-01-01', endedOn: null }];
  const details = { appVersion: '1.2.3', build: 'embedded', device: 'Test phone' };
  const nav = { navigate: (screen, params) => navigations.push([screen, params]) };
  const mounted = new Map(), navigations = [], sends = [], picks = [], answers = [], boardNotices = [];
  const state = { member: owner, demo: false, revision: 0, ready: true, loadError: null, feedback: [], refreshes: 0,
    sendGate: async () => {}, pickGate: async () => [photo], refreshGate: async () => { state.loadError = null; } };
  const useClub = () => ({ me: state.member, isDemo: state.demo, data: { ...seed, positions }, today: '2026-12-04' });

  function host(type) {
    return function NativeBoundary(props) {
      const id = React.useId();
      React.useLayoutEffect(() => {
        mounted.set(id, { ...props, type });
        return () => mounted.delete(id);
      });
      return React.Children.toArray(props.children).filter(React.isValidElement);
    };
  }
  const Native = Object.fromEntries(['ActivityIndicator', 'Image', 'ImageBackground', 'Pressable', 'RefreshControl', 'ScrollView', 'Switch', 'Text', 'TextInput', 'View'].map(type => [type, host(type)]));
  Object.assign(Native, {
    Platform: { OS: 'web', select: choices => choices.web ?? choices.default },
    StyleSheet: { create: styles => styles, hairlineWidth: 1 },
    Keyboard: { addListener: () => ({ remove() {} }) },
    Linking: { openURL: async () => {} },
  });
  const theme = evaluate('../theme.ts', { 'react-native': Native });
  const primitives = evaluate('../ui/primitives.tsx', {
    'react-native': Native, '@expo/vector-icons': { Ionicons: () => null }, '../theme': theme,
    '../../assets/member-disc-west.png': 1, '../../assets/member-disc-north.png': 2,
    '../../assets/member-disc-national.png': 3, '../../assets/member-disc.png': 4,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) },
  });
  function useFeedback() {
    const member = state.member, revision = state.revision, demo = state.demo;
    const formScope = { key: JSON.stringify([member?.id, revision, demo]), current: () =>
      !!member && member.id === state.member?.id && state.member.approval === 'approved' && revision === state.revision && demo === state.demo };
    return {
      formScope, details, ready: state.ready, loadError: state.loadError, feedback: state.feedback,
      async refresh() { state.refreshes++; await state.refreshGate(); render(); },
      async send(draft, shot, current) {
        sends.push({ draft, shot, current });
        await state.sendGate();
        if (!formScope.current() || (current && !current())) return;
        state.feedback = demoSendFeedback(state.feedback, { id: member.id, name: member.fullName },
          { ...draft, screenshotPath: null }, details, '2026-12-04T00:00:00Z');
        render();
      },
      async answer(id, status, reply) {
        answers.push({ id, status, reply });
        state.feedback = demoAnswerFeedback(state.feedback, id, status, reply, '2026-12-04T00:01:00Z');
        render();
      },
      async screenshotUrl() { throw Error('No fixture screenshot URL'); },
    };
  }
  const ports = {
    'react-native': Native, '@react-navigation/native': { useNavigation: () => nav },
    '../data/ClubStore': { useClub: livePorts.useClub ?? useClub }, '../theme': theme, '../ui/primitives': primitives,
  };
  const screens = evaluate('./feedback.tsx', {
    ...ports, 'expo-image': { Image: Native.Image },
    '../data/chat/media': { PickProblem, pickMedia: (...args) => { picks.push(args); return state.pickGate(); } },
    '../data/appUpdate': {}, '../data/feedback': {
      useFeedback: livePorts.useFeedback ?? useFeedback, FEEDBACK_SEND_UNCONFIRMED: 'We couldn’t confirm whether it was sent. Check Your feedback before sending again.',
    },
    '../ui/openLink': { openLink: async () => {} },
  });
  const { QuickButtons } = evaluate('./homeCards.tsx', { ...ports, './askClub': { useAskClubOn: () => false } });
  const root = createRoot(container());
  const surfaces = { form: screens.FeedbackScreen, board: screens.AppFeedbackSection, help: screens.FeedbackRow, quick: QuickButtons };
  let shown = 'form';
  function render(surface = shown) {
    shown = surface;
    const child = shown ? el(surfaces[shown], { onDone: message => boardNotices.push(message) }) : null;
    flushSync(() => root.render(livePorts.withClub ? livePorts.withClub(child) : child));
  }
  render();
  const hosts = type => [...mounted.values()].filter(node => node.type === type);
  const textNodes = () => hosts('Text').map(node => words(node.children));
  const control = (role, label) => hosts('Pressable').find(node =>
    node.accessibilityRole === role && (node.accessibilityLabel === label || words(node.children).includes(label)));
  return {
    state, owner, family, photo, navigations, sends, picks, answers, boardNotices, render, tick, hosts, textNodes,
    text: () => textNodes().join('\n'),
    button: label => control('button', label), radio: label => control('radio', label),
    field: label => hosts('TextInput').find(node => node.accessibilityLabel === label),
    dispose: () => flushSync(() => root.unmount()),
  };
}

module.exports = { fixture, PickProblem };
