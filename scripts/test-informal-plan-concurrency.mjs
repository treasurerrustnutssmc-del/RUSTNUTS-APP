// Synthetic local fixtures only. Name an isolated, migrated database; never use a template.
// Both connections must overlap at an observed PostgreSQL lock wait before either is released.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const database = process.argv[2];
if (!database || !/^[a-zA-Z0-9_]+$/.test(database)) throw new Error('Name an isolated local test clone.');
const psql = process.env.PSQL || 'psql';
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', process.env.PGHOST || '127.0.0.1',
  '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database];
const sql = text => execFileSync(psql, [...args, '-c', text], { encoding: 'utf8', windowsHide: true }).trim();
const owner = randomUUID(); const reader = randomUUID(); const clients = [];
const input = place => JSON.stringify({ title: 'Concurrency check', details: '', place,
  starts_at: new Date(Date.now() + 86400000).toISOString(), ends_at: new Date(Date.now() + 90000000).toISOString(), audience_chapter_id: null });
const original = input('Town cafe'); const changed = JSON.stringify({ ...JSON.parse(original), place: 'Other cafe' });
const waiterName = `catchup_wait_${owner}`;
function connection(name) {
  const child = spawn(psql, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); clients.push(child);
  let output = ''; let failure = ''; let waiting;
  child.stdout.on('data', chunk => {
    output += chunk;
    if (waiting && output.includes(waiting.marker)) {
      const task = waiting; waiting = undefined; clearTimeout(task.timer);
      const end = output.indexOf(task.marker); const result = output.slice(0, end).trim();
      output = output.slice(end + task.marker.length).trimStart(); task.resolve(result);
    }
  });
  child.stderr.on('data', chunk => { failure += chunk; });
  child.on('exit', code => {
    if (waiting) { clearTimeout(waiting.timer); waiting.reject(new Error(`${name}: psql exited ${code}: ${failure}`)); waiting = undefined; }
  });
  return { query: command => new Promise((resolve, reject) => {
    assert.equal(waiting, undefined, 'one command at a time per connection');
    const marker = `end_${randomUUID()}`;
    waiting = { marker, resolve, reject, timer: setTimeout(() => { child.kill(); reject(new Error(`${name}: query timed out`)); }, 15000) };
    child.stdin.write(`${command}; select '${marker}';\n`);
  }) };
}
async function waitForLock() {
  const until = Date.now() + 10000;
  while (Date.now() < until) {
    if (sql(`select count(*) from pg_stat_activity where application_name='${waiterName}' and wait_event_type='Lock'`) === '1') return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('The second connection never waited on the first transaction.');
}
const create = () => sql(`set request.jwt.claim.sub='${owner}'; set role authenticated;
  select public.create_informal_plan('${randomUUID()}','${original}'::jsonb);`);
try {
  sql(`insert into auth.users(id,email,email_confirmed_at) values
    ('${owner}','catchup-owner-${owner}@example.com',now()),('${reader}','catchup-reader-${reader}@example.com',now());
    insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
    select id,(select id from public.chapters where slug='west'),'Synthetic catch-up member','full','approved',current_date
    from auth.users where id in ('${owner}','${reader}');`);
  const first = connection('first'); const second = connection('second');
  await second.query(`set application_name='${waiterName}'; create function pg_temp.try_plan(p_command text) returns jsonb language plpgsql as $$
    begin execute p_command; return jsonb_build_object('ok',true); exception when others then return jsonb_build_object('error',sqlerrm); end $$`);
  const quoted = value => `'${value.replace(/'/g, "''")}'`;
  const overlap = async (firstActor, firstCommand, secondActor, secondCommand, expected) => {
    await first.query(`begin; set local request.jwt.claim.sub='${firstActor}'; set local role authenticated; ${firstCommand}`);
    await second.query(`set request.jwt.claim.sub='${secondActor}'; set role authenticated`);
    const pending = second.query(`select pg_temp.try_plan(${quoted(secondCommand)})`);
    await waitForLock(); await first.query('commit');
    assert.deepEqual(JSON.parse(await pending), { error: expected });
  };
  let plan = create();
  await overlap(reader, `select public.answer_informal_plan('${plan}',1,'in')`, owner,
    `select public.edit_informal_plan('${plan}',1,'${changed}'::jsonb)`,
    'Someone has answered. Cancel this catch-up and make a new one to change the time or place.');
  console.log('PASS: an overlapping answer locks the later place edit.');
  plan = create();
  await overlap(owner, `select public.edit_informal_plan('${plan}',1,'${changed}'::jsonb)`, reader,
    `select public.answer_informal_plan('${plan}',1,'in')`, 'This catch-up changed. Refresh before trying again.');
  console.log('PASS: an overlapping edit refuses the old-revision answer.');
  plan = create();
  await overlap(owner, `select public.cancel_informal_plan('${plan}',1)`, reader,
    `select public.answer_informal_plan('${plan}',1,'in')`, 'This catch-up was cancelled.');
  console.log('PASS: an overlapping cancellation refuses the later answer.');
  const request = randomUUID(); const createCall = `select public.create_informal_plan('${request}','${original}'::jsonb)`;
  const firstId = await first.query(`begin; set local request.jwt.claim.sub='${owner}'; set local role authenticated; ${createCall}`);
  await second.query(`set request.jwt.claim.sub='${owner}'; set role authenticated`);
  const repeated = second.query(createCall);
  await waitForLock(); await first.query('commit');
  assert.equal(await repeated, firstId);
  assert.equal(sql(`select count(*) from public.informal_plans where owner_id='${owner}' and request_id='${request}'`), '1');
  console.log('PASS: overlapping identical creates return the same plan and create one row.');
  plan = create();
  await first.query(`begin; update public.informal_plans set starts_at=clock_timestamp()-interval '1 hour',ends_at=clock_timestamp()+interval '5 seconds' where id='${plan}'`);
  await second.query(`set request.jwt.claim.sub='${reader}'; set role authenticated`);
  const expiring = second.query(`select pg_temp.try_plan(${quoted(`select public.answer_informal_plan('${plan}',1,'in')`)})`);
  await waitForLock();
  assert.equal(await first.query(`select a.xact_start < p.ends_at from pg_stat_activity a cross join public.informal_plans p where a.application_name='${waiterName}' and p.id='${plan}'`), 't',
    'the waiting answer must begin before expiry for this regression to be meaningful');
  // The waiter began before expiry. Hold the row until after its new end, then commit it.
  await first.query(`select pg_sleep(greatest(0,extract(epoch from ((select ends_at from public.informal_plans where id='${plan}')-clock_timestamp())))+0.1); commit`);
  assert.deepEqual(JSON.parse(await expiring), { error: 'This catch-up has ended.' });
  console.log('PASS: an answer waiting across expiry uses the current server time.');
} finally {
  for (const child of clients) child.kill();
  sql(`delete from auth.users where id in ('${owner}','${reader}');`);
}
