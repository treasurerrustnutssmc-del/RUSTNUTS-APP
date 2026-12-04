import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// Each caller is a separate psql backend. Release the owning transaction only after PostgreSQL identifies its PID.
const database = process.argv[2];
assert.ok(database);
assert.match(database, /^club_assets_(?:(?:service|fix1)_)?1204_[a-z0-9_]+$/);
const host = process.env.PGHOST ?? '127.0.0.1';
assert.ok(['127.0.0.1', 'localhost'].includes(host) || host.startsWith('/'));
const bin = process.env.PSQL ?? 'psql';
const args = ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT ?? '54329', '-U', 'postgres', '-d', database];
const options = { windowsHide: true, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } };
const flags = "set plpgsql.check_asserts=on; set client_min_messages=warning; set statement_timeout='30s'; set lock_timeout='26s';";
/** @param {unknown} value */
const quote = value => "'" + String(value).replaceAll("'", "''") + "'";
/** @param {string} query */
const sql = query => execFileSync(bin, args, { ...options, encoding: 'utf8', input: flags + query, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
assert.equal(sql("select current_setting('plpgsql.check_asserts');"), 'on');
const prefix = 'Training-' + randomUUID().slice(0, 8) + '-';
const chapter = randomUUID();
sql(`insert into public.chapters(id,slug,name,area) values(${quote(chapter)},${quote(prefix)},'G04 training','Test');`);
/** @param {string|null} [role] */
function member(role = null) {
  const id = randomUUID();
  sql(`insert into auth.users(id) values(${quote(id)}); insert into public.members(id,chapter_id,full_name,status,approval)
    values(${quote(id)},${quote(chapter)},'Training member','full','approved');` +
    (role ? `insert into public.positions(member_id,chapter_id,role,started_on) values(${quote(id)},${quote(chapter)},${quote(role)},current_date-1);` : ''));
  return id;
}
const board = member('treasurer'), deputy = member('secretary'), reader = member(), keeper = member();
/** @param {string} id */
const auth = id => `set local role authenticated; set local request.jwt.claim.sub=${quote(id)};`;
/** @param {string} actor @param {string} asset @param {string} op @param {number|null} revision @param {object} input @param {string} [request] */
function cmd(actor, asset, op, revision, input, request = randomUUID()) {
  return auth(actor) + `select public.club_asset_apply_v1(${quote(request)},${quote(op)},${quote(asset)},${revision ?? 'null'},${quote(JSON.stringify(input))}::jsonb);`;
}
/** @param {string} query */
const result = query => JSON.parse(sql('begin;' + query + 'commit;'));
/** @param {{revision?:number}} reply @param {number} revision */
const saved = (reply, revision) => assert.equal(reply.revision, revision, JSON.stringify(reply));
/** @param {{code?:string}} reply @param {string} code */
const refused = (reply, code) => assert.equal(reply.code, code, JSON.stringify(reply));
/** @param {unknown} reply */
const opaque = reply => assert.deepEqual(reply, { v: 1, settled: true });
let seq = 0;
const label = () => prefix + (++seq);
/** @param {string} a @param {string} text @param {string} [actor] @param {string} [req] */
const reg = (a, text, actor = board, req = randomUUID()) => cmd(actor, a, 'register', null, { label: text, kind: 'equipment' }, req);
function asset(text = label()) { const a = randomUUID(); saved(result(reg(a, text)), 1); return a; }
// Cold-read a legacy roster through actual RPCs before the fixture creates other subjects.
const { parseDetail, parsePage, recordAccessOf } = await import('../src/data/clubAssets/clubAssetContract.ts');
{
  const a = asset(), person = member(), read = randomUUID();
  for (const [road, full, expected] of [
    ['\t', '  Jade\tSmith', 'Jade'], ['   ', '\u00a0Tess Smith', 'Tess'],
    ['\u2003', ' \t\uFEFF', 'Member'], ['\u00a0Scout 🐾\u2003', 'Unused', 'Scout 🐾'],
  ]) {
    sql(`update public.members set road_name=${quote(road)},full_name=${quote(full)} where id=${quote(person)};`);
    /** @type {import('../src/data/clubAssets/clubAssetContract.ts').PeopleQuery} */
    const q = { kind: 'people', mode: 'live', actorId: board, assetId: a, assetRevision: 1, read,
      purpose: 'custodian', query: expected, limit: 50, cursor: null };
    const page = parsePage(result(auth(board) + `select public.club_asset_people_v1(${quote(a)},'custodian',${quote(expected)},${quote(read)},null,50);`), q);
    assert.deepEqual(page.items.find(row => row.id === person), { id: person, label: expected });
  }
  saved(result(cmd(board, a, 'appoint', 1, { memberId: person })), 2);
  for (const [road, full, expected] of [['\t', '  Jade\tSmith', 'Jade'], ['   ', '\t', 'Member'], ['👩‍🔧', 'Unused', '👩‍🔧']]) {
    sql(`update public.members set road_name=${quote(road)},full_name=${quote(full)} where id=${quote(person)};`);
    const detail = parseDetail(result(auth(board) + `select public.club_asset_detail_v1(${quote(a)},${quote(read)});`), a, read);
    assert.equal(detail.asset?.custodianLabel, expected);
  }
  console.log('Legacy UTF-8 member labels passed cold SQL detail and picker decoding');
}
/** @param {string} a @param {string} who @param {string} target @param {number} revision */
const offer = (a, who, target, revision) => cmd(who, a, 'offer', revision, { recipientId: target, dueOn: null });
/** @param {string} a */
const offerId = a => sql(`select id from private.club_asset_offers where asset_id=${quote(a)} and state='pending';`);
/** @param {string} a */
const pos = a => JSON.parse(sql(`select to_jsonb(p) from private.club_asset_positions p where asset_id=${quote(a)};`));
/** @param {string} who */
const erase = who => `delete from auth.users where id=${quote(who)};`;
/** @param {string} a */
const scopeLock = a => `select pg_advisory_xact_lock(hashtextextended('g04:asset:'||${quote(a)},0));`;
/** @param {string} query @param {boolean} [held] */
function session(query, held = false) {
  const name = 'g04_' + randomUUID();
  const child = spawn(bin, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { err += chunk; });
  const done = new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  child.stdin.write(flags + `set application_name=${quote(name)}; begin;\n${query}\n`);
  if (held) child.stdin.write('\\echo G04_BARRIER\n'); else child.stdin.end('commit;\n');
  return { name, child, done, out: () => out, err: () => err };
}
/** @param {()=>boolean} test @param {string} why */
async function until(test, why) {
  const end = Date.now() + 17000;
  do { if (test()) return; await delay(25); } while (Date.now() < end);
  throw new Error(why);
}
/** @param {string} query */
async function holder(query) {
  const a = session(query, true);
  try {
    await until(() => a.out().includes('G04_BARRIER') || a.child.exitCode !== null, 'holder never reached barrier');
    assert.ok(a.out().includes('G04_BARRIER'), a.err());
    return a;
  } catch (e) { a.child.kill(); throw e; }
}
let waits = 0;
/** @param {ReturnType<typeof session>} a @param {ReturnType<typeof session>} b */
async function blocked(a, b) {
  await until(() => {
    assert.equal(b.child.exitCode, null, 'waiter completed before blocking: ' + b.err() + b.out());
    return sql(`select exists(select from pg_stat_activity a join pg_stat_activity b on a.pid=any(pg_blocking_pids(b.pid))
      where a.application_name=${quote(a.name)} and b.application_name=${quote(b.name)} and b.wait_event_type='Lock');`) === 't';
  }, 'pg_blocking_pids did not identify expected holder');
  waits++;
}
/** @param {ReturnType<typeof session>} s @param {string} [statement] */
async function finish(s, statement = '') {
  if (statement) s.child.stdin.end(statement + '\n');
  assert.equal(await s.done, 0, s.err());
  return s.out().replace('G04_BARRIER', '').trim();
}
/** @param {string} description @param {string} first @param {string} second @param {string} [close] @param {()=>void} [beforeRelease] */
async function race(description, first, second, close = 'commit;', beforeRelease = () => { }) {
  const a = await holder(first); let b;
  try {
    b = session(second); await blocked(a, b); await beforeRelease();
    const x = await finish(a, close), y = await finish(b);
    console.log(description);
    return [x ? JSON.parse(x) : null, y ? JSON.parse(y) : null];
  } finally { if (a.child.exitCode === null) a.child.kill(); if (b && b.child.exitCode === null) b.child.kill(); }
}

{
  const a = asset(); const [one, two] = await race('two pending nominations', offer(a, board, reader, 1), offer(a, deputy, keeper, 1));
  saved(one, 2); refused(two, 'STALE'); assert.equal(sql(`select count(*) from private.club_asset_offers where asset_id=${quote(a)} and state='pending'`), '1');
}
for (const competitor of ['decline', 'receive_store', 'set_hold']) for (const acceptFirst of [true, false]) {
  const a = asset(); saved(result(offer(a, board, reader, 1)), 2);
  const id = offerId(a), accept = cmd(reader, a, 'accept', 2, { offerId: id });
  const other = cmd(competitor === 'decline' ? reader : deputy, a, competitor, 2, competitor === 'decline' ? { offerId: id } : competitor === 'set_hold' ? { held: true } : {});
  const [x, y] = await race(`accept/${competitor}, accept first=${acceptFirst}`, acceptFirst ? accept : other, acceptFirst ? other : accept);
  saved(x, 3); refused(y, acceptFirst && competitor !== 'decline' ? 'STALE' : 'UNAVAILABLE');
  assert.equal(pos(a).holder_id, acceptFirst ? reader : null);
  assert.equal(sql(`select count(*) from private.club_asset_events where asset_id=${quote(a)} and revision=3`), acceptFirst || competitor === 'decline' ? '1' : '2');
}
for (const changed of [false, true]) {
  const a = randomUUID(), key = randomUUID(), text = label(), first = reg(a, text, board, key);
  const [x, y] = await race('same request, changed=' + changed, first, reg(a, changed ? label() : text, board, key));
  saved(x, 1); if (changed) refused(y, 'KEY_REUSED'); else assert.deepEqual(x, y);
  assert.deepEqual(result(first), x);
}
for (const commit of [false, true]) for (const type of ['register/register', 'rename/register', 'vacating rename/register']) {
  const old = label(), fresh = label(), a = type === 'register/register' ? randomUUID() : asset(old), b = randomUUID();
  const first = type === 'register/register' ? reg(a, fresh) : cmd(board, a, 'rename', 1, { label: fresh });
  const competing = type === 'vacating rename/register' ? old : fresh;
  const [x, y] = await race(type + ' commit=' + commit, first, reg(b, ' ' + competing.toUpperCase() + ' ', deputy), commit ? 'commit;' : 'rollback;');
  saved(x, type === 'register/register' ? 1 : 2);
  const occupied = type === 'vacating rename/register' ? !commit : commit;
  if (occupied) refused(y, 'LABEL_TAKEN'); else saved(y, 1);
  assert.equal(sql(`select count(*) from private.club_asset_subjects where id=${quote(b)};`), occupied ? '0' : '1');
  if (type !== 'register/register') assert.equal(sql(`select label from private.club_asset_subjects where id=${quote(a)};`), commit ? fresh : old);
}
for (const kind of ['actor', 'nominee', 'sender']) {
  const a = asset(), m = member(), staffActor = kind === 'actor' ? m : board;
  if (kind === 'actor') saved(result(cmd(board, a, 'appoint', 1, { memberId: m })), 2);
  if (kind === 'sender') saved(result(offer(a, board, m, 1)), 2);
  const statement = kind === 'actor' ? cmd(staffActor, a, 'receive_store', 2, {}) : kind === 'nominee' ? offer(a, board, m, 1) : cmd(m, a, 'accept', 2, { offerId: offerId(a) });
  const person = kind === 'sender' ? board : m;
  const aSession = await holder(`update public.members set approval='suspended' where id=${quote(person)};`);
  const bSession = session(statement);
  try {
    await blocked(aSession, bSession); await finish(aSession, 'commit;');
    if (kind === 'actor') { assert.notEqual(await bSession.done, 0); assert.match(bSession.err(), /UNAVAILABLE/); }
    else refused(JSON.parse(await finish(bSession)), ['sender','return date'].includes(kind) ? 'STATE' : 'UNAVAILABLE');
    assert.equal(pos(a).place, 'unknown'); console.log('post-wait membership: ' + kind);
  } finally { aSession.child.kill(); bSession.child.kill(); sql(`update public.members set approval='approved' where id=${quote(person)};`); }
}
for (const operation of ['offer', 'accept']) for (const deletionFirst of [false, true]) {
  const a = asset(), m = member(); let statement = offer(a, board, m, 1);
  if (operation === 'accept') { saved(result(statement), 2); statement = cmd(m, a, 'accept', 2, { offerId: offerId(a) }); }
  const aSession = await holder(deletionFirst ? erase(m) : statement), bSession = session(deletionFirst ? statement : erase(m));
  try {
    await blocked(aSession, bSession); await finish(aSession, 'commit;');
    if (deletionFirst && operation === 'accept') { assert.notEqual(await bSession.done, 0); assert.match(bSession.err(), /UNAVAILABLE/); }
    else { const out = await finish(bSession); if (deletionFirst) opaque(JSON.parse(out)); }
    assert.equal(pos(a).holder_id, null); assert.equal(pos(a).place, !deletionFirst && operation === 'accept' ? 'recheck' : 'unknown');
    assert.equal(sql(`select count(*) from private.club_asset_receipts where actor_id=${quote(m)} or target_member_id=${quote(m)}`), '0');
    assert.equal(sql(`select count(*) from private.club_asset_offers where asset_id=${quote(a)} and state='pending'`), '0');
    console.log(operation + ' vs deletion, deletion first=' + deletionFirst);
  } finally { aSession.child.kill(); bSession.child.kill(); }
}
for (const deletionFirst of [true, false]) for (const changed of [true, false]) {
  const a = asset(), m = member(), key = randomUUID();
  const original = cmd(reader, a, 'appoint', 1, { memberId: m }, key), altered = cmd(reader, a, 'appoint', 1, { memberId: keeper }, key);
  refused(result(original), 'UNAVAILABLE');
  const replay = changed ? altered : original;
  const [x, y] = await race('receipt replay vs deletion, changed=' + changed + ' deletion first=' + deletionFirst, deletionFirst ? erase(m) : replay, deletionFirst ? replay : erase(m));
  if (deletionFirst) opaque(y); else refused(x, changed ? 'KEY_REUSED' : 'UNAVAILABLE');
  opaque(result(original)); opaque(result(altered));
  assert.equal(sql(`select (digest is null and outcome is null and target_member_id is null and asset_id is null) from private.club_asset_receipts where actor_id=${quote(reader)} and request_id=${quote(key)}`), 't');
}
{
  const [a, b] = [member(), member()].sort(), k1 = randomUUID(), k2 = randomUUID();
  refused(result(cmd(a, randomUUID(), 'appoint', 1, { memberId: b }, k1)), 'UNAVAILABLE');
  refused(result(cmd(b, randomUUID(), 'appoint', 1, { memberId: a }, k2)), 'UNAVAILABLE');
  // Prevent the first deletion from finishing its sorted union. It already holds the first receipt;
  // the second deletion must wait on it, even though these identities have no shared business subject.
  const barrier = await holder(`select 1 from private.club_asset_receipts where actor_id=${quote(b)} and request_id=${quote(k2)} for update;`);
  const first = session(erase(a)); let second;
  try {
    await blocked(barrier, first); second = session(erase(b)); await blocked(first, second);
    await finish(barrier, 'commit;'); await Promise.all([finish(first), finish(second)]);
    assert.equal(sql(`select count(*) from private.club_asset_receipts where actor_id in (${quote(a)},${quote(b)}) or target_member_id in (${quote(a)},${quote(b)})`), '0');
    console.log('ordered reciprocal refused-receipt erasure union');
  } finally { barrier.child.kill(); first.child.kill(); second?.child.kill(); }
}


// Service and custody use the same request and subject locks. Capture each post-wait outcome through a new backend.
const today = sql('select private.club_date();');
const taskBody = { type: 'routine', instruction: 'Synthetic instruction', dueOn: today, dueKm: null };
/** @param {string} a @param {string} [actor] @param {number} [revision] */
function addTask(a, actor = board, revision = 1) {
  saved(result(cmd(actor, a, 'add_task', revision, taskBody)), revision + 1);
  return sql(`select id from private.club_asset_tasks where asset_id=${quote(a)} and state='open';`);
}
/** @param {string} a @param {string} id @param {string} actor @param {number} revision */
const complete = (a, id, actor, revision) => cmd(actor, a, 'finish_task', revision,
  { taskId: id, performedOn: today, note: 'Synthetic completion', costCents: null });
/** @param {string} a */
function workFacts(a) {
  const facts = JSON.parse(sql(`select jsonb_build_array(
  (select count(*) from private.club_asset_work where asset_id=${quote(a)}),
  (select count(*) from private.club_asset_work where asset_id=${quote(a)} and voided_at is null),
  (select count(*) from private.club_asset_tasks where asset_id=${quote(a)} and state='open'),
  (select count(*) from private.club_asset_events where asset_id=${quote(a)}),
  (select revision from private.club_asset_subjects where id=${quote(a)}));`));
  const read = randomUUID();
  const fresh = parseDetail(result(auth(board) + `select public.club_asset_detail_v1(${quote(a)},${quote(read)});`), a, read).asset;
  assert.ok(fresh);
  assert.deepEqual([fresh.dueServices, fresh.needsReading, fresh.revision], [facts[2], 0, facts[4]]);
  return facts;
}
for (const first of ['finish_task', 'set_hold', 'second_completion']) {
  const a = asset(), task = addTask(a);
  const finishTask = complete(a, task, board, 2), rival = first === 'second_completion' ?
    complete(a, task, deputy, 2) : cmd(deputy, a, 'set_hold', 2, { held: true });
  const [winner, loser] = await race('service/custody race: ' + first,
    first === 'set_hold' ? rival : finishTask, first === 'set_hold' ? finishTask : rival);
  saved(winner, 3);
  refused(loser, 'STALE');
  assert.deepEqual(workFacts(a), first === 'set_hold' ? [0, 0, 1, 3, 3] : [1, 1, 0, 3, 3]);
}
for (const voidFirst of [false, true]) {
  const a = asset(), t = addTask(a);
  saved(result(complete(a, t, board, 2)), 3);
  const work = sql(`select id from private.club_asset_work where asset_id=${quote(a)};`);
  const cancel = cmd(deputy, a, 'void_work', 3, { workId: work }), redo = complete(a, t, board, voidFirst ? 4 : 3);
  const [x, y] = await race('linked void/recompletion: void first=' + voidFirst, voidFirst ? cancel : redo, voidFirst ? redo : cancel);
  if (voidFirst) {
    saved(x, 4);
    saved(y, 5);
    assert.deepEqual(workFacts(a), [2, 1, 0, 6, 5]);
  }
  else {
    refused(x, 'STATE');
    saved(y, 4);
    assert.deepEqual(workFacts(a), [1, 0, 1, 5, 4]);
  }
}
for (const costFirst of [false, true]) {
  const a = asset(), t = addTask(a);
  saved(result(complete(a, t, board, 2)), 3);
  const work = sql(`select id from private.club_asset_work where asset_id=${quote(a)};`);
  const cost = cmd(deputy, a, 'set_work_cost', null, { workId: work, expectedCostVersion: 1, costCents: 0 }), hold = cmd(board, a, 'set_hold', 3, { held: true });
  const [x, y] = await race('private correction and public hold: cost first=' + costFirst, costFirst ? cost : hold, costFirst ? hold : cost);
  assert.equal((costFirst ? x : y).costVersion, 2);
  saved(costFirst ? y : x, 4);
  assert.deepEqual(workFacts(a), [1, 1, 0, 4, 4]);
}
for (const erasedFirst of [false, true]) {
  const writer = member(), a = asset();
  saved(result(cmd(board, a, 'appoint', 1, { memberId: writer })), 2);
  const t = addTask(a, board, 2), writing = complete(a, t, writer, 3);
  const one = await holder(erasedFirst ? erase(writer) : writing), two = session(erasedFirst ? writing : erase(writer));
  try {
    await blocked(one, two);
    await finish(one, 'commit;');
    if (erasedFirst) {
      assert.notEqual(await two.done, 0);
      assert.match(two.err(), /UNAVAILABLE/);
    }
    else await finish(two);
    assert.deepEqual(workFacts(a), erasedFirst ? [0, 0, 1, 4, 4] : [1, 1, 0, 5, 5]);
    assert.equal(sql(`select count(*) from private.club_asset_work where asset_id=${quote(a)} and (author_id is not null or note is not null)`), '0');
    assert.equal(sql(`select instruction from private.club_asset_tasks where id=${quote(t)}`), taskBody.instruction);
    console.log('service note vs author erasure, deletion first=' + erasedFirst);
  } finally {
    one.child.kill();
    two.child.kill();
  }
}

// An office may end while the waiter holds accepted membership and waits for the subject or label.
{
  const sender = member('vice_president'), a = asset();
  saved(result(cmd(board, a, 'receive_store', 1, {})), 2);
  saved(result(cmd(board, a, 'appoint', 2, { memberId: sender })), 3);
  saved(result(offer(a, sender, deputy, 3)), 4);
  const first = scopeLock(a) + `update public.positions set ended_on=private.club_date() where member_id=${quote(sender)};`;
  const [, out] = await race('lapsed same-day operator sender still holds the storage appointment', first,
    cmd(deputy, a, 'accept', 4, { offerId: offerId(a) }));
  refused(out, 'STATE'); assert.equal(pos(a).place, 'store'); assert.equal(pos(a).custodian_id, sender);
}
{
  const registrar = member('vice_president'), name = label(), a = randomUUID();
  const first = reg(randomUUID(), name, board) + `reset role;update public.positions set ended_on=private.club_date() where member_id=${quote(registrar)};`;
  const [, out] = await race('same-day caller loses office during canonical label wait', first, reg(a, name.toUpperCase(), registrar));
  refused(out, 'UNAVAILABLE'); assert.equal(sql(`select count(*) from private.club_asset_subjects where id=${quote(a)}`), '0');
}
// Preserve the actual predecessor clock definition and ownership. The mapped clock exists only in this
// dedicated proof database. Its elapsed time is real; moving the origin places Melbourne midnight
// between an observed waiter's transaction start and its final decision.
{
  const clockSchema = 'g04_clock_' + randomUUID().replaceAll('-', '');
  const originalClock = sql("select pg_get_functiondef('private.club_date(timestamptz)'::regprocedure);");
  const acting = member(), roleId = randomUUID();
  sql(`insert into public.positions(id,member_id,chapter_id,role,started_on,acting_until,acting_why)
    values(${quote(roleId)},${quote(acting)},${quote(chapter)},'road_captain',date '2026-12-01',date '2026-12-04','Synthetic acting test');`);
  sql(`begin; create schema ${clockSchema}; revoke all on schema ${clockSchema} from public,anon,authenticated,service_role;
    create table ${clockSchema}.origin(boundary timestamptz); insert into ${clockSchema}.origin values(null);
    create or replace function private.club_date(at_time timestamptz default now()) returns date language sql stable security definer set search_path='' as $clock$
      select case when boundary is null then date '2026-12-04' else
        ((at_time+((timestamp '2026-12-05 00:00' at time zone 'Australia/Melbourne')-boundary)) at time zone 'Australia/Melbourne')::date end
      from ${clockSchema}.origin $clock$; commit;`);
  try {
    for (const kind of ['caller', 'sender', 'register label', 'rename label', 'service', 'return date']) {
      sql(`update ${clockSchema}.origin set boundary=null;`);
      const a = asset(), taken = label(), target = randomUUID(), key = randomUUID();
      let first = scopeLock(a), second;
      if (kind === 'caller') second = cmd(acting, a, 'appoint', 1, { memberId: keeper }, key);
      if (kind === 'service') second = cmd(acting,a,'log_work',1,{type:'repair',performedOn:'2026-12-04',note:'Synthetic',costCents:null},key);
      if (kind === 'return date') {
        saved(result(cmd(board,a,'offer',1,{recipientId:reader,dueOn:'2026-12-04'})),2);
        second = cmd(reader,a,'accept',2,{offerId:offerId(a)},key);
      }
      if (kind === 'sender') {
        saved(result(offer(a, acting, board, 1)), 2);
        second = cmd(board, a, 'accept', 2, { offerId: offerId(a) }, key);
      }
      if (kind.endsWith('label')) {
        first = reg(randomUUID(), taken, board);
        second = kind === 'register label' ? reg(target, taken, acting, key) : cmd(acting, a, 'rename', 1, { label: taken }, key);
      }
      const prior = sql(`select row_to_json(s) from private.club_asset_subjects s where id=${quote(a)}`);
      assert.ok(second);
      const [, r] = await race('crossed Melbourne midnight: ' + kind, first, second, 'rollback;', () => {
        sql(`update ${clockSchema}.origin set boundary=clock_timestamp();`);
      });
      refused(r, 'DAY_CHANGED'); refused(result(second), 'DAY_CHANGED');
      assert.equal(sql(`select row_to_json(s) from private.club_asset_subjects s where id=${quote(a)}`), prior);
      assert.equal(sql(`select count(*) from private.club_asset_subjects where id=${quote(target)}`), '0');
      const fresh = kind === 'return date' ? cmd(reader,a,'accept',2,{offerId:offerId(a)}) : kind === 'sender' ? cmd(board, a, 'accept', 2, { offerId: offerId(a) }) : cmd(acting, a, 'rename', 1, { label: label() });
      refused(result(fresh), ['sender','return date'].includes(kind) ? 'STATE' : 'UNAVAILABLE');
    }
    sql(`update ${clockSchema}.origin set boundary=null;`);
    const subject = asset(), k = randomUUID();
    const privateRequest = cmd(acting, subject, 'set_work_cost', null, { workId: randomUUID(), expectedCostVersion: 1, costCents: null }, k);
    refused(result(privateRequest), 'STATE');
    const [, replayed] = await race('lapsed private receipt visibility after the final wait', scopeLock(subject),
      cmd(acting, subject, 'rename', 1, { label: label() }, k), 'commit;', () => { sql(`update ${clockSchema}.origin set boundary=clock_timestamp();`); });
    opaque(replayed);
  } finally {
    sql(`begin; ${originalClock}; drop table ${clockSchema}.origin; drop schema ${clockSchema}; commit;`);
    assert.equal(sql("select pg_get_functiondef('private.club_date(timestamptz)'::regprocedure);"), originalClock);
  }
}
// Decode genuine SQL output against the same cold contract used by the demo and live adapter.
{
  const a = asset(); saved(result(cmd(board, a, 'appoint', 1, { memberId: keeper })), 2);
  saved(result(offer(a, board, reader, 2)), 3); saved(result(cmd(reader, a, 'accept', 3, { offerId: offerId(a) })), 4);
  for (const actor of [board, reader, keeper, deputy]) {
    const read = randomUUID();
    /** @param {string} who */
    const detail = who => result(auth(who) + `select public.club_asset_detail_v1(${quote(a)},${quote(read)});`);
    const reply = parseDetail(detail(actor), a, read);
    assert.ok(reply.asset);
    assert.equal(reply.asset.viewer.holder, actor === reader);
    const access = recordAccessOf(reply);
    /** @type {import('../src/data/clubAssets/clubAssetContract.ts').AssetsQuery} */
    const q = { kind: 'assets', mode: 'live', actorId: actor, read, filter: 'all', canAdd: reply.asset.viewer.operator, canReadRetired: reply.asset.viewer.operator, limit: 1, cursor: null };
    /** @param {string|null} cursor */
    const cards = cursor => result(auth(actor) + `select public.club_assets_page_v1('all',${quote(read)},${cursor ? quote(cursor) : 'null'},1);`);
    const first = parsePage(cards(null), q); assert.equal(first.items[0].source, 'rusty_bus'); assert.ok(first.nextCursor);
    parsePage(cards(first.nextCursor), { ...q, cursor: first.nextCursor }, undefined, first);
    if (actor === board) {
      /** @type {import('../src/data/clubAssets/clubAssetContract.ts').RecordsQuery} */
      const rq = { kind: 'records', mode: 'live', actorId: actor, read, assetId: a, stream: 'custody', assetRevision: 4, limit: 2, cursor: null };
      /** @param {string|null} cursor */
      const records = cursor => result(auth(actor) + `select public.club_asset_records_v1(${quote(a)},'custody',${quote(read)},${cursor ? quote(cursor) : 'null'},2);`);
      const p = parsePage(records(null), rq, access); assert.ok(p.nextCursor);
      parsePage(records(p.nextCursor), { ...rq, cursor: p.nextCursor }, access, p);
      /** @type {import('../src/data/clubAssets/clubAssetContract.ts').PeopleQuery} */
      const pq = { kind: 'people', mode: 'live', actorId: actor, read, assetId: a, assetRevision: 4, purpose: 'custodian', query: ' Training ', limit: 1, cursor: null };
      /** @param {string|null} cursor */
      const people = cursor => result(auth(actor) + `select public.club_asset_people_v1(${quote(a)},'custodian',' Training ',${quote(read)},${cursor ? quote(cursor) : 'null'},1);`);
      const p1 = parsePage(people(null), pq); assert.ok(p1.nextCursor);
      const p2 = parsePage(people(p1.nextCursor), { ...pq, cursor: p1.nextCursor }, undefined, p1);
      const target = [...p1.items, ...p2.items].find(person => person.id !== actor)?.id;
      assert.ok(target, 'need a distinct eligible picker candidate to exercise an incoming block');
      sql(`insert into public.member_blocks(blocker_id,blocked_id) values(${quote(target)},${quote(actor)});`);
      try { assert.throws(() => people(p1.nextCursor), /VIEW_CHANGED/); } finally { sql(`delete from public.member_blocks where blocker_id=${quote(target)} and blocked_id=${quote(actor)};`); }
    }
  }
}
const { busProjectionMatrix, serviceProjectionMatrix } = await import('../src/data/clubAssetsParity.testkit.ts');
/** @param {string} who @returns {import('../src/data/clubAssets/clubAssetContract.ts').ClubAssetsPort} */
function livePort(who) {
  /** @param {string} name @param {unknown[]} params */
  const call = (name, params) => result(auth(who) + `select public.${name}(${params.map(v => v === null ? 'null' : quote(typeof v === 'object' ? JSON.stringify(v) : v)).join(',')});`);
  return {
    apply: async c => call('club_asset_apply_v1', [c.requestId, c.op, c.assetId, c.expected, c.input]),
    detail: async (id, r) => call('club_asset_detail_v1', [id, r]),
    page: async (filter, q) => call('club_assets_page_v1', [filter, q.read, q.cursor, q.limit]),
    records: async (id, stream, q) => call('club_asset_records_v1', [id, stream, q.read, q.cursor, q.limit]),
    people: async (id, purpose, query, q) => call('club_asset_people_v1', [id, purpose, query, q.read, q.cursor, q.limit]),
  };
}
await serviceProjectionMatrix(livePort, 'live', today, board, member(), member());
console.log('G04 cold operator, custodian, ordinary and retired projection matrix passed');
const ad = randomUUID(), bc = randomUUID();
const seedBus = /** @param {boolean} reverse */ (reverse) => {
  const rows = [`(${quote(bc)},100,date '2020-01-01 BC',${quote(board)})`, `(${quote(ad)},900,date '2019-01-01',${quote(board)})`];
  sql(`delete from public.bus_km where id in (${quote(ad)},${quote(bc)});insert into public.bus_km(id,km,read_on,logged_by) values ${(reverse ? rows.reverse() : rows).join(',')};`);
};
const strikeAD = () => { sql(`begin;${auth(board)}select public.strike_bus_km(${quote(ad)});commit;`); };
await busProjectionMatrix(livePort, 'live', today, board, member(), seedBus, strikeAD);
const bus = '00000000-0000-4000-8000-000000000004';
assert.equal(sql(`select count(*) from private.club_asset_work where asset_id=${quote(bus)};`), '0');
console.log('Cold SQL Bus AD/BC, strike, nullable meter, final page, private completion and dated decisions passed');
console.log(`G04: ${waits} observed pg_blocking_pids waits, genuine cold SQL reads passed`);
