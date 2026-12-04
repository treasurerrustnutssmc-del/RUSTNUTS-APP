import {
  charityParityManagerRole, charitySteps, dates, guest, guestForm, helper, manager, occupant, op, owner, partyFor, req, rideId, solo, stranger, uuid, type Step,
} from './charityPlaceWaitParity.testkit';
import type { ParityCase } from './parityFixture.testkit';

const q = (value: unknown) => "'" + String(value).replaceAll("'", "''") + "'";
const json = (value: unknown) => q(JSON.stringify(value)) + '::jsonb';
const id = (value: string) => q(value) + '::uuid';
const r = id(rideId), h = q('a'.repeat(64)), managerId = id(uuid(manager));
const setting = (s: string) => q('parity.charity.' + s.toLowerCase());
const dbOwner = ['reset role;'];
const service = [...dbOwner, "select set_config('request.jwt.claim.sub','',true);", 'set local role service_role;'];
const member = (n: number) => [...dbOwner, "select set_config('request.jwt.claim.sub'," + q(uuid(n)) + ",true);", 'set local role authenticated;'];
const save = (cap: string, web: boolean) => `public.save_charity(${r},'Parity charity','',null,${cap},array['Marshal'],${web})`;
const stored = (path: string) => {
  const [name, ...fields] = path.split('.');
  const base = `current_setting(${setting(name)})::jsonb`;
  return fields.length ? `(${base} #> array[${fields.map(q).join(',')}])` : base;
};

export const charityParityFunctions = `
create function pg_temp.charity_parity_equal(label text, actual jsonb, expected jsonb) returns boolean language plpgsql as $$
begin
  if actual is null or expected is null or actual is distinct from expected then
    raise exception 'Charity parity %: actual %, expected %', label, actual, expected;
  end if;
  return true;
end $$;
`;

function setup(journey: string) {
  const members = [owner, manager, occupant, stranger, ...Array.from({ length: journey === 'Pages' ? 26 : 0 }, (_, i) => i + 101)];
  const ids = members.map(n => id(uuid(n))).join(',');
  const rows = [...dbOwner,
    `insert into auth.users(id) select unnest(array[${ids}]);`,
    `insert into public.members(id,chapter_id,full_name,status,approval)
      select u,c.id,'Parity entrant','full','approved' from unnest(array[${ids}]) u cross join public.chapters c where c.slug='west';`,
    `insert into public.positions(member_id,chapter_id,role,started_on) select ${managerId},id,${q(charityParityManagerRole)},date '2025-01-01' from public.chapters where slug='west';`,
    `insert into public.rides(id,source,title,website,category,starts_at,all_day) values(${r},'app','Parity charity',true,'west',${q(dates.start)},${journey === 'AllDay'});`,
    ...member(manager), `select ${save('1', true)};`];
  if (journey === 'MemberOn' || journey === 'MemberOff') {
    for (const n of [owner, manager]) rows.push(...member(n), `select public.save_notification_prefs(true,${(n === owner) === (journey === 'MemberOn')},true,true,true,true,true,null);`);
  }
  return rows;
}

// The control pass selects the same approved publication and successfully reads the same photo and requests a Buddy.
function publication() {
  const uid = (n: number) => id(uuid(n)), token = q('c'.repeat(64));
  const control = { ...guestForm(true), email: 'control@example.invalid' };
  return [...dbOwner,
    `insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(${uid(60)},${r},${uid(occupant)},'Synthetic meeting','2096-12-01T03:00:00Z');`,
    `insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,approved_at,approved_by)
      select ${uid(61)},${r},id,host_id,'Synthetic host',place,departs_at,'',now(),${managerId} from private.ride_in_offers where id=${uid(60)};`,
    `insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at)
      select id,${uid(61)},${uid(occupant)},kind,id::text||'.jpg',repeat('a',64),80,60,200,now()
      from (values(${uid(62)},'portrait'),(${uid(63)},'bike')) m(id,kind);`,
    `insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,approved_at,approved_by)
      values(${uid(64)},${uid(61)},${uid(62)},${uid(63)},'Synthetic bike',now(),${managerId});`,
    ...service, `select public.book_guest_event_pass(${r},${uid(52)},${token},${json(control)});`,
    `select public.set_guest_meetup_joined(${r},${token},${uid(61)},true,'Control',1);`,
    `select set_config(${setting('selection')},public.guest_event_pass_state(${r},${token})#>>'{buddy,selection}',true);`,
    `select pg_temp.charity_parity_equal('booked recognition',to_jsonb(public.guest_meetup_recognition_media(${r},${token},${uid(61)},${uid(64)},${uid(62)})),${json(uuid(62) + '.jpg')});`,
    `select public.request_guest_ride_buddy(${r},${token},${uid(61)},current_setting(${setting('selection')})::uuid,${uid(65)},true);`];
}

