import type { ParityCase, ParityFixture } from './parityFixture.testkit';
import { bedParityBooking, bedParityIds, bedParityParty, bedParitySteps, type BedParityStep } from './hubBedWaitlistParity.testkit';

type Fixture = { id(kind: string, key: string): string; q(value: unknown): string };
const errorCode = { unavailable: '42501', conflict: '22023' };
const setting = (name: string) => 'parity.hubbed.' + name.toLowerCase();

export const hubBedWaitlistParityFunctions = `
create function pg_temp.hub_bed_parity_check(label text, actual jsonb, expected jsonb, comparison text)
returns boolean language plpgsql as $$
begin
  if actual is null or expected is null then raise exception 'Missing observation for % (actual %, expected %)', label, actual, expected; end if;
  if comparison='keys' then
    select jsonb_agg(k order by k collate "C") into actual from jsonb_object_keys(actual) as keys(k);
  end if;
  if (comparison='different' and actual=expected) or (comparison<>'different' and actual is distinct from expected) then
    raise exception 'Observation % (%): got %, expected %', label, comparison, actual, expected;
  end if;
  return true;
end $$;
`;

function actor(key: string, f: Fixture): string[] {
  return ['reset role;', `select set_config('request.jwt.claim.sub',${f.id('m', key)}::text,true);`, 'set local role authenticated;'];
}
function observation(path: string, { q }: Fixture) {
  const [name, ...fields] = path.split('.');
  const value = `current_setting(${q(setting(name))})::jsonb`;
  return fields.length ? `(${value} #> array[${fields.map(q).join(',')}])` : value;
}
function expression(step: Extract<BedParityStep, { type: 'call' | 'check' }>, f: Fixture) {
  const { q, id } = f;
  if (step.type === 'check') {
    const expected = step.match === 'same' || step.match === 'different' ? observation(String(step.value), f)
      : q(JSON.stringify(step.match === 'keys' ? [...step.value as string[]].sort() : step.value)) + '::jsonb';
    return `pg_temp.hub_bed_parity_check(${q(step.path)},${observation(step.path, f)},${expected},${q(step.match)})`;
  }
  const ride = id('r', 'future-west');
  const request = q(step.options.nextRequest ? bedParityIds.nextRequest : bedParityIds.request) + '::uuid';
  const operation = q(step.options.nextOperation ? bedParityIds.nextOperation : bedParityIds.operation) + '::uuid';
  const action = `jsonb_build_object('operationId',${operation},'requestId',${request},'expectedVersion',${step.options.version ?? 1})`;
  switch (step.method) {
    case 'state': return `public.hub_bed_waitlist_state(${ride},${request})`;
    case 'review': return `public.hub_bed_waitlist_review(${ride})`;
    case 'operation': return `public.hub_bed_waitlist_operation(${ride},${operation})`;
    case 'promote': return `public.promote_hub_bed_waitlist(${ride},${action})`;
    case 'withdraw': return `public.withdraw_hub_bed_waitlist(${ride},${action})`;
    case 'join': return `public.join_hub_bed_waitlist(${ride},jsonb_build_object('requestId',${request},
      'expectedEvent',${observation('start.eventGeneration', f)},'expectedRegistration',${observation('start.registration.generation', f)},
      'pillion',true,'shareWith',${q(' ' + bedParityParty.shareWith + ' ')},
      'notes',${q(step.options.changedNotes ? 'Different' : ' ' + bedParityParty.notes + ' ')},'consent',true))`;
    case 'counts': return `coalesce((select to_jsonb(array[hub_riders,hub_pillions,hub_group_beds])
      from public.signup_counts() where ride_id=${ride}),'[0,0,0]'::jsonb)`;
  }
}

