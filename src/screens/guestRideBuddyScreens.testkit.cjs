const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const req = require('node:module').createRequire(path.join(process.cwd(), 'package.json'));
const React = req('react'), { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom'), ts = req('typescript');
const el = React.createElement, win = { HTMLIFrameElement: class {} };
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); globalThis.window = win;
const Club = React.createContext(null), Api = React.createContext(null), Nav = React.createContext(null), DemoLifetime = React.createContext(null), rendered = new Map();
const authorityListeners = new Set();
const lifetime = { subscribe: fn => { authorityListeners.add(fn); return () => authorityListeners.delete(fn); } };
const passThrough = ({ children }) => children;
const edge = kind => function Boundary(props) { const id = React.useId(); React.useLayoutEffect(() => { rendered.set(id, { ...props, kind }); return () => rendered.delete(id); }); return null; };
const ui = { Screen: passThrough, Card: passThrough, Body: edge('Body'), Small: edge('Small'), H2: edge('H2'), Notice: edge('Notice'), Button: edge('Button'), ConfirmButton: edge('Confirm'), Field: edge('Field'), Choices: edge('Choices'), Toggle: edge('Toggle') };
let clock = Date.parse('2026-11-01T00:00:00Z'); Date.now = () => clock;
let timerId = 0; const timers = new Map();
const later = (fn, delay, repeat = false) => { const id = ++timerId; timers.set(id, { fn, at: clock + delay, delay, repeat }); return id; };
const cancelTimer = id => timers.delete(id);
const appListeners = { change: new Set(), blur: new Set(), focus: new Set() };
const AppState = { currentState: 'active', addEventListener: (name, fn) => { appListeners[name].add(fn); return { remove: () => appListeners[name].delete(fn) }; } };
const moduleCache = new Map();
let deps;
function evaluate(file, supplied = deps) {
  if (moduleCache.has(file)) return moduleCache.get(file);
  const m = { exports: {} }; moduleCache.set(file, m.exports);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'exports', 'module', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', code)(name => {
    if (name in supplied) return supplied[name];
    const from = require('node:module').createRequire(file);
    const resolved = from.resolve(name);
    return /[\\/]screens[\\/]guestRideBuddy[^\\/]*\.(tsx?|js)$|[\\/]src[\\/](?:theme\.ts|ui[\\/]CharityPlaceWait\.tsx)$/.test(resolved) ? evaluate(resolved) : from(name);
  }, m.exports, m, (fn, delay) => later(fn, delay), cancelTimer, (fn, delay) => later(fn, delay, true), cancelTimer);
  moduleCache.set(file, m.exports); return m.exports;
}
const focus = evaluate(path.join(process.cwd(), 'node_modules/@react-navigation/core/src/useFocusEffect.tsx'), { './useNavigation': { useNavigation: () => React.useContext(Nav) } });
deps = {
  '@react-navigation/native': focus,
  'react-native': { View: passThrough, Text: edge('Text'), StyleSheet: { create: x => x }, AppState, Platform: { select: x => x.web ?? x.default } },
  'expo-image': { Image: edge('Image') },
  'expo-image-picker': { launchImageLibraryAsync: () => pickPhoto() },
  '../data/chat/media': { prepareUpload: async () => ({ file: { bytes: [1, 2, 3] } }) },
  '../data/ClubStore': { useClub: () => React.useContext(Club) },
  '../data/GuestEventPassProvider': { useGuestEventPass: () => React.useContext(Api) },
  '../data/rideInTogether': { listRideIns: async () => [] },
  '../data/homeSafeLifetime': { DemoHomeSafeLifetime: DemoLifetime, LiveHomeSafeLifetime: React.createContext(null) },
  '../ui/primitives': ui, './primitives': ui, '../ui/openLink': { openLink: async () => {} },
  './guestHostRecognition': { GuestHostRecognition: edge('GeneralPhotos'), HostRecognitionEditor: () => null, RecognitionReviewCard: () => null },
  './guestFirstEventChecklist': { GuestFirstEventChecklist: () => null },
};
if (process.argv[2].startsWith('editor-')) deps['./guestHostRecognition'].HostRecognitionEditor = evaluate(path.join(process.cwd(), 'src/screens/guestHostRecognition.tsx')).HostRecognitionEditor;
const { GuestEventPassScreen } = evaluate(path.join(process.cwd(), 'src/screens/guestEventPass.tsx'));
const { GuestMeetupReviewScreen } = evaluate(path.join(process.cwd(), 'src/screens/guestMeetupReview.tsx'));
const { club, member, ride } = req('./src/domain/stage4.testkit.ts');
const { createDemoGuestPassSource, DemoGuestPassSource } = req('./src/data/demoGuestPassSource.ts');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const publication = id(1), selection = id(2), request = id(3), recognition = id(4);
const photo = { id: recognition, description: 'Blue bike', portrait: { id: id(5), width: 800, height: 1000 }, bike: { id: id(6), width: 1200, height: 800 } };
const card = { id: publication, hostName: 'Chosen host name', place: 'Public station', departsAt: '2026-11-07T20:00:00Z', contactText: 'At the sign', recognition: photo };
const original = { reference: id(7), rideId: 'event', expiresAt: '2026-11-16T00:00:00Z', booking: { status: 'reserved', riding: true, pillion: false, guests: 0, partySize: 1, job: null },
  eventStatus: 'on', event: { rideId: 'event', title: 'Synthetic charity ride', startsAt: '2026-11-08T01:00:00Z', endsAt: null, allDay: false, location: 'Official start', cause: 'Cause', about: null, closesOn: null, jobs: [], places: null, placesLeft: null, bookingOpen: true, status: 'on', declarationAvailable: true },
  meetups: [card], meetup: { id: publication, status: 'joined', displayName: 'Chosen guest name', people: 1 }, buddy: { publication, selection } };
