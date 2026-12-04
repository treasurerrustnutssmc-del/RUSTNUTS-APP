import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChosenRemindersDemo } from './chosenRemindersDemo';
import { chosenReminderAnswer } from './chosenRemindersParity.testkit';
import { demoAnswerAsync, fixture, fixtureData } from './parityFixture.testkit';

const cases = fixture.cases.filter(c => String(c.action).startsWith('chosenReminder'));

test('chosen reminder parity is represented by sources, settings transitions and actual Melbourne instants', () => {
  for (const action of ['Service', 'Borrowed', 'Read', 'Set', 'Transition', 'SameChoice', 'Unissued', 'Window']) {
    assert.ok(cases.some(c => c.action === `chosenReminder${action}`), action);
  }
});

for (const c of cases) {
  test(c.name, async () => {
    const actual = await demoAnswerAsync(c);
    if (c.allowed) assert.equal(actual, null);
    else assert.notEqual(actual, null);
  });
}

const serviceOn = cases.find(c => c.action === 'chosenReminderTransition' && c.seed === 'service-on');
assert.ok(serviceOn, 'the shared service-on transition case is present');

for (const { name, corrupt, inPlace, message } of [
  { name: 'copied timestamp rewrites on both Family transitions', corrupt: [1, 2], inPlace: false,
    message: /Service consent changed on capability loss\./ },
  { name: 'an in-place timestamp rewrite on leaving Family', corrupt: [2], inPlace: true,
    message: /Service consent changed on capability restoration\./ },
]) {
  test(`the shared service-on vector catches ${name}`, async () => {
    const createWithOverwrite: typeof createChosenRemindersDemo = (io, state) => {
      assert.ok(state);
      const store = createChosenRemindersDemo(io, state);
      let phase = 0;
      return {
        ...store,
        reconcile(...args) {
          store.reconcile(...args);
          if (!corrupt.includes(++phase)) return;
          const [memberId] = args;
          const prefs = state.prefs.get(memberId);
          assert.ok(prefs);
          if (inPlace) prefs.service = io.now();
          else state.prefs.set(memberId, { ...prefs, service: io.now() });
        },
      };
    };

    const day = '2026-12-04';
    await assert.rejects(
      chosenReminderAnswer(serviceOn, fixtureData([], day, serviceOn), day, createWithOverwrite),
      { code: 'ERR_ASSERTION', message },
    );
  });
}
