import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import cases from '../supabase/tests/archiveYearbookCases.json' with { type: 'json' };
const database = process.argv[2], host = process.env.PGHOST ?? '127.0.0.1';
assert.match(database ?? '', /^archive_yearbook_[a-z0-9_]+$/);
assert.ok(host === '127.0.0.1' || host === 'localhost' || host.startsWith('/'));
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', host, '-p', process.env.PGPORT ?? '54329', '-U', 'postgres', '-d', database];
const psql = process.env.PSQL ?? 'psql';
const options = { encoding: 'utf8' as const, windowsHide: true, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } };
const sql = (query: string) => execFileSync(psql, args, { ...options, input: query }).trim();
const lit = (v: string | null) => v === null ? 'null' : "'" + v.replaceAll("'", "''") + "'";
// A predecessor database contains real pre-feature rows before the additive migration runs.
const predecessorActor = 'ac000000-0000-0000-0000-000000000001';
const predecessorPhoto = 'ac000000-0000-0000-0000-000000000002';
if (process.argv[3] === '--seed-predecessor') {
  assert.equal(sql("select to_regprocedure('public.archive_save(uuid,uuid,uuid,jsonb)') is null"), 't');
  sql("begin;insert into auth.users(id) values(" + lit(predecessorActor) + ");" +
    "insert into public.members(id,chapter_id,full_name,status,approval) values(" + lit(predecessorActor) + ",(select id from public.chapters where slug='west'),'Predecessor','full','approved');" +
    "insert into public.gallery_items(id,uploaded_by,kind,path,caption,website_ok) values(" + lit(predecessorPhoto) + "," + lit(predecessorActor) + ",'photo','gallery/predecessor/original.jpg','Existing caption',true);commit;");
  console.log('PASS pre-feature member and gallery photograph seeded on predecessor');
  process.exit(0);
}
if (process.argv[3] === '--verify-predecessor') {
  assert.equal(sql("select website_ok and caption='Existing caption' from public.gallery_items where id=" + lit(predecessorPhoto)), 't');
  const own = sql("set role authenticated;set request.jwt.claim.sub=" + lit(predecessorActor) + ";select public.archive_detail(" + lit(JSON.stringify({ scope: 'own', galleryId: predecessorPhoto })) + ")->>'state'");
  assert.equal(own, 'absent');
  console.log('PASS existing member and photo survived upgrade with absent archive state');
}
const fixture = readFileSync(new URL('../supabase/tests/archive_yearbook_test.sql', import.meta.url), 'utf8');
const corpus = JSON.stringify(cases);
assert.ok(!corpus.includes('$fixture$'));
for (const seedOnly of [false, true]) {
  sql('\\set seed_only ' + seedOnly + '\nset test.archive_cases=$fixture$' + corpus + '$fixture$;\n' + fixture);
}
console.log('PASS shared SQL fixture: ' + cases.scopeCases.length + ' roles, ' + cases.vectors.length + ' proof vectors and scoped lifecycle checks');
const { owner, keeper, keeper2, ride, history, history2 } = cases.ids;
const as = (actor: string) => 'set role authenticated; set request.jwt.claim.sub=' + lit(actor) + '; ';
const call = (fn: string, values: (string | null)[]) => 'select public.' + fn + '(' + values.map(lit).join(',') + ');';
const save = (id: string, prev: string | null, change: string, command: unknown) => call('archive_save', [id, prev, change, JSON.stringify(command)]);
const place = (id: string, version: string, prev: string | null, change: string, target: string | null) => call('archive_place', [id, version, prev, change, target]);
const draft = { op: 'write', input: cases.input, witness: null, affirmed: [] };
function photo() {
  const id = randomUUID(), path = 'gallery/' + owner + '/' + id + '.jpg';
  sql("insert into public.gallery_items(id,uploaded_by,ride_id,kind,path,created_at,caption) values(" + [id, owner, ride, 'photo', path, '2021-03-01T04:05:06.123456Z', 'Original'].map(lit) + ');');
  return { id, witness: { galleryId: id, uploadedBy: owner, kind: 'photo', path, postedAt: '2021-03-01T04:05:06.123456+00:00', rideId: ride, rideTitle: 'First ride', caption: 'Original',
      objectKey: '["live","synthetic",100,"image/jpeg","version","one",null]', stop: null } };
}
const newOffer = () => {
  const { id, witness } = photo();
  const command = { op: 'write', input: { ...cases.input, historyOffer: true, pdfAllowed: true, rideVisible: true }, witness, affirmed: ['ride', 'history', 'pdf'] };
  return { id, command, version: sql(as(owner) + save(id, null, randomUUID(), command)) };
};
const queryWait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function session(input: string, hold = false) {
  const name = 'archive_fixture_' + randomUUID();
  const child = spawn(psql, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.setEncoding('utf8').on('data', s => { out += s; });
  child.stderr.setEncoding('utf8').on('data', s => { err += s; });
  const exit = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  child.stdin.write('set application_name=' + lit(name) + ";set statement_timeout='14s';set lock_timeout='12s';begin;\n" + input + "\n");
  if (hold)
    child.stdin.write("\\echo ARCHIVE_HELD\n");
  else
    child.stdin.end('commit;\n');
  return { name, child, exit, stdout: () => out, stderr: () => err };
}
async function waitFor(predicate: () => boolean, message: string) {
  const until = Date.now() + 7000;
  while (Date.now() < until) {
    if (predicate())
      return;
    await queryWait(20);
  }
  throw new Error(message);
}
async function overlap(first: string, second: string, expectSecond: boolean) {
  const a = session(first, true);
  let b: ReturnType<typeof session> | undefined;
  try {
    await waitFor(() => a.stdout().includes('ARCHIVE_HELD') || a.child.exitCode !== null, 'holder did not acquire');
    assert.ok(a.stdout().includes('ARCHIVE_HELD'), a.stderr());
    b = session(second);
    const name = b.name;
    await waitFor(() => sql("select exists(select 1 from pg_stat_activity where application_name=" + lit(name) + " and wait_event_type='Lock')") === 't', 'second session did not wait on the first');
    a.child.stdin.end('commit;\n');
    assert.equal(await a.exit, 0, a.stderr());
    const code = await b.exit;
    if (expectSecond)
      assert.equal(code, 0, b.stderr());
    else {
      assert.notEqual(code, 0);
      assert.match(b.stderr(), /Archive details are invalid|Sign in first/);
    }
    return [a.stdout().split(/\r?\n/)[0], b.stdout().trim()];
  }
  finally {
    if (a.child.exitCode === null)
      a.child.kill();
    if (b && b.child.exitCode === null)
      b.child.kill();
  }
}
function readOwn(id: string) {
  return JSON.parse(sql(as(owner) + call('archive_detail', [JSON.stringify({ scope: 'own', galleryId: id })])) || 'null');
}
const uuidRe = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
{
  const { id } = photo(), change = randomUUID(), write = save(id, null, change, draft);
  const [v, retry] = await overlap(as(owner) + write, as(owner) + write, true);
  assert.match(v, uuidRe);
  assert.equal(retry, v);
  assert.equal(readOwn(id).input.account, cases.input.account);
  const edit = save(id, v, randomUUID(), { ...draft, input: { ...cases.input, account: 'Second session edit' } });
  await overlap(as(owner) + edit, as(owner) + save(id, v, randomUUID(), { op: 'clear' }), false);
  assert.equal(readOwn(id).input.account, 'Second session edit');
  console.log('PASS separate owner sessions reopen private words, retry and race the same predecessor');
}
{
  const { id, version } = newOffer();
  const first = place(id, version, null, randomUUID(), history);
  const [pv] = await overlap(as(keeper) + first, as(keeper2) + place(id, version, null, randomUUID(), history2), false);
  assert.match(pv, uuidRe);
  const clear = save(id, version, randomUUID(), { op: 'reduce', remove: ['history'] });
  const old = place(id, version, pv, randomUUID(), history2);
  await overlap(as(owner) + clear, as(keeper) + old, false);
  assert.equal(sql("select history_id is null from private.archive_placement where gallery_id=" + lit(id)), 't');
  console.log('PASS competing keepers and owner withdrawal leave one current placement state');
}
{
  const { id, version, command } = newOffer();
  const edited = { ...command, input: { ...command.input, account: 'Re-reviewed words' } };
  const [pv, ov] = await overlap(as(keeper) + place(id, version, null, randomUUID(), history), as(owner) + save(id, version, randomUUID(), edited), true);
  assert.match(pv, uuidRe);
  assert.match(ov, uuidRe);
  const offer = JSON.parse(sql(as(keeper) + "select public.archive_page('offers',null,null,null,25)")).rows.find((row: {
    ref: {
      galleryId: string;
    };
  }) => row.ref.galleryId === id).ref;
  assert.equal(offer.historyId, null);
  assert.notEqual(offer.placementVersion, pv);
  await overlap("update public.club_history set archived_at=now() where id=" + lit(history2) + ";", as(keeper) + place(id, ov, offer.placementVersion, randomUUID(), history2), false);
  assert.equal(sql("select history_id is null from private.archive_placement where gallery_id=" + lit(id)), 't');
  console.log('PASS owner revision retires a simultaneous keeper placement; a concurrently archived target refuses relinking');
}
for (const terminal of ['takedown', 'delete', 'erasure']) {
  const { id, version } = newOffer();
  sql(as(keeper) + place(id, version, null, randomUUID(), history));
  const end = terminal === 'takedown' ? as(owner) + call('remove_gallery_item', [id]) :
    terminal === 'delete' ? 'delete from public.gallery_items where id=' + lit(id) + ';' : 'delete from auth.users where id=' + lit(owner) + ';';
  await overlap(end, as(owner) + save(id, version, randomUUID(), { op: 'clear' }), false);
  assert.equal(readOwn(id), null);
  assert.equal(sql("select count(*) from private.archive_material where gallery_id=" + lit(id)), '0');
  assert.equal(sql("select count(*) from private.archive_placement where gallery_id=" + lit(id)), '0');
  if (terminal === 'erasure')
    assert.equal(sql('select exists(select 1 from public.members where id=' + lit(owner) + ')'), 't');
  console.log('PASS ' + terminal + ' racing a writer leaves no note, placement or latest proof');
}