const chosenReview = { request, publication, status: 'requested', displayName: 'Chosen guest name', people: 1 };
let currentPass = structuredClone(original), reviewRows = [chosenReview], pictures = [{ ...photo, publicationId: publication, status: 'approved' }];
let readPass = async () => structuredClone(currentPass), readReviews = async () => reviewRows;
let readMeetups = async () => [{ ...card, offerId: 'offer', hostId: 'rider', status: 'approved' }];
let failRequest = false, photoRead = async () => ({ url: 'synthetic-personal-image', expiresAt: new Date(clock + 60000).toISOString() });
const pickedPhoto = { canceled: false, assets: [{ uri: 'local-selected-photo', width: 10, height: 10, fileSize: 12, mimeType: 'image/jpeg' }] };
let pickPhoto = async () => pickedPhoto;
let preparePhoto = async (publication, request) => ({ id: request, width: 10, height: 10 });
const calls = [];
const api = {
  state: (...args) => readPass(...args), join: async (...args) => { calls.push(['join', ...args]); }, forget: async () => { currentPass = null; }, photo: async () => { calls.push(['general-photo']); throw new Error('wrong context'); },
  stateV2: async (...args) => { const pass = await readPass(...args); return pass ? { status: 'ready', view: { kind: 'booking', pass, wait: null } } : { status: 'unavailable' }; },
  pendingActions: () => [],
  review: (...args) => readMeetups(...args), attendees: async () => [],
  recognition: { review: async () => pictures, photo: async (...args) => { calls.push(['member-photo', ...args]); return photoRead(); },
    prepare: async (...args) => { calls.push(['prepare-photo', ...args]); return preparePhoto(...args); },
    propose: async (...args) => { calls.push(['propose-photos', ...args]); } },
  buddy: {
    request: async (rideId, intent) => { calls.push(['request', rideId, { ...intent }]); if (failRequest) throw new Error('Reply lost. Refresh to check your request.'); currentPass.buddy = { ...intent, status: 'requested' }; delete currentPass.buddy.consent; },
    cancel: async (...args) => { calls.push(['cancel', ...args]); currentPass.buddy = { publication, selection, status: 'ended' }; },
    photo: async (...args) => { calls.push(['buddy-photo', ...args]); return photoRead(); },
    review: (...args) => readReviews(...args),
    offer: async (...args) => { calls.push(['offer', ...args]); reviewRows = [{ ...chosenReview, status: 'offered', ...(args[2] ? { recognition: args[2] } : {}) }]; },
    confirm: async (...args) => { calls.push(['confirm', ...args]); reviewRows = reviewRows.map(r => ({ ...r, status: 'confirmed' })); },
    end: async (...args) => { calls.push(['end', ...args]); reviewRows = []; },
  },
};
let source = { isDemo: true, me: member('rider'), data: club({ rides: [ride('event')] }) };
const authoritative = createDemoGuestPassSource(source.data);
const navListeners = { focus: new Set(), blur: new Set() }; let focused = true;
const navigation = { isFocused: () => focused, addListener: (name, fn) => { navListeners[name].add(fn); return () => navListeners[name].delete(fn); }, navigate() {}, goBack() {} };
const all = kind => [...rendered.values()].filter(row => row.kind === kind);
const find = (kind, label) => all(kind).find(row => row.label === label);
const button = label => find('Button', label);
const stringify = value => Array.isArray(value) ? value.map(stringify).join(' ') : React.isValidElement(value) ? stringify(value.props.children) : value == null ? '' : String(value);
const text = () => [...rendered.values()].map(row => `${row.title ?? ''} ${stringify(row.children)}`).join('\n');
const tick = async () => { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); await new Promise(resolve => setImmediate(resolve)); };
async function press(kind, label) { const row = find(kind, label); assert.ok(row, `Missing ${kind}: ${label}\n${text()}`); assert.ok(!row.disabled, `${label} should be enabled`); await (kind === 'Confirm' ? row.onConfirm() : row.onPress()); await tick(); }
async function toggle(label, value) { const row = find('Toggle', label); assert.ok(row, `Missing toggle: ${label}`); row.onChange(value); await tick(); }
async function app(state) { AppState.currentState = state; for (const fn of [...appListeners.change]) fn(state); await tick(); }
async function blur() { focused = false; for (const fn of [...navListeners.blur]) fn(); await tick(); }
async function focusScreen() { focused = true; for (const fn of [...navListeners.focus]) fn(); await tick(); }
async function advance(to) { clock = to; for (const [id, timer] of [...timers]) if (timer.at <= clock) { if (timer.repeat) timer.at = clock + timer.delay; else timers.delete(id); timer.fn(); } await tick(); }
const root = createRoot(container()); let Screen;
function render(which) { Screen = which ?? Screen; flushSync(() => root.render(el(Club.Provider, { value: source }, el(Api.Provider, { value: api }, el(Nav.Provider, { value: navigation }, el(DemoLifetime.Provider, { value: lifetime }, el(DemoGuestPassSource.Provider, { value: authoritative }, el(Screen, { route: { params: { rideId: 'event' } }, navigation })))))))); }
const consent = 'I’m an adult asking for myself';
const hostConsent = 'I’m an adult offering this welcome';

