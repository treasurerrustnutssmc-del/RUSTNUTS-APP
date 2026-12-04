import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';

// psql's quoted variables bind the whole request as one JSON value. The statement, role,
// parameter names, casts and order are chosen here and never come from an HTTP body.
const rpc = {
  club_assets_page_v1: { p_filter: 'text', p_read: 'uuid', p_cursor: 'text', p_limit: 'integer' },
  club_asset_detail_v1: { p_asset: 'uuid', p_read: 'uuid' },
  club_asset_people_v1: {
    p_asset: 'uuid',
    p_purpose: 'text',
    p_query: 'text',
    p_read: 'uuid',
    p_cursor: 'text',
    p_limit: 'integer',
  },
  club_asset_records_v1: { p_asset: 'uuid', p_stream: 'text', p_read: 'uuid', p_cursor: 'text', p_limit: 'integer' },
  club_asset_apply_v1: { p_request: 'uuid', p_op: 'text', p_asset: 'uuid', p_expected: 'integer', p_input: 'jsonb' },
  log_bus_km: { p_km: 'integer', p_on: 'date', p_booking: 'uuid', p_note: 'text' },
  strike_bus_km: { p_id: 'uuid' },
} as const;
const busRead = `select jsonb_build_object(
  'busBookings',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from public.bus_bookings b),
  'busKeys',(select coalesce(jsonb_agg(to_jsonb(k)),'[]') from public.bus_key_handovers k),
  'busKm',(select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.bus_km r),
  'busCosts',(select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.bus_costs c))`;
