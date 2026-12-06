const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { Buffer } = require('node:buffer');
const req = require;
const React = req('react');
const { createRoot } = req('react-dom/client');
const { flushSync } = req('react-dom');
const el = React.createElement;
const win = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() });
globalThis.window = win;

const { ClubContext, useClub } = req('../data/clubContext');
const { CharityPlaceWaitRuntime } = req('../data/charityPlaceWaitContext');
const { LiveHomeSafeLifetime } = req('../data/homeSafeLifetime');
const { createGuardedAuthStorage } = req('../data/guardedAuthStorage');
const { club, member, ride } = req('../domain/stage4.testkit');
const { publicGuestEvents } = req('../domain/guestCharity');
const { RIDE_FULL } = req('../domain/charity');
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const rideId = id(1), owner = id(2), replacement = id(3), reference = id(4);
const startsAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
const expiresAt = new Date(Date.now() + 14 * 86_400_000).toISOString();
const eventRide = ride(rideId, { title: 'Charity ride fixture', startsAt, location: 'West service station' });
const party = { riding: true, pillion: false, guests: 0, job: null, notes: '', guestNames: '' };
const helper = { ...party, riding: false, job: 'BBQ' };
const guest = { ...helper, name: 'Helper Guest', email: 'guest@example.test', phone: '' };
const booked = p => ({ status: 'reserved', riding: p.riding, pillion: p.pillion, guests: p.guests, job: p.job, partySize: 1 + Number(p.pillion) + p.guests });
const siteRow = (p, suffix = 19) => ({ ...p, id: id(suffix), rideId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
const memberRow = p => ({ ...p, rideId, memberId: owner, signedAt: new Date().toISOString(), withdrawnAt: null });
const holder = { ...guest, riding: true, job: null };
const settings = { rideId, cause: 'Food relief', about: null, closesOn: null, jobs: [], website: true, places: 1 };
const waiting = (over = {}) => ({ id: id(8), mode: 'new', state: 'waiting', version: 1, places: 1, job: null, reason: null, joinedAt: new Date().toISOString(), ...over });
const terminal = row => ({ ...row, state: 'withdrawn', version: 2, places: null, job: null });
let occurrence, memberBooking = null, memberWait = null, guestBooking = null, guestWait = null;
let mineFailed = false, v2Failed = false, feedFailed = false, forceFull = false, helperContextUnavailable = false;
let refreshClubFixture = async () => {};
let memberFits = false, duplicateGuestEmail = '', remotePlaces;
let pendingPassRead, pendingGuestWait, pendingDecision, pendingPromotion, pendingBook, contextToken = 'a'.repeat(64);
let bookUndelivered = false, promotionOutcome = 'promoted', legacyReadFailed = false;
let revoked = false, expired = false, declarationAvailable = true, buddy = null, meetup = null, meetups = [];
let queue = { items: [], confirmed: [], nextCursor: null, nextConfirmedCursor: null, check: { state: 'notRequested' } };
let queueResponse = () => queue;
let session = 1, sid = id(100);
let actor = owner;
let width = 390, height = 844;
const sourceListeners = new Set(), identityListeners = new Set();
const calls = [], nav = [], layout = [];
const source = { isDemo: false, mode: 'live', today: new Date().toISOString().slice(0, 10),
  data: club({ members: [member(owner), member(replacement)], positions: [], rides: [eventRide], charityRides: [settings],
    charitySignups: [], websiteSignups: [siteRow(holder)] }), me: member(owner),
  listGuestCharityEvents: async () => {
    if (feedFailed) throw new Error('Public feed offline');
    return events();
  },
  refresh: options => refreshClubFixture(options),
  signUpCharity: async (id, p) => {
    calls.push(['normal-member', p]);
    if (forceFull) throw new Error(RIDE_FULL);
    memberBooking = p;
    update({ charitySignups: [memberRow(p)] });
  },
  withdrawCharity: async () => { memberBooking = null; update({ charitySignups: [] }); },
};
const events = () => publicGuestEvents(source.data, new Date().toISOString(), new Set(declarationAvailable ? [rideId] : []));
const startAuth = () => ({
  user: { id: actor },
  access_token: [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: actor, session_id: sid })).toString('base64url'), 'eA'].join('.'),
  expires_at: Math.floor(Date.now() / 1000) + 3600,
});
const storage = createGuardedAuthStorage({ getItem: () => null, setItem() {}, removeItem() {} }, 'auth');
storage.observeAuthSession(startAuth());
const runtime = { read: () => source.data, owner: () => actor, session: () => session, source: () => source.data, newId: randomUUID };
const lifetime = {
  subscribe: fn => { sourceListeners.add(fn); return () => sourceListeners.delete(fn); },
  subscribeIdentity: fn => { identityListeners.add(fn); return () => identityListeners.delete(fn); },
  onErase: () => () => {}, identityRevision: () => session, revision: () => session, owns: who => who === actor,
};
function stub(name, exports) {
  const file = req.resolve(name);
  req.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const rendered = new Map();
const artificialFocus = [];
const CardTitle = React.createContext(null);
const edge = kind => function Boundary(props) {
  const id = React.useId();
  const cardTitle = React.useContext(CardTitle);
  React.useLayoutEffect(() => { rendered.set(id, { ...props, kind, cardTitle }); return () => rendered.delete(id); });
  return kind === 'Notice' && React.isValidElement(props.children) ? props.children : null;
};
const wrap = ({ children }) => children;
const HostPressable = React.forwardRef(function HostPressable(props, ref) {
  const id = React.useId();
  React.useImperativeHandle(ref, () => ({ focus: () => artificialFocus.push(id) }), [id]);
  React.useLayoutEffect(() => { rendered.set(id, { ...props, kind: 'Pressable', hostId: id }); return () => rendered.delete(id); });
  return null;
});
let pullToRefresh;
function ScreenBoundary({ children, onRefresh }) {
  React.useLayoutEffect(() => {
    pullToRefresh = onRefresh;
    return () => { pullToRefresh = undefined; };
  }, [onRefresh]);
  layout.push([width, height]);
  return children;
}
const ui = { Screen: ScreenBoundary, Stack: wrap, Row: wrap, Card: ({ children }) => el(CardTitle.Provider, { value: React.Children.toArray(children)[0]?.props?.children }, children), Notice: edge('Notice'),
  ...Object.fromEntries(['Avatar', 'Ionicons', 'IconBadge', 'Chip', 'SectionTitle', 'Label', 'ListRow', 'H2', 'Body', 'Small', 'Button', 'Field', 'Choices', 'Toggle', 'ConfirmButton'].map(k => [k, edge(k)])) };
const appListeners = { change: new Set() };
const AppState = { currentState: 'active', addEventListener: (name, fn) => {
  appListeners[name].add(fn); return { remove: () => appListeners[name].delete(fn) };
} };
const navListeners = { focus: new Set(), blur: new Set() };
let focused = true;
const navigation = { isFocused: () => focused, addListener: (name, fn) => {
  navListeners[name].add(fn); return () => navListeners[name].delete(fn);
}, navigate: (...args) => nav.push(args), push: (...args) => nav.push(args), goBack: () => nav.push(['back']) };
const setFocus = value => { focused = value; for (const fn of [...navListeners[value ? 'focus' : 'blur']]) fn(); };
stub('@react-navigation/native', { useFocusEffect: effect => React.useEffect(() => {
  let cleanup;
  const show = () => { cleanup?.(); cleanup = effect(); };
  const hide = () => { cleanup?.(); cleanup = undefined; };
  const stopShow = navigation.addListener('focus', show), stopHide = navigation.addListener('blur', hide);
  if (focused) show();
  return () => { hide(); stopShow(); stopHide(); };
}, [effect]) });
stub('react-native', {
  View: wrap, Text: edge('Text'), Pressable: HostPressable, AppState,
  useWindowDimensions: () => ({ width, height, scale: 1, fontScale: 1 }),
  StyleSheet: { create: v => v }, Platform: { OS: 'web', select: v => v.web ?? v.default },
  AccessibilityInfo: { sendAccessibilityEvent() {} }, Share: { share: async () => {} },
});
stub('@react-native-async-storage/async-storage', { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} });
stub('../data/ClubStore', { useClub });
stub('../data/config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'local' });
stub('../data/supabase', { accountAuthStorage: () => storage, friendlyError: e => e, supabase: () => ({
  auth: { getSession: async () => ({ data: { session: startAuth() }, error: null }) },
  rpc: async name => ({ data: name.endsWith('review') ? [] : null, error: null }),
}) });
stub('../data/reviewMode', { demoSession: { now: () => new Date() } });
stub('../data/guestPassPlatform', {
  canRememberGuestPass: false, guestPassStorage: null, guestPassCrypto: {
    randomBytes: async n => new Uint8Array(randomBytes(n)), sha256: async s => createHash('sha256').update(s).digest('hex')
  },
});
stub('expo-image', { Image: edge('Image') });
stub('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async (_, s) => createHash('sha256').update(s).digest('hex') });
stub('../data/rideInTogether', { listRideIns: async () => [] });
stub('../data/rideParticipationApi', { listParticipationEvents: async () => declarationAvailable ? [{ rideId }] : [] });
stub('../ui/primitives', ui);
stub('../ui/openLink', { openLink: async () => {} });
stub('./guestHostRecognition', { GuestHostRecognition: edge('HostPhoto'), HostRecognitionEditor: () => null, RecognitionReviewCard: () => null });

const waitOccurrence = () => {
  const { startsAt, endsAt, allDay, location } = source.data.rides[0];
  return { startsAt, endsAt, allDay, location, cause: source.data.charityRides[0].cause };
};
const receipt = () => ({ rideId, reference, expiresAt: expired ? '2020-01-01T00:00:00Z' : expiresAt });
const passState = () => guestBooking && !revoked ? { ...receipt(), eventStatus: 'on', event: remotePlaces === undefined ? events()[0] : { ...events()[0], placesLeft: remotePlaces },
  booking: booked(guestBooking), meetups, meetup, ...(buddy ? { buddy } : {}) } : null;
const guestState = () => !revoked && !expired && (guestBooking ? { kind: 'booking', pass: passState(), wait: guestWait } :
  guestWait ? { kind: 'waitingPass', receipt: receipt(), eventStatus: 'on', wait: guestWait } : null) || null;
const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const guestReply = value => reply({ ok: true, ...value });
const refuse = error => reply({ ok: false, error }, 400);
let loseBuddy = '';
globalThis.fetch = async (input, init) => {
  const name = String(input).split('/').at(-1), body = JSON.parse(init.body);
  calls.push([name, body]);
  const context = mode => ({ context: { mode, occurrence: occurrence ?? waitOccurrence(), contextToken, helperJob: mode === 'helper' ? 'BBQ' : null } });
  if (name === 'my_charity_place_wait') return mineFailed ? reply({ message: 'offline' }, 500) : reply({ wait: memberWait, booking: memberBooking && { riding: memberBooking.riding, pillion: memberBooking.pillion, guests: memberBooking.guests, job: memberBooking.job } });
  if (name === 'charity_place_wait_queue') return reply(queueResponse(body));
  if (name === 'charity_place_wait_context') return reply(context(body.p_mode));
  if (name === 'join_charity_place_wait') {
    if (memberFits) return reply({ code: 'P0001', message: 'A place is available. Check the booking form.' }, 400);
    if (body.p_intent.contextToken !== contextToken) return reply({ message: 'Your request has changed. Refresh to check it.' }, 400);
    memberWait = waiting({ id: body.p_request, mode: body.p_intent.mode,
      places: Number(body.p_intent.party.riding) + Number(body.p_intent.party.pillion) + body.p_intent.party.guests,
      job: body.p_intent.mode === 'helper' ? 'BBQ' : body.p_intent.party.job });
    return reply({ requestId: body.p_request });
  }
  if (name === 'withdraw_charity_place_wait') {
    memberWait = terminal(memberWait);
    return reply({ requestId: body.p_request, operationId: body.p_operation, outcome: 'withdrawn' });
  }
  if (name === 'promote_charity_place_wait') {
    if (pendingPromotion) { const wait = pendingPromotion; pendingPromotion = null; await wait; throw Error('reply lost'); }
    return reply({ requestId: body.p_request, operationId: body.p_operation, outcome: promotionOutcome });
  }
  if (name === 'book') {
    if (body.signup.email === duplicateGuestEmail) return refuse('That email is already on the list for this ride. To change it, email the club.');
    if (forceFull) return refuse(RIDE_FULL);
    if (pendingBook) {
      if (!bookUndelivered) guestBooking = body.signup;
      const wait = pendingBook; pendingBook = null; await wait; throw Error('reply lost');
    }
    if (bookUndelivered) throw Error('request undelivered');
    guestBooking = body.signup;
    return guestReply({ receipt: receipt() });
  }
  if (name === 'state') return legacyReadFailed ? reply({}, 500) : guestReply({ state: passState() });
  if (name === 'state-v2') {
    if (pendingPassRead) await pendingPassRead;
    return v2Failed ? reply({}, 500) : guestReply({ state: guestState() });
  }
  if (name === 'wait-context') return guestReply(body.mode === 'helper' && helperContextUnavailable ? { context: null } : context(body.mode));
  if (name === 'wait') {
    if (body.intent.contextToken !== contextToken) return refuse('Your request has changed. Refresh to check it.');
    const p = body.intent.party;
    if (!guestWait) guestWait = waiting({ id: body.request, mode: body.intent.mode, places: Number(p.riding) + Number(p.pillion) + p.guests,
      job: body.intent.mode === 'helper' ? 'BBQ' : p.job });
    if (pendingGuestWait) { const wait = pendingGuestWait; pendingGuestWait = null; await wait; throw Error('reply lost'); }
    return guestReply({ receipt: receipt() });
  }
  if (name === 'wait-withdraw') {
    if (guestWait.id === body.request) guestWait = terminal(guestWait);
    if (pendingDecision) { const wait = pendingDecision; pendingDecision = null; await wait; throw Error('reply lost'); }
    return guestReply({ decision: { requestId: body.request, operationId: body.operation, outcome: 'withdrawn' } });
  }
  if (name === 'buddy-request') {
    if (loseBuddy !== 'unresolved') buddy = { publication: body.publication, selection: body.selection, request: body.request, status: 'requested' };
    if (loseBuddy) throw Error('reply lost');
    return guestReply({});
  }
  if (name === 'buddy-cancel') { buddy = { publication: buddy.publication, selection: buddy.selection, status: 'ended' }; return guestReply({}); }
  throw Error('Unexpected synthetic endpoint: ' + name);
};
const { GuestEventPassProvider, useGuestEventPass } = req('../data/GuestEventPassProvider');
const { CharityScreen } = req('./charity');
const { GuestCharityScreen } = req('./guestCharity');
const { GuestEventPassScreen } = req('./guestEventPass');
const { GuestMeetupReviewScreen } = req('./guestMeetupReview');
const root = createRoot(container());
let Selected = CharityScreen, api;
function Probe() {
  const current = useGuestEventPass();
  React.useLayoutEffect(() => { api = current; }, [current]);
  return Selected ? el(Selected, { route: { params: { rideId } }, navigation }) : null;
}
function render(screen = Selected) {
  Selected = screen;
  flushSync(() => root.render(el(ClubContext.Provider, { value: { ...source } },
    el(LiveHomeSafeLifetime.Provider, { value: lifetime },
      el(CharityPlaceWaitRuntime.Provider, { value: runtime }, el(GuestEventPassProvider, null, el(Probe)))))));
}
function update(changes) { source.data = { ...source.data, ...changes }; render(); }
function size(w, h) { width = w; height = h; render(); }
const tick = async () => { for (let i = 0; i < 3; i++) { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); } };
const rows = kind => [...rendered.values()].filter(row => row.kind === kind);
const get = (kind, label) => rows(kind).find(row => (row.label ?? row.accessibilityLabel) === label ||
  row.accessibilityRole === 'button' && row.accessibilityLabel?.startsWith(label + ' for '));
const stringify = value => Array.isArray(value) ? value.map(stringify).join(' ') : React.isValidElement(value) ? stringify(value.props.children) : value == null ? '' : String(value);
const text = () => [...rendered.values()].map(row => [row.title, row.label, stringify(row.children), row.confirmNote].filter(Boolean).join(' ')).join('\n');
async function press(label) {
  const row = get('Button', label) ?? get('Pressable', label);
  assert.ok(row, 'Missing button ' + label + '\n' + text());
  assert.ok(!row.disabled && !row.busy, label + ' should be enabled');
  await row.onPress();
  await tick();
}
async function confirm(label, next) {
  const row = get('ConfirmButton', label);
  if (row) await row.onConfirm();
  else { await press(label); await press(next); }
  await tick();
}
async function value(kind, label, v) {
  const row = get(kind, label) ?? rows(kind).find(node => node.accessibilityRole === 'checkbox');
  assert.ok(row, 'Missing field ' + label + '\n' + text());
  if (kind === 'Pressable') row.onPress();
  else if (kind === 'Field') row.onChangeText(v);
  else row.onChange(v);
  await tick();
}
const consent = 'Allow an organiser to book these places';
const chooseConsent = () => get('Toggle', consent) ? value('Toggle', consent, true) : value('Pressable', consent);
const choice = () => rows('Pressable').find(row => row.accessibilityRole === 'checkbox');
const recorded = name => calls.filter(([endpoint]) => endpoint === name).map(([, body]) => body);
async function enterGuest() {
  render(GuestCharityScreen); await tick();
  await press(events()[0].placesLeft === 0 ? 'Join the waiting list' : 'Book a bike');
  await value('Field', 'Rider’s name', 'Guest Rider');
  await value('Field', 'Booking email', 'rider@example.test');
}
async function seedHelper() {
  render(null); await tick();
  await api.reserve(rideId, guest, false);
  assert.ok(guestBooking, 'ordinary book fixture wrote a helper');
}
async function memberScenario() {
  width = 320; height = 640;
  render(); await tick();
  await press('Review waiting-list request');
  assert.equal(get('Button', 'Join the waiting list')?.disabled, true);
  assert.match(choice().accessibilityLabel, /1 bike place.*Food relief.*West service station.*No helper job.*holds no places/);
  assert.equal(choice().accessibilityState.checked, false);
  assert.ok(choice().style({ pressed: false }).some(style => style?.minHeight >= 48));
  await chooseConsent();
  await value('Toggle', 'Bringing a pillion', true);
  assert.equal(get('Button', 'Join the waiting list')?.disabled, true);
  assert.equal(choice().accessibilityState.checked, false);
  assert.match(choice().accessibilityLabel, /2 bike places/);
  await value('Field', 'Notes', '📦'.repeat(200));
  await chooseConsent();
  await press('Join the waiting list');
  assert.equal(recorded('join_charity_place_wait')[0].p_intent.party.pillion, true);
  assert.match(text(), /On the waiting list/);
  assert.doesNotMatch(text(), /Open my ride sign-in/);
  size(390, 844); await tick();
  assert.ok(layout.some(([w, h]) => w === 320 && h === 640));
  assert.ok(layout.some(([w, h]) => w === 390 && h === 844));
  const withdraw = get('Pressable', 'Withdraw waiting-list request');
  await press('Withdraw waiting-list request');
  const retainedConfirmation = get('Pressable', 'Yes, withdraw request');
  assert.equal(retainedConfirmation.hostId, withdraw.hostId);
  await press('Cancel');
  assert.equal(artificialFocus.at(-1), withdraw.hostId);
  retainedConfirmation.onPress(); await tick();
  assert.equal(recorded('withdraw_charity_place_wait').length, 0);
}
async function memberHelperScenario() {
  update({ charityRides: [{ ...settings, jobs: ['BBQ'], places: 2 }] });
  mineFailed = true;
  await tick();
  await value('Toggle', 'I’m riding', false);
  await value('Choices', 'Helping with', 'BBQ');
  await press('Sign up');
  assert.equal(recorded('normal-member')[0].job, 'BBQ');
  assert.equal(memberBooking.riding, false);
  assert.match(text(), /Couldn’t check your waiting-list details/);
  mineFailed = false;
  await press('Refresh waiting-list status');
  await value('Toggle', 'I’m riding', true);
  await value('Field', 'Notes', 'Keep this unsaved edit');
  forceFull = true;
  await press('Save changes');
  await press('Review waiting-list request');
  assert.match(text(), /Keep your helper job: BBQ/);
  await chooseConsent();
  await press('Join the waiting list');
  assert.deepEqual(recorded('join_charity_place_wait')[0].p_intent.party, { riding: true, pillion: false, guests: 0 });
  assert.match(text(), /Helper job booked · waiting for bike places/);
  await confirm('Withdraw waiting-list request', 'Yes, withdraw request');
  assert.match(text(), /Your helper job is still booked: BBQ/);
  assert.equal(get('Field', 'Notes')?.value, 'Keep this unsaved edit');
}
async function memberReconcileScenario() {
  update({ charityRides: [{ ...settings, places: 12 }] }); await tick();
  memberWait = { ...terminal(waiting()), state: 'promoted' };
  memberBooking = { ...party, guests: 1, guestNames: 'Rider Guest', notes: 'Arriving later' };
  await value('Toggle', 'Bringing a pillion', true);
  const staleCreate = get('Button', 'Sign up').onPress;
  await press('Refresh waiting-list status');
  assert.match(text(), /2 bike places booked/);
  assert.ok(!get('Button', 'Save changes') || get('Button', 'Save changes').disabled);
  assert.equal(get('Field', 'Guests’ names'), undefined);
  staleCreate(); await tick();
  assert.equal(recorded('normal-member').length, 0);
  mineFailed = true;
  await press('Refresh waiting-list status');
  assert.ok(!get('Button', 'Sign up') || get('Button', 'Sign up').disabled);
  update({ charitySignups: [memberRow(helper)] }); await tick();
  assert.ok(!get('Button', 'Save changes') || get('Button', 'Save changes').disabled);
  assert.equal(get('ConfirmButton', 'Withdraw'), undefined);
  update({ charitySignups: [memberRow(memberBooking)] }); await tick();
  assert.equal(get('Field', 'Guests’ names')?.value, 'Rider Guest');
  assert.equal(get('Field', 'Notes')?.value, 'Arriving later');
  assert.ok(get('ConfirmButton', 'Withdraw'));
  await press('Save changes');
  assert.deepEqual(recorded('normal-member').at(-1), { ...memberBooking, pillion: true });
}
async function memberBookingProofScenario() {
  update({ charitySignups: [memberRow(party)] });
  memberBooking = party;
  render(CharityScreen); await tick();
  const stale = get('Button', 'Open my ride sign-in').onPress;
  memberBooking = null; memberWait = waiting();
  await press('Refresh waiting-list status');
  assert.equal(get('Button', 'Open my ride sign-in'), undefined);
  mineFailed = true;
  await press('Refresh waiting-list status');
  assert.ok(get('ConfirmButton', 'Withdraw'));
  assert.equal(get('Button', 'Open my ride sign-in'), undefined);
  stale();
  assert.deepEqual(nav, []);
}
async function memberConfirmedAbsenceScenario() {
  const previous = { ...party, guests: 1, guestNames: 'Earlier passenger', notes: 'Earlier plan' };
  memberBooking = previous;
  update({ charityRides: [{ ...settings, places: 12 }], charitySignups: [memberRow(previous)] }); await tick();
  const retainedWithdraw = get('ConfirmButton', 'Withdraw').onConfirm;
  assert.equal(get('Field', 'Notes').value, previous.notes);
  await value('Toggle', 'Bringing a pillion', true);
  memberBooking = null; memberWait = waiting();
  await press('Refresh waiting-list status');
  assert.match(text(), /On the waiting list · no bike places booked/);
  assert.equal(get('Field', 'Notes').value, '');
  assert.equal(get('Field', 'Guests’ names'), undefined);
  assert.equal(get('Toggle', 'Bringing a pillion').value, true);
  assert.equal(get('ConfirmButton', 'Withdraw'), undefined);
  assert.ok(get('Pressable', 'Withdraw waiting-list request'));
  await retainedWithdraw(); await tick();
  assert.equal(source.data.charitySignups.length, 1);
  mineFailed = true;
  await press('Refresh waiting-list status');
  assert.equal(get('Field', 'Notes').value, previous.notes);
  assert.equal(get('Field', 'Guests’ names').value, previous.guestNames);
  assert.equal(get('Toggle', 'Bringing a pillion').value, true);
  assert.ok(get('ConfirmButton', 'Withdraw'));
  assert.equal(get('Pressable', 'Withdraw waiting-list request'), undefined);
}
async function guestScenario() {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  const unicodeName = '𠮷'.repeat(80);
  await value('Field', 'Rider’s name', unicodeName);
  await value('Toggle', 'Include one passenger', true);
  await press('Review waiting-list request');
  assert.equal(get('Button', 'Join the waiting list')?.disabled, true);
  await chooseConsent();
  contextToken = 'b'.repeat(64);
  await press('Join the waiting list');
  assert.equal(get('Field', 'Rider’s name')?.value, unicodeName);
  assert.equal(get('Button', 'Join the waiting list')?.disabled, true);
  await chooseConsent();
  await press('Join the waiting list');
  assert.equal(recorded('wait').at(-1).intent.party.name, unicodeName);
  assert.ok(nav.some(([route]) => route === 'GuestEventPass'));
  render(GuestEventPassScreen); await tick();
  assert.match(text(), /On the waiting list · no bike places booked/);
  assert.doesNotMatch(text(), /Booking confirmed|First-event checklist|Check ride declaration|Meet before the ride|ride buddy|Your bike/);
  assert.equal(rows('HostPhoto').length, 0);
}
async function guestRefreshScenario() {
  await enterGuest();
  await press('Review waiting-list request');
  await chooseConsent();
  await press('Join the waiting list');
  const now = Date.now;
  let time = now();
  Date.now = () => time;
  try {
    const { melbourneDateShown, melbourneTime } = req('../domain/rides');
    const stamp = () => {
      const iso = new Date(time).toISOString();
      return 'Last checked ' + melbourneDateShown(iso) + ' at ' + melbourneTime(iso) + ' Melbourne time';
    };
    render(GuestEventPassScreen); await tick();
    const first = stamp();
    assert.equal(get('Button', 'Refresh pass')?.accessibilityLabel, 'Refresh pass');
    const waitingTitle = 'On the waiting list · no bike places booked';
    assert.equal(get('Button', 'Refresh pass')?.cardTitle, waitingTitle);
    assert.ok(rows('Small').some(row => row.cardTitle === waitingTitle && stringify(row.children) === first));
    assert.equal(rows('Button').filter(row => row.label === 'Refresh pass').length, 1);
    time += 120000;
    v2Failed = true;
    await press('Refresh pass');
    assert.match(text(), /Couldn’t check waiting-list details/);
    assert.ok(text().includes(first));
    assert.doesNotMatch(text(), /On the waiting list|Withdraw waiting-list request|Pass reference/);
    v2Failed = false;
    await press('Try again');
    assert.ok(text().includes(stamp()));
    assert.equal(get('Button', 'Refresh pass')?.cardTitle, waitingTitle);
    revoked = true;
    await press('Refresh pass');
    assert.match(text(), /No active pass on this device/);
    assert.doesNotMatch(text(), /Last checked|On the waiting list|Withdraw waiting-list request|Pass reference/);
  } finally { Date.now = now; }
}
async function staleOccurrenceScenario() {
  await enterGuest();
  occurrence = { ...waitOccurrence(), location: 'Unrecognised venue' };
  await press('Review waiting-list request');
  assert.equal(get('Button', 'Join the waiting list'), undefined);
  assert.match(text(), /Couldn’t check these event details/);
  assert.equal(get('Field', 'Rider’s name')?.value, 'Guest Rider');
  assert.equal(recorded('wait').length, 0);
}
async function helperScenario() {
  update({ charityRides: [{ ...settings, jobs: ['BBQ'], places: 2 }] });
  render(GuestCharityScreen); await tick();
  v2Failed = true;
  await press('Offer to help');
  await value('Field', 'Your name', 'Helper Guest');
  await value('Field', 'Booking email', 'guest@example.test');
  await value('Choices', 'Choose a helper job', 'BBQ');
  await press('Register to help');
  render(GuestEventPassScreen); await tick();
  assert.match(text(), /Helper registered/);
  v2Failed = false;
  update({ charityRides: [{ ...settings, jobs: ['BBQ'], places: null }] }); await tick();
  assert.equal(events()[0].placesLeft, null);
  await press('Refresh pass');
  await press('Request bike places');
  assert.match(text(), /Places currently fit · your helper job is still booked/);
  await press('Back to your pass');
  update({ charityRides: [{ ...settings, jobs: ['BBQ'] }] }); await tick();
  helperContextUnavailable = true;
  await press('Request bike places');
  await press('Review waiting-list request');
  assert.match(text(), /Couldn’t verify this helper booking for an upgrade.*email the club/);
  assert.equal(get('Button', 'Join the waiting list'), undefined);
  helperContextUnavailable = false;
  await press('Back to your pass');
  await press('Request bike places');
  await press('Review waiting-list request');
  await chooseConsent();
  await press('Join the waiting list');
  assert.match(text(), /Helper job booked · waiting for bike places/);
  await confirm('Withdraw waiting-list request', 'Yes, withdraw request');
  assert.match(text(), /Helper registered/);
  assert.match(text(), /BBQ/);
  expired = true;
  await press('Refresh pass');
  assert.doesNotMatch(text(), /Helper registered|Request bike places|BBQ/);
}
async function recoveryScenario() {
  await enterGuest();
  await press('Review waiting-list request');
  await chooseConsent();
  let finish;
  pendingGuestWait = new Promise(resolve => { finish = resolve; });
  get('Button', 'Join the waiting list').onPress(); await tick();
  render(null); finish(); await tick();
  render(GuestEventPassScreen); await tick();
  assert.ok(get('Button', 'Check previous action'));
  await press('Check previous action');
  assert.deepEqual(recorded('wait')[0], recorded('wait')[1]);
  assert.match(text(), /On the waiting list/);
  pendingDecision = new Promise(resolve => { finish = resolve; });
  const legacy = get('ConfirmButton', 'Withdraw waiting-list request');
  if (legacy) legacy.onConfirm();
  else { await press('Withdraw waiting-list request'); get('Pressable', 'Yes, withdraw request').onPress(); }
  await tick();
  render(null); finish(); await tick();
  guestWait = waiting({ id: id(90), places: 2 });
  render(GuestEventPassScreen); await tick();
  await press('Check previous action');
  assert.deepEqual(recorded('wait-withdraw')[0], recorded('wait-withdraw')[1]);
  assert.match(text(), /2 bike places/);
  assert.doesNotMatch(text(), /Start a new booking/);
  revoked = true;
  await press('Refresh pass');
  assert.doesNotMatch(text(), /2 bike places|Check previous action/);
}
async function terminalScenario() {
  await enterGuest();
  await press('Review waiting-list request');
  await chooseConsent();
  await press('Join the waiting list');
  render(GuestEventPassScreen); await tick();
  v2Failed = true;
  await confirm('Withdraw waiting-list request', 'Yes, withdraw request');
  assert.ok(get('Button', 'Check previous action'));
  assert.equal(get('Button', 'Start a new booking'), undefined);
  assert.equal(get('ConfirmButton', 'Forget pass on this device')?.disabled, true);
  v2Failed = false;
  await press('Check previous action');
  assert.equal(recorded('wait-withdraw').length, 1);
  assert.match(text(), /Waiting-list request withdrawn/);
  await press('Start a new booking');
  assert.deepEqual(nav.at(-1), ['GuestCharity', { rideId }]);
  assert.deepEqual(await api.known(), []);
}
const managerPosition = { id: id(5), memberId: owner, chapterId: 'west', role: 'charity_committee', startedOn: '2025-01-01', endedOn: null };
function replaceActor() {
  actor = replacement; session++; sid = id(101);
  storage.observeAuthSession(startAuth());
  source.me = member(replacement);
  for (const notify of identityListeners) notify();
  update({ positions: [{ ...managerPosition, memberId: replacement }] });
}
async function managerScenario() {
  const first = Array.from({ length: 25 }, (_, index) => ({
    request: waiting({ id: id(300 + index), joinedAt: '2026-10-01T00:00:00Z' }), label: 'Waiting group ' + index, source: 'guest', canPromote: true,
  }));
  const newest = { ...first[0], request: waiting({ id: id(350), joinedAt: '2026-10-01T00:00:00Z' }), label: 'Private waiting group' };
  const confirmed = Array.from({ length: 25 }, (_, index) => ({
    cursor: { source: 'guest', id: id(500 + index) }, label: 'Confirmed group ' + index, party: { riding: true, pillion: false, guests: 0, job: null },
  }));
  const next = { ...confirmed[0], cursor: { source: 'guest', id: id(550) }, label: 'Private confirmed group' };
  queueResponse = input => ({
    items: input.p_cursor ? [newest] : first, confirmed: input.p_confirmed_cursor ? [next] : confirmed,
    nextCursor: input.p_cursor ? null : { id: first.at(-1).request.id, joinedAt: first.at(-1).request.joinedAt },
    nextConfirmedCursor: input.p_confirmed_cursor ? null : confirmed.at(-1).cursor,
    check: input.p_check ? { state: 'absent' } : { state: 'notRequested' },
  });
  update({ positions: [managerPosition] }); await tick();
  await press('Next waiting groups');
  assert.match(text(), /Private waiting group/);
  await press('Next confirmed sign-ups');
  assert.match(text(), /Private waiting group/); assert.match(text(), /Private confirmed group/);
  assert.equal(recorded('charity_place_wait_queue').at(-1).p_cursor.id, id(324));
  assert.equal(recorded('charity_place_wait_queue').at(-1).p_confirmed_cursor.id, id(524));
  assert.equal(recorded('promote_charity_place_wait').length, 0);
  await press('Book 1 bike place');
  const retained = get('Pressable', 'Yes, book 1 bike place').onPress;
  setFocus(false); await tick(); retained(); await tick();
  assert.equal(recorded('promote_charity_place_wait').length, 0);
  assert.doesNotMatch(text(), /Private waiting group|Private confirmed group/);
  setFocus(true); await tick();
  assert.match(text(), /Waiting group 0/);
  let finish;
  pendingPromotion = new Promise(resolve => { finish = resolve; });
  await press('Book 1 bike place');
  get('Pressable', 'Yes, book 1 bike place').onPress(); await tick();
  render(null); finish(); await tick();
  update({ positions: [] }); render(CharityScreen); await tick();
  assert.doesNotMatch(text(), /Run it|Waiting group 0/);
  const queueReads = recorded('charity_place_wait_queue').length;
  const retry = get('Button', 'Check previous action').onPress;
  await press('Check previous action');
  assert.deepEqual(recorded('promote_charity_place_wait')[0], recorded('promote_charity_place_wait')[1]);
  assert.equal(recorded('charity_place_wait_queue').length, queueReads);
  assert.match(text(), /earlier booking action was received/);
  assert.doesNotMatch(text(), /Confirmed group 0/);
  update({ positions: [managerPosition] }); await tick();
  pendingPromotion = new Promise(resolve => { finish = resolve; });
  await press('Book 1 bike place');
  get('Pressable', 'Yes, book 1 bike place').onPress(); await tick();
  render(null); finish(); await tick();
  replaceActor(); render(CharityScreen); await tick();
  assert.equal(get('Button', 'Check previous action'), undefined);
  await retry(); await tick();
  assert.equal(recorded('promote_charity_place_wait').length, 3);
  render(GuestMeetupReviewScreen); await tick();
  assert.match(text(), /pending waiting-list request.*helper job.*booking already confirmed/);
}
async function managerCurrentCapacityScenario() {
  promotionOutcome = 'full';
  const row = { request: waiting(), label: 'Guest group', source: 'guest', canPromote: true };
  queueResponse = input => ({ ...queue, items: [row], check: input.p_check ? { state: 'absent' } : { state: 'notRequested' } });
  update({ positions: [managerPosition] }); await tick();
  await confirm('Book 1 bike place', 'Yes, book 1 bike place');
  assert.match(text(), /earlier attempt found too few places/i);
  assert.doesNotMatch(text(), /Too few places are available for that group/);
  assert.equal(get('Pressable', 'Book 1 bike place')?.disabled, false);
}
async function ordinaryScenario() {
  update({ charityRides: [{ ...settings, jobs: ['BBQ'], places: 2 }] });
  await enterGuest();
  forceFull = true;
  await press('Book places');
  assert.equal(get('Field', 'Rider’s name')?.value, 'Guest Rider');
  assert.ok(get('Button', 'Review waiting-list request'));
  assert.equal(recorded('wait').length, 0);
  forceFull = false;
  bookUndelivered = true;
  let finish;
  pendingBook = new Promise(resolve => { finish = resolve; });
  get('Button', 'Book places').onPress(); await tick();
  setFocus(false); finish(); await tick();
  feedFailed = true;
  setFocus(true); await tick();
  assert.match(text(), /Couldn’t check the charity events/);
  assert.ok(get('Button', 'Retry the same booking'));
  assert.equal(get('Button', 'Review waiting-list request'), undefined);
  bookUndelivered = false;
  await press('Retry the same booking');
  const sent = recorded('book');
  assert.notEqual(sent[0].request, sent[1].request);
  assert.deepEqual(sent[1], sent[2]);
  render(GuestEventPassScreen); await tick();
  declarationAvailable = false; v2Failed = true;
  await press('Refresh pass');
  assert.match(text(), /Booking confirmed/);
  assert.ok(get('Button', 'First event? Your next steps'));
  assert.equal(get('Button', 'Check ride declaration'), undefined);
}
async function ordinaryRemountScenario() {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  bookUndelivered = true;
  await press('Book places');
  assert.ok(get('Button', 'Retry the same booking'));
  assert.equal(guestBooking, null);
  render(null); await tick();
  render(GuestCharityScreen); await tick();
  assert.ok(get('Button', 'Retry the same booking'));
  assert.equal(get('Button', 'Book a bike'), undefined);
  bookUndelivered = false;
  await press('Retry the same booking');
  const attempts = recorded('book');
  assert.deepEqual(attempts[0], attempts[1]);
  assert.ok(guestBooking);
  assert.equal(get('Button', 'Retry the same booking'), undefined);
  render(null); await tick();
  render(GuestCharityScreen); await tick();
  assert.equal(get('Button', 'Retry the same booking'), undefined);
  assert.ok(get('Button', 'Continue to ride declaration'));
}
async function ordinaryAcceptedLostScenario() {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  pendingBook = Promise.resolve();
  await press('Book places');
  const retained = get('Button', 'Retry the same booking').onPress;
  assert.ok(guestBooking);
  render(null); await tick();
  render(GuestCharityScreen); await tick();
  assert.ok(get('Button', 'Continue to ride declaration'));
  assert.equal(get('Button', 'Retry the same booking'), undefined);
  await retained(); await tick();
  assert.equal(recorded('book').length, 1);
}
async function ordinaryAccountScenario() {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  bookUndelivered = true;
  await press('Book places');
  const retained = get('Button', 'Retry the same booking').onPress;
  const former = api;
  replaceActor(); await tick();
  assert.equal(former.ordinaryBookingPending(rideId), false);
  await assert.rejects(former.retryOrdinaryBooking(rideId, () => true), /changed/);
  assert.equal(get('Button', 'Retry the same booking'), undefined);
  await retained(); await tick();
  assert.equal(recorded('book').length, 1);
}
async function guestDeclarationRefreshScenario() {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  await press('Book places');
  const retained = get('Button', 'Continue to ride declaration').onPress;
  const earlier = recorded('state').length;
  declarationAvailable = false;
  await pullToRefresh(); await tick(); retained(); await tick();
  assert.ok(recorded('state').length > earlier);
  assert.equal(get('Button', 'Continue to ride declaration'), undefined);
  assert.deepEqual(nav, []);
  legacyReadFailed = true;
  await pullToRefresh(); await tick();
  assert.ok(get('Button', 'Your event pass'));
  assert.equal(get('Button', 'Continue to ride declaration'), undefined);
}
async function guestBookingExpiryScenario() {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  await press('Book places');
  const retained = get('Button', 'Continue to ride declaration').onPress;
  assert.match(text(), /Places booked/);
  const reads = recorded('state').length;
  const originalNow = Date.now;
  Date.now = () => Date.parse(expiresAt);
  try {
    render(GuestCharityScreen); await tick();
    assert.doesNotMatch(text(), /Places booked/);
    assert.equal(get('Button', 'Continue to ride declaration'), undefined);
    assert.ok(get('Button', 'Your event pass'));
    assert.equal(recorded('state').length, reads);
    await retained(); await tick();
    assert.deepEqual(nav, []);
  } finally { Date.now = originalNow; }
}
async function confirmationIdleScenario() {
  const nativeSetInterval = globalThis.setInterval, nativeSetTimeout = globalThis.setTimeout;
  const polling = [], expiryTimers = [];
  globalThis.setInterval = (action, ms, ...args) => { if (ms === 30_000) polling.push(action); return nativeSetInterval(action, ms, ...args); };
  globalThis.setTimeout = (action, ms, ...args) => { if (ms >= 86_400_000) expiryTimers.push(ms); return nativeSetTimeout(action, ms, ...args); };
  try {
    render(CharityScreen); await tick();
    await press('Review waiting-list request');
    await chooseConsent();
    render(CharityScreen); await tick();
    const reads = recorded('my_charity_place_wait').length;
    for (const callback of polling) callback();
    await tick();
    assert.equal(choice()?.accessibilityState.checked, true);
    assert.equal(recorded('my_charity_place_wait').length, reads);
    update({ charityRides: [{ ...settings, places: 2 }] });
    await enterGuest();
    await press('Book places');
    assert.deepEqual(expiryTimers, []);
    assert.deepEqual(polling, []);
  } finally { globalThis.setInterval = nativeSetInterval; globalThis.setTimeout = nativeSetTimeout; }
}
async function buddyScenario() {
  await seedHelper();
  guestBooking = { ...guest, riding: true };
  const publication = id(50), selection = id(51);
  meetup = { id: publication, status: 'joined', displayName: 'Guest Rider', people: 1 };
  meetups = [{ id: publication, hostName: 'Chosen host', place: 'Station', departsAt: startsAt, contactText: null }];
  buddy = { publication, selection };
  render(GuestEventPassScreen); await tick();
  await value('Toggle', 'I’m an adult asking for myself', true);
  loseBuddy = 'unresolved';
  await press('Ask for a ride buddy');
  await press('Refresh pass');
  await value('Toggle', 'I’m an adult asking for myself', true);
  loseBuddy = 'accepted';
  await press('Check or retry my request');
  const attempts = recorded('buddy-request');
  assert.equal(attempts[0].request, attempts[1].request);
  await press('Refresh pass');
  await confirm('Cancel my request', 'Cancel my request');
  await value('Toggle', 'I’m an adult asking for myself', true);
  loseBuddy = '';
  await press('Ask for a ride buddy');
  assert.notEqual(recorded('buddy-request')[2].request, attempts[0].request);
}

async function memberFitsScenario(existing, offline = true) {
  if (existing) {
    memberBooking = { ...helper, notes: 'Original helper details' };
    update({ charityRides: [{ ...settings, jobs: ['BBQ'] }], charitySignups: [memberRow(memberBooking)] });
  } else render();
  await tick();
  if (existing) await value('Toggle', 'I’m riding', true);
  await value('Field', 'Notes', 'Keep my draft');
  await value('Toggle', 'Bringing a pillion', true);
  await press('Review waiting-list request');
  await chooseConsent();
  memberFits = true;
  let refreshes = 0;
  refreshClubFixture = async options => {
    assert.deepEqual(options, { throwOnError: true });
    if (++refreshes === 1 && offline) throw Error('Offline');
    update({ charityRides: [{ ...settings, jobs: ['BBQ'], places: 3 }] });
  };
  await press('Join the waiting list');
  assert.equal(refreshes, 1, 'fits must refresh ordinary capacity');
  assert.doesNotMatch(text(), /Review waiting-list request/);
  assert.equal(recorded('normal-member').length, 0);
  if (offline) {
    await press('Refresh sign-up details');
    assert.equal(refreshes, 2);
  }
  assert.equal(get('Field', 'Notes').value, 'Keep my draft');
  assert.equal(get('Toggle', 'Bringing a pillion').value, true);
  forceFull = offline;
  await press(existing ? 'Save changes' : 'Sign up');
  assert.deepEqual(recorded('normal-member')[0], { ...party, pillion: true, job: existing ? 'BBQ' : null, notes: 'Keep my draft' });
  if (forceFull) {
    assert.ok(get('Button', 'Review waiting-list request'));
    assert.equal(memberBooking?.riding ?? false, false);
  } else {
    assert.equal(memberBooking.riding, true);
    assert.equal(memberBooking.notes, 'Keep my draft');
    assert.equal(memberWait, null);
  }
}
async function memberFitsBlurScenario() {
  render(); await tick();
  memberFits = true;
  let abandon;
  refreshClubFixture = () => new Promise((_, reject) => { abandon = reject; });
  await press('Review waiting-list request'); await chooseConsent();
  get('Button', 'Join the waiting list').onPress(); await tick();
  assert.ok(abandon);
  setFocus(false); setFocus(true); await tick();
  abandon(Error('old read failed')); await tick();
  assert.equal(get('Button', 'Refresh sign-up details'), undefined);
  assert.ok(get('Button', 'Review waiting-list request'));
}
async function ordinaryCorrectedScenario(remount = false) {
  update({ charityRides: [{ ...settings, places: 2 }] });
  await enterGuest();
  duplicateGuestEmail = 'rider@example.test';
  await press('Book places');
  assert.match(text(), /already on the list/);
  if (remount) { render(null); await tick(); await enterGuest(); }
  await value('Field', 'Booking email', 'corrected@example.test');
  await press('Book places');
  assert.equal(recorded('book').length, 2);
  assert.equal(guestBooking.email, 'corrected@example.test');
  render(null); await tick(); render(GuestCharityScreen); await tick();
  assert.ok(get('Button', 'Continue to ride declaration'));
}
async function helperPollScenario() {
  const native = globalThis.setInterval;
  let poll;
  globalThis.setInterval = (fn, ms, ...args) => { if (ms === 30_000) poll = fn; return native(fn, ms, ...args); };
  try {
    update({ charityRides: [{ ...settings, jobs: ['BBQ'], places: 2 }] });
    await seedHelper();
    update({ charityRides: [{ ...settings, jobs: ['BBQ'] }] });
    render(GuestEventPassScreen); await tick();
    const prepare = async () => {
      if (get('Button', 'Request bike places')) await press('Request bike places');
      await press('Review waiting-list request'); await chooseConsent();
      return get('Button', 'Join the waiting list').onPress;
    };
    const beforePoll = await prepare();
    const host = choice().hostId, reads = recorded('state-v2').length;
    let finishRead;
    pendingPassRead = new Promise(resolve => { finishRead = resolve; });
    poll(); await tick();
    assert.equal(choice()?.hostId, host);
    assert.equal(choice().accessibilityState.disabled, true);
    assert.equal(get('Button', 'First event? Your next steps'), undefined);
    await beforePoll(); await tick();
    assert.equal(recorded('wait').length, 0);
    finishRead(); pendingPassRead = null; await tick();
    assert.equal(recorded('state-v2').length, reads + 1);
    assert.equal(choice()?.hostId, host, 'same mounted consent control survives an unchanged poll');
    assert.equal(choice().accessibilityState.checked, true);
    contextToken = 'b'.repeat(64);
    await press('Join the waiting list');
    assert.equal(recorded('wait')[0].intent.contextToken, 'a'.repeat(64));
    assert.match(text(), /request has changed/i);
    const stale = await prepare();
    guestBooking = { ...guest, job: 'Marshal' };
    await poll(); await tick();
    assert.equal(choice(), undefined);
    await stale(); await tick();
    assert.equal(recorded('wait').length, 1);
    guestBooking = guest;
    await poll(); await tick();
    const nowFits = await prepare();
    remotePlaces = 1;
    await poll(); await tick();
    assert.equal(choice(), undefined);
    assert.match(text(), /Places currently fit/);
    await nowFits(); await tick();
    remotePlaces = undefined;
    await poll(); await tick();
    const previouslyProved = await prepare();
    v2Failed = true;
    await poll(); await tick();
    assert.equal(choice(), undefined);
    assert.match(text(), /Helper registered/);
    await previouslyProved(); await tick();
    assert.equal(recorded('wait').length, 1);
    v2Failed = false;
    await poll(); await tick();
    const staleSource = await prepare();
    update({ rides: [{ ...eventRide, location: 'Changed venue' }] }); await tick();
    await staleSource(); await tick();
    assert.equal(choice(), undefined);
    const blurred = await prepare();
    setFocus(false); await tick(); await blurred(); setFocus(true); await tick();
    assert.equal(choice(), undefined);
    const oldSession = await prepare();
    replaceActor(); await tick(); await oldSession(); await tick();
    assert.equal(choice(), undefined);
    assert.equal(recorded('wait').length, 1);
    await seedHelper();
    render(GuestEventPassScreen); await tick();
    const oldExpiry = await prepare();
    const clock = Date.now;
    try {
      Date.now = () => Date.parse(expiresAt);
      await oldExpiry(); await tick();
      await poll(); await tick();
      assert.equal(choice(), undefined);
      assert.doesNotMatch(text(), /Helper registered/);
      assert.equal(recorded('wait').length, 1);
    } finally { Date.now = clock; }
  } finally { globalThis.setInterval = native; }
}

const scenarios = { 'member-fits-save': () => memberFitsScenario(false, false), 'member-helper-fits-save': () => memberFitsScenario(true, false),
  'member-fits': () => memberFitsScenario(false), 'member-helper-fits': () => memberFitsScenario(true),
  'ordinary-corrected': ordinaryCorrectedScenario, 'ordinary-refused-remount': () => ordinaryCorrectedScenario(true), 'helper-poll': helperPollScenario, 'member-fits-blur': memberFitsBlurScenario, member: memberScenario, 'member-helper': memberHelperScenario, 'member-reconcile': memberReconcileScenario,
  'member-booking-proof': memberBookingProofScenario, 'member-confirmed-absence': memberConfirmedAbsenceScenario,
  guest: guestScenario, 'guest-refresh': guestRefreshScenario, helper: helperScenario,
  'stale-occurrence': staleOccurrenceScenario,
  recovery: recoveryScenario, terminal: terminalScenario, manager: managerScenario, 'manager-current-capacity': managerCurrentCapacityScenario,
  ordinary: ordinaryScenario, 'ordinary-remount': ordinaryRemountScenario, 'ordinary-accepted-lost': ordinaryAcceptedLostScenario,
  'ordinary-account': ordinaryAccountScenario, 'guest-declaration-refresh': guestDeclarationRefreshScenario, 'guest-booking-expiry': guestBookingExpiryScenario,
  'confirmation-idle': confirmationIdleScenario, buddy: buddyScenario };
scenarios[process.argv[2]]().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => flushSync(() => root.unmount()));