async function guestFlow() {
  currentPass.buddy = undefined; render(GuestEventPassScreen); await tick();
  assert.match(text(), /Booking confirmed/); assert.equal(button('Ask for a ride buddy'), undefined);
  currentPass.buddy = { publication, selection }; await press('Button', 'Refresh pass');
  assert.equal(find('Toggle', consent)?.value, false); assert.equal(button('Ask for a ride buddy')?.disabled, true);
  await toggle(consent, true); failRequest = true; await press('Button', 'Ask for a ride buddy');
  assert.equal(calls.filter(c => c[0] === 'request').length, 1);
  await press('Button', 'Refresh pass'); await toggle(consent, true); failRequest = false;
  await press('Button', 'Check or retry my request');
  const attempts = calls.filter(c => c[0] === 'request'); assert.deepEqual(attempts[0][2], attempts[1][2]);
  assert.match(text(), /asked for a ride buddy/);
  currentPass.buddy = { publication, selection, request, status: 'offered' }; await press('Button', 'Refresh pass');
  assert.match(text(), /organiser confirmation/);
  currentPass.buddy = { publication, selection, request, status: 'confirmed', recognition }; await press('Button', 'Refresh pass');
  assert.match(text(), /Your ride buddy/); assert.match(text(), /Chosen host name/);
  await press('Button', 'Show buddy and bike photos');
  assert.equal(calls.filter(c => c[0] === 'buddy-photo').length, 2); assert.equal(calls.some(c => c[0] === 'general-photo'), false);
  assert.equal(all('Image').length, 2); assert.ok(all('Image').every(image => image.cachePolicy === 'none' && image.recyclingKey.startsWith('buddy:')));
  assert.ok(find('Confirm', 'Leave this meet-up')); assert.ok(find('Confirm', 'Update my party'));
  await press('Confirm', 'End this introduction');
  assert.match(text(), /This introduction has ended/); assert.equal(all('Image').length, 0); assert.equal(currentPass.meetup.status, 'joined');
  assert.match(text(), /Booking confirmed/);
}