/** Prepare data and run preceding steps in the case transaction; only fixture source changes use the database owner. */
export function hubBedWaitlistCaseSetup(c: ParityCase, f: Fixture): string[] {
  const { id, q } = f, owner = String(c.owner ?? 'crank'), ride = id('r', 'future-west');
  const rows = ['set local plpgsql.check_asserts=on;'];
  if (c.status) rows.push(`update public.members set status=${q(c.status)} where id=${id('m', owner)};`);
  rows.push(...actor('torque', f), `select public.save_hub(${ride},${!!c.membersOnly},
    ${c.closingToday ? "(now() at time zone 'Australia/Melbourne')::date" : 'null'},${c.beds === null ? 'null' : Number(c.beds ?? 1)},'','');`);
  const steps = bedParitySteps(c);
  for (const step of steps.slice(0, -1)) {
    switch (step.type) {
      case 'call': {
        rows.push(...actor(step.actor, f));
        const expected = step.options.expectError;
        if (expected) rows.push(`do $check$ begin
          begin perform ${expression(step, f)};
          exception when others then
            if sqlstate=${q(errorCode[expected])} and sqlerrm=${q('HUB_WAITLIST_' + expected.toUpperCase())} then return; end if;
            raise;
          end;
          raise exception 'Expected refusal for %',${q(step.name)};
        end $check$;`);
        else rows.push(`select set_config(${q(setting(step.name))},(${expression(step, f)})::text,true);`);
        break;
      }
      case 'check': rows.push(`select ${expression(step, f)};`); break;
      case 'register': rows.push(...actor(owner, f), `select public.register_hub(${ride},${q(step.staying)},false,${q(bedParityBooking.shareWith)},${q(bedParityBooking.notes)});`); break;
      case 'beds': rows.push(...actor('torque', f), `select public.save_hub(${ride},${!!c.membersOnly},null,${step.beds ?? 'null'},'','');`); break;
      case 'change':
        rows.push('reset role;');
        switch (step.change) {
          case 'withdrawBooking': rows.push(...actor(owner, f), `select public.withdraw_hub(${ride});`); break;
          case 'suspendOwner': rows.push(`update public.members set approval='suspended' where id=${id('m', owner)};`); break;
          case 'demoteManager': rows.push(`delete from public.positions where member_id=${id('m', 'torque')};`); break;
          case 'schedule': rows.push(`update public.rides set all_day=not all_day where id=${ride};`); break;
          // Backdate only the old fixture deadline between calls so no state read or trigger observes
          // the lapse before the real manager save_hub clears it. The transaction restores the fixture.
          case 'elapseDay': rows.push('alter table public.ride_hubs disable trigger hub_bed_hub_saved;',
            `update public.ride_hubs set closes_on=(now() at time zone 'Australia/Melbourne')::date-1 where ride_id=${ride};`,
            'alter table public.ride_hubs enable trigger hub_bed_hub_saved;'); break;
        }
        break;
    }
  }
  rows.push('reset role;');
  return rows;
}

/** Final expression is executed by both runners under the case's authenticated role and JWT subject. */
export function hubBedWaitlistSql(c: ParityCase, f: Fixture): string {
  const last = bedParitySteps(c).at(-1);
  if (!last || (last.type !== 'call' && last.type !== 'check') || (last.type === 'call' && last.actor !== c.as))
    throw Error('Missing final assertion or authenticated actor mismatch for ' + c.name);
  return expression(last, f);
}

/** Standalone rendering uses the canonical fixture's roles, member keys, ride key, and exactly the same expressions. */
export function hubBedWaitlistLocalSql(cases: ParityCase[], fixture: Pick<ParityFixture, 'members' | 'positions'>): string {
  const q = (value: unknown) => "'" + String(value).replace(/'/g, "''") + "'";
  const id = (kind: string, key: string) => `md5(${q(kind + ':' + key)})::uuid`;
  const f = { q, id };
  const keys = new Set(['crank', 'torque', 'jet', 'throttle', 'dylan']);
  const lines = ['\\set ON_ERROR_STOP 1', 'set client_min_messages=warning;', hubBedWaitlistParityFunctions];
  for (const c of cases) {
    lines.push('begin;');
    for (const member of fixture.members.filter(m => keys.has(m.key))) {
      lines.push(`insert into auth.users(id,email,email_confirmed_at) values(${id('m', member.key)},${q(member.key + '@example.invalid')},now());`,
        `insert into public.members(id,chapter_id,full_name,status,approval)
        select ${id('m', member.key)},id,${q(member.name)},${q(member.status)},${q(member.approval)} from public.chapters where slug=${q(member.chapter)};`);
    }
    for (const p of fixture.positions.filter(row => keys.has(row.member))) {
      lines.push(`insert into public.positions(id,member_id,chapter_id,role,started_on,ended_on)
        values(${id('p', p.key)},${id('m', p.member)},(select id from public.chapters where slug=${q(p.chapter)}),
        ${q(p.role)},${q(p.startedOn)},${p.endedOn ? q(p.endedOn) : 'null'});`);
    }
    lines.push(`insert into public.rides(id,source,starts_at,title,category) values(${id('r', 'future-west')},'app',now()+interval '10 days','Synthetic bed parity','west');`,
      ...hubBedWaitlistCaseSetup(c, f), ...actor(c.as!, f), 'do $parity$ begin', 'begin', `perform ${hubBedWaitlistSql(c, f)};`, 'exception when others then');
    if (!c.allowed) {
      const state = { HUB_WAITLIST_CHANGED: '40001', HUB_WAITLIST_CONFLICT: '22023', HUB_WAITLIST_UNAVAILABLE: '42501' }[c.refusal!];
      if (!state) throw Error('Unknown refusal ' + c.refusal);
      lines.push(`if sqlstate=${q(state)} and sqlerrm=${q(c.refusal)} then return; end if;`);
    }
    lines.push(`raise exception 'Bed parity %: unexpected % %',${q(c.name)},sqlstate,sqlerrm;`, 'end;');
    if (!c.allowed) lines.push(`raise exception 'Bed parity %: expected refusal',${q(c.name)};`);
    lines.push('end $parity$;', 'rollback;', `\\echo ${q('PASS ' + c.name)}`);
  }
  lines.push(`\\echo '${cases.length} bed waitlist SQL parity cases passed'`);
  return lines.join('\n');
}
