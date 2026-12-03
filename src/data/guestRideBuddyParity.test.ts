import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { guestRideBuddyParityAnswer } from './guestRideBuddyParity.testkit';
import { fixtureData, type ParityCase } from './parityFixture.testkit';

const cases = JSON.parse(readFileSync(new URL('../../supabase/tests/guestRideBuddyParityCases.json', import.meta.url), 'utf8')) as ParityCase[];

for (const c of cases) {
  test(c.name, async () => {
    const answer = await guestRideBuddyParityAnswer(c, fixtureData(c.without ?? [], '2026-12-03', c), '2026-12-03');
    assert.equal(answer, c.allowed ? null : c.refusal);
  });
}
