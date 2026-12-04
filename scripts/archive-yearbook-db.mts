import { createRequire } from 'node:module';
import { createClubYearReportSource, type ClubYearReportQuery } from '../src/data/clubYearReportSource';
import { yearbookSelectionDigest, type YearbookRequest } from '../src/domain/archiveYearbook';
import { createLiveArchiveBackend } from '../src/data/archiveRepositoryLive';
import { beginArchiveSession } from '../src/data/archiveRepository';
import { createLiveSessionIdentity } from '../src/data/liveSessionIdentity';
import { captureArchivePhotos, parseExactPhoto } from '../src/data/chat/privatePhotoOriginal';
import type { Member, Position } from '../src/domain/types';
import type { ArchiveEntryDetail, ArchiveSelectionRef } from '../src/domain/archiveMaterial';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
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
const jointFixtureBytes = readFileSync(
  new URL('../src/data/fixtures/maintenanceAttachments/receipt-baseline.jpg', import.meta.url),
);
if (process.argv[3] === '--seed-joint-predecessor') {
  assert.equal(sql("select to_regprocedure('public.archive_yearbook_check(jsonb)') is null"), 't');
  sql('\\set joint_seed 1\nset test.joint_bytes=' + lit(String(jointFixtureBytes.length)) + ';\n' + fixture);
  console.log('PASS populated immediate joint predecessor preserves eight owner/placement revisions');
  process.exit(0);
}
if (process.argv[3] !== '--joint')
  for (const seedOnly of [false, true]) {
    sql(
      '\\set seed_only ' +
        seedOnly +
        '\nset test.archive_cases=$fixture$' +
        corpus +
        '$fixture$;\n' +
        fixture,
    );
  }
