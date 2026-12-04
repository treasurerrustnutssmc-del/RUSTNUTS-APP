import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test, type TestContext } from 'node:test';
import type { Feedback } from '../domain/feedback';

const { fixture, PickProblem } = createRequire(import.meta.url)('./feedbackRequests.testkit.cjs');
const add = 'Add a screenshot (optional)';
const remove = 'Remove screenshot';
const send = 'Send feedback';
const general = 'Your feedback';
const feature = 'Request a feature';
const featureDetail = 'What would you like the app to do?';
const improve = 'Improve a feature';
const improveDetail = 'What could work better?';
const problem = 'Report a problem';
const problemDetail = 'What went wrong?';
const other = 'Other';
const otherDetail = 'What would you like to tell us?';
const where = 'Where in the app? (optional)';
const liveSuccess = 'Sent to the app team. You can check the status and any reply in Your feedback.';
const demoSuccess = 'Saved in this demo. You can find it in Your feedback.';
const demoPhoto = 'Screenshots are previews only in this demo.';
const unconfirmed = 'We couldn’t confirm whether it was sent. Check Your feedback before sending again.';
const refresh = 'Refresh feedback';
const empty = 'Your feedback, its status and any reply will appear here.';

type Form = ReturnType<typeof fixture>;

function mount(t: TestContext): Form {
  const h = fixture();
  t.after(() => h.dispose());
  return h;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function tap(h: Form, label: string) {
  const node = h.button(label);
  assert.ok(node?.onPress, `Enabled button missing: ${label}`);
  await node.onPress();
  await h.tick();
}

async function select(h: Form, label: string) {
  const node = h.radio(label);
  assert.ok(node?.onPress, `Radio missing: ${label}`);
  node.onPress();
  await h.tick();
}

async function enter(h: Form, label: string, value: string) {
  const node = h.field(label);
  assert.ok(node?.onChangeText, `Field missing: ${label}`);
  node.onChangeText(value);
  await h.tick();
}

function report(id: string, body: string, extra: Partial<Feedback> = {}): Feedback {
  return {
    id, memberId: 'keeper', memberName: 'Member Keeper', memberEmail: 'keeper@example.test',
    kind: 'idea', body, whereInApp: null, screenshotPath: null, appVersion: '1.2.3', build: 'embedded',
    device: 'Test phone', status: 'new', reply: null, repliedAt: null, createdAt: '2026-12-04T00:00:00Z', ...extra,
  };
}

test('Me quick action and shared Help/Family row open the existing Feedback route', async t => {
  const h = mount(t);
  h.render('quick');
  assert.ok(h.textNodes().includes('Ideas or issues'));
  assert.equal(h.hosts('Text').find((node: { children: string }) => node.children === 'App feedback')?.numberOfLines, undefined);
  await tap(h, 'App feedback');
  h.render('help');
  const subtitle = 'Request a feature, suggest an improvement or report a problem.';
  assert.equal(h.hosts('Text').find((node: { children: string }) => node.children === subtitle)?.numberOfLines, undefined);
  assert.ok(h.textNodes().includes(subtitle));
  await tap(h, 'Feedback and issues');
  h.state.member = h.family;
  h.render();
  await tap(h, 'Feedback and issues');
  assert.deepEqual(h.navigations, [['Feedback', undefined], ['Feedback', undefined], ['Feedback', undefined]]);
});

test('four wrapping radios keep the multiline draft and show the changing trimmed budget', async t => {
  const h = mount(t);
  const labels = [feature, improve, problem, other];
  assert.ok(h.textNodes().includes('What would you like to do?'));
  assert.ok(h.textNodes().includes('The club’s app team can read and reply to your feedback.'));
  const radios = h.hosts('Pressable').filter((node: { accessibilityRole: string }) => node.accessibilityRole === 'radio');
  assert.deepEqual(radios, labels.map(label => h.radio(label)));
  const choiceRow = h.hosts('View').find((node: { children?: { props?: { accessibilityRole?: string } }[] }) =>
    Array.isArray(node.children) && node.children.length === 4 &&
    node.children.every(child => child?.props?.accessibilityRole === 'radio'));
  assert.equal(choiceRow?.style.flexWrap, 'wrap');
  assert.equal(h.hosts('ScrollView')[0].keyboardShouldPersistTaps, 'handled');
  for (const label of labels) {
    const node = h.radio(label);
    assert.equal(node.accessibilityState.checked, false);
    assert.equal(Object.assign({}, ...node.style({ pressed: false }).filter(Boolean)).minHeight, 48);
  }

  await tap(h, send);
  assert.ok(h.textNodes().includes('Choose what you’d like to do.'));
  const draft = '\n' + 'x'.repeat(984) + '  \n';
  assert.equal(h.field(general).multiline, true);
  assert.equal(h.field(general).maxLength, undefined);
  await enter(h, general, draft);
  await enter(h, where, 'Map');
  await tap(h, add);
  await select(h, feature);
  assert.ok(h.textNodes().includes('984 of 984'));
  await select(h, improve);
  assert.equal(h.radio(improve).accessibilityState.checked, true);
  assert.equal(h.radio(feature).accessibilityState.checked, false);
  assert.equal(h.field(improveDetail).value, draft);
  assert.equal(h.field(where).value, 'Map');
  assert.equal(h.hosts('Image')[0].source.uri, h.photo.uri);
  assert.ok(h.textNodes().includes('984 of 980'));
  assert.ok(h.textNodes().includes('Shorten your feedback by 4 characters.'));
  assert.equal(h.button(send).accessibilityState.disabled, true);
  await enter(h, improveDetail, 'x'.repeat(981));
  assert.ok(h.textNodes().includes('Shorten your feedback by 1 character.'));
  await select(h, problem);
  assert.equal(h.field(problemDetail).value.length, 981);
  assert.ok(h.textNodes().includes('981 of 1,000'));
  await select(h, other);
  await enter(h, otherDetail, '  \n ');
  await tap(h, send);
  assert.ok(h.textNodes().includes('Write a few words before sending.'));
  assert.equal(h.sends.length, 0);
});

test('cancelling or failing the screenshot picker leaves draft fields editable', async t => {
  const h = mount(t);
  await enter(h, general, 'Keep my words');
  await enter(h, where, 'Rides');
  h.state.pickGate = async () => [];
  await tap(h, add);
  assert.equal(h.field(general).value, 'Keep my words');
  assert.equal(h.hosts('Image').length, 0);
  h.state.pickGate = async () => { throw new PickProblem('Photo permission is off.'); };
  await tap(h, add);
  assert.ok(h.textNodes().includes('Photo permission is off.'));
  assert.equal(h.field(where).value, 'Rides');
  h.state.pickGate = async () => { throw Error('local picker detail'); };
  await tap(h, add);
  assert.ok(h.textNodes().includes('That picture couldn’t be opened. Try another.'));
  assert.doesNotMatch(h.text(), /local picker detail/);
  h.state.pickGate = async () => [h.photo];
  await tap(h, add);
  assert.equal(h.hosts('Image')[0].source.uri, h.photo.uri);
  await tap(h, remove);
  assert.equal(h.hosts('Image').length, 0);
  assert.equal(h.field(general).value, 'Keep my words');
});

test('the picker and send share one synchronous lock across taps', async t => {
  const h = mount(t);
  await select(h, feature);
  await enter(h, featureDetail, 'A new route view');
  const picking = deferred<unknown[]>();
  h.state.pickGate = () => picking.promise;
  const pickPress = h.button(add).onPress;
  const sendPress = h.button(send).onPress;
  pickPress();
  sendPress();
  pickPress();
  await h.tick();
  assert.equal(h.picks.length, 1);
  assert.equal(h.sends.length, 0);
  assert.equal(h.button(send).accessibilityState.disabled, true);
  assert.equal(h.button(add).accessibilityState.busy, true);
  picking.resolve([]);
  await h.tick();

  const sending = deferred<void>();
  h.state.sendGate = () => sending.promise;
  const latestSend = h.button(send).onPress;
  const latestPick = h.button(add).onPress;
  latestSend();
  latestSend();
  latestPick();
  await h.tick();
  assert.equal(h.sends.length, 1);
  assert.equal(h.picks.length, 1);
  assert.equal(h.button(add).accessibilityState.disabled, true);
  assert.equal(h.button(send).accessibilityState.busy, true);
  assert.equal(h.sends[0].current(), true);
  sending.resolve();
  await h.tick();
  assert.ok(h.textNodes().includes(liveSuccess));
});

test('confirmed live success clears only the submitted draft and opens personal history', async t => {
  const h = mount(t);
  assert.ok(h.textNodes().includes(empty));
  await select(h, improve);
  await enter(h, improveDetail, '  Show the suburb beside each ride.\n');
  await tap(h, add);
  assert.ok(!h.textNodes().includes(demoPhoto));
  await tap(h, send);
  assert.deepEqual(h.sends[0].draft, {
    kind: 'idea', body: 'Feature improvement\nShow the suburb beside each ride.', whereInApp: '',
  });
  assert.deepEqual(h.sends[0].shot, h.photo);
  assert.ok(h.textNodes().includes(liveSuccess));
  assert.ok(h.textNodes().includes('Feature improvement\nShow the suburb beside each ride.'));
  assert.ok(h.textNodes().includes('Sent with: v1.2.3 · embedded · Test phone'));
  assert.equal(h.field(general).value, '');
  assert.equal(h.field(where).value, '');
  assert.equal(h.hosts('Image').length, 0);
  await enter(h, general, 'Another thought');
  assert.ok(!h.textNodes().includes(liveSuccess));
});

test('live rejection keeps the selected intent, details, location and screenshot', async t => {
  const h = mount(t);
  await select(h, problem);
  await enter(h, problemDetail, 'The map is blank');
  await enter(h, where, '  Rides  ');
  await tap(h, add);
  h.state.sendGate = async () => { throw Error('Please try again on a stronger connection.'); };
  await tap(h, send);
  assert.ok(h.textNodes().includes('Please try again on a stronger connection.'));
  assert.equal(h.field(problemDetail).value, 'The map is blank');
  assert.equal(h.field(where).value, '  Rides  ');
  assert.deepEqual(h.sends[0].draft, { kind: 'bug', body: 'The map is blank', whereInApp: 'Rides' });
  assert.equal(h.hosts('Image')[0].source.uri, h.photo.uri);
  assert.ok(!h.textNodes().includes(liveSuccess));
});

for (const outcome of ['success', 'failure'] as const) test(`newer edits survive an earlier send’s ${outcome}`, async t => {
  const h = mount(t);
  await select(h, feature);
  await enter(h, featureDetail, 'Original words');
  h.render();
  assert.equal(h.field(featureDetail).value, 'Original words');
  await tap(h, add);
  const sending = deferred<void>();
  h.state.sendGate = () => sending.promise;
  h.button(send).onPress();
  await h.tick();
  await enter(h, featureDetail, 'x'.repeat(981));
  await select(h, improve);
  await enter(h, where, 'Calendar');
  if (outcome === 'success') sending.resolve();
  else sending.reject(Error('Old send failed'));
  await h.tick();
  assert.deepEqual(h.sends[0].draft, { kind: 'idea', body: 'Feature request\nOriginal words', whereInApp: '' });
  assert.equal(h.field(improveDetail).value, 'x'.repeat(981));
  assert.equal(h.field(where).value, 'Calendar');
  assert.equal(h.hosts('Image')[0].source.uri, h.photo.uri);
  assert.ok(h.textNodes().includes('Shorten your feedback by 1 character.'));
  assert.ok(!h.textNodes().includes(liveSuccess));
  assert.ok(!h.textNodes().includes('Old send failed'));
});

test('reselecting the current intent during send keeps the submitted revision', async t => {
  const h = mount(t);
  await select(h, other);
  await enter(h, otherDetail, 'These words go once.');
  const sending = deferred<void>();
  h.state.sendGate = () => sending.promise;
  h.button(send).onPress();
  await h.tick();
  await select(h, other);
  sending.resolve();
  await h.tick();
  assert.ok(h.textNodes().includes('These words go once.'));
  assert.ok(h.textNodes().includes(liveSuccess));
  assert.equal(h.field(general).value, '');
  assert.equal(h.radio(other).accessibilityState.checked, false);
  assert.equal(h.sends.length, 1);
});

test('genuine intent changes away and back create a newer draft during send', async t => {
  const h = mount(t);
  await select(h, other);
  await enter(h, otherDetail, 'Words for another draft.');
  const sending = deferred<void>();
  h.state.sendGate = () => sending.promise;
  h.button(send).onPress();
  await h.tick();
  await select(h, problem);
  await select(h, other);
  sending.resolve();
  await h.tick();
  assert.equal(h.field(otherDetail).value, 'Words for another draft.');
  assert.equal(h.radio(other).accessibilityState.checked, true);
  assert.ok(h.textNodes().includes('Words for another draft.'));
  assert.ok(!h.textNodes().includes(liveSuccess));
  assert.equal(h.sends.length, 1);
});

test('a picker failure preserves the uncertain-send warning and its read-only refresh', async t => {
  const h = mount(t);
  await select(h, other);
  await enter(h, otherDetail, 'Check whether these words arrived.');
  h.state.sendGate = async () => { throw Error(unconfirmed); };
  await tap(h, send);
  h.state.pickGate = async () => { throw new PickProblem('Photo permission is off.'); };
  await tap(h, add);
  assert.ok(h.textNodes().includes('Photo permission is off.'));
  assert.ok(h.textNodes().includes(unconfirmed));
  assert.equal(h.field(otherDetail).value, 'Check whether these words arrived.');
  assert.equal(h.hosts('Image').length, 0);
  await tap(h, refresh);
  assert.equal(h.state.refreshes, 1);
  assert.equal(h.sends.length, 1);
  assert.ok(h.textNodes().includes(unconfirmed));
  assert.ok(h.textNodes().includes('Photo permission is off.'));
});

for (const timing of ['before', 'after'] as const) test(`edits ${timing} an uncertain response keep the warning and read-only history check`, async t => {
  const h = mount(t);
  await select(h, other);
  await enter(h, otherDetail, 'The first report');
  const sending = deferred<void>();
  h.state.sendGate = () => sending.promise;
  const submitted = h.button(send).onPress();
  if (timing === 'before') await enter(h, otherDetail, 'Newer words');
  sending.reject(Error(unconfirmed));
  await submitted;
  await h.tick();
  assert.ok(h.textNodes().includes(unconfirmed));
  if (timing === 'after') await enter(h, otherDetail, 'Newer words');
  await enter(h, where, 'Members');
  await tap(h, add);
  assert.ok(h.textNodes().includes(unconfirmed));
  await tap(h, refresh);
  assert.equal(h.state.refreshes, 1);
  assert.equal(h.sends.length, 1);
  assert.equal(h.field(otherDetail).value, 'Newer words');
  assert.equal(h.field(where).value, 'Members');
  assert.equal(h.hosts('Image')[0].source.uri, h.photo.uri);
  h.state.revision++;
  h.render();
  assert.ok(!h.textNodes().includes(unconfirmed));
  assert.equal(h.field(general).value, '');
});

test('uncertain send and history-load failure offer a read-only refresh', async t => {
  const h = mount(t);
  h.state.ready = false;
  h.render();
  assert.ok(h.textNodes().includes('Loading…'));
  await select(h, other);
  await enter(h, otherDetail, 'Possibly submitted');
  h.state.sendGate = async () => { throw Error(unconfirmed); };
  await tap(h, send);
  assert.ok(h.textNodes().includes(unconfirmed));
  assert.equal(h.field(otherDetail).value, 'Possibly submitted');
  await tap(h, refresh);
  assert.equal(h.state.refreshes, 1);
  assert.equal(h.sends.length, 1);

  await enter(h, otherDetail, 'Different draft');
  h.state.ready = true;
  h.state.loadError = 'Couldn’t load history.';
  h.render();
  assert.ok(h.textNodes().includes('Couldn’t load history.'));
  await tap(h, refresh);
  assert.equal(h.state.refreshes, 2);
  assert.equal(h.sends.length, 1);
  assert.equal(h.field(otherDetail).value, 'Different draft');

  h.state.sendGate = async () => { h.state.loadError = 'Couldn’t load history.'; };
  await tap(h, send);
  assert.ok(h.textNodes().includes(liveSuccess));
  assert.ok(h.textNodes().includes('Couldn’t load history.'));
  assert.equal(h.field(general).value, '');
  await tap(h, refresh);
  assert.equal(h.sends.length, 2);
  assert.ok(h.textNodes().includes('Different draft'));
});

test('a history refresh exposes its pending state and coalesces rapid taps', async t => {
  const h = mount(t);
  h.state.loadError = 'Couldn’t load history.';
  h.render();
  const loading = deferred<void>();
  h.state.refreshGate = async () => { await loading.promise; h.state.loadError = null; };
  const check = h.button(refresh).onPress;
  check();
  check();
  await h.tick();
  assert.equal(h.state.refreshes, 1);
  assert.equal(h.button(refresh).accessibilityState.busy, true);
  loading.resolve();
  await h.tick();
  assert.equal(h.button(refresh).accessibilityState.busy, false);
  assert.ok(h.textNodes().includes(empty));
});

for (const boundary of ['unmount', 'same account replacement', 'new member', 'approval loss', 'mode switch'] as const) {
  test(`${boundary} retires the old picker, draft and retained edit/send handles`, async t => {
    const h = mount(t);
    await select(h, problem);
    await enter(h, problemDetail, 'Private draft');
    const oldSend = h.button(send).onPress;
    const oldEdit = h.field(problemDetail).onChangeText;
    const oldPick = h.button(add).onPress;
    const picking = deferred<unknown[]>();
    h.state.pickGate = () => picking.promise;
    oldPick();
    if (boundary === 'unmount') h.render(null);
    if (boundary === 'same account replacement') h.state.revision++;
    if (boundary === 'new member') h.state.member = h.family;
    const original = h.state.member;
    if (boundary === 'approval loss') h.state.member = { ...original, approval: 'suspended' };
    if (boundary === 'mode switch') h.state.demo = true;
    oldSend();
    h.render('form');
    if (boundary === 'approval loss') { h.state.member = original; h.render(); }
    oldSend();
    oldEdit('A retained edit');
    oldPick();
    picking.resolve([h.photo]);
    await h.tick();
    assert.equal(h.sends.length, 0);
    assert.equal(h.picks.length, 1);
    assert.equal(h.field(general).value, '');
    assert.equal(h.hosts('Image').length, 0);
    assert.ok(!h.textNodes().includes(unconfirmed));
  });
}

test('a pending send’s guard retires before replacement and completion leaves the next member’s draft intact', async t => {
  const h = mount(t);
  await select(h, other);
  await enter(h, otherDetail, 'Old member words');
  const sending = deferred<void>();
  h.state.sendGate = () => sending.promise;
  const oldSend = h.button(send).onPress;
  oldSend();
  h.state.member = h.family;
  assert.equal(typeof h.sends[0].current, 'function');
  assert.equal(h.sends[0].current(), false);
  oldSend();
  h.render();
  h.state.sendGate = async () => {};
  await enter(h, general, 'Next member words');
  sending.reject(Error('Previous account failed.'));
  await h.tick();
  assert.equal(h.field(general).value, 'Next member words');
  assert.ok(!h.textNodes().includes('Previous account failed.'));
  assert.equal(h.sends.length, 1);
});

test('Family demo send stays in its own history and keepers can act on it from Board', async t => {
  const h = mount(t);
  h.render('board');
  assert.match(h.text(), /App feedback on Me/);
  h.state.demo = true;
  h.state.member = h.family;
  h.render('form');
  await select(h, feature);
  await enter(h, featureDetail, 'A ride check-in map');
  await tap(h, add);
  assert.ok(h.textNodes().includes(demoPhoto));
  await tap(h, send);
  const body = 'Feature request\nA ride check-in map';
  assert.ok(h.textNodes().includes(demoSuccess));
  assert.ok(h.textNodes().includes(body));
  assert.equal(h.sends[0].draft.kind, 'idea');

  h.state.member = h.owner;
  h.render();
  assert.ok(!h.textNodes().includes(body), 'keeper’s personal history should only contain own feedback');
  h.render('board');
  assert.ok(h.textNodes().includes(body));
  assert.ok(h.textNodes().includes('AN IDEA'));
  assert.equal(h.field('Reply').maxLength, 600);
  assert.ok(h.textNodes().includes('They can read your reply in Your feedback.'));
  assert.ok(h.button('Email Member Family'));
  await tap(h, 'Mark Member Family’s report looking into it');
  assert.equal(h.answers[0].status, 'looking');
  assert.equal(h.answers[0].reply, '');
  await enter(h, 'Reply', 'We’re looking at the map.');
  await tap(h, 'Send a reply to Member Family');
  await enter(h, 'New reply', 'The latest reply.');
  await tap(h, 'Send a reply to Member Family');
  await tap(h, 'Mark Member Family’s report done');
  assert.ok(h.button('Reopen Member Family’s report'));
  assert.ok(h.textNodes().includes('DONE'));
  assert.ok(h.textNodes().includes('The latest reply.'));
  assert.ok(!h.textNodes().includes('We’re looking at the map.'));
  h.state.member = h.family;
  h.render('form');
  assert.ok(h.textNodes().includes('The latest reply.'));
  assert.ok(h.textNodes().includes('DONE'));
});

test('ordinary ideas and a member-authored heading pass through both report cards verbatim', t => {
  const h = mount(t);
  const bodies = ['Keep the ride calendar easy to scan.\nThanks.', 'Feature request\n\nMy original line.'];
  h.state.feedback = bodies.map((body, index) => report(String(index), body));
  for (const surface of ['form', 'board']) {
    h.render(surface);
    assert.equal(h.textNodes().filter((line: string) => line === 'AN IDEA').length, 2);
    for (const body of bodies) assert.ok(h.textNodes().includes(body));
  }
});
