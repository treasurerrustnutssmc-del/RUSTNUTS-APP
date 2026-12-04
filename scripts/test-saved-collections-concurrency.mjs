// Local disposable PostgreSQL only. The observer confirms each blocked backend and its specific blocker.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const database = process.argv[2] ?? '';
if (!/^(rustnuts_saved_collections|saved_collections_1204_[a-z0-9_]+)$/.test(database)) {
  throw new Error('Expected the disposable Saved collections test database.');
}
const host = process.env.PGHOST || '127.0.0.1';
if (host !== '127.0.0.1' && !host.startsWith('/')) throw new Error('Use the local PostgreSQL test server.');
const psql = process.env.PSQL || 'psql';
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT || '54329',
  '-U', process.env.PGUSER || 'postgres', '-d', database];
const options = { encoding: 'utf8', windowsHide: true, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } };
const sql = input => execFileSync(psql, [...args, '-f', '-'], { ...options, input, timeout: 30000 }).trim();
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
const json = value => q(JSON.stringify(value)) + '::jsonb';
const actorSql = actor => 'set request.jwt.claim.sub=' + q(actor) + '; set role authenticated;';
const publicApply = cmd => 'public.apply_saved_collection(' + json(cmd) + ')';
const publicCheck = cmd => 'public.check_saved_collection(' + json(cmd) + ')';
const reply = (cmd, outcome = 'applied') => ({ requestId: cmd.requestId, collectionId: cmd.collectionId, outcome });
const create = (name, id = randomUUID()) => ({ op: 'create', requestId: id, collectionId: id, name });
const rename = (coll, rev, name) => ({ op: 'rename', requestId: randomUUID(), collectionId: coll, expectedRevision: rev, name });
const del = (coll, rev) => ({ op: 'delete', requestId: randomUUID(), collectionId: coll, expectedRevision: rev });
const add = (coll, rev, targetId, instanceId) => ({ op: 'setItem', requestId: randomUUID(), collectionId: coll,
  expectedRevision: rev, ref: { kind: 'route', targetId }, present: true, instanceId });
const save = (target, present = true) => 'public.set_member_bookmark(\'route\',' + q(target) + ',' + present + ')';
const erase = 'public.delete_my_account()';

function seedPerson(actor) {
  return 'insert into auth.users(id,email,email_confirmed_at) values(' + q(actor) + ',' + q(actor + '@example.invalid') + ',now());' +
    'insert into public.members(id,chapter_id,full_name,status,approval) values(' + q(actor) +
    ",(select id from public.chapters where slug='west'),'Synthetic Saved member','full','approved');";
}
const seedRoute = target => 'insert into public.routes(id,name,gpx) values(' + q(target) + ",'Saved race route','<gpx/>');";
function runVectors() {
  const vectors = JSON.parse(readFileSync(new URL('../supabase/tests/savedCollectionCommandVectors.json', import.meta.url), 'utf8'));
  const actor = randomUUID();
  const { targetId } = vectors.valid[2].input.ref;
  const stmts = ['begin;', 'set local plpgsql.check_asserts=on;', seedPerson(actor), seedRoute(targetId),
    actorSql(actor), 'select ' + save(targetId) + ';reset role;',
    'update public.member_saved_items set instance_id=' + q(vectors.valid[2].input.instanceId) + ' where member_id=' + q(actor) + ';',
    'create function pg_temp.refusal(stmt text) returns text language plpgsql as $$begin execute stmt; return null; ' +
      'exception when others then return sqlstate||\'/\'||sqlerrm; end$$;'];
  const check = (predicate, label) => stmts.push('do $$begin assert (' + predicate + '), ' + q(label) + '; end$$;');
  const testReply = (sqlCall, cmd, outcome) => check(sqlCall + '=' + json(reply(cmd, outcome)), cmd.op + ' ' + outcome);
  for (const { input, preimage, sha256, label } of vectors.valid) {
    const bytes = 'private.saved_collection_preimage(' + json(input) + ')';
    check("encode(" + bytes + ",'hex')=" + q(Buffer.from(preimage, 'utf8').toString('hex')), label + ' bytes');
    check("encode(sha256(" + bytes + "),'hex')=" + q(sha256), label + ' hash');
    stmts.push(actorSql(actor));
    testReply(publicCheck(input), input, 'unconfirmed');
    testReply(publicApply(input), input, 'applied');
    const reordered = Object.fromEntries(Object.entries(input).reverse());
    testReply(publicApply(reordered), input, 'applied');
    if (input.op === 'create') testReply(publicApply({ ...input, name: '\u00a0' + input.name + '\ufeff' }), input, 'applied');
    testReply(publicCheck(input), input, 'applied');
    stmts.push('reset role;');
    check('(select encode(payload_hash,\'hex\') from private.saved_collection_receipts where owner_id=' + q(actor) +
      ' and request_id=' + q(input.requestId) + ')=' + q(sha256), label + ' stored hash');
  }
  stmts.push(actorSql(actor));
  for (const { input } of vectors.valid) {
    testReply(publicApply(input), input, 'applied');
    testReply(publicCheck(input), input, 'applied');
  }
  for (const { input, code, modes, label } of [...vectors.reused, ...vectors.invalid]) {
    if (modes && !modes.includes('live')) continue;
    const literal = JSON.stringify(input);
    // JSONB cannot represent an unpaired surrogate or NUL. Assert the native parser fails before RPC entry.
    if (/\\u(?:d[89ab][0-9a-f]{2}|d[c-f][0-9a-f]{2}|0000)/i.test(literal)) {
      check("split_part(pg_temp.refusal(" + q('select ' + json(input)) + "), '/', 1) in ('22P02','22P05')", label + ' ingress');
    } else {
      for (const fn of [publicApply, publicCheck]) {
        check('pg_temp.refusal(' + q('select ' + fn(input)) + ')=' + q('P0001/' + code), label + ' refusal');
      }
    }
  }
  check("public.member_saved_collections()->'collections'='[]'::jsonb", 'historical replay never recreates the collection');
  stmts.push('reset role;');
  check('(select count(*) from private.saved_collection_receipts where owner_id=' + q(actor) + ')=5', 'only five accepted keys');
  sql(stmts.join('\n') + '\nrollback;');
  console.log('D08/1 SQL bytes, SHA-256, stored receipts, replay, key conflicts, invalid commands and raw Unicode ingress passed');
}