async function guestLifecycle() {
  currentPass.buddy = { publication, selection, request, status: 'confirmed', recognition };
  render(GuestEventPassScreen); await tick();
  const releases = []; photoRead = () => new Promise(resolve => { releases.push(resolve); });
  const show = button('Show buddy and bike photos'); assert.ok(show); show.onPress(); await tick();
  await app('background'); assert.doesNotMatch(text(), /Your ride buddy/);
  for (const release of releases) release({ url: 'late-photo', expiresAt: new Date(clock + 60000).toISOString() }); await tick(); assert.equal(all('Image').length, 0);
  photoRead = async () => ({ url: 'current-photo', expiresAt: new Date(clock + 60000).toISOString() });
  await app('active'); assert.match(text(), /Your ride buddy/);
  const staleCancel = find('Confirm', 'End this introduction').onConfirm;
  await blur(); assert.doesNotMatch(text(), /Your ride buddy/); await staleCancel(); assert.equal(calls.some(c => c[0] === 'cancel'), false);
  await focusScreen();
  currentPass.expiresAt = new Date(clock + 5000).toISOString(); await press('Button', 'Refresh pass');
  readPass = () => new Promise(() => {}); await advance(clock + 5000);
  assert.doesNotMatch(text(), /Your ride buddy|Chosen host name/); assert.equal(all('Image').length, 0);
}

async function guestRetryScope() {
  render(GuestEventPassScreen); await tick();
  await toggle(consent, true); failRequest = true; await press('Button', 'Ask for a ride buddy');
  const first = calls.find(c => c[0] === 'request')[2];
  currentPass.buddy = { publication, selection, extra: 'malformed' };
  await press('Button', 'Refresh pass'); assert.match(text(), /Booking confirmed/); assert.equal(button('Ask for a ride buddy'), undefined);
  currentPass.buddy = { publication, selection }; await press('Button', 'Refresh pass');
  await toggle(consent, true); failRequest = false; await press('Button', 'Check or retry my request');
  assert.deepEqual(calls.filter(c => c[0] === 'request').at(-1)[2], first);
  currentPass.buddy = { publication, selection: id(90) }; await press('Button', 'Refresh pass');
  assert.equal(find('Toggle', consent).value, false); await toggle(consent, true); await press('Button', 'Ask for a ride buddy');
  assert.notEqual(calls.filter(c => c[0] === 'request').at(-1)[2].request, first.request);
  currentPass.meetup = null; currentPass.buddy = undefined; await press('Button', 'Refresh pass');
  assert.match(text(), /Join a meet-up to ask for a ride buddy/); assert.match(text(), /Going straight to the start/);
}

async function guestRefresh() {
  render(GuestEventPassScreen); await tick();
  await toggle(consent, true); await press('Button', 'Refresh pass'); assert.equal(find('Toggle', consent).value, false);
  currentPass.buddy = { publication, selection, request, status: 'confirmed', recognition }; await press('Button', 'Refresh pass');
  await press('Button', 'Show buddy and bike photos'); assert.equal(all('Image').length, 2);
  await press('Button', 'Refresh pass'); assert.equal(all('Image').length, 0); assert.ok(button('Show buddy and bike photos'));
}