function sourceChange(s: Step) {
  const u = id(uuid(s.actor)), cap = `(select places from public.charity_rides where ride_id=${r})`;
  switch (s.arg) {
    case 'off': case 'on': return [...member(manager), `select public.call_ride(${r},${q(s.arg)},'Synthetic reason',null);`];
    case 'publish': case 'unpublish': return [...member(manager), `select ${save(cap, s.arg === 'publish')};`];
    case 'later': case 'original': return [...member(manager), `select public.save_ride(${r},'Parity charity',${q(s.arg === 'later' ? dates.later : dates.start)},null,false,'west',null,'',true);`];
    case 'offset': return [...dbOwner, `update public.rides set starts_at='2096-12-01T16:00:00+11:00' where id=${r};`];
    case 'demote': return [...dbOwner, `delete from public.positions where member_id=${u};`];
    case 'family': case 'eligible': case 'pending': return [...dbOwner, `update public.members set status=${q(s.arg === 'family' ? 'family' : 'full')},
      approval=${q(s.arg === 'pending' ? 'pending' : 'approved')} where id=${u};`];
    default: throw Error('Unknown parity source change ' + s.arg);
  }
}

function timeFixture(s: Step) {
  // PostgreSQL's clock remains real. Verify the original synthetic date, then position just the
  // fixture deadline on the elapsed side of clock_timestamp(). Reads and sweep use production code.
  const request = id(req(s.n));
  switch (s.arg) {
    case 'beforeCutoff': case 'beforeHorizon': return []; // Actual clock is before the frozen fixture date.
    case 'cutoff': return [...dbOwner, `update private.charity_wait_requests set cutoff=clock_timestamp() where id=${request};`];
    case 'horizon': return [...dbOwner,
      `select pg_temp.charity_parity_equal('frozen horizon',to_jsonb(horizon=${q(dates.expiry)}::timestamptz),'true') from private.charity_wait_requests where id=${request};`,
      `update private.charity_wait_requests set horizon=clock_timestamp() where id=${request};`];
    case 'pass': return [...dbOwner,
      `select pg_temp.charity_parity_equal('earlier pass expiry',to_jsonb(p.expires_at=${q(dates.expiry)}::timestamptz and p.expires_at<w.horizon),'true')
        from private.charity_wait_requests w join private.guest_event_passes p on w.pass_id=p.request_id where w.id=${request};`,
      `update private.guest_event_passes set expires_at=clock_timestamp() where ride_id=${r} and token_hash=${h};`];
    default: throw Error('Unknown fixture clock ' + s.arg);
  }
}

