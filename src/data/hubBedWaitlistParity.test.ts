import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { hubBedWaitlistLocalSql } from './hubBedWaitlistSqlParity.testkit';
import { demoAnswerAsync, fixture, type ParityCase } from './parityFixture.testkit';

const cases = JSON.parse(readFileSync(new URL('../../docs/superpowers/specs/hubBedWaitlist-parity-fragment.json', import.meta.url), 'utf8')) as ParityCase[];

test('the canonical demo and SQL fixture includes every shared bed waitlist scenario', () => {
  assert.deepEqual(fixture.cases.filter(c => String(c.action).startsWith('hubBedWaitlist')), cases);
});

for (const c of cases) test(c.name, async () => {
  assert.equal(await demoAnswerAsync(c), c.allowed ? null : c.refusal);
});

const database = process.env.HUB_BED_WAITLIST_PARITY_DB;
test('the shared cases agree with the actual local waitlist and registration RPCs', { skip: !database }, () => {
  assert.equal(database, 'hub_bed_waitlist_parity');
  const host = process.env.PGHOST || '127.0.0.1';
  assert.ok(['127.0.0.1', '::1'].includes(host), 'Use a loopback address for the synthetic parity database.');
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^PG(HOSTADDR|SERVICE|SERVICEFILE)$/i.test(key)) delete env[key];
  }
  env.PGCLIENTENCODING = 'UTF8';
  const output = execFileSync(process.env.PSQL || 'psql',
  ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database],
  { input: hubBedWaitlistLocalSql(cases, fixture), encoding: 'utf8', windowsHide: true, timeout: 60_000, env });
  assert.equal(output.split(/\r?\n/).filter(line => line.startsWith('PASS ')).length, cases.length);
  assert.ok(output.includes(cases.length + ' bed waitlist SQL parity cases passed'));
});