async function sourceCycle() {
  currentPass.buddy = { publication, selection, request, status: 'confirmed', recognition };
  render(GuestEventPassScreen); await tick();
  const cancel = find('Confirm', 'End this introduction').onConfirm;
  const replies = []; readPass = () => new Promise(resolve => replies.push(resolve));
  authoritative.publish({ ...source.data }); await tick();
  assert.doesNotMatch(text(), /Your ride buddy/); await cancel(); assert.equal(calls.some(c => c[0] === 'cancel'), false);
  authoritative.publish({ ...source.data }); await tick();
  replies[0](structuredClone(currentPass)); await tick(); assert.doesNotMatch(text(), /Your ride buddy/);
  replies[1]({ ...structuredClone(currentPass), buddy: { status: 'ended' } }); await tick();
  assert.match(text(), /This introduction has ended/);
  readPass = async () => structuredClone(currentPass);
  for (const listener of [...authorityListeners]) listener(); await tick(); assert.match(text(), /Your ride buddy/);
  const stale = find('Confirm', 'End this introduction').onConfirm;
  source = { ...source, me: member('sec') }; render(); await tick(); await stale();
  assert.equal(calls.some(c => c[0] === 'cancel'), false);
}

async function memberFlow() {
  render(GuestMeetupReviewScreen); await tick();
  assert.equal(find('Toggle', hostConsent)?.value, false); assert.equal(button('Offer to meet this guest')?.disabled, true);
  assert.equal(find('Toggle', 'Include my approved photos')?.value, false);
  await toggle(hostConsent, true); await press('Button', 'Offer to meet this guest');
  assert.deepEqual(calls.find(c => c[0] === 'offer').slice(1), ['event', request, null, true]);
  source = { ...source, me: member('sec') }; render(); await tick();
  assert.match(text(), /Name-only welcome/); await press('Button', 'Confirm this introduction');
  assert.deepEqual(calls.find(c => c[0] === 'confirm').slice(1), ['event', request, null]);
  await press('Confirm', 'End this introduction'); assert.equal(calls.filter(c => c[0] === 'end').length, 1);
  reviewRows = [{ ...chosenReview, status: 'offered', recognition }]; pictures = [];
  await press('Button', 'Refresh guest meet-ups'); assert.equal(button('Confirm this introduction')?.disabled, true);
  pictures = [{ ...photo, publicationId: publication, status: 'approved' }]; await press('Button', 'Refresh guest meet-ups');
  await press('Button', 'Confirm this introduction'); assert.equal(calls.filter(c => c[0] === 'confirm').at(-1)[3], recognition);
  reviewRows = [chosenReview]; source = { ...source, me: member('rider') }; render(); await tick();
  await toggle(hostConsent, true); await toggle('Include my approved photos', true); await press('Button', 'Offer to meet this guest');
  assert.equal(calls.filter(c => c[0] === 'offer').at(-1)[3], recognition);
}

async function memberLifecycle() {
  render(GuestMeetupReviewScreen); await tick(); assert.match(text(), /Chosen guest name/);
  await app('background'); assert.doesNotMatch(text(), /Chosen guest name/);
  await app('active'); assert.match(text(), /Chosen guest name/);
  const staleOffer = button('Offer to meet this guest').onPress;
  let release; readReviews = () => new Promise(resolve => { release = resolve; });
  button('Refresh guest meet-ups').onPress(); await tick(); await blur(); release([chosenReview]); await tick();
  assert.doesNotMatch(text(), /Chosen guest name/); await staleOffer(); assert.equal(calls.some(c => c[0] === 'offer'), false);
  readReviews = async () => [chosenReview]; source = { ...source, me: member('stranger') }; render(); await focusScreen();
  assert.doesNotMatch(text(), /Chosen guest name/);
  source = { ...source, me: member('rider') }; render(); await tick(); assert.match(text(), /Chosen guest name/);
  await advance(Date.parse(card.departsAt)); assert.doesNotMatch(text(), /Chosen guest name/);
}

