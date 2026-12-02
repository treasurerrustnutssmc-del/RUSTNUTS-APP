// Local fictional fixtures only. Usage: node scripts/test-gallery-concurrency.mjs <clone_database>
// Set PSQL to a psql binary when it is not on PATH; PGPORT defaults to the local test port 54329.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const database = process.argv[2];
if (!database || !/^[a-zA-Z0-9_]+$/.test(database)) throw new Error('Name an isolated local test clone.');
const psql = process.env.PSQL || 'psql';
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', process.env.PGHOST || '127.0.0.1', '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database];
const sql = text => execFileSync(psql, [...args, '-c', text], { encoding: 'utf8', windowsHide: true }).trim();
const owner = randomUUID(); const request = randomUUID(); const path = `gallery/${owner}/concurrency.jpg`;
const items = JSON.stringify([{ kind: 'photo', path, poster_path: null, width: 100, height: 80, duration_ms: null }]);
const call = `public.submit_gallery_batch('${request}',null,'Concurrent',false,false,'${items}'::jsonb)`;
const lock = `pg_advisory_xact_lock(hashtextextended('gallery:${owner}:${request}',0))`;
const clients = [];
function connection(name) {
  const child = spawn(psql, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); clients.push(child);
  let output = ''; let failure = ''; let waiting;
  child.stdout.on('data', chunk => { output += chunk; if (waiting && output.includes(waiting.marker)) {
    const task = waiting; waiting = undefined; clearTimeout(task.timer);
    const end = output.indexOf(task.marker); const result = output.slice(0, end).trim(); output = output.slice(end + task.marker.length).trimStart(); task.resolve(result);
  } });
  child.stderr.on('data', chunk => { failure += chunk; });
  child.on('exit', code => { if (waiting) { clearTimeout(waiting.timer); waiting.reject(new Error(`${name}: psql exited ${code}: ${failure}`)); waiting = undefined; } });
  return { query: command => new Promise((resolve, reject) => {
    assert.equal(waiting, undefined, 'one command at a time per connection');
    const marker = `end_${randomUUID()}`;
    waiting = { marker, resolve, reject, timer: setTimeout(() => { child.kill(); reject(new Error(`${name}: query timed out`)); }, 15000) };
    child.stdin.write(`${command}; select '${marker}';\n`);
  }) };
}
async function waitForLock(name) {
  const until = Date.now() + 10000;
  while (Date.now() < until) {
    if (sql(`select count(*) from pg_stat_activity where application_name='${name}' and wait_event='advisory'`) === '1') return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error('The second connection never waited on the receipt lock.');
}
try {
  sql(`insert into auth.users(id,email,email_confirmed_at) values('${owner}','gallery-concurrency@example.com',now());
    insert into public.members(id,chapter_id,full_name,status,approval) values('${owner}',(select id from public.chapters where slug='west'),'Gallery concurrency','full','approved');
    insert into storage.objects(bucket_id,name,owner_id) values('chat-media','${path}','${owner}');`);
  const first = connection('first'); const second = connection('second'); const holder = connection('holder');
  const appName = `gallery_wait_${owner}`;
  const setup = `set request.jwt.claim.sub='${owner}'; create function pg_temp.call_gallery() returns jsonb language plpgsql as $$ begin return ${call}; exception when others then return jsonb_build_object('error',sqlerrm); end $$; set role authenticated`;
  await first.query(setup); await second.query(`set application_name='${appName}'; ${setup}`);
  assert.deepEqual(JSON.parse(await first.query(`begin; select ${call}`)), { count: 1 });
  const overlap = second.query('select pg_temp.call_gallery()');
  await waitForLock(appName); await first.query('commit');
  assert.deepEqual(JSON.parse(await overlap), { count: 1 });
  assert.equal(sql(`select count(*) from public.gallery_items where uploaded_by='${owner}'`), '1');
  assert.equal(sql(`select count(*) from private.gallery_submission_receipts where member_id='${owner}'`), '1');
  console.log('PASS: overlapping submissions on two connections return one receipt and create one row.');
  for (const revoke of ["approval='suspended'", "status='family'"]) {
    await holder.query(`begin; select ${lock}`);
    const waiting = second.query('select pg_temp.call_gallery()');
    await waitForLock(appName);
    sql(`update public.members set ${revoke} where id='${owner}'`);
    await holder.query('commit');
    assert.deepEqual(JSON.parse(await waiting), { error: 'Only approved members can do that.' });
    sql(`update public.members set approval='approved',status='full' where id='${owner}'`);
    assert.deepEqual(JSON.parse(await second.query('select pg_temp.call_gallery()')), { count: 1 });
    console.log(`PASS: ${revoke} during receipt-lock wait refuses replay; restored identity gets the original receipt.`);
  }
} finally {
  for (const child of clients) child.kill();
  sql(`delete from public.gallery_items where uploaded_by='${owner}'; delete from private.gallery_submission_receipts where member_id='${owner}';
    delete from storage.objects where bucket_id='chat-media' and name='${path}'; delete from public.members where id='${owner}'; delete from auth.users where id='${owner}';`);
}
