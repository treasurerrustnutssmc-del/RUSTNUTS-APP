// Standalone synthetic PostgreSQL overlap/DTO probe. No app import or real Storage bytes.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { canonicalMaintenanceAttachmentIntent, type MaintenanceAttachmentIntent } from '../domain/maintenanceAttachments';
import { maintenanceAttachmentIntentToDto, maintenanceAttachmentListFromJson, maintenanceAttachmentRemovalFromJson,
  maintenanceAttachmentRequestFromJson, maintenanceAttachmentUploadResultFromJson } from './maintenanceAttachmentsApi';

const database = process.argv[2];
if (!/^maintenance_attachments_[a-z0-9_]+$/.test(database ?? '')) throw Error('Use an isolated maintenance_attachments_ local test database.');
const host = process.env.PGHOST || '127.0.0.1';
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !host.startsWith('/')) throw Error('Local loopback or Unix socket only.');
const psql = process.env.PSQL || 'C:/Users/trish/.codex/tmp/rustnuts-pg-checks/pgsql/bin/psql.exe';
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329', '-U', 'postgres', '-d', database];
const env = { ...process.env, PGCLIENTENCODING: 'UTF8' };
const sql = (command: string) => execFileSync(psql, [...args, '-c', command], { encoding: 'utf8', windowsHide: true, env, timeout: 20_000 }).trim();
const q = (value: string) => `'${value.replace(/'/g, "''")}'`;
const json = (value: unknown) => q(JSON.stringify(value).replace(/[\u0080-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
const as = (owner: string) => `set request.jwt.claim.sub=${q(owner)};set role authenticated;`;
const clients: ReturnType<typeof spawn>[] = [];
const owners: string[] = [];
const paths: string[] = [];
const waiter = `attachment_wait_${randomUUID()}`;
let checks = 0;
const pass = (label: string) => { checks++; console.log(`PASS ${label}`); };
type Work = { owner: string; bike: string; book: string; entry: string; bookRevision: number; entryRevision: number };
type Manifest = { id: string; owner_id: string; request_id: string; object_path: string; byte_size: number; content_type: string; sha256: string; intent_fingerprint: string };

function connection() {
  const child = spawn(psql, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env }); clients.push(child);
  let output = '', failure = '';
  let waiting: { marker: string; resolve: (s: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> } | undefined;
  child.stdout.on('data', chunk => {
    output += chunk;
    if (waiting && output.includes(waiting.marker)) {
      const current = waiting; waiting = undefined; clearTimeout(current.timer);
      const at = output.indexOf(current.marker), result = output.slice(0, at).trim();
      output = output.slice(at + current.marker.length).trimStart(); current.resolve(result);
    }
  });
  child.stderr.on('data', chunk => { failure += chunk; });
  child.on('exit', code => { if (waiting) { clearTimeout(waiting.timer); waiting.reject(Error(`psql ${code}: ${failure}`)); waiting = undefined; } });
  return { query(command: string) { return new Promise<string>((resolve, reject) => {
    assert.equal(waiting, undefined); const marker = `end_${randomUUID()}`;
    waiting = { marker, resolve, reject, timer: setTimeout(() => { child.kill(); reject(Error(`Timeout: ${failure}`)); }, 20_000) };
    child.stdin.write(`${command};select '${marker}';\n`);
  }); } };
}
async function lockWait(name = waiter) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    if (sql(`select count(*) from pg_stat_activity where application_name=${q(name)} and wait_event_type='Lock'`) === '1') return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error('Actual lock overlap was not observed.');
}
function owner() {
  const id = randomUUID(); owners.push(id);
  sql(`insert into auth.users(id,email,email_confirmed_at) values('${id}','${id}@example.invalid',now());
   insert into public.members(id,chapter_id,full_name,status,approval) values('${id}',(select id from public.chapters where slug='west'),'Synthetic receipt owner','family','approved');`);
  return id;
}
function work(member: string): Work {
  const bike = randomUUID(); sql(`insert into public.bikes(id,member_id,make,model) values('${bike}','${member}','Synthetic','Attachment');`);
  const book = JSON.parse(sql(`${as(member)}select public.open_bike_maintenance('${bike}')`));
  const result = JSON.parse(sql(`${as(member)}select public.record_bike_maintenance('${book.id}','${randomUUID()}','{"performed_on":"2026-01-01","kind":"service","summary":"Synthetic work","odometer_km":null,"parts":"","notes":""}')`));
  return { owner: member, bike, book: book.id, entry: result.entry_id, bookRevision: 2, entryRevision: 1 };
}
const scope = (w: Work) => ({ ownerId: w.owner, bookId: w.book, entryId: w.entry });
const intent = (w: Work, requestId = randomUUID()): MaintenanceAttachmentIntent => ({ requestId, bookId: w.book, entryId: w.entry,
  bookRevision: w.bookRevision, entryRevision: w.entryRevision, name: 'Workshop receipt.pdf', contentType: 'application/pdf', byteSize: 400, sha256: 'a'.repeat(64) });
const reserve = (i: MaintenanceAttachmentIntent) => `select public.reserve_bike_maintenance_attachment(${json(maintenanceAttachmentIntentToDto(i))}::jsonb)`;
const finalize = (i: MaintenanceAttachmentIntent) => `select public.finalize_bike_maintenance_attachment('${i.requestId}')`;
function stage(w: Work, i = intent(w)): Manifest {
  maintenanceAttachmentUploadResultFromJson(JSON.parse(sql(`${as(w.owner)}${reserve(i)}`)), scope(w), i);
  const a = JSON.parse(sql(`select to_jsonb(a) from public.bike_maintenance_attachments a where owner_id='${w.owner}' and request_id='${i.requestId}'`)) as Manifest;
  paths.push(a.object_path);
  assert.equal(a.intent_fingerprint, createHash('sha256').update(canonicalMaintenanceAttachmentIntent(i), 'utf8').digest('hex'));
  return a;
}
function writeObject(a: Manifest) {
  sql(`insert into storage.objects(bucket_id,name,metadata,user_metadata) values('maintenance-attachments',${q(a.object_path)},
   ${json({ size: a.byte_size, mimetype: a.content_type })}::jsonb,
   ${json({ attachment_id: a.id, owner_id: a.owner_id, request_id: a.request_id, sha256: a.sha256, intent_fingerprint: a.intent_fingerprint })}::jsonb)`);
}
const attemptFunction = `create function pg_temp.attachment_try(command text) returns jsonb language plpgsql as $$declare result jsonb;begin execute command into result;return jsonb_build_object('ok',result);exception when others then return jsonb_build_object('error',sqlerrm,'code',sqlstate);end$$`;

async function main() {
  try {
    const member = owner(), first = connection(), second = connection();
    await first.query(attemptFunction); await second.query(`set application_name=${q(waiter)};${attemptFunction}`);
    async function overlap(w: Work, initial: string, following: string) {
      const saved = JSON.parse(await first.query(`begin;${as(w.owner)}select pg_temp.attachment_try(${q(initial)})`));
      assert.equal(saved.error, undefined, `First transaction failed: ${JSON.stringify(saved)}`);
      await second.query(as(w.owner));
      const pending = second.query(`select pg_temp.attachment_try(${q(following)})`);
      await lockWait(); await first.query('commit');
      return { saved: saved.ok, following: JSON.parse(await pending) };
    }

    let w = work(member), i = intent(w);
    let result = await overlap(w, reserve(i), reserve(i));
    assert.deepEqual(result.following.ok, result.saved);
    maintenanceAttachmentUploadResultFromJson(result.saved, scope(w), i);
    assert.equal(sql(`select count(*) from public.bike_maintenance_attachments where entry_id='${w.entry}'`), '1');
    pass('simultaneous exact reservation retry creates one manifest');

    w = work(member); i = intent(w);
    result = await overlap(w, reserve(i), reserve({ ...i, name: 'Different.pdf' }));
    assert.match(result.following.error, /already used/); pass('simultaneous changed tuple under the same key is refused');

    w = work(member); stage(w); stage(w);
    result = await overlap(w, reserve(intent(w)), reserve(intent(w)));
    assert.equal(result.saved.state, 'pending'); assert.match(result.following.error, /three receipts/);
    assert.equal(sql(`select count(*) from public.bike_maintenance_attachments where entry_id='${w.entry}'`), '3');
    pass('four overlapping reservations never exceed three occupied slots');

    w = work(member); i = { ...intent(w), name: '🔧 Café receipt.pdf' }; let a = stage(w, i); writeObject(a);
    result = await overlap(w, finalize(i), finalize(i));
    assert.deepEqual(result.following.ok, result.saved);
    maintenanceAttachmentUploadResultFromJson(result.saved, scope(w), i);
    assert.equal(sql(`select revision from public.bike_maintenance_books where id='${w.book}'`), '3');
    assert.equal(sql(`select revision from public.bike_maintenance_entries where id='${w.entry}'`), '2');
    pass('exact finalize overlap commits once and Unicode fingerprint matches the pure contract');

    w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
    const competing = intent(w), b = stage(w, competing); writeObject(b);
    result = await overlap(w, finalize(i), finalize(competing));
    assert.equal(result.saved.state, 'saved'); assert.equal(result.following.ok.state, 'removed');
    assert.equal(sql(`select count(*) from public.bike_maintenance_attachments where entry_id='${w.entry}' and state='saved'`), '1');
    pass('competing finalizations cannot reuse either captured parent revision');

    w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
    result = await overlap(w, `select public.set_bike_maintenance_reading('${w.book}',2,'{"odometer_km":100,"observed_on":"2026-01-01","correction":false}')`, finalize(i));
    assert.equal(result.following.ok.state, 'removed');
    assert.equal(sql(`select revision from public.bike_maintenance_entries where id='${w.entry}'`), '1');
    pass('book-only update while finalize waits invalidates the original upload');

    w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
    result = await overlap(w, `select public.edit_bike_maintenance_entry('${w.entry}',1,'{"performed_on":"2026-01-01","kind":"repair","summary":"Changed work","odometer_km":null,"parts":"","notes":""}')`, finalize(i));
    assert.equal(result.following.ok.state, 'removed'); pass('entry update while finalize waits cannot publish stale content');

    for (const kind of ['entry', 'book', 'bike'] as const) {
      w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
      const command = kind === 'entry' ? `select 'null'::jsonb from public.remove_bike_maintenance_entry('${w.entry}',1)`
        : kind === 'book' ? `select 'null'::jsonb from public.erase_bike_maintenance('${w.book}',2)`
        : `select 'null'::jsonb from public.remove_bike('${w.bike}')`;
      result = await overlap(w, command, finalize(i));
      assert.equal(result.following.ok.state, 'removed');
      assert.equal(sql(`select count(*) from private.storage_purge where bucket='maintenance-attachments' and path=${q(a.object_path)} and done_at is null`), '1');
      pass(`${kind} removal while finalize waits ends the reservation and queues the exact object`);
    }

    w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
    result = await overlap(w, `reset role;select 'null'::jsonb from public.bikes where id='${w.bike}' for update;update public.members set approval='suspended' where id='${member}';select 'null'::jsonb`, finalize(i));
    assert.match(result.following.error, /approved owners/);
    assert.equal(sql(`select state from public.bike_maintenance_attachments where id='${a.id}'`), 'pending');
    sql(`update public.members set approval='approved' where id='${member}'`);
    pass('approval is checked again after the real parent lock wait');

    w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
    result = await overlap(w, `reset role;select 'null'::jsonb from public.bikes where id='${w.bike}' for update;update public.bike_maintenance_attachments set expires_at=clock_timestamp()-interval '1 second' where id='${a.id}';select 'null'::jsonb`, finalize(i));
    assert.equal(result.following.ok.state, 'removed'); pass('expiry is evaluated after waiting, not at transaction start');

    w = work(member); i = intent(w); a = stage(w, i); writeObject(a);
    const saved = JSON.parse(sql(`${as(member)}${finalize(i)}`));
    const remove = `select public.remove_bike_maintenance_attachment('${w.book}','${w.entry}','${a.id}',3,2)`;
    result = await overlap(w, remove, reserve(i));
    maintenanceAttachmentRemovalFromJson(result.saved, scope(w), a.id, { bookRevision: 3, entryRevision: 2 });
    assert.equal(result.following.ok.state, 'removed');
    const changed = JSON.parse(await second.query(`select pg_temp.attachment_try(${q(reserve({ ...i, bookRevision: 3 }))})`));
    assert.match(changed.error, /already used/); assert.equal(saved.state, 'saved');
    pass('remove racing exact retry is terminal; altered book fingerprint cannot revive it');

    const erased = owner(); w = work(erased); i = intent(w); a = stage(w, i); writeObject(a);
    result = await overlap(w, "select 'null'::jsonb from public.delete_my_account()", finalize(i));
    assert.match(result.following.error, /unavailable/);
    assert.equal(sql(`select count(*) from private.maintenance_attachment_requests where owner_id='${erased}'`), '0');
    pass('account erasure wins against a waiting finalization and removes all request state');

    const lateOwner = owner(); w = work(lateOwner); i = intent(w); a = stage(w, i);
    sql(`delete from auth.users where id='${lateOwner}';update private.storage_purge set done_at=clock_timestamp() where bucket='maintenance-attachments' and path=${q(a.object_path)};`);
    writeObject(a); sql('set role service_role;select public.sweep_maintenance_attachments()');
    assert.equal(sql(`select count(*) from private.storage_purge where bucket='maintenance-attachments' and path=${q(a.object_path)} and done_at is null`), '1');
    pass('Storage completion after account erasure and prior purge is queued from actual objects');

    w = work(member); i = intent(w); a = stage(w, i);
    const checked = JSON.parse(sql(`${as(member)}select public.bike_maintenance_attachment_request('${w.book}','${w.entry}','${i.requestId}')`));
    assert.equal(maintenanceAttachmentRequestFromJson(checked, scope(w), i.requestId, i).state, 'pending');
    const listed = JSON.parse(sql(`${as(member)}select public.bike_maintenance_attachments('${w.book}','${w.entry}')`));
    assert.equal(maintenanceAttachmentListFromJson(listed, scope(w)).pendingCount, 1);
    pass('live SQL list/check DTOs satisfy the frozen strict parsers');
    console.log(`${checks} attachment SQL overlap/contract cases passed.`);
  } finally {
    for (const child of clients) child.kill();
    if (owners.length) sql(`delete from auth.users where id in (${owners.map(q).join(',')});`);
    if (paths.length) sql(`delete from storage.objects where bucket_id='maintenance-attachments' and name in (${paths.map(q).join(',')});`);
  }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