async function memberDelayedCutoff() {
  clock = Date.parse(card.departsAt) - 5000;
  let release; readMeetups = () => new Promise(resolve => { release = resolve; });
  render(GuestMeetupReviewScreen); await tick();
  await advance(Date.parse(card.departsAt));
  release([{ ...card, offerId: 'offer', hostId: 'rider', status: 'approved' }]); await tick();
  assert.doesNotMatch(text(), /Chosen guest name/); assert.equal(button('Offer to meet this guest'), undefined);
}

async function optionalMemberReview() {
  readReviews = async () => { throw new Error('unsupported'); };
  render(GuestMeetupReviewScreen); await tick();
  assert.match(text(), /Public station/); assert.match(text(), /Ride buddy requests could not be checked/);
  readReviews = () => new Promise(() => {}); button('Refresh guest meet-ups').onPress(); await tick();
  assert.match(text(), /Public station/); assert.ok(button('Show guest parties'));
  readReviews = async () => [{ ...chosenReview, unexpected: 'no' }]; await press('Button', 'Refresh guest meet-ups');
  assert.doesNotMatch(text(), /Chosen guest name/);
  readReviews = async () => [chosenReview]; await press('Button', 'Refresh guest meet-ups');
  await toggle(hostConsent, true); readReviews = () => new Promise(() => {});
  button('Offer to meet this guest').onPress(); await tick();
  assert.match(text(), /Public station/); assert.equal(button('Show guest parties').disabled, false);
}

async function memberSlotAndPhotoChoice() {
  reviewRows = [chosenReview, { ...chosenReview, request: id(92), status: 'offered', displayName: 'Other requested welcome' }];
  render(GuestMeetupReviewScreen); await tick();
  await toggle(hostConsent, true); assert.equal(button('Offer to meet this guest').disabled, true);
  await press('Button', 'Refresh guest meet-ups'); assert.equal(find('Toggle', hostConsent).value, false);
  // A withdrawn offered pair can become name-only. A newer general pair must not be silently included.
  reviewRows = [{ ...chosenReview, status: 'offered' }]; pictures = [{ ...photo, id: id(93), publicationId: publication, status: 'approved' }];
  source = { ...source, me: member('sec') }; render(); await tick();
  assert.match(text(), /Name-only welcome/); await press('Button', 'Confirm this introduction');
  assert.deepEqual(calls.filter(c => c[0] === 'confirm').at(-1).slice(1), ['event', request, null]);
}

const descriptionField = () => [...rendered].find(([, row]) => row.kind === 'Field' && row.label === 'Bike description');
async function editorRefresh() {
  render(GuestMeetupReviewScreen); await tick();
  const [fieldId, field] = descriptionField(); field.onChangeText('My unsaved blue bike'); await tick();
  await press('Button', 'Choose portrait');
  await advance(clock + 30000);
  assert.equal(descriptionField()[0], fieldId, 'an unchanged periodic read must keep the actual input mounted');
  assert.equal(descriptionField()[1].value, 'My unsaved blue bike'); assert.ok(button('Replace portrait'));
  let finishPicker; pickPhoto = () => new Promise(resolve => { finishPicker = resolve; });
  const picking = button('Choose bike photo').onPress(); await tick(); await advance(clock + 30000);
  finishPicker(pickedPhoto); await picking; await tick(); assert.ok(button('Replace bike photo')); assert.equal(descriptionField()[0], fieldId);
  await toggle('Share these photos with booked guests', true);
  let finishUpload; preparePhoto = (publication, request, kind) => kind === 'portrait' ? new Promise(resolve => { finishUpload = () => resolve({ id: request, width: 10, height: 10 }); }) : Promise.resolve({ id: request, width: 10, height: 10 });
  const uploading = button('Send photos for organiser approval').onPress(); await tick(); await advance(clock + 30000);
  assert.equal(descriptionField()[0], fieldId); finishUpload(); await uploading; await tick();
  const prepared = calls.filter(c => c[0] === 'prepare-photo'), proposed = calls.filter(c => c[0] === 'propose-photos');
  assert.equal(prepared.length, 2); assert.equal(proposed.length, 1);
  assert.deepEqual(proposed[0].slice(3), [prepared[0][2], prepared[1][2], 'My unsaved blue bike', true]);
}