function render(s: Step) {
  const { actor, method, mode, n } = s;
  const u = id(uuid(actor)), request = id(req(n)), operation = id(op(s.operation));
  let role = member(actor), expr = 'true';
  switch (method) {
    case 'setup': role = setup(s.arg!); break;
    case 'change': role = sourceChange(s); break;
    case 'clock': role = timeFixture(s); break;
    case 'publication': role = publication(); break;
    case 'signup': {
      const p = mode === 'helper' ? helper : solo;
      expr = `public.sign_up_charity(${r},${p.riding},${p.pillion},${p.guests},${q(p.guestNames)},${p.job ? q(p.job) : 'null'},${q(p.notes)})`; break;
    }
    case 'book': role = service; expr = `public.book_guest_event_pass(${r},${id(uuid(51))},${mode === 'helper' ? h : q('b'.repeat(64))},${json(guestForm(mode === 'helper'))})`; break;
    case 'save': expr = save(String(Number(s.value)), true); break;
    case 'withdrawBooking': expr = `public.withdraw_charity(${r})`; break;
    case 'removeWebsite': expr = `public.remove_website_signup((select id from public.website_signups where ride_id=${r} and email=${q(guestForm(s.arg !== 'occupant').email)}))`; break;
    case 'context':
      if (actor === guest) { role = service; expr = `public.guest_charity_place_wait_context(${r},${h},${q(mode)})`; }
      else expr = `public.charity_place_wait_context(${r},${q(mode)})`;
      break;
    case 'join': {
      const context = stored(s.context + '.context');
      const shown = s.arg === 'offset' ? `jsonb_set(${context},'{occurrence,startsAt}',${json('2096-12-01T16:00:00+11:00')})` : context;
      const intent = `((${shown})-'helperJob')||${json({ consent: true, party: partyFor(actor, mode) })}`;
      if (actor === guest) { role = service; expr = `public.join_guest_charity_place_wait(${r},${request},${h},${intent})`; }
      else expr = `public.join_charity_place_wait(${r},${request},${intent})`;
      break;
    }
    case 'decision':
      if (actor === guest) { role = service; expr = `public.withdraw_guest_charity_place_wait(${r},${request},${h},1,${operation})`; }
      else expr = `public.${s.arg === 'withdraw' ? 'withdraw' : 'promote'}_charity_place_wait(${r},${request},1,${operation})`;
      break;
    case 'queue': expr = `public.charity_place_wait_queue(${r},${s.afterWait ? stored(s.afterWait + '.nextCursor') : 'null'},
      ${s.afterRoster ? stored(s.afterRoster + '.nextConfirmedCursor') : 'null'},${request})`; break;
    case 'own': expr = `public.my_charity_place_wait(${r})`; break;
    case 'state': case 'legacy': role = service; expr = `public.${method === 'state' ? 'guest_charity_pass_state_v2' : 'guest_event_pass_state'}(${r},${s.arg === 'foreign' ? q('d'.repeat(64)) : h})`; break;
    case 'counts':
      role = member(owner); expr = `coalesce((select jsonb_build_array(charity_people,website_people,charity_people+website_people)
        from public.signup_counts() where ride_id=${r}),'[0,0,0]'::jsonb)`; break;
    case 'notify':
      role = dbOwner;
      expr = `(select case when bool_or(member_id<>${id(uuid(owner))} or data<>jsonb_build_object('kind','ride','rideId',${r})) then -1 else count(*) end
        from private.push_outbox where dedupe_key=${q('charity-place-promotion:' + req(n))})`; break;
    case 'sweep': role = service; expr = 'public.sweep_charity_place_waits()'; break;
    case 'ageBooking':
      role = [...dbOwner, actor === guest ?
        `update public.website_signups set created_at=now()-interval '1 day' where ride_id=${r};` :
        `update public.charity_signups set signed_at=now()-interval '1 day' where ride_id=${r} and member_id=${u};`]; break;
    case 'link':
      role = dbOwner;
      expr = `(select p.signup_id from private.guest_event_passes p join public.website_signups w on w.id=p.signup_id and w.ride_id=p.ride_id
        join private.charity_wait_requests q on q.pass_id=p.request_id where q.id=${request} and q.state='promoted' and q.proposal is null
          and q.email is null and p.ever_booked and p.token_hash=${h} and p.ride_id=${r})`; break;
    case 'baseline':
      role = dbOwner;
      expr = actor === guest ? `(select jsonb_build_object('id',w.id,'time',w.created_at,'name',w.name,'email',w.email,'phone',w.phone,'names',w.guest_names,'notes',w.notes,'job',w.job)
        from private.guest_event_passes p join public.website_signups w on w.id=p.signup_id where p.ride_id=${r} and p.token_hash=${h})` :
        `(select jsonb_build_object('id',member_id,'time',signed_at,'names',guest_names,'notes',notes,'job',job) from public.charity_signups where member_id=${u} and ride_id=${r} and withdrawn_at is null)`;
      break;
    case 'revoke': role = member(manager); expr = `public.revoke_guest_event_pass(${r},(${stored('joined')}->>'reference')::uuid)`; break;
    case 'meetup': role = service; expr = `public.set_guest_meetup_joined(${r},${h},${id(uuid(61))},${s.value === true},'Waiter',1)`; break;
    case 'photo': role = service; expr = `public.guest_meetup_recognition_media(${r},${h},${id(uuid(61))},${id(uuid(64))},${id(uuid(62))})`; break;
    case 'buddy': role = service; expr = `public.request_guest_ride_buddy(${r},${h},${id(uuid(61))},current_setting(${setting('selection')})::uuid,${id(uuid(66))},true)`; break;
    case 'deadline': role = dbOwner; expr = `(select to_char(cutoff at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') from private.charity_wait_requests where id=${request})`; break;
    case 'check': {
      const actual = stored(s.name);
      expr = `pg_temp.charity_parity_equal(${q(s.name)},${s.arg === 'length' ? 'to_jsonb(jsonb_array_length(' + actual + '))' : actual},
        ${s.arg === 'same' ? stored(String(s.value)) : json(s.value)})`;
      break;
    }
  }
  return { role, expr };
}

function statement(s: Step, index: number, wire: boolean) {
  const { role, expr } = render(s);
  if (s.error) {
    const expected = typeof s.error === 'string' ? [s.error] : s.error;
    return [...role, `do $refusal$ begin
    begin perform ${expr}; exception when sqlstate 'P0001' then if sqlerrm in (${expected.map(q).join(',')}) then return; end if; raise; end;
    raise exception 'Expected % to refuse with %',${q(s.method)},${q(expected.join(' or '))}; end $refusal$;`];
  }
  if (s.method === 'check') return [...role, `select ${expr};`];
  return [...role, `select set_config(${setting(s.name)},coalesce(to_jsonb(${expr}),'null'::jsonb)::text,true);`,
    ...(wire ? [`select 'WIRE ' || json_build_array(${index},${stored(s.name)})::text;`] : [])];
}

/** The central fixture invokes the final assertion as its case expression. */
export function charityPlaceWaitCaseSetup(c: ParityCase, wire = false) {
  return [...charitySteps(c).slice(0, -1).flatMap((s, i) => statement(s, i, wire)), ...dbOwner];
}
export function charityPlaceWaitCaseCall(c: ParityCase) {
  const last = charitySteps(c).at(-1)!;
  if (last.method !== 'check') throw Error('Missing final charity waitlist assertion for ' + c.name);
  return render(last).expr;
}
export function charityLocalSql(cases: ParityCase[]) {
  const lines = ['\\set ON_ERROR_STOP 1', 'set client_min_messages=warning;', charityParityFunctions];
  for (const c of cases) lines.push('begin;', ...charityPlaceWaitCaseSetup(c, true), ...member(manager),
    'select ' + charityPlaceWaitCaseCall(c) + ';', 'rollback;', '\\echo PASS ' + c.action);
  return lines.join('\n');
}
