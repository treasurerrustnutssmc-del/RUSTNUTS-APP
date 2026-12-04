import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { charitySteps, validateWire } from './charityPlaceWaitParity.testkit';
import { charityLocalSql } from './charityPlaceWaitSqlParity.testkit';
import { demoAnswerAsync, fixture } from './parityFixture.testkit';

const cases = fixture.cases.filter(c => String(c.action).startsWith('charityPlaceWait'));

for (const c of cases) test(c.name, async () => {
  assert.equal(await demoAnswerAsync(c), null);
});

const database = process.env.CHARITY_WAIT_PARITY_DB;
test('real role-scoped PostgreSQL returns the shared results and valid wire DTOs for every charity journey', { skip: !database }, () => {
  assert.match(database!, /^charity_place_wait_parity_[a-z0-9_]+$/);
  const host = process.env.PGHOST || '127.0.0.1';
  assert.ok(['127.0.0.1', '::1'].includes(host));
  const env = { ...process.env, PGCLIENTENCODING: 'UTF8' } as NodeJS.ProcessEnv;
  for (const key of Object.keys(env)) if (/^PG(HOSTADDR|SERVICE|SERVICEFILE)$/i.test(key)) delete env[key];
  const result = spawnSync(env.PSQL || 'psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', env.PGPORT || '54329',
    '-U', 'postgres', '-d', database!], { env, input: charityLocalSql(cases), encoding: 'utf8', timeout: 120_000, windowsHide: true, maxBuffer: 10_000_000 });
  if (result.error) throw result.error;
  const lines = result.stdout.split(/\r?\n/);
  const passed = lines.filter(s => s.startsWith('PASS ')).length;
  assert.equal(result.status, 0, String(cases[passed]?.action) + '\n' + result.stderr);
  let index = 0, steps = charitySteps(cases[0]), values = new Map<string, unknown>();
  const expectedIndexes = () => steps.flatMap((s, i) => s.method === 'check' || s.error ? [] : [i]);
  let seen: number[] = [];
  for (const line of lines) {
    if (line.startsWith('PASS ')) {
      assert.equal(line, 'PASS ' + cases[index].action);
      assert.deepEqual(seen, expectedIndexes(), 'SQL observations for ' + cases[index].name);
      seen = [];
      index++;
      if (index < cases.length) steps = charitySteps(cases[index]);
      values = new Map();
    }
    if (line.startsWith('WIRE ')) {
      const [i, raw] = JSON.parse(line.slice(5)) as [number, unknown];
      validateWire(steps[i], raw, values);
      seen.push(i);
    }
  }
  assert.equal(passed, cases.length);
});