if(process.argv[3]!=='--joint') console.log('PASS shared SQL fixture: ' + cases.scopeCases.length + ' roles, ' + cases.vectors.length + ' proof vectors and scoped lifecycle checks');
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
if (process.argv[3] === '--joint') {
  if (sql("select to_regclass('joint_fixture.seed') is null") === 't')
    sql(
      '\\set joint_seed 1\nset test.joint_bytes=' + lit(String(jointFixtureBytes.length)) + ';\n' + fixture,
    );
  sql('\\set joint_catalog 1\n' + fixture);
  console.log('PASS migrated size probe refuses before the later marked field and before any hash');
  await jointProof();
  process.exit(0);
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

/** Exercise the final migrated SQL, authenticated read model and mounted app using synthetic inputs only. */
async function jointProof() {
  const id = (n: number) => 'a4000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const keeper = id(2),
    owner = id(1),
    year = 2021;
  const day = sql('select private.club_date(pg_catalog.statement_timestamp())');
  const query = (actor: string, statement: string) => sql(as(actor) + statement);
  function json<T>(result: string): T {
    return JSON.parse(result || 'null') as T;
  }
  function keys<T>(statement: string): T {
    return json<T>(query(keeper, statement));
  }
  const invoke = (body: unknown, actor = keeper) =>
    json(query(actor, call('archive_yearbook_check', [JSON.stringify(body)])));
  const checked = (request: YearbookRequest) => ({
    v: 1,
    year,
    edition: request.edition,
    selection: request.selection,
  });
  const allRefs = keys<ArchiveSelectionRef[]>(
    "select jsonb_agg((d->'ref')-'scope' order by i) from jsonb_array_elements(public.archive_page('yearbook',null,2021,null,25)->'rows') with ordinality x(d,i)",
  );
  assert.equal(allRefs.length, 8);
  const refs = allRefs.filter((r) => r.galleryId === id(31) || r.galleryId === id(32));
  assert.equal(refs.length, 2);
  const me = { id: keeper, status: 'full', approval: 'approved' } as Member;
  const positions = keys<Position[]>(
    "select jsonb_agg(jsonb_build_object('id',id,'memberId',member_id,'chapterId',chapter_id,'role',role,'startedOn',started_on,'endedOn',ended_on,'actingUntil',acting_until,'covers',covers)) from public.positions where member_id=" +
      lit(keeper),
  );
  const allowedCols = new Set(
    'id approval status member_id chapter_id role started_on ended_on acting_until covers happened_on precision title story added_by archived_at name honour year note full_name road_name'.split(
      ' ',
    ),
  );
  const readRows = (q: ClubYearReportQuery) => {
    assert.ok(['members', 'positions', 'club_history', 'club_honours'].includes(q.table));
    for (const col of q.columns.split(',')) assert.ok(allowedCols.has(col));
    const terms: string[] = [];
    for (const [spec, op] of [
      [q.equals, '='],
      [q.gte, '>='],
      [q.lt, '<'],
    ] as const)
      for (const [field, value] of Object.entries(spec ?? {})) {
        assert.ok(allowedCols.has(field));
        terms.push(field + op + lit(String(value)));
      }
    for (const field of q.nulls ?? []) {
      assert.ok(allowedCols.has(field));
      terms.push(field + ' is null');
    }
    if (q.ids) terms.push('id in (' + q.ids.map(lit).join(',') + ')');
    const from = ' from public.' + q.table + (terms.length ? ' where ' + terms.join(' and ') : '');
    assert.ok(Number.isSafeInteger(q.limit) && Number.isSafeInteger(q.offset));
    return keys<{ rows: unknown; count: number }>(
      "select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(r) order by id),'[]'),'count',(select count(*)" +
        from +
        ')) from (select ' +
        q.columns +
        from +
        ' order by id limit ' +
        q.limit +
        ' offset ' +
        q.offset +
        ') r',
    );
  };
  const source = createClubYearReportSource({
    member: me,
    validation: 'yearbook',
    open: async () => async (q) => readRows(q),
  });
  async function request(pairs = refs) {
    const edition = (await source.readEdition(year, day, () => {})).digest;
    const rows = keys<ArchiveEntryDetail[]>(
      'select public.archive_check(2021,' + lit(JSON.stringify(pairs)) + ')',
    );
    assert.ok(rows);
    return { v: 1 as const, year, edition, selection: yearbookSelectionDigest(year, rows), pairs };
  }
  const req = await request(),
    empty = await request([]);
  const eight = await request(allRefs);
  assert.deepEqual(invoke(eight), checked(eight));
  assert.deepEqual(invoke(req), checked(req));
  assert.deepEqual(invoke(empty), checked(empty));
  for (const malformed of [
    null,
    {},
    { ...req, v: 2 },
    { ...req, edition: req.edition.toUpperCase() },
    { ...req, pairs: [...refs].reverse() },
    { ...req, pairs: [refs[0], refs[0]] },
    { ...req, pairs: Array(9).fill(refs[0]) },
    { ...req, pairs: [{ ...refs[0], scope: 'entry' }] },
    { ...req, pairs: [{ ...refs[0], ownerVersion: randomUUID() }] },
    { ...req, invalid: 'x'.repeat(9000) },
    { ...req, year: '2021' },
    { ...req, year: 2018 },
    { ...req, year: Number(day.slice(0, 4)) + 1 },
    { ...req, year: 2021.5 },
    { ...req, pairs: [{ ...refs[0], placementVersion: randomUUID() }] },
  ])
    assert.equal(invoke(malformed), null);
  for (const nonKeeper of [owner, id(3), id(4), randomUUID()]) assert.equal(invoke(req, nonKeeper), null);
  const rollback = (update: string, body: unknown, expected: unknown) =>
    assert.deepEqual(
      json(
        sql(
          'begin;' +
            update +
            ';' +
            as(keeper) +
            call('archive_yearbook_check', [JSON.stringify(body)]) +
            'rollback;',
        ),
      ),
      expected,
    );
  const alterHonour = (expr: string) => 'update public.club_honours set ' + expr + ' where id=' + lit(id(21));
  const changeStory = "update public.club_history set story='Remote revision' where id=" + lit(id(11));
  rollback(changeStory, req, null);
  rollback("update public.club_history set precision='year' where id=" + lit(id(11)), req, null);
  rollback("update public.club_history set happened_on='2021-03-07' where id=" + lit(id(11)), req, null);
  rollback("update public.members set road_name='Changed recorder' where id=" + lit(keeper), req, null);
  rollback(
    'update public.club_history set archived_at=now() where id=' +
      lit(id(12)) +
      '; update public.club_history set archived_at=null where id=' +
      lit(id(12)),
    req,
    checked(req),
  );
  rollback(
    'update private.archive_placement set history_id=' +
      lit(id(12)) +
      ' where gallery_id=' +
      lit(refs[0].galleryId),
    req,
    null,
  );
  rollback(
    "update private.archive_material set input=input-'time' where gallery_id=" + lit(refs[0].galleryId),
    req,
    null,
  );
  rollback(
    'update private.archive_material set input=jsonb_set(input,\'{date}\',\'{"on":"2021-03-01"}\') where gallery_id=' +
      lit(refs[0].galleryId),
    req,
    null,
  );
  rollback(
    "insert into public.club_history(happened_on,title) values('2021-08-01','Unselected new row')",
    req,
    null,
  );
  rollback('update public.club_history set archived_at=now() where id=' + lit(id(11)), req, null);
  rollback("update public.gallery_items set caption='New caption' where id=" + lit(id(31)), req, null);
  rollback("update public.members set approval='suspended' where id=" + lit(keeper), req, null);
  rollback("update public.members set status='family' where id=" + lit(keeper), req, null);
  rollback('delete from auth.users where id=' + lit(keeper), req, null);
  rollback(
    "insert into public.club_history(happened_on,title) values('2020-08-01','Outside the year')",
    req,
    checked(req),
  );
  rollback(alterHonour("name='New recipient'"), req, null);
  rollback("update public.members set road_name='Unused' where id=" + lit(id(3)), req, checked(req));
  rollback(alterHonour('member_id=' + lit(id(4))), req, checked(req));
  rollback('update public.members set full_name=chr(9) where id=' + lit(id(3)), req, null);
  rollback(
    alterHonour('member_id=' + lit(id(4))) +
      ';update public.members set full_name=chr(9) where id=' +
      lit(id(4)),
    req,
    checked(req),
  );
  rollback(
    'update public.positions set acting_until=private.club_date()-1 where member_id=' + lit(keeper),
    req,
    null,
  );
  assert.equal(query(keeper, 'select count(*) from public.members where id=' + lit(id(3))), '1');
  assert.equal(
    sql(
      'begin;update public.positions set acting_until=private.club_date()-1 where member_id=' +
        lit(keeper) +
        ';' +
        as(keeper) +
        'select count(*) from public.members where id=' +
        lit(id(3)) +
        ';rollback;',
    ),
    '0',
  );

  rollback('update public.members set share_phone=not share_phone where id=' + lit(id(3)), req, checked(req));
  // The same reader and RPC follow ordinary name visibility across committed chapter/member changes.
  try {
    sql('update public.club_history set added_by=' + lit(id(4)) + ' where id=' + lit(id(12)));
    const hidden = await request();
    assert.equal(hidden.edition, req.edition);
    assert.equal(query(keeper, 'select count(*) from public.members where id=' + lit(id(4))), '0');
    assert.deepEqual(invoke(hidden), checked(hidden));
    sql("update public.members set approval='approved' where id=" + lit(id(4)));
    assert.equal(query(keeper, 'select count(*) from public.members where id=' + lit(id(4))), '1');
    const visible = await request();
    assert.notEqual(visible.edition, hidden.edition);
    assert.deepEqual(invoke(visible), checked(visible));
    assert.equal(invoke(hidden), null);
  } finally {
    sql(
      "update public.members set approval='pending' where id=" +
        lit(id(4)) +
        ';update public.club_history set added_by=null where id=' +
        lit(id(12)),
    );
  }
  assert.deepEqual(invoke(req), checked(req));
  const H = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
  const rowHash = (v: (string | null)[]) => H(v.map((s) => (s === null ? '-' : H(s))).join('.'));
  // Compute the independently specified raw-field bound even where final escaped markup is larger.
  function bounded(count: number, bytes: number | null, add: number, approve: boolean) {
    const y = 2020,
      marks: string[] = [];
    for (let i = 1; i <= count; i++) {
      const size = bytes === null ? 0 : Math.max(0, Math.min(1000, bytes - count - (i - 1) * 1000));
      marks.push(
        rowHash([
          'a5000000-0000-4000-8000-' + String(i).padStart(12, '0'),
          '2020-03-01',
          'day',
          'T',
          size ? 'x'.repeat(size) : null,
          null,
        ]),
      );
    }
    const edition = H(
      ['rustnuts-yearbook-edition-v1', '2020', String(count), H(marks.join('')), '0', H('')].join('|'),
    );
    const selection = yearbookSelectionDigest(y, []),
      body = { v: 1, year: y, edition, selection, pairs: [] };
    const story =
      bytes === null
        ? 'null'
        : "nullif(repeat('x',greatest(0,least(1000," + (bytes + add - count) + "-(i-1)*1000))),'')";
    const batch =
      "insert into public.club_history(id,happened_on,title,story) select ('a5000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,date '2020-03-01','T'," +
      story +
      ' from generate_series(1,' +
      (count + (bytes === null ? add : 0)) +
      ') i';
    rollback(batch, body, approve ? { v: 1, year: y, edition, selection } : null);
  }
  bounded(10000, null, 0, true);
  bounded(10000, null, 1, false);
  bounded(2096, 2097152, 0, true);
  bounded(2096, 2097152, 1, false);
  // Keep one real, authenticated photo permission while only printable fields change.
  const admittedPhoto = await request([refs[0]]);
  const scratchBudget = "set local work_mem='4MB';set local temp_file_limit='4MB';";
  const recorder = (bytes: number) =>
    "update public.members set road_name=repeat('R'," + bytes + ') where id=' + lit(keeper);
  const repeatedRecorder = recorder(1048576) +
    ';update public.club_history set added_by=' + lit(keeper) + ' where id=' + lit(id(12));
  const repeatedRecipient = recorder(1048576) +
    ';update public.club_history set added_by=null where id=' + lit(id(11)) +
    ';' + alterHonour('name=null,member_id=' + lit(keeper)) +
    ";insert into public.club_honours(year,honour,member_id) values(2021,'Award'," + lit(keeper) + ')';
  rollback(scratchBudget, admittedPhoto, checked(admittedPhoto));
  rollback(scratchBudget + recorder(2097153), admittedPhoto, null);
  rollback(scratchBudget + repeatedRecorder, admittedPhoto, null);
  rollback(scratchBudget + repeatedRecipient, admittedPhoto, null);
  rollback(scratchBudget + "update public.members set full_name='Keeper '||repeat('Z',2097153) where id=" +
    lit(keeper), admittedPhoto, checked(admittedPhoto));
  const [usage] = json<{Plan: {'Temp Read Blocks': number; 'Temp Written Blocks': number}}[]>(
    sql('begin;' + repeatedRecorder + ';' + as(keeper) + 'explain (analyze,buffers,format json) ' +
      call('archive_yearbook_check', [JSON.stringify(admittedPhoto)]) + 'rollback;'),
  );
  console.log('PASS one linked photo approved; single recorder, repeated recorders and repeated recipients refused under 4 MiB scratch; unused name suffix admitted');
  console.log('Default scratch, repeated recorder: temp blocks read ' + usage.Plan['Temp Read Blocks'] +
    ', written ' + usage.Plan['Temp Written Blocks']);
  // A rolled-back fixed-ID vector exercises the migrated selection hash with every nullable field.
  const fixed = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
  const fixedRef = {
    galleryId: fixed(11),
    ownerVersion: fixed(12),
    placementVersion: fixed(13),
    historyId: fixed(14),
  };
  const vector: ArchiveEntryDetail = {
    ...fixedRef,
    scope: 'entry',
    caption: 'Original',
    objectKey: '["live","synthetic",100,"image/jpeg","version","one",null]',
    date: null,
    time: null,
    photoCredit: null,
    source: null,
    accountKind: null,
    account: null,
    narrator: null,
  };
  const singleEdition = H(
    [
      'rustnuts-yearbook-edition-v1',
      '2021',
      '1',
      H(rowHash([fixed(14), '2021-03-01', 'day', 'Fixed', null, null])),
      '0',
      H(''),
    ].join('|'),
  );
  const fixedRequest = {
    v: 1 as const,
    year,
    edition: singleEdition,
    selection: '7a950f8012c888d5e1acf7ff6c2eff8f4e7fea7cc620204df0e3309fa093b478',
    pairs: [fixedRef],
  };
  const baseId = lit(refs[0].galleryId);
  const fixedRows = [
    'update public.club_history set archived_at=now() where extract(year from happened_on)=2021',
    'update public.club_honours set archived_at=now() where year=2021',
    'insert into public.club_history(id,happened_on,precision,title) values(' +
      lit(fixed(14)) +
      ",'2021-03-01','day','Fixed')",
    'insert into public.gallery_items(id,uploaded_by,kind,path,caption,created_at) select ' +
      lit(fixed(11)) +
      ",uploaded_by,kind,'gallery/vector/fixed.jpg','Original',created_at from public.gallery_items where id=" +
      baseId,
    'insert into private.archive_material(gallery_id,version,kind,change_id,digest,input,witness) select ' +
      lit(fixed(11)) +
      ',' +
      lit(fixed(12)) +
      ',kind,change_id,digest,input||\'{"accountKind":null,"account":null}\'::jsonb,witness||' +
      lit(
        JSON.stringify({
          galleryId: fixed(11),
          caption: 'Original',
          path: 'gallery/vector/fixed.jpg',
          objectKey: vector.objectKey,
        }),
      ) +
      '::jsonb from private.archive_material where gallery_id=' +
      baseId,
    'insert into private.archive_placement(gallery_id,version,owner_version,kind,change_id,digest,history_id) select ' +
      lit(fixed(11)) +
      ',' +
      lit(fixed(13)) +
      ',' +
      lit(fixed(12)) +
      ",'link',gen_random_uuid(),digest," +
      lit(fixed(14)) +
      ' from private.archive_material where gallery_id=' +
      baseId,
  ].join(';');
  const variants = [
    { ...vector, scope: 'offer' },
    ...(['galleryId', 'ownerVersion', 'placementVersion', 'historyId'] as const).map((key) => ({
      ...vector,
      [key]: fixed(71),
    })),
    ...(['caption', 'time', 'photoCredit', 'source', 'accountKind', 'account', 'narrator'] as const).map(
      (key) => ({ ...vector, [key]: 'changed' }),
    ),
    { ...vector, date: { on: '2020-01-01', precision: 'day' } },
    { ...vector, date: { on: '2020-01-01', precision: 'month' } },
    { ...vector, objectKey: vector.objectKey.replace('one', 'two') },
  ];
  const attempts = [
    fixedRequest,
    ...variants.map((v) => ({
      ...fixedRequest,
      selection: yearbookSelectionDigest(year, [v as ArchiveEntryDetail]),
    })),
  ];
  const observed = sql(
    'begin;' +
      fixedRows +
      ';' +
      as(keeper) +
      attempts
        .map(
          (r) =>
            'select coalesce(public.archive_yearbook_check(' + lit(JSON.stringify(r)) + ")::text,'null')",
        )
        .join(';') +
      ';rollback;',
  )
    .split(/\r?\n/)
    .map((x) => JSON.parse(x) as unknown);
  assert.deepEqual(observed, [checked(fixedRequest), ...variants.map(() => null)]);
  const unicodeEdition = {
    ...empty,
    edition: '08729df90dbb5f995b7c40837d2e65eb8e7f94652fd094bd5b5fadb95a39f559',
  };
  rollback(
    "delete from public.club_history where happened_on>='2021-01-01' and happened_on<'2022-01-01';update public.club_honours set id='00000000-0000-0000-0000-000000000021' where id=" +
      lit(id(21)),
    unicodeEdition,
    checked(unicodeEdition),
  );
  console.log(
    'PASS independent Unicode vector, 8 ordered figures, 10,000/10,001 annual rows and 2,097,152/2,097,153 printable UTF-8 bytes',
  );

  const colors = (condition: string, expected: unknown) => {
    const body = sql(
      "select prosrc from pg_proc where oid='public.archive_yearbook_check(jsonb)'::regprocedure",
    );
    const guard = 'private.club_date() is distinct from private.club_date(pg_catalog.statement_timestamp())';
    assert.equal(body.split(guard).length, 2);
    const simulated = body.replace(guard, condition);
    assert.equal(simulated.replace(condition, guard), body);
    const result = sql(
      "begin;create function pg_temp.clock_check(p_request jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $body$" +
        simulated +
        '$body$;' +
        as(keeper) +
        'select pg_temp.clock_check(' +
        lit(JSON.stringify(req)) +
        ');rollback;',
    );
    assert.deepEqual(json(result), expected);
  };
  const compareDays = (a: string, b: string) =>
    'private.club_date(' +
    lit(a) +
    '::timestamptz) is distinct from private.club_date(' +
    lit(b) +
    '::timestamptz)';
  colors(compareDays('2026-12-04T12:59:58Z', '2026-12-04T12:59:59Z'), checked(req));
  colors(compareDays('2026-12-04T12:59:59Z', '2026-12-04T13:00:00Z'), null);
  console.log(
    'PASS migrated invoker, bound raw detail, effective RLS, legacy honour validity, inclusive real acting seat and two controlled date branches',
  );
  // The app's strict annual adapter reads real RLS rows. Each RPC body below comes directly from PostgreSQL.
  const sessionId = randomUUID(),
    identity = createLiveSessionIdentity();
  identity.observe(keeper, sessionId);
  const token = [{ alg: 'RS256' }, { sub: keeper, session_id: sessionId }, 'sig']
    .map((v) => Buffer.from(JSON.stringify(v)).toString('base64url'))
    .join('.');
  let onJoint: (() => void) | undefined,
    calls = 0,
    denied = 0,
    opens = 0;
  const backend = createLiveArchiveBackend({
    ownerId: keeper,
    identity,
    url: 'https://joint.invalid',
    key: 'synthetic-key',
    guard() {},
    getSession: async () => ({
      data: { session: { user: { id: keeper }, access_token: token } },
      error: null,
    }),
    fetcher: async (url, init) => {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + token);
      assert.equal(init?.redirect, 'error');
      assert.ok(init?.signal);
      const route = new URL(String(url)).pathname.split('/').at(-1)!;
      assert.ok(
        ['archive_check', 'archive_page', 'archive_detail', 'archive_yearbook_check'].includes(route),
      );
      const args = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (route === 'archive_yearbook_check') {
        calls++;
        const fn = onJoint;
        onJoint = undefined;
        fn?.();
      }
      const values = Object.entries(args).map(([k, v]) => {
        assert.match(k, /^p_[a-z_]+$/);
        return k + '=>' + lit(v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v));
      });
      const body = query(keeper, 'select public.' + route + '(' + values.join(',') + ')') || 'null';
      if (route === 'archive_yearbook_check' && body === 'null') denied++;
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const originals = captureArchivePhotos({
    mode: 'live',
    guard() {},
    read: async (target) => {
      return parseExactPhoto(
        keys("select public.bookmark_source_media('gallery_media'," + lit(target) + ')'),
        target,
        'live',
        null,
      );
    },
    inspect: async (item) => ({
      kind: 'live',
      objectId: item.ref.targetId,
      bucket: 'chat-media',
      path: item.path,
      bytes: jointFixtureBytes.length,
      contentType: 'image/jpeg',
      version: { kind: 'version', versionId: 'one', strongETag: null },
    }),
    acquire: async (_item, original, op) => {
      await op.beforeSign?.();
      assert.ok(original.kind === 'live');
      return {
        kind: 'live',
        original,
        storageBaseUrl: 'https://joint.invalid',
        signedUrl: 'https://joint.invalid/synthetic',
      };
    },
  });
  const archive = {
    revision: 'current',
    begin: (guard: () => void) =>
      beginArchiveSession({
        mode: 'live',
        owner: keeper,
        today: day,
        guard,
        changed() {},
        photos: originals,
        backend,
        open: async (ticket) => {
          opens++;
          let read = false;
          return {
            original: ticket.original,
            contentType: 'image/jpeg',
            expectedBytes: jointFixtureBytes.length,
            read: async () => {
              if (read) return null;
              read = true;
              return jointFixtureBytes;
            },
            close: async () => {},
            abort() {},
          };
        },
      }),
  };
  const { mount } = createRequire(import.meta.url)('../src/screens/archiveYearbook.testkit.cjs');
  for (const failure of ['none', 'growth', 'story', 'legacy', 'pdf'] as const) {
    const screen = await mount('android', false, { archive, source, me, positions });
    try {
      await screen.press('Illustrated yearbook');
      for (const label of ['Joint photo 1', 'Joint photo 2']) await screen.press('Select ' + label);
      await screen.press('Prepare yearbook');
      await screen.decodeAll();
      assert.equal(screen.all().filter((p: { kind: string }) => p.kind === 'Image').length, 2);
      screen.before(async (step: string) => {
        if (step === 'share' && failure !== 'none')
          onJoint = () => {
            assert.equal(screen.counts().shares, 0);
            if (failure === 'pdf')
              sql(
                as(owner) +
                  save(refs[0].galleryId, refs[0].ownerVersion, randomUUID(), {
                    op: 'reduce',
                    remove: ['pdf'],
                  }),
              );
            if (failure === 'story') sql(changeStory);
            if (failure === 'legacy')
              sql('update public.members set full_name=chr(9) where id=' + lit(id(3)));
            if (failure === 'growth')
              sql(
                "insert into public.club_history(happened_on,title,story) select '2021-05-01','Overflow',repeat('x',1000) from generate_series(1,2100)",
              );
          };
      });
      await screen.press('Share PDF');
      assert.equal(screen.counts().shares, failure === 'none' ? 1 : 0);
      assert.equal(screen.counts().disposed, 1);
      assert.match(screen.html(), /été[\s\S]*Joint photo 2[\s\S]*Été[\s\S]*Joint photo 1/);
    } finally {
      screen.close();
    }
    if (failure === 'growth') sql("delete from public.club_history where title='Overflow'");
    if (failure === 'legacy')
      sql("update public.members set full_name='Alternate Fixture' where id=" + lit(id(3)));
    if (failure === 'story')
      sql("update public.club_history set story='Original story' where id=" + lit(id(11)));
  }
  assert.ok(calls > 4);
  assert.equal(denied, 4);
  assert.equal(opens, 10);
  assert.equal(invoke(req), null);
  assert.equal(
    sql(
      "select (input->>'historyOffer')||','||(input->>'pdfAllowed') from private.archive_material where gallery_id=" +
        lit(refs[0].galleryId),
    ),
    'true,false',
  );
  console.log(
    'PASS live authenticated SQL -> pinned backend -> real parser/repository -> mounted screen: 1 handoff, 4 refused (size/story/legacy/PDF), 5 disposals, 10 physical opens, ' +
      calls +
      ' joint calls',
  );
  // Start with the second unaffected photo and isolate each commit-order proof.
  const one = await request([refs[1]]);
  async function clocked(writerSql: string, expected: unknown, after: unknown, probe = one) {
    const key = 7340991;
    let reader: ReturnType<typeof session> | undefined;
    const writer = session('select pg_advisory_xact_lock(' + key + ');' + writerSql, true);
    try {
      await waitFor(
        () => writer.stdout().includes('ARCHIVE_HELD') || writer.child.exitCode !== null,
        'writer barrier',
      );
      assert.ok(writer.stdout().includes('ARCHIVE_HELD'), writer.stderr());
      reader = session(
        as(keeper) +
          'with gate as materialized (select pg_advisory_xact_lock(' +
          key +
          ') locked, ' +
          lit(JSON.stringify(probe)) +
          "::jsonb req) select coalesce(public.archive_yearbook_check(gate.req)::text,'null') from gate;",
      );
      const readerName = reader.name;
      let observed = '';
      await waitFor(() => {
        observed = sql(
          "select r.pid||' blocked by '||w.pid from pg_stat_activity r join pg_stat_activity w on w.pid=any(pg_blocking_pids(r.pid)) where r.application_name=" +
            lit(readerName) +
            ' and w.application_name=' +
            lit(writer.name),
        );
        return !!observed;
      }, 'RPC reader never blocked behind writer');
      writer.child.stdin.end('commit;\n');
      assert.equal(await writer.exit, 0, writer.stderr());
      assert.equal(await reader.exit, 0, reader.stderr());
      assert.deepEqual(json(reader.stdout().trim()), expected);
      assert.deepEqual(invoke(probe), after);
      console.log(
        'PASS joint snapshot ' +
          observed +
          '; prior snapshot ' +
          (expected ? 'approved' : 'refused') +
          ', fresh request ' +
          (after ? 'approved' : 'refused'),
      );
    } finally {
      if (writer.child.exitCode === null) writer.child.kill();
      if (reader && reader.child.exitCode === null) reader.child.kill();
    }
  }
  const third = allRefs.find((r) => r.galleryId === id(33))!,
    pdfOnly = await request([third]);
  await clocked(
    as(owner) + save(third.galleryId, third.ownerVersion, randomUUID(), { op: 'reduce', remove: ['pdf'] }),
    checked(pdfOnly),
    null,
    pdfOnly,
  );
  await clocked(changeStory + ';', checked(one), null);
  const later = await request([refs[1]]);
  // No snapshot contains both the original story and this still-valid grant once restored.
  await clocked(
    "update public.club_history set story='Original story' where id=" +
      lit(id(11)) +
      ';' +
      as(owner) +
      save(refs[1].galleryId, refs[1].ownerVersion, randomUUID(), { op: 'reduce', remove: ['pdf'] }),
    null,
    null,
    one,
  );
  assert.equal(invoke(later), null);
  console.log('PASS crossed edition/grant states, after-commit refusal and no mixed authorization');
}