async function editorBoundaries() {
  render(GuestMeetupReviewScreen); await tick();
  descriptionField()[1].onChangeText('Private draft'); await tick(); await press('Button', 'Choose portrait');
  await app('background'); assert.equal(descriptionField(), undefined); assert.equal(all('Image').length, 0);
  await app('active'); assert.equal(descriptionField()[1].value, ''); assert.ok(button('Choose portrait'));
  descriptionField()[1].onChangeText('Old publication'); await tick();
  readMeetups = async () => [{ ...card, hostName: 'Changed approved name', offerId: 'offer', hostId: 'rider', status: 'approved' }];
  await press('Button', 'Refresh guest meet-ups'); assert.equal(descriptionField()[1].value, '');
  let finishPicker; pickPhoto = () => new Promise(resolve => { finishPicker = resolve; });
  const picking = button('Choose portrait').onPress(); await tick();
  authoritative.publish({ ...source.data }); await tick(); finishPicker(pickedPhoto); await picking; await tick();
  assert.ok(button('Choose portrait')); assert.equal(button('Replace portrait'), undefined);
  descriptionField()[1].onChangeText('Expiring draft'); await tick(); readMeetups = () => new Promise(() => {});
  await advance(Date.parse(card.departsAt)); assert.equal(descriptionField(), undefined); assert.equal(all('Image').length, 0);
}

async function memberOfferRetry() {
  let fail = true;
  api.buddy.offer = async (...args) => { calls.push(['uncertain-offer', ...args]); if (fail) throw new Error('Reply lost; refresh and try again.'); reviewRows = [{ ...chosenReview, status: 'offered', recognition: args[2] }]; };
  render(GuestMeetupReviewScreen); await tick();
  await toggle(hostConsent, true); await toggle('Include my approved photos', true); await press('Button', 'Offer to meet this guest');
  await press('Button', 'Refresh guest meet-ups');
  if (find('Toggle', hostConsent)) await toggle(hostConsent, true);
  const retry = button('Check or retry my offer') ?? button('Offer to meet this guest'); assert.ok(retry); await retry.onPress(); await tick();
  const attempts = calls.filter(c => c[0] === 'uncertain-offer'); assert.equal(attempts.length, 2); assert.deepEqual(attempts[1], attempts[0]);
  await press('Button', 'Refresh guest meet-ups'); assert.ok(button('Check or retry my offer'));
  pictures = [{ ...photo, id: id(93), publicationId: publication, status: 'approved' }]; await press('Button', 'Refresh guest meet-ups');
  assert.equal(button('Check or retry my offer').disabled, true); assert.equal(find('Toggle', 'Include my approved photos'), undefined);
  pictures = [{ ...photo, publicationId: publication, status: 'approved' }]; fail = false;
  await press('Button', 'Refresh guest meet-ups'); await press('Button', 'Check or retry my offer');
  assert.deepEqual(calls.filter(c => c[0] === 'uncertain-offer').at(-1), attempts[0]);
  assert.equal(button('Check or retry my offer'), undefined); assert.match(text(), /Waiting for organiser confirmation/);
}

(async () => { try {
  const scenarios = { 'guest-flow': guestFlow, 'guest-lifecycle': guestLifecycle, 'guest-refresh': guestRefresh, 'guest-retry-scope': guestRetryScope, 'source-cycle': sourceCycle,
    'member-flow': memberFlow, 'member-lifecycle': memberLifecycle, 'member-delayed-cutoff': memberDelayedCutoff, 'optional-member-review': optionalMemberReview,
    'member-slot-and-photo-choice': memberSlotAndPhotoChoice, 'editor-refresh': editorRefresh, 'editor-boundaries': editorBoundaries, 'member-offer-retry': memberOfferRetry };
  await scenarios[process.argv[2]](); console.log(`${process.argv[2]} passed`);
} finally { flushSync(() => root.unmount()); }
})().catch(error => { console.error(error); process.exitCode = 1; });
