import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { demoAnswerAsync, fixture, parityToday, type ParityCase } from './parityFixture.testkit';
import { maintenanceAttachmentsLocalSql } from './maintenanceAttachmentsSqlParity.testkit';

const cases = JSON.parse(readFileSync(new URL('../../docs/superpowers/specs/maintenanceAttachments-parity-fragment.json', import.meta.url), 'utf8')) as ParityCase[];

test('attachment cases participate in the canonical shared demo/SQL fixture', () => {
  assert.deepEqual(fixture.cases.filter(c => String(c.action).startsWith('maintenanceAttachment')), cases);
});

for (const c of cases) test(c.name, async () => {
  assert.equal(await demoAnswerAsync(c), c.allowed ? null : c.refusal);
});

const database = process.env.MAINTENANCE_ATTACHMENTS_PARITY_DB;
test('generated attachment cases agree with the actual local PostgreSQL RPCs', { skip: !database }, () => {
  assert.match(database!, /^maintenance_attachments_[a-z0-9_]+$/);
  const host = process.env.PGHOST || '127.0.0.1';
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(host) || host.startsWith('/'), 'Use a local test PostgreSQL host.');
  const output = execFileSync(process.env.PSQL || 'C:/Users/trish/.codex/tmp/rustnuts-pg-checks/pgsql/bin/psql.exe',
    ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database!],
    { input: maintenanceAttachmentsLocalSql(cases, fixture.members, parityToday()), encoding: 'utf8', windowsHide: true, timeout: 30_000, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } });
  assert.match(output, /18 attachment SQL parity cases passed/);
});