const children = [];
function connection(label) {
  const name = 'd08_' + label + '_' + randomUUID();
  const proc = spawn(psql, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  children.push(proc);
  let output = '', errors = '', pending;
  proc.stdout.setEncoding('utf8');
  proc.stderr.setEncoding('utf8');
  proc.stdout.on('data', chunk => {
    output += chunk;
    if (!pending) return;
    const end = output.indexOf(pending.marker);
    if (end < 0) return;
    clearTimeout(pending.timer);
    const result = output.slice(0, end).trim();
    output = output.slice(end + pending.marker.length);
    const { resolve } = pending;
    pending = undefined;
    resolve(result);
  });
  proc.stderr.on('data', chunk => { errors += chunk; });
  proc.on('exit', code => {
    if (pending) { clearTimeout(pending.timer); pending.reject(new Error(label + ' exited ' + code + ': ' + errors)); }
  });
  function query(stmt) {
    assert.equal(pending, undefined);
    return new Promise((resolve, reject) => {
      const marker = 'end_' + randomUUID();
      const timer = setTimeout(() => { proc.kill(); reject(new Error(label + ' timed out: ' + errors)); }, 20000);
      pending = { resolve, reject, marker, timer };
      proc.stdin.write(stmt + ';\nselect ' + q(marker) + ';\n');
    });
  }
  const setup = () => query('set application_name=' + q(name) + ";set statement_timeout='18s';" +
    'create function pg_temp.attempt(expression text) returns jsonb language plpgsql as $$declare result jsonb; begin ' +
    "execute 'select to_jsonb('||expression||')' into result; return jsonb_build_object('value',result); " +
    "exception when others then return jsonb_build_object('code',sqlstate,'message',sqlerrm); end$$");
  const call = async (actor, expr) => JSON.parse(await query(actorSql(actor) + 'select pg_temp.attempt(' + q(expr) + ');reset role'));
  return { name, setup, query, call };
}
async function waitForLock(waiter, blocker) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const blocked = sql('select exists(select from pg_stat_activity w join pg_stat_activity b on b.pid=any(pg_blocking_pids(w.pid))' +
      ' where w.application_name=' + q(waiter.name) + " and w.wait_event_type='Lock' and b.application_name=" + q(blocker.name) + ')');
    if (blocked === 't') return;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw new Error('No backend lock observed between ' + waiter.name + ' and ' + blocker.name);
}
const accepted = (result, cmd, outcome = 'applied') => assert.deepEqual(result, { value: reply(cmd, outcome) });
const refused = (result, message) => assert.deepEqual(result, { code: 'P0001', message });
const success = result => assert.ok(Object.hasOwn(result, 'value'), JSON.stringify(result));