export function openFixtureDatabase(database: string) {
  assert.equal(database, 'club_assets_1204_mounted');
  const { PSQL, PGHOST, PGPORT } = process.env;
  assert.ok(PSQL && PGHOST?.startsWith('/') && /^\d+$/.test(PGPORT ?? ''), 'Disposable runner Unix socket required');
  const sql = (statement: string, values: Record<string, string> = {}) => {
    const params = Object.entries(values).flatMap(([k, v]) => ['-v', k + '=' + v]);
    return execFileSync(
      PSQL,
      ['-X', '-qAtw', '-h', PGHOST, '-p', PGPORT!, '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', ...params],
      {
        input: statement,
        encoding: 'utf8',
        timeout: 20000,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PGCLIENTENCODING: 'UTF8' },
      },
    ).trim();
  };
  const names = ['Test Operator', 'Test Custodian', 'Test Rider', 'Test Restricted'];
  const people = names.map((name) => {
    const id = randomUUID(),
      session = randomUUID(),
      sign = randomBytes(32).toString('base64url');
    const token = [
      Buffer.from('{"alg":"HS256"}').toString('base64url'),
      Buffer.from(JSON.stringify({ sub: id, session_id: session })).toString('base64url'),
      sign,
    ].join('.');
    return { id, name, session, token };
  });
  const chapter = randomUUID();
  const tokens = new Map(people.map((p) => ['Bearer ' + p.token, p.id]));
  sql(
    `begin; insert into public.chapters(id,slug,name,area) values(:'chapter','g04-' || :'chapter','Practice chapter','Training');
    insert into auth.users(id) select (p->>'id')::uuid from jsonb_array_elements(:'people'::jsonb) p;
    insert into public.members(id,chapter_id,full_name,road_name,status,approval,posting_rules_accepted_on)
    select (p->>'id')::uuid,:'chapter',p->>'name',p->>'name','full','approved',current_date
    from jsonb_array_elements(:'people'::jsonb) p;
    insert into public.positions(member_id,chapter_id,role,started_on) values(:'operator',:'chapter','treasurer',current_date-1);
    commit;`,
    { chapter, people: JSON.stringify(people.map(({ id, name }) => ({ id, name }))), operator: people[0].id },
  );
  const today = sql('select private.club_date();');
  sql(
    `begin; set local role authenticated; set local request.jwt.claim.sub = :'operator';
    select public.set_block(:'restricted',true);
    select public.log_bus_cost(:'today'::date,'other',4321,null,null,'Training workshop fee');
    select public.hand_bus_keys(:'custodian','Training keys');commit;`,
    { operator: people[0].id, custodian: people[1].id, restricted: people[3].id, today },
  );
  function request(name: string, bearer: string | undefined, body: Record<string, unknown>) {
    const actor = tokens.get(bearer ?? '');
    assert.ok(actor, 'Unknown fixture bearer');
    let statement: string;
    if (name === 'fixture_bus') {
      assert.deepEqual(Object.keys(body), []);
      statement = busRead;
    } else {
      assert.ok(Object.hasOwn(rpc, name), 'Unknown fixture route');
      const definition = rpc[name as keyof typeof rpc];
      assert.deepEqual(Object.keys(body).sort(), Object.keys(definition).sort(), 'Unexpected request parameters');
      const args = Object.entries(definition).map(
        ([param, cast]) =>
          param +
          ' => ' +
          (cast === 'jsonb' ? "(:'body'::jsonb -> '" + param + "')" : "(:'body'::jsonb ->> '" + param + "')::" + cast),
      );
      statement = 'select to_jsonb(public.' + name + '(' + args.join(',') + '))';
    }
    const answer = sql(
      "begin; set local statement_timeout='10s'; set local role authenticated; set local request.jwt.claim.sub = :'actor';\n" +
        statement +
        ';\ncommit;',
      { actor, body: JSON.stringify(body) },
    );
    return answer ? JSON.parse(answer) : null;
  }
  function verify(label: string, vehicle: string) {
    const check = (statement: string) =>
      JSON.parse(sql(statement, { label, vehicle, operator: people[0].id, custodian: people[1].id, rider: people[2].id }));
    assert.equal(
      check(`select count(*) from private.club_asset_positions p join private.club_asset_subjects s on s.id=p.asset_id
      where s.label=:'label' and s.status='retired' and p.place='store' and p.custodian_id is null and p.holder_id is null`),
      1,
    );
    assert.equal(
      check(`select count(*) from private.club_asset_offers o join private.club_asset_subjects s on s.id=o.asset_id
      where s.label=:'label' and o.state='received' and o.recipient_id=:'rider'`),
      1,
    );
    const offers = check(`select jsonb_agg(jsonb_build_array(o.state,o.recipient_id) order by o.opened_at,o.id)
      from private.club_asset_offers o join private.club_asset_subjects s on s.id=o.asset_id where s.label=:'label'`);
    assert.deepEqual(offers, [
      ['cancelled', people[2].id],
      ['declined', people[2].id],
      ['received', people[2].id],
    ]);
    const appointments = check(`select jsonb_agg(e.to_id order by e.revision) from private.club_asset_events e
      join private.club_asset_subjects s on s.id=e.asset_id where s.label=:'label' and e.action='appoint'`);
    assert.deepEqual(appointments, [people[2].id, people[1].id]);
    const holds = check(`select jsonb_agg(e.held order by e.revision) from private.club_asset_events e
      join private.club_asset_subjects s on s.id=e.asset_id where s.label=:'label' and e.action='set_hold'`);
    assert.deepEqual(holds, [true, false]);
    assert.equal(
      check(`select count(*) from private.club_asset_receipts r join private.club_asset_subjects s on s.id=r.asset_id
      where s.label=:'label' and r.actor_id=:'operator' and r.outcome->>'op'='offer' and r.outcome->>'code'='STALE'`),
      1,
    );
    assert.equal(
      check(`select count(*) from private.club_asset_work w join private.club_asset_subjects s on s.id=w.asset_id
      where s.label=:'vehicle' and w.cost_cents is null and w.note='Training inspection' and w.voided_at is null`),
      1,
    );
    assert.equal(
      check(`select count(*) from public.bus_km where logged_by=:'operator' and km=24010 and struck_by=:'operator'`),
      1,
    );
    assert.equal(
      check(`select count(*) from private.club_asset_work w join private.club_asset_subjects s on s.id=w.asset_id
      where s.label=:'vehicle' and w.cost_cents=0 and w.note='Training repair' and w.voided_at is not null`),
      1,
    );
    assert.equal(
      check(`select count(*) from private.club_asset_tasks t join private.club_asset_subjects s on s.id=t.asset_id
      where s.label=:'vehicle' and t.state='open' and t.due_km=6400`),
      1,
    );
  }
  return { bootstrap: { people, chapter, today }, request, verify };
}