async function verifyOrdinarySaveLocks() {
  const actor = randomUUID(), target = randomUUID();
  sql(seedPerson(actor) + seedRoute(target));
  const writer = connection('ordinary_save');
  await writer.setup();
  await writer.query('begin');
  success(await writer.call(actor, save(target)));
  // Distinguish the auth-owner lock from a later wait on the retained member row.
  for (const relation of ['auth.users', 'public.members']) {
    sql('do $$begin begin perform 1 from ' + relation + ' where id=' + q(actor) +
      ' for update nowait; raise exception ' + q('Positive Save must hold ' + relation + ' until transaction end') +
      '; exception when lock_not_available then null; end; end$$;');
  }
  await writer.query('rollback');
  assert.equal(sql('select count(*) from public.member_saved_items where member_id=' + q(actor)), '0');
  console.log('Ordinary positive Save holds auth.users and public.members through rollback');
}


async function runRaces() {
  const first = connection('first'), second = connection('second');
  await Promise.all([first.setup(), second.setup()]);
  let waits = 0;
  async function race(actor, firstExpr, secondExpr, release = 'commit') {
    await first.query('begin');
    const a = await first.call(actor, firstExpr);
    const contender = second.call(actor, secondExpr);
    // Attach the rejection handler before observing the third backend.
    const both = Promise.all([contender, (async () => {
      await waitForLock(second, first); waits++;
      await first.query(release);
    })()]);
    const [b] = await both;
    return [a, b];
  }
  const actor = randomUUID(), peer = randomUUID(), target = randomUUID(), other = randomUUID();
  sql(seedPerson(actor) + seedPerson(peer) + seedRoute(target) + seedRoute(other));
  const index = async who => (await first.call(who, 'public.member_saved_collections()')).value;
  const bookmark = async (who, id) => {
    success(await first.call(who, save(id)));
    return (await index(who)).refs.find(ref => ref.targetId === id).instanceId;
  };
  const token = await bookmark(actor, target), otherToken = await bookmark(actor, other);
  await bookmark(peer, target);
  const peerCreate = create('Private peer name');
  accepted(await first.call(peer, publicApply(peerCreate)), peerCreate);
  const peerBefore = await index(peer);
  const sourceBefore = (await first.call(peer, 'public.member_bookmarks()')).value;
  const command = create('Ride notes');
  let [a, b] = await race(actor, publicApply(command), publicApply(command));
  accepted(a, command); accepted(b, command);
  const coll = command.collectionId;
  const renameCmd = rename(coll, 1, 'Road routes');
  [a, b] = await race(actor, publicApply(renameCmd), publicApply({ ...renameCmd, name: 'Altered name' }));
  accepted(a, renameCmd); refused(b, 'D08_KEY_REUSED');
  const add1 = add(coll, 2, target, token), add2 = add(coll, 2, other, otherToken);
  [a, b] = await race(actor, publicApply(add1), publicApply(add2));
  accepted(a, add1); refused(b, 'D08_STALE'); accepted(await second.call(actor, publicCheck(add2)), add2, 'unconfirmed');
  let state = await index(actor);
  assert.equal(state.collections.length, 1); assert.equal(state.collections[0].revision, 3);
  assert.deepEqual(state.links, [{ collectionId: coll, kind: 'route', targetId: target }]);

  const beforeDelete = rename(coll, 3, 'Later label'), oldDelete = del(coll, 3);
  [a, b] = await race(actor, publicApply(beforeDelete), publicApply(oldDelete));
  accepted(a, beforeDelete); refused(b, 'D08_STALE');
  const deleteCmd = del(coll, 4), afterDelete = rename(coll, 4, 'Gone');
  [a, b] = await race(actor, publicApply(deleteCmd), publicApply(afterDelete));
  accepted(a, deleteCmd); refused(b, 'D08_NO_COLLECTION');
  assert.equal((await index(actor)).links.length, 0);
  const foreign = add(peerCreate.collectionId, 1, target, token);
  refused(await second.call(actor, publicApply(foreign)), 'D08_NO_COLLECTION');
  assert.equal(sql('select count(*) from private.saved_collection_receipts where owner_id=' + q(actor)), '5');

  const fresh = create('Current rides');
  accepted(await first.call(actor, publicApply(fresh)), fresh);
  const link = add(fresh.collectionId, 1, target, token);
  [a, b] = await race(actor, publicApply(link), save(target, false));
  accepted(a, link); success(b);
  const newToken = await bookmark(actor, target);
  assert.notEqual(newToken, token); accepted(await first.call(actor, publicApply(link)), link);
  assert.equal((await index(actor)).links.length, 0);
  const replaced = add(fresh.collectionId, 2, target, newToken);
  [a, b] = await race(actor, save(target, false), publicApply(replaced));
  success(a); refused(b, 'D08_NO_ITEM');
  accepted(await second.call(actor, publicCheck(replaced)), replaced, 'unconfirmed');

  // An uncommitted command is invisible to read-only Check, and rollback frees the writer for a different payload.
  const rolled = rename(fresh.collectionId, 2, 'Uncommitted');
  await first.query('begin');
  accepted(await first.call(actor, publicApply(rolled)), rolled);
  accepted(await second.call(actor, publicCheck(rolled)), rolled, 'unconfirmed');
  const changed = { ...rolled, name: 'Accepted after rollback' };
  const retry = second.call(actor, publicApply(changed));
  const [retried] = await Promise.all([retry, (async () => {
    await waitForLock(second, first); waits++; await first.query('rollback');
  })()]);
  accepted(retried, changed); refused(await first.call(actor, publicCheck(rolled)), 'D08_KEY_REUSED');
  // Catch a real refusal inside a still-open outer transaction. Its subtransaction releases both owner locks.
  await first.query('begin');
  refused(await first.call(actor, publicApply(rename(fresh.collectionId, 1, 'Stale'))), 'D08_STALE');
  const next = rename(fresh.collectionId, 3, 'Confirmed');
  accepted(await second.call(actor, publicApply(next)), next);
  await first.query('rollback');

  async function erased(who) {
    assert.equal(sql('select exists(select from public.members where id=' + q(who) + ' and account_deleted_on is not null)' +
      ' and not exists(select from auth.users where id=' + q(who) + ')' +
      ['public.member_saved_items', 'private.saved_collections', 'private.saved_collection_items', 'private.saved_collection_receipts']
        .map((table, i) => ' and not exists(select from ' + table + ' where ' + (i ? 'owner_id' : 'member_id') + '=' + q(who) + ')').join('')), 't');
    refused(await second.call(who, 'public.member_saved_collections()'), 'D08_ACCOUNT');
  }
  // Save -> delete, delete -> Save, Add -> delete, delete -> Add. Every deletion uses the ordinary RPC.
  for (const operation of ['Save', 'Add']) {
    for (const deleteFirst of [false, true]) {
      const who = randomUUID();
      sql(seedPerson(who));
      const owned = create('Private erasure fixture');
      accepted(await first.call(who, publicApply(owned)), owned);
      const attempted = operation === 'Add' ? add(owned.collectionId, 1, target, await bookmark(who, target)) : null;
      const expression = attempted ? publicApply(attempted) : save(target);
      [a, b] = await race(who, deleteFirst ? erase : expression, deleteFirst ? expression : erase);
      success(a);
      if (deleteFirst) refused(b, attempted ? 'D08_ACCOUNT' : 'Only approved members can do that.');
      else success(b);
      await erased(who);
    }
  }
  // Rolling back the auth deletion releases its lock and leaves the original account eligible to save.
  const survivor = randomUUID();
  sql(seedPerson(survivor));
  [a, b] = await race(survivor, erase, save(target), 'rollback');
  success(a); success(b); assert.equal((await index(survivor)).refs.length, 1);
  assert.deepEqual(await index(peer), peerBefore);
  assert.deepEqual((await first.call(peer, 'public.member_bookmarks()')).value, sourceBefore);
  state = await index(actor);
  assert.equal(state.collections.length, 1); assert.equal(state.collections[0].name, 'Confirmed');
  assert.deepEqual(state.links, []);
  console.log(waits + ' actual blocking interleavings passed, including both legacy Save/account erasure orders');
}

try {
  await verifyOrdinarySaveLocks();
  runVectors();
  await runRaces();
} finally {
  for (const proc of children) proc.stdin.end('\\q\n');
}
