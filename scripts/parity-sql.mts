// Turns the shared who-can-do-what cases (supabase/tests/parity.json) into SQL that runs each
// case against the real database rules, expecting exactly the demo's answer: allowed, or refused
// with the demo's own message. Used by scripts/test-db.sh (via tsx); prints SQL to stdout.

// Stage 4
import { createHash } from 'node:crypto';
import { clubAssetCaseSetup, clubAssetCaseCall, clubAssetParityFunction } from '../src/data/clubAssetsParity.testkit';
import { maintenanceCaseSetup, maintenanceParityFunctions } from './bike-maintenance-parity.mts';
import { maintenanceCostsCaseSetup, maintenanceCostsParityFunctions } from '../src/data/maintenanceCostsSqlParity.testkit';
import { maintenanceAttachmentsCaseSetup, maintenanceAttachmentsCaseCall, maintenanceAttachmentsParityFunctions } from '../src/data/maintenanceAttachmentsSqlParity.testkit';
import { myRideJobsCaseSetup, myRideJobsCaseCall, myRideJobsParityFunctions } from '../src/data/myRideJobsParity.testkit';
import { lostPropertyCaseSetup, lostPropertyCaseCall, lostPropertyParityFunctions } from '../src/data/lostPropertyParity.testkit';
import { galleryRemovalCaseSetup, galleryRemovalCaseCall, galleryRemovalParityFunctions } from '../src/data/galleryRemovalParity.testkit';
import { guestRideBuddyCaseSetup, guestRideBuddyCaseCall, guestRideBuddyParityFunctions } from '../src/data/guestRideBuddyParity.testkit';
import { lendingCaseSetup, lendingParityFunctions } from './lending-parity.mts';
import { homeSafeCaseAssertions, homeSafeCaseSetup, homeSafeParityFunctions } from './home-safe-parity.mts';
import { availabilityCaseSetup, availabilityCaseCall, availabilityParityFunctions } from '../src/data/availabilityParity.testkit';
import { rideJobsCaseSetup, rideJobsCaseCall } from '../src/data/rideJobsParity.testkit';
import { quietChatHoursCaseSetup, quietChatHoursCaseCall } from '../src/data/quietChatHoursParity.testkit';
import { savedCollectionCaseSetup, savedCollectionCaseCall } from '../src/data/savedCollectionsParity.testkit';
import { charityPlaceWaitCaseSetup, charityPlaceWaitCaseCall, charityParityFunctions } from '../src/data/charityPlaceWaitSqlParity.testkit';
import { hubBedWaitlistCaseSetup, hubBedWaitlistSql, hubBedWaitlistParityFunctions } from '../src/data/hubBedWaitlistSqlParity.testkit';
import { addDays } from '../src/domain/dates';
import { clubYearOf } from '../src/domain/clubYear';
import { fyOf } from '../src/domain/fees';
import { readGpx } from '../src/domain/gpx';
import { monthReport } from '../src/domain/ledger'; // Stage 5B
import { meetingFigures } from '../src/domain/meetingReport';
import {
  LEDGER_AT, BUDGET_AT, monthFrom, fixtureData, // Stage 5B
  BRIEFED_AT, BUS_AT, busKeyAt, PLANNED_AT, BUS_DECLINE_REASON, caseAction, fixtureSignedAt, RULES_AT, demoAnswerAsync, fixture as fx, fixtureGpx, fngStart, parityToday,
  resolveCase, type ParityCase,
} from '../src/data/parityFixture.testkit';
import { rowEndedReason, voteDays } from '../src/data/parityFixture.testkit'; // Acting roles
import { DOCS_AT } from '../src/data/parityFixture.testkit'; // Stage 5C
import { ADMIN_AT, ADMIN_PLAN } from '../src/data/parityFixture.testkit'; // Stage 5D
import { CASE_PLAN } from '../src/data/adminActions'; // Stage 5D
import { REPORT_KINDS } from '../src/domain/reports'; // Member content rules
import { SHOP_AT, shopTodayAt } from '../src/data/parityFixture.testkit'; // The club shop
import { SHOP_ACTIONS } from '../src/data/shopActions'; // The club shop

const q = (s: unknown) => `'${String(s).replace(/'/g, "''")}'`;
const id = (kind: string, key: string) => `md5(${q(`${kind}:${key}`)})::uuid`;
// The same uuid as id(), worked out here, for text that has to hold it (a storage path).
const uuidOf = (kind: string, key: string) =>
  createHash('md5').update(`${kind}:${key}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
// A swap-and-sell photo's path: in the member's own folder, or `other:<name>` in someone else's.
const listingPhotoPath = (member: string | null, name: string) =>
  name.startsWith('other:') ? `${uuidOf('m', 'someone-else')}/${name.slice(6)}` : `${member ? uuidOf('m', member) : 'nobody'}/${name}`;
const chapter = (slug: string | null) => (slug === null ? 'null' : `(select id from public.chapters where slug = ${q(slug)})`);
const date = (d: string | null) => (d === null ? 'null' : `date ${q(d)}`);

const out: string[] = [];
const sql = (s: string) => out.push(s);
// A file in a storage bucket, uploaded by a member (nobody signed in uploads nothing).
const upload = (bucket: string, member: string | null, path: string) => {
  if (!member) return;
  sql(
    `insert into storage.objects (bucket_id, name, owner, owner_id) select ${q(bucket)}, ${q(path)}, ${id('m', member)}, ${id('m', member)}::text ` +
      `where not exists (select 1 from storage.objects where bucket_id = ${q(bucket)} and name = ${q(path)});`,
  );
};
const uploadSwap = (member: string | null, path: string) => upload('swap-media', member, path);

sql('\\set ON_ERROR_STOP 1');
sql('\\set QUIET 1');
sql('\\o /dev/null');
sql("set client_min_messages = warning;");
sql('-- Fixture (as the database owner, so row-level security does not apply while setting up)');
for (const c of fx.chapters ?? []) {
  sql(`insert into public.chapters (slug, name, area) values (${q(c.slug)}, ${q(c.name)}, ${q(c.area)});`);
}
for (const m of fx.members) {
  sql(`insert into auth.users (id, email) values (${id('m', m.key)}, ${q(`${m.key}@example.com`)});`);
  sql(
    `insert into public.members (id, chapter_id, full_name, status, approval, share_phone, joined_on, on_hiatus, fng_started_on) values (` +
      `${id('m', m.key)}, ${chapter(m.chapter)}, ${q(m.name)}, ${q(m.status)}, ${q(m.approval)}, ${m.sharePhone}, ` +
      `${m.approval === 'approved' ? "date '2024-01-01'" : 'null'}, ${m.onHiatus ?? false}, ${m.fngStartedOn ? `date ${q(m.fngStartedOn)}` : 'null'});`,
  );
  sql(
    `insert into public.member_private (member_id, email, first_aid_expiry) values (` +
      `${id('m', m.key)}, ${q(`${m.key}@example.com`)}, ${date(m.firstAidExpiry ?? null)});`,
  );
}
for (const u of fx.signups ?? []) {
  // Signed up (email confirmed) but not applied yet.
  sql(`insert into auth.users (id, email) values (${id('m', u.key)}, ${q(`${u.key}@example.com`)});`);
}
for (const p of fx.positions) {
  sql(
    `insert into public.positions (id, member_id, chapter_id, role, started_on, ended_on) values (` +
      `${id('p', p.key)}, ${id('m', p.member)}, ${chapter(p.chapter)}, ${q(p.role)}, ${date(p.startedOn)}, ${date(p.endedOn)});`,
  );
}
for (const b of fx.bikes) {
  sql(
    `insert into public.bikes (id, member_id, make, model, year, is_project) values (` +
      `${id('b', b.key)}, ${id('m', b.member)}, ${q(b.make)}, ${q(b.model)}, ${b.year}, ${(b as { project?: boolean }).project ?? false});`,
  );
}
for (const c of fx.contacts) {
  sql(
    `insert into public.emergency_contacts (id, member_id, name, relationship, phone) values (` +
      `${id('c', c.key)}, ${id('m', c.member)}, ${q(c.name)}, ${q(c.relationship)}, ${q(c.phone)});`,
  );
}

for (const r of fx.rides) {
  sql(
    `insert into public.rides (id, source, starts_at, title, category, cancelled_at, website) values (` +
      `${id('r', r.key)}, ${q(r.source ?? 'app')}, ${q(r.startsAt)}::timestamptz, ${q(r.title)}, ${q(r.category)}, ` +
      `${r.cancelled ? "'2026-01-01T00:00:00Z'" : 'null'}, true);`,
  );
}

// Stage 5: meetings and votes
for (const x of fx.meetings) {
  sql(
    `insert into public.meetings (id, chapter_id, kind, title, starts_at, minutes, minutes_approved_at) values (` +
      `${id('mt', x.key)}, ${chapter(x.chapter)}, ${q(x.kind)}, ${q(x.title)}, ${q(x.startsAt)}::timestamptz, ` +
      `${x.minutes === null ? 'null' : q(x.minutes)}, ${x.approved ? "'2026-03-01T00:00:00Z'" : 'null'});`,
  );
}
for (const v of fx.votes) {
  sql(
    `insert into public.votes (id, chapter_id, question, electorate, threshold, quorum, opened_at, closes_at, closed_at, result) values (` +
      `${id('v', v.key)}, ${chapter(v.chapter)}, ${q(v.key)}, ${q(v.electorate)}, ${q(v.threshold)}, ${v.quorum}, ` +
      `'2025-12-01T00:00:00Z', ${q(v.closesAt)}::timestamptz, ` +
      `${v.result ? "'2026-01-01T00:00:00Z'" : 'null'}, ${v.result ? q(v.result) : 'null'});`,
  );
  for (const e of v.electors) {
    const voted = v.ballots.some((b) => b.member === e);
    sql(`insert into public.vote_electors (vote_id, member_id, voted_at) values (${id('v', v.key)}, ${id('m', e)}, ${voted ? 'now()' : 'null'});`);
  }
  for (const b of v.ballots) {
    sql(`insert into public.vote_ballots (vote_id, member_id, choice) values (${id('v', v.key)}, ${id('m', b.member)}, ${q(b.choice)});`);
  }
}
// Stage 4 fixture: check-ins, decisions and fees, dated from today.
const today = parityToday();
const s4 = fx.stage4;
if (s4) {
  for (const m of s4.members) {
    sql(`insert into auth.users (id, email) values (${id('m', m.key)}, ${q(`${m.key}@example.com`)});`);
    sql(
      `insert into public.members (id, chapter_id, full_name, status, approval, joined_on, fng_started_on) values (` +
        `${id('m', m.key)}, ${chapter(m.chapter)}, ${q(m.name)}, ${q(m.status)}, ${q(m.approval)}, ` +
        `${m.approval === 'approved' ? "date '2024-01-01'" : 'null'}, ${date(fngStart(m.fngStartMonths, today))});`,
    );
  }
  for (const p of s4.positions) {
    sql(
      `insert into public.positions (id, member_id, chapter_id, role, started_on) values (` +
        `${id('p', p.key)}, ${id('m', p.member)}, ${chapter(p.chapter)}, ${q(p.role)}, date '2025-01-01');`,
    );
  }
  for (const r of s4.rides) {
    sql(
      `insert into public.rides (id, source, starts_at, title, category, cancelled_at, website) values (` +
        `${id('r', r.key)}, ${q(r.source ?? 'app')}, ${q(r.startsAt)}::timestamptz, ${q(r.title)}, ${q(r.category)}, ` +
        `${r.cancelled ? "'2026-01-01T00:00:00Z'" : 'null'}, true);`,
    );
  }
  for (const x of s4.sessions) {
    sql(
      `insert into public.checkin_sessions (id, kind, chapter_id, ride_id, title, held_on, code, closed_at) values (` +
        `${id('s', x.key)}, ${q(x.kind)}, ${chapter(x.chapter)}, ${x.ride ? id('r', x.ride) : 'null'}, ${q(x.title)}, ` +
        `${date(addDays(today, x.heldOnDays))}, ${q(x.code)}, ${x.closed ? "'2026-01-01T00:00:00Z'" : 'null'});`,
    );
  }
  for (const a of s4.attendance) {
    sql(`insert into public.attendance (session_id, member_id) values (${id('s', a.session)}, ${id('m', a.member)});`);
  }
  for (const r of s4.rates) {
    sql(
      `insert into public.fee_rates (chapter_id, fy, status, amount_cents, due_on) values (` +
        `${chapter(r.chapter)}, ${clubYearOf(today) + r.fyOffset}, ${q(r.status)}, ${r.amountCents}, ${date(addDays(today, r.dueOnDays))});`,
    );
  }
  for (const c of s4.charges) {
    sql(
      `insert into public.charges (id, member_id, chapter_id, fy, kind, description, amount_cents, due_on, waived_at) values (` +
        `${id('c', c.key)}, ${id('m', c.member)}, ${chapter(c.chapter)}, ${clubYearOf(today)}, ${q(c.kind)}, ` +
        `${c.kind === 'other' ? "'Fixture'" : 'null'}, ${c.amountCents}, ${date(addDays(today, c.dueOnDays))}, ` +
        `${c.waived ? "'2026-01-01T00:00:00Z'" : 'null'});`,
    );
  }
  for (const p of s4.payments) {
    sql(
      `insert into public.payments (id, charge_id, amount_cents, paid_on, method, state, receipt_no) values (` +
        `${id('pay', p.key)}, ${id('c', p.charge)}, ${p.amountCents}, ${date(today)}, 'payid', ${q(p.state)}, ` +
        `${p.receiptNo ? q(p.receiptNo) : 'null'});`,
    );
  }
}

const int = (n: number | null | undefined) => (n === null || n === undefined ? 'null' : String(n));
const textOrNull = (t: string | null | undefined) => (t === null || t === undefined ? 'null' : q(t));

// Each shared D09 case runs in a rollback transaction. Member commands retain the authenticated role.
// Only fixture setup and the worker/window verdict bridges have owner access.
function chosenSetup(c: ParityCase) {
  const me = id('m', String(c.as));
  const other = id('m', 'torque');
  const bike = id('b','d09'), book = id('book','d09'), item = id('item','d09');
  const scenario = c.scenario;
  const day = date(today);
  sql("set local plpgsql.check_asserts=on;");
  if (c.familyApproval) sql(`update public.members set approval='approved' where id=${me};`);
  if (c.erased) sql(`delete from auth.users where id=${me};`);
  if (c.action === 'chosenReminderWindow') {
    sql(`create function pg_temp.d09_case() returns void language plpgsql security definer as $$
      declare w record; begin
        select * into w from private.chosen_window(${q(c.at)});
        if not found then raise exception 'D09_OUTSIDE_WINDOW'; end if;
        assert (w.day,w.starts_at,w.ends_at)=(${q(c.day)}::date,${q(c.start)}::timestamptz,${q(c.end)}::timestamptz);
      end $$;`);
    return;
  }
  if (c.action === 'chosenReminderService' || c.action === 'chosenReminderBorrowed') {
    const service = c.action === 'chosenReminderService';
    sql(`insert into private.chosen_reminder_authority(member_id) values(${me});
      insert into private.chosen_reminder_prefs(member_id,revision,service_enabled_at,borrowed_enabled_at)
        values(${me},1,${service ? "'2000-01-01'" : 'null'},${service ? 'null' : "'2000-01-01'"});
      insert into public.push_devices(member_id,platform,token) values(${me},'ios','ExpoPushToken[parity_fixture]');
      insert into private.app_settings(key,value) values('push_enabled','true') on conflict(key) do update set value='true';
      update private.chosen_reminder_gate set first_club_day=${day};`);
    if (service) {
      const owner = scenario === 'wrong-owner' ? other : me;
      sql(`insert into public.bikes(id,member_id,make,model) values(${bike},${scenario === 'wrong-bike-owner' ? other : owner},'Fixture','Bike');
        insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model) values(${book},${owner},${bike},'Fixture','Bike');
        insert into public.bike_maintenance_tasks(book_id,title,due_on,due_km,completed_at)
          values(${book},'Fixture task',${scenario === 'distance-only' ? 'null' : scenario === 'due-yesterday' ? day+'-1' : day},6000,${scenario === 'completed' ? 'now()' : 'null'});`);
      if (scenario === 'missing-bike') sql(`delete from public.bikes where id=${bike};`);
      if (scenario === 'archived') sql(`update public.bike_maintenance_books set bike_id=null,archived_at=now() where id=${book};`);
      if (scenario === 'erased') sql(`delete from auth.users where id=${me};`);
    } else {
      const borrower = id('m',String(c.borrower ?? c.as));
      const dated = String(scenario).startsWith('dated-');
      const state = scenario === 'return-claimed' ? 'return_claimed'
        : (scenario === 'dated-held' || scenario === 'dated-expired') ? 'date_held' : 'out';
      sql(`insert into public.lending_items(id,owner_id,category,title,state,audience_chapter_id,taken_down_at)
        values(${item},${other},'tools','Fixture wrench',${q(scenario === 'paused' ? 'paused' : 'listed')},
        ${scenario === 'wrong-chapter' ? "(select id from public.chapters where id<>(select chapter_id from public.members where id="+borrower+") limit 1)" : 'null'},
        ${scenario === 'taken-down' ? 'now()' : 'null'});
        insert into public.lending_loans(item_id,owner_id,borrower_id,state,item_revision,due_on,pickup_on,borrower_visible,handed_over_at)
        values(${item},${other},${borrower},${q(state)},1,${scenario === 'dated-expired' || scenario === 'due-yesterday' ? day+'-1' : day},
        ${dated ? day+'-3' : 'null'},${scenario !== 'hidden'},${state === 'date_held' ? 'null' : 'now()'});`);
      if (scenario === 'lender-blocks' || scenario === 'borrower-blocks') {
        const [from,to] = scenario === 'lender-blocks' ? [other,borrower] : [borrower,other];
        sql(`insert into public.member_blocks(blocker_id,blocked_id) values(${from},${to});`);
      }
      if (scenario === 'lender-reports' || scenario === 'borrower-reports') {
        sql(`insert into public.content_reports(kind,target_id,author_id,reporter_id,snapshot)
          values('lending_item',${item},${other},${scenario === 'lender-reports' ? other : borrower},'Fixture');`);
      }
      if (scenario === 'erased-lender') sql(`delete from auth.users where id=${other};`);
    }
    sql(`create function pg_temp.d09_case() returns void language plpgsql security definer as $$
      declare claims jsonb; begin
        claims := private.take_chosen_due_at((${day}+time '09:01') at time zone 'Australia/Melbourne')->'claims';
        if claims='[]' then raise exception 'D09_NO_DUE_SOURCE'; end if;
        assert jsonb_array_length(claims)=1 and claims->0->'tokens'='["ExpoPushToken[parity_fixture]"]';
      end $$;`);
    return;
  }
  if (c.action === 'chosenReminderTransition') {
    const switchApproval = c.transition === 'approval';
    const category = q(c.category);
    // Only this transaction can see the deterministic owner-installed clock. It rolls back with the case.
    if (c.seed === 'service-on') {
      sql(`create or replace function private.chosen_now() returns timestamptz language sql volatile set search_path='' as $$
        select ${q(c.serviceEnabledAt)}::timestamptz $$;`);
    }
    sql(`set local request.jwt.claim.sub=${q(uuidOf('m',String(c.as)))};
      set local role authenticated;
      select set_config('test.d09_initial',public.my_chosen_reminders()::text,true);`);
    if (c.seed !== 'absent') sql(`select public.set_chosen_reminder('service',true,(current_setting('test.d09_initial')::jsonb->>'consentEpoch')::uuid,0);`);
    if (c.seed === 'all-off') sql(`select public.set_chosen_reminder('service',false,(current_setting('test.d09_initial')::jsonb->>'consentEpoch')::uuid,1);`);
    if (c.seedRevision !== undefined) {
      sql(`reset role;
        update private.chosen_reminder_prefs set revision=2147483647 where member_id=${me};
        set local role authenticated;
        do $$ declare s jsonb:=public.my_chosen_reminders(); begin
          assert (s->>'revision')::int=2147483647;
          begin
            perform public.set_chosen_reminder(${category},true,(s->>'consentEpoch')::uuid,2147483647);
            raise exception 'Exhausted generation accepted a matching command';
          exception when raise_exception then if sqlerrm<>'D09_INVALID' then raise; end if; end;
        end $$;`);
    }
    sql(`select set_config('test.d09_retained',public.my_chosen_reminders()::text,true);
      reset role;`);
    const verifyService = (enabled: boolean) => sql(`do $$ begin
      assert (select service_enabled_at from private.chosen_reminder_prefs where member_id=${me})
        is not distinct from ${enabled ? q(c.serviceEnabledAt)+'::timestamptz' : 'null'};
    end $$;`);
    verifyService(c.seed === 'service-on');
    sql(`update public.members set ${switchApproval ? "approval='suspended'" : "status='family'"} where id=${me};
      select set_config('test.d09_restricted',(select consent_epoch::text from private.chosen_reminder_authority where member_id=${me}),true);`);
    verifyService(c.service === true);
    if (c.seedRevision !== undefined) sql(`do $$ begin
      assert (select revision from private.chosen_reminder_prefs where member_id=${me})=1,
        'The capability change must reset the exhausted revision to one';
    end $$;`);
    sql(`update public.members set ${switchApproval ? "approval='approved'" : "status="+q(fx.members.find(m => m.key===c.as)!.status)} where id=${me};`);
    verifyService(c.service === true);
    if (c.borrowedEnabledAt !== undefined) sql(`create or replace function private.chosen_now() returns timestamptz language sql volatile set search_path='' as $$
      select ${q(c.borrowedEnabledAt)}::timestamptz $$;`);
    sql(`set local role authenticated;
      do $$ declare old jsonb:=current_setting('test.d09_retained')::jsonb; cur jsonb:=public.my_chosen_reminders(); begin
      assert cur=old || jsonb_build_object('consentEpoch',cur->>'consentEpoch','revision',${Number(c.revision)},'service',${c.service === true});
      assert cur->>'consentEpoch' <> old->>'consentEpoch' and
       current_setting('test.d09_restricted') not in (cur->>'consentEpoch',old->>'consentEpoch');
      assert public.set_chosen_reminder(${category},true,(old->>'consentEpoch')::uuid,(old->>'revision')::int)=
        jsonb_build_object('outcome','conflict','snapshot',cur);
      end $$;reset role;`);
    verifyService(c.service === true);
    sql(`create function pg_temp.d09_case() returns void language plpgsql as $$
      declare cur jsonb:=public.my_chosen_reminders(); begin
        assert public.set_chosen_reminder(${category},true,(cur->>'consentEpoch')::uuid,${Number(c.revision)})=
          jsonb_build_object('outcome','saved','snapshot',cur || jsonb_build_object(${category},true,'revision',${Number(c.revision)+1}));
      end $$;`);
    return;
  }
  const command = c.action === 'chosenReminderSet' || c.action === 'chosenReminderSameChoice';
  const category = c.category ?? 'service';
  sql(`create function pg_temp.d09_case() returns void language plpgsql as $$
    declare initial jsonb; epoch uuid; response jsonb; begin
    ${c.action === 'chosenReminderUnissued' ? `response:=public.set_chosen_reminder('service',true,gen_random_uuid(),0);
      assert response->>'outcome'='conflict' and response->'snapshot'=public.my_chosen_reminders();` : ''}
    initial:=public.my_chosen_reminders(${c.unknownKey ? 'gen_random_uuid()' : 'null'});
    epoch:=(initial->>'consentEpoch')::uuid;
    assert epoch is not null and initial=jsonb_build_object('memberId',auth.uid(),'consentEpoch',epoch,'revision',0,
      'delivery','held','tap',${q(c.unknownKey ? 'unavailable' : 'direct')},'service',false,'borrowed',false);
    ${command || c.action === 'chosenReminderUnissued' ? `response:=public.set_chosen_reminder(${q(category)},true,epoch,0);
      assert response=jsonb_build_object('outcome','saved','snapshot',initial || jsonb_build_object(${q(category)},true,'revision',1));` : ''}
    ${c.action === 'chosenReminderSameChoice' ? `assert public.set_chosen_reminder(${q(category)},true,epoch,0)=
      jsonb_set(response,'{outcome}','"conflict"');` : ''}
    end $$;`);
}

const stage4Call = (c: ParityCase & Record<string, any>): string | null => {
  const v = c.votes ?? {};
  switch (c.action) {
    case 'openCheckin':
      return `public.open_checkin(${q(c.kind)}, ${c.ride ? id('r', c.ride) : 'null'}, ${chapter(c.chapter)}, ${q(c.title)}, ${date(c.heldOn)})`;
    case 'checkIn':
      return `public.check_in(${q(c.code)})`;
    case 'markAttendance':
      return `public.mark_attendance(${id('s', c.session)}, ${id('m', c.member)}, ${c.present})`;
    case 'closeCheckin':
      return `public.close_checkin(${id('s', c.session)})`;
    case 'decideApplication':
      return `public.decide_application(${id('m', c.member)}, ${c.status ? q(c.status) : 'null'}, ${int(v.for)}, ${int(v.against)}, ${int(v.abstained)}, ${textOrNull(c.note)})`;
    case 'fngReview':
      return `public.record_fng_review(${id('m', c.member)}, ${c.atMonths}, ${q(c.outcome)}, ${int(v.for)}, ${int(v.against)}, ${int(v.abstained)}, ${textOrNull(c.note)})`;
    case 'setFeeRate':
      return `public.set_fee_rate(${chapter(c.chapter)}, ${c.fy}, ${q(c.status)}, ${c.amountCents}, ${date(c.dueOn)})`;
    case 'setPaymentDetails':
      return `public.set_payment_details(${chapter(c.chapter)}, ${textOrNull(c.payid)}, null, null, null)`;
    case 'raiseFees':
      return `public.raise_fees(${chapter(c.chapter)}, ${c.fy})`;
    case 'recordAgm':
      return `public.record_agm(${date(c.heldOn)})`;
    case 'raiseCharge':
      return `public.raise_charge(${id('m', c.member)}, ${q(c.description)}, ${c.amountCents}, ${date(c.dueOn)})`;
    case 'waiveCharge':
      return `public.waive_charge(${id('c', c.charge)})`;
    case 'claimPayment':
    case 'recordPayment':
      return (
        `public.${c.action === 'claimPayment' ? 'claim_payment' : 'record_payment'}(${id('c', c.charge)}, ${c.amountCents}, ` +
        `${date(c.paidOn)}, ${q(c.method)}, ${textOrNull(c.reference)})`
      );
    case 'confirmPayment':
      return `public.confirm_payment(${id('pay', c.payment)})`;
    case 'rejectPayment':
      return `public.reject_payment(${id('pay', c.payment)})`;
    case 'designateBig4':
      return `public.designate_big4(${id('r', c.ride)}, ${chapter(c.chapter)})`;
    case 'undesignateBig4':
      return `public.undesignate_big4(${id('r', c.ride)})`;
    case 'setMeetingType':
      return `public.set_meeting_type(${id('s', c.session)}, ${q(c.type)})`;
    case 'setExemption':
      return `public.set_exemption(${id('s', c.session)}, ${id('m', c.member)}, ${textOrNull(c.reason)})`;
    // Big 4 RSVP rules and the 5.5 notice
    case 'setBig4Waiver':
      return `public.set_big4_waiver(${id('r', c.ride)}, ${id('m', c.member)}, ${textOrNull(c.ground)})`;
    case 'giveNotice':
      return `public.give_status_notice(${id('m', c.member)}, ${q(c.about)}, ${q(c.record)}, ${q(c.proposal)}, ${date(c.respondBy)})`;
    case 'respondNotice':
      return `public.respond_to_notice(${id('n', c.notice)}, ${q(c.response)})`;
    case 'closeNotice':
      return `public.close_status_notice(${id('n', c.notice)}, ${q(c.outcome)}, ${q(c.note)})`;
    default:
      return null;
  }
};

// Big 4 RSVP rules and the 5.5 notice
const b4 = fx.big4Rsvp;
if (b4) {
  for (const r of b4.big4Rides) {
    sql(`insert into public.big4_rides (ride_id, chapter_id) values (${id('r', r.ride)}, ${chapter(r.chapter)});`);
  }
  for (const w of b4.waivers) {
    sql(`insert into public.big4_waivers (ride_id, member_id, ground) values (${id('r', w.ride)}, ${id('m', w.member)}, ${q(w.ground)});`);
  }
  for (const n of b4.notices) {
    sql(
      `insert into public.status_notices (id, member_id, chapter_id, about, record, proposal, given_on, respond_by, outcome, closed_on) ` +
        `select ${id('n', n.key)}, m.id, m.chapter_id, ${q(n.about)}, ${q(n.key)}, ${q(n.key)}, ${date(addDays(today, n.givenDays))}, ` +
        `${date(addDays(today, n.respondByDays))}, ${textOrNull(n.outcome)}, ${n.outcome ? date(addDays(today, n.givenDays)) : 'null'} ` +
        `from public.members m where m.id = ${id('m', n.member)};`,
    );
  }
}

for (const k of fx.crew ?? []) {
  sql(
    `insert into public.ride_crew (ride_id, member_id, role) values (` +
      `${id('r', k.ride)}, ${id('m', k.member)}, ${q(k.role)});`,
  );
}
for (const r of fx.rsvps ?? []) {
  sql(
    `insert into public.rsvps (ride_id, member_id, answer) values (` +
      `${id('r', r.ride)}, ${id('m', r.member)}, ${q(r.answer)});`,
  );
}
// Stage 3 (lane B): chats. The chats themselves make themselves; private chats, blocks and
// messages are added here. A fixture chat name becomes a lookup of its id.
const chatId = (name: string): string => {
  const [kind, a, b] = name.split(':');
  const where =
    kind === 'club' || kind === 'nec' || kind === 'boards' ? `kind = ${q(kind)}`
    : kind === 'committee' ? `kind = 'committee' and committee = ${q(a)}`
    : kind === 'chapter' || kind === 'board' ? `kind = ${q(kind)} and chapter_id = ${chapter(a)}`
    : kind === 'ride' ? `kind = 'ride' and ride_id = ${id('r', a)}`
    : kind === 'direct' ? `direct_key = least(${id('m', a)}::text, ${id('m', b)}::text) || ':' || greatest(${id('m', a)}::text, ${id('m', b)}::text)`
    : null;
  if (!where) throw new Error(`Unknown chat ${name}`);
  return `(select id from public.conversations where ${where})`;
};
for (const [a, b] of fx.directs ?? []) {
  sql(
    `insert into public.conversations (kind, direct_key) values ('direct', ` +
      `least(${id('m', a)}::text, ${id('m', b)}::text) || ':' || greatest(${id('m', a)}::text, ${id('m', b)}::text));`,
  );
  sql(`insert into public.conversation_members (conversation_id, member_id) values (${chatId(`direct:${a}:${b}`)}, ${id('m', a)}), (${chatId(`direct:${a}:${b}`)}, ${id('m', b)});`);
}
for (const b of fx.blocks ?? []) {
  sql(`insert into public.member_blocks (blocker_id, blocked_id) values (${id('m', b.blocker)}, ${id('m', b.blocked)});`);
}
// Member content rules: reports on what members post outside the chats
for (const r of (fx as { contentReports?: { key: string; kind: string; target: string; author: string; reporter: string; resolved: boolean }[] }).contentReports ?? []) {
  sql(
    `insert into public.content_reports (id, kind, target_id, author_id, reporter_id, snapshot, resolved_at, outcome) values (` +
      `${id('cr', r.key)}, ${q(r.kind)}, ${id(r.kind === 'listing' ? 'listing' : r.kind === 'build_update' ? 'build' : r.kind === 'nomination' ? 'nom' : r.kind === 'mechanic' ? 'mech' : 'm', r.target)}, ` +
      `${id('m', r.author)}, ${id('m', r.reporter)}, 'Fixture', ${r.resolved ? "'2026-10-02T00:00:00Z'" : 'null'}, ${r.resolved ? "'dismissed'" : 'null'});`,
  );
}
for (const m of fx.messages ?? []) {
  // Sent as the fixture loads unless it says minutes ago (editing has a 5-minute window; the demo's
  // copies of the others are an hour old, so edit cases only use messages that say).
  const sent = m.minutesAgo === undefined ? '' : `now() - ${Number(m.minutesAgo)} * interval '1 minute'`;
  sql(
    `insert into public.messages (id, conversation_id, author_id, body, removed_at${sent ? ', created_at' : ''}) values (` +
      `${id('msg', m.key)}, ${chatId(m.chat)}, ${id('m', m.author)}, ${m.removed ? 'null' : q(m.body)}, ${m.removed ? 'now()' : 'null'}${sent ? `, ${sent}` : ''});`,
  );
}
// Looked up as the database owner before each case, since the person in the case may not be able
// to see the chat at all.
const caseChat = `nullif(current_setting('parity.chat'), '')::uuid`;
const text = (s: string, repeat?: number) => q(repeat ? s.repeat(repeat) : s);
const gifs = (n = 0) =>
  `${q(JSON.stringify(Array.from({ length: n }, (_, i) => ({ kind: 'gif', path: `https://media1.giphy.com/media/parity${i}/giphy.gif`, width: 220, height: 160 }))))}::jsonb`;

const json = (v: unknown) => `${q(JSON.stringify(v))}::jsonb`;
// A case's voice note (uploaded into the case's chat folder before the call), or nothing.
const voicePath = `${caseChat}::text || '/parity-voice.m4a'`;
const voiceNote = (durationMs: number | null | undefined) =>
  durationMs === undefined ? `'[]'::jsonb` : `jsonb_build_array(jsonb_build_object('kind', 'voice', 'path', ${voicePath}, 'durationMs', ${durationMs ?? 'null'}))`;
const routeFile = fixtureGpx(fx.routes?.length ? 'valid' : null);
const routeSummary = routeFile === null ? null : readGpx(routeFile);
if (typeof routeSummary === 'string') throw new Error(`parity.json's valid GPX file: ${routeSummary}`);
for (const r of fx.routes ?? []) {
  sql(
    `insert into public.routes (id, name, chapter_id, gpx, distance_m, climb_m, line, stops, bounds, archived_at) values (` +
      `${id('rt', r.key)}, ${q(r.name)}, ${chapter(r.chapter)}, ${q(routeFile)}, ${routeSummary!.distanceM}, ` +
      `${routeSummary!.climbM ?? 'null'}, ${json(routeSummary!.line)}, ${json(routeSummary!.stops)}, ${json(routeSummary!.bounds)}, ` +
      `${r.archived ? "'2026-01-01T00:00:00Z'" : 'null'});`,
  );
}
for (const r of fx.rideRoutes ?? []) {
  sql(`insert into public.ride_routes (ride_id, route_id) values (${id('r', r.ride)}, ${id('rt', r.route)});`);
}
// A text[] literal, each line quoted by q(): array['a', 'b']::text[] (array[]::text[] when empty).
const textArray = (lines: unknown[]) => `array[${lines.map(q).join(', ')}]::text[]`;
const orNull = (s: string) => (s === '' ? 'null' : q(s));
// The briefing version a case was made on, as the app sends it (null: none).
const seen = (s: unknown) => (s === null || s === undefined ? 'null::timestamptz' : `${q(s)}::timestamptz`);
for (const b of fx.briefings ?? []) {
  sql(
    `insert into public.ride_briefings (ride_id, hazards, changes, notes, updated_at) values (` +
      `${id('r', b.ride)}, ${textArray(b.hazards)}, ${orNull(b.changes)}, ${orNull(b.notes)}, ${q(BRIEFED_AT)}::timestamptz);`,
  );
}
for (const r of fx.briefingReads ?? []) {
  sql(
    `insert into public.ride_briefing_reads (ride_id, member_id, read_at) values (` +
      `${id('r', r.ride)}, ${id('m', r.member)}, ${q(BRIEFED_AT)}::timestamptz);`,
  );
}
for (const v of fx.roadRules ?? []) {
  sql(
    `insert into public.road_rules_versions (number, body, changes, fresh, published_at) values (` +
      `${v.number}, ${q(v.body)}, ${orNull(v.changes)}, ${v.fresh}, ${q(RULES_AT)}::timestamptz);`,
  );
}
for (const s of fx.roadRulesSignoffs ?? []) {
  sql(
    `insert into public.road_rules_signoffs (member_id, version, signed_at) values (` +
      `${id('m', s.member)}, ${s.version}, ${q(fixtureSignedAt(s, today))}::timestamptz);`,
  );
}

// The Rusty Bus, with days counted from today. Inserted as the owner, so the exclusion
// constraint still applies: the fixture's Booked bookings never share a day.
for (const b of fx.busBookings ?? []) {
  const decided = b.status === 'approved' || b.status === 'declined';
  sql(
    `insert into public.bus_bookings (id, first_day, last_day, purpose, ride_id, driver_id, status, booked_by, booked_at, ` +
      `decided_at, decline_reason, cancelled_at) values (` +
      `${id('bus', b.key)}, ${date(addDays(today, b.firstDays))}, ${date(addDays(today, b.lastDays))}, ${q(b.purpose)}, ` +
      `${b.ride ? id('r', b.ride) : 'null'}, ${b.driver ? id('m', b.driver) : 'null'}, ${q(b.status)}, ` +
      `${b.bookedBy ? id('m', b.bookedBy) : 'null'}, ${q(BUS_AT)}::timestamptz, ${decided ? `${q(BUS_AT)}::timestamptz` : 'null'}, ` +
      `${b.status === 'declined' ? q(BUS_DECLINE_REASON) : 'null'}, ${b.status === 'cancelled' ? `${q(BUS_AT)}::timestamptz` : 'null'});`,
  );
}

// Rusty Bus extras: handovers a minute apart, readings and costs on days counted from today.
(fx.busKeys ?? []).forEach((k, i) => {
  sql(`insert into public.bus_key_handovers (id, to_id, logged_at) values (${id('buskeys', k.key)}, ${id('m', k.to)}, ${q(busKeyAt(i))}::timestamptz);`);
});
for (const r of fx.busKm ?? []) {
  sql(
    `insert into public.bus_km (id, km, read_on, logged_by, logged_at, struck_at) values (${id('buskm', r.key)}, ${r.km}, ` +
      `${date(addDays(today, r.onDays))}, ${id('m', r.loggedBy)}, ${q(BUS_AT)}::timestamptz, ${r.struck ? `${q(BUS_AT)}::timestamptz` : 'null'});`,
  );
}
for (const c of fx.busCosts ?? []) {
  sql(
    `insert into public.bus_costs (id, spent_on, kind, amount_cents, litres, logged_by, logged_at, struck_at) values (` +
      `${id('buscost', c.key)}, ${date(addDays(today, c.onDays))}, ${q(c.kind)}, ${c.cents}, ${c.litres ?? 'null'}, ` +
      `${id('m', c.loggedBy)}, ${q(BUS_AT)}::timestamptz, ${c.struck ? `${q(BUS_AT)}::timestamptz` : 'null'});`,
  );
}

/** A Rusty Bus extras call, its days counted from today and its texts as typed (the database trims them). */
const busExtrasCall = (raw: ParityCase & Record<string, any>): string | null => {
  const c = resolveCase(raw, today) as ParityCase & Record<string, any>;
  const member = (key: string | null) => (key ? id('m', key) : 'null::uuid');
  const booking = (key: string | null) => (key ? id('bus', key) : 'null::uuid');
  switch (c.action) {
    case 'changeBus':
      return (
        `public.change_bus(${id('bus', c.booking)}, ${date(c.first ?? null)}, ${date(c.last ?? null)}, ` +
        `${c.purpose ? `${q(c.purpose)}::public.bus_purpose` : 'null::public.bus_purpose'}, ` +
        `${c.ride ? id('r', c.ride) : 'null::uuid'}, ${member(c.driver)}, ${text(c.notes, c.repeat)})`
      );
    case 'handBusKeys':
      return `public.hand_bus_keys(${member(c.to)}, ${text(c.note, c.repeat)})`;
    case 'logBusKm':
      return `public.log_bus_km(${c.km}, ${date(c.on ?? null)}, ${booking(c.booking)}, ${text(c.note)})`;
    case 'logBusCost':
      return (
        `public.log_bus_cost(${date(c.on ?? null)}, ${c.kind ? `${q(c.kind)}::public.bus_cost_kind` : 'null::public.bus_cost_kind'}, ` +
        `${c.cents}, ${c.litres ?? 'null'}::numeric, ${booking(c.booking)}, ${text(c.note)})`
      );
    case 'strikeBusKm':
      return `public.strike_bus_km(${id('buskm', c.entry)})`;
    case 'strikeBusCost':
      return `public.strike_bus_cost(${id('buscost', c.entry)})`;
    default:
      return null;
  }
};

/** A Rusty Bus call, its days counted from today and its texts as typed (the database trims them). */
const busCall = (raw: ParityCase & Record<string, any>): string => {
  const c = resolveCase(raw, today) as ParityCase & Record<string, any>;
  switch (c.action) {
    case 'bookBus':
      return (
        `public.book_bus(${date(c.first ?? null)}, ${date(c.last ?? null)}, ` +
        `${c.purpose ? `${q(c.purpose)}::public.bus_purpose` : 'null::public.bus_purpose'}, ` +
        `${c.ride ? id('r', c.ride) : 'null::uuid'}, ${c.driver ? id('m', c.driver) : 'null::uuid'}, ${text(c.notes, c.repeat)})`
      );
    case 'decideBus':
      return `public.decide_bus(${id('bus', c.booking)}, ${c.yes}, ${text(c.reason, c.repeat)})`;
    default:
      return `public.cancel_bus(${id('bus', c.booking)})`;
  }
};

/** A document library call, its dates resolved and its texts as typed (the database trims them). */
const documentCall = (c: ParityCase & Record<string, any>): string => {
  const approval = `${textOrNull(c.approvingBody)}, ${date(c.approved ?? null)}, ${date(c.commences ?? null)}`;
  switch (c.action) {
    case 'createDocument':
      return `public.create_document(${chapter(c.chapter)}, ${q(c.kind)}, ${text(c.title, c.titleRepeat)}, ${c.asksSignOff}, ${c.reviewMonths ?? 'null'})`;
    case 'publishDocumentVersion':
      return (
        `public.publish_document_version(${id('doc', c.document)}, ${c.expected}, ${text(c.label, c.labelRepeat)}, ` +
        `${text(c.body, c.bodyRepeat)}, ${text(c.whatChanged, c.changesRepeat)}, ${c.fresh}, ${approval})`
      );
    case 'recordDocumentApproval':
      return `public.record_document_approval(${id('dv', c.version)}, ${approval})`;
    case 'markDocumentReviewed':
      return `public.mark_document_reviewed(${id('doc', c.document)})`;
    default:
      return `public.sign_document(${id('dv', c.version)})`;
  }
};

/** A saveRoute call with the summary the app sends: read from the file, as LiveClubProvider does. */
const saveRouteCall = (c: ParityCase & Record<string, any>): string => {
  const a = caseAction(c) as Extract<ReturnType<typeof caseAction>, { action: 'saveRoute' }>;
  const read = a.gpx === null ? null : readGpx(a.gpx);
  const s = read !== null && typeof read === 'object' ? read : null;
  return (
    `public.save_route(${a.route ? id('rt', a.route) : 'null'}, ${q(a.routeName.trim())}, ${chapter(a.chapter)}, ` +
    `${a.notes?.trim() ? q(a.notes.trim()) : 'null'}, ${a.gpx === null ? 'null' : q(a.gpx)}, ${s ? s.distanceM : 'null'}, ` +
    `${s?.climbM ?? 'null'}, ${s ? json(s.line) : 'null'}, ${s ? json(s.stops) : 'null'}, ${s ? json(s.bounds) : 'null'})`
  );
};

const ledgerCall = (c: ParityCase & Record<string, any>): string => {
  switch (c.action) {
    case 'recordCredit':
      return `public.record_credit(${chapter(c.chapter)}, ${q(c.code)}, ${q(c.description)}, ${c.amountCents}, ${date(c.receivedOn ?? null)}, ${date(c.entryOn ?? null)})`;
    case 'recordDebit':
      return (
        `public.record_debit(${chapter(c.chapter)}, ${q(c.code)}, ${q(c.description)}, ${c.amountCents}, ` +
        `${c.payee ? id('m', c.payee) : 'null'}, ${textOrNull(c.payeeName)}, ${date(c.paidOn ?? null)})`
      );
    case 'approveDebit':
      return `public.approve_debit(${id('le', c.entry)})`;
    case 'payDebit':
      return `public.pay_debit(${id('le', c.entry)}, ${date(c.paidOn ?? null)})`;
    case 'voidEntry':
      return `public.void_entry(${id('le', c.entry)}, ${q(c.reason)})`;
    case 'addFeePayment':
      return `public.add_fee_payment(${id('pay', c.payment)})`;
    case 'setOpening':
      return `public.set_opening(${chapter(c.chapter)}, ${c.fy}, ${c.amountCents})`;
    case 'setCashFloat':
      return `public.set_cash_float(${c.fy}, ${c.amountCents})`;
    case 'saveBudget':
      return `public.save_budget(${chapter(c.chapter)}, ${c.fy}, ${json(c.lines)})`;
    case 'approveBudget':
      return `public.approve_budget(${chapter(c.chapter)}, ${c.fy}, ${id('v', c.vote)})`;
    case 'reopenBudget':
      return `public.reopen_budget(${chapter(c.chapter)}, ${c.fy})`;
    case 'saveMeetingReport':
      return `public.save_meeting_report(null, ${date(c.from ?? null)}, ${date(c.to ?? null)}, ${q(c.notes ?? '')})`;
    default:
      return `public.present_report(${date(c.month)})`;
  }
};

// Stage 5D: conduct records, merch, contributions and new chapters. Dates come as …Days from today.
const ADMIN_CASE_ACTIONS = new Set([
  'recordConduct', 'holdConduct', 'removeConduct', 'lodgeAppeal', 'setHearing', 'decideAppeal', 'withdrawAppeal',
  'proposeMerch', 'decideMerch', 'closeMerch', 'orderMerch', 'decideOrder', 'payOrder', 'handOver', 'cancelOrder',
  'proposeContribution', 'decideContribution', 'withdrawContribution', 'proposeChapter', 'settleChapter', 'withdrawChapter',
]);
const uuids = (keys: string[], kind = 'm') => (keys.length ? `array[${keys.map((k) => id(kind, k)).join(', ')}]::uuid[]` : `'{}'::uuid[]`);
const texts = (xs: string[]) => (xs.length ? `array[${xs.map(q).join(', ')}]::text[]` : `'{}'::text[]`);
const maybeDate = (d: string | null | undefined) => date(d ?? null);
const adminCall = (c: ParityCase & Record<string, any>): string => {
  switch (c.action) {
    case 'recordConduct':
      return (
        `public.record_conduct(${id('m', c.member)}, ${c.kind ? q(c.kind) : 'null'}, ${q(c.summary)}, ${q(c.rule ?? '')}, ` +
        `${maybeDate(c.decided)}, ${maybeDate(c.notice)}, ${maybeDate(c.suspended)})`
      );
    case 'holdConduct':
      return `public.hold_conduct(${id('cr', c.record)}, ${maybeDate(c.until)}, ${q(c.reason)})`;
    case 'removeConduct':
      return `public.remove_conduct(${id('cr', c.record)})`;
    case 'lodgeAppeal':
      return `public.lodge_conduct_appeal(${id('cr', c.record)}, ${q(c.grounds)})`;
    case 'setHearing':
      return `public.set_conduct_hearing(${id('cr', c.record)}, ${uuids(c.panel)}, ${maybeDate(c.hearing)})`;
    case 'decideAppeal':
      return `public.decide_conduct_appeal(${id('cr', c.record)}, ${q(c.outcome)}, ${q(c.note)})`;
    case 'withdrawAppeal':
      return `public.withdraw_conduct_appeal(${id('cr', c.record)})`;
    case 'proposeMerch':
      return (
        `public.propose_merch(${chapter(c.chapter)}, ${q(c.itemName)}, ${q(c.details ?? '')}, ${texts(c.sizes)}, ` +
        `${c.priceCents}, ${c.patchedOnly ? 'true' : 'false'})`
      );
    case 'decideMerch':
      return `public.decide_merch(${id('mi', c.item)}, ${c.yes}, ${q(c.reason ?? '')})`;
    case 'closeMerch':
      return `public.close_merch(${id('mi', c.item)})`;
    case 'orderMerch':
      return `public.order_merch(${id('mi', c.item)}, ${c.size === null ? 'null' : q(c.size)}, ${c.qty}, ${q(c.note ?? '')})`;
    case 'decideOrder':
      return `public.decide_merch_order(${id('mo', c.order)}, ${c.yes}, ${q(c.reason ?? '')})`;
    case 'payOrder':
      return `public.pay_merch_order(${id('mo', c.order)}, ${maybeDate(c.paid)})`;
    case 'handOver':
      return `public.hand_over_merch_order(${id('mo', c.order)})`;
    case 'cancelOrder':
      return `public.cancel_merch_order(${id('mo', c.order)})`;
    case 'proposeContribution':
      return `public.propose_contribution(${q(c.title)}, ${q(c.purpose)}, ${c.totalCents})`;
    case 'decideContribution':
      return `public.decide_contribution(${id('nc', c.contribution)}, ${chapter(c.chapter)}, ${id('v', c.vote)})`;
    case 'withdrawContribution':
      return `public.withdraw_contribution(${id('nc', c.contribution)})`;
    case 'proposeChapter': {
      const plan = { ...CASE_PLAN, ...(c.plan ?? {}) };
      return (
        `public.propose_chapter(${q(c.chapterName)}, ${q(c.area)}, ${q(c.state ?? 'VIC')}, ${q(plan.location)}, ${q(plan.membership)}, ` +
        `${q(plan.leadership)}, ${q(plan.budget)}, ${q(plan.operations)}, ${uuids(c.founders)}, ${id('m', c.president)}, ${id('m', c.saa)})`
      );
    }
    case 'settleChapter':
      return `public.settle_chapter_proposal(${id('cp', c.proposal)}, ${id('v', c.vote)})`;
    case 'withdrawChapter':
      return `public.withdraw_chapter_proposal(${id('cp', c.proposal)})`;
    default:
      throw new Error(`Unknown action ${c.action} in "${c.name}"`);
  }
};

// The National Auditor: requests, reports and renewal. Dates come as …Days from today.
const auditCall = (c: ParityCase & Record<string, any>): string | null => {
  switch (c.action) {
    case 'raiseAuditRequest':
      return `public.raise_audit_request(${chapter(c.chapter)}, ${q(c.kind)}, ${q(c.area)}, ${q(c.title)}, ${q(c.details)}, ${maybeDate(c.due)}, null)`;
    case 'saveAuditReport':
      return `public.save_audit_report(null, ${q(c.title)}, ${maybeDate(c.from)}, ${maybeDate(c.to)}, ${q(c.findings)}, ${c.recommendations ? q(c.recommendations) : 'null'})`;
    case 'renewAuditor':
      return 'public.renew_auditor()';
    default:
      return null;
  }
};

// The club shop. Dates come as …Days from today.
const shopCall = (c: ParityCase & Record<string, any>): string => {
  switch (c.action) {
    case 'shopOrder': {
      const lines = (c.lines as { garment: string; size?: string | null; colour?: string | null; qty: number }[]).map((l) => ({
        garment_id: uuidOf('sg', l.garment), size: l.size ?? null, colour: l.colour ?? null, qty: l.qty,
      }));
      return (
        `public.place_shop_order(${id('cref', c.clientRef ?? 'case')}, ${json(lines)}, ${q(c.email ?? '')}, ${q(c.phone ?? '')}, ` +
        `${q(c.delivery)}, ${q(c.street ?? '')}, ${q(c.suburb ?? '')}, ${q(c.state ?? '')}, ${q(c.postcode ?? '')}, ` +
        `${c.method ? q(c.method) : 'null'}, ${c.saveAddress ? 'true' : 'false'})`
      );
    }
    case 'shopPay':
      return `public.pay_shop_order(${id('so', c.order)}, ${maybeDate(c.paid)}, ${c.cents})`;
    case 'shopHandOver':
      return `public.hand_over_shop_order(${id('so', c.order)})`;
    case 'shopAtSupplier':
      return `public.mark_shop_order_at_supplier(${id('so', c.order)})`;
    case 'shopCancel':
      return `public.cancel_shop_order(${id('so', c.order)})`;
    case 'shopArchive':
      return `public.set_shop_order_archived(${id('so', c.order)}, ${c.archived ? 'true' : 'false'})`;
    case 'shopResend':
      return `public.resend_shop_order(${id('so', c.order)})`;
    case 'shopSetDesign':
      return (
        `public.set_shop_design(${c.design ? id('sd', c.design) : 'null'}, ${q(c.designName)}, ${q(c.eligibility)}, ${q(c.blurb ?? '')}, ` +
        `${c.sort ?? 0}, ${c.onSale ?? true})`
      );
    case 'shopSetGarment':
      return (
        `public.set_shop_garment(${c.garment ? id('sg', c.garment) : 'null'}, ${id('sd', c.design)}, ${q(c.garmentName)}, ${c.priceCents}, ` +
        `${texts(c.sizes)}, ${texts(c.colours)}, ${c.sort ?? 0}, ${c.onSale ?? true})`
      );
    case 'shopSetShipping':
      return `public.set_shop_shipping(${q(c.state)}, ${q(c.method)}, ${c.cents})`;
    case 'shopNameRunner':
      return `public.name_shop_runner(${id('m', c.member)})`;
    case 'shopUnnameRunner':
      return `public.unname_shop_runner(${id('m', c.member)})`;
    case 'shopSaveAddress':
      return `public.save_delivery_address(${q(c.street)}, ${q(c.suburb)}, ${q(c.state)}, ${q(c.postcode)})`;
    default:
      throw new Error(`Unknown shop action ${c.action} in "${c.name}"`);
  }
};

const call = (c: ParityCase & Record<string, any>): string => {
  if (String(c.action).startsWith('charityPlaceWait')) return charityPlaceWaitCaseCall(c);
  if (String(c.action).startsWith('hubBedWaitlist')) return hubBedWaitlistSql(c, { id, q });
  if (String(c.action).startsWith('availability')) return availabilityCaseCall(c, { id, q });
  if (String(c.action).startsWith('rideJobs')) return rideJobsCaseCall(c, { id, q });
  if (String(c.action).startsWith('quietHours')) return quietChatHoursCaseCall(c, { id, q });
  if ((c.action === 'clubAssetCustody' || c.action === 'clubAssetService')) return clubAssetCaseCall(c);
  if (String(c.action).startsWith('chosenReminder')) return 'pg_temp.d09_case()';
  if (String(c.action).startsWith('savedCollection')) return savedCollectionCaseCall(c, { q });
  if (String(c.action).startsWith('myRideJobs')) return myRideJobsCaseCall(c, { id, q });
  if (String(c.action).startsWith('lostProperty')) return lostPropertyCaseCall(c, { id, q });
  if (String(c.action).startsWith('galleryRemoval')) return galleryRemovalCaseCall(c, { id, q });
  if (String(c.action).startsWith('guestRideBuddy')) return guestRideBuddyCaseCall(c, { id, q });
  if (String(c.action).startsWith('maintenanceAttachment')) return maintenanceAttachmentsCaseCall(c, { id, q });
  if (String(c.action).startsWith('maintenanceCost'))
    return `pg_temp.maintenance_cost_case(${q(JSON.stringify(c))}::jsonb,${id('cost-book','parity')},${id('cost-entry','parity')},${id('cost-request','action')})`;
  if (String(c.action).startsWith('maintenance'))
    return `pg_temp.maintenance_case(${q(JSON.stringify(c))}::jsonb,${id('maintenance-book','parity')},${id('maintenance-bike','parity')},${id('maintenance-request','action')},${q(today)}::date)`;
  if (String(c.action).startsWith('lending'))
    return `pg_temp.lending_case(${q(JSON.stringify(c))}::jsonb,${id('lp','action')},${q(today)}::date)`;
  if (String(c.action).startsWith('homeSafe'))
    return `pg_temp.home_safe_case(${q(JSON.stringify(c))}::jsonb)`;
  if (String(c.action).startsWith('informalPlan')) {
    const day = addDays(today, c.ended ? -1 : 1);
    const input = `jsonb_build_object('title','Coffee','details','','place',${q(c.newPlace ?? 'Town cafe')},'starts_at',${q(day+'T01:00:00.000Z')},'ends_at',${q(day+'T03:00:00.000Z')},'audience_chapter_id',${chapter((c.newAudience ?? c.audience) === 'club' ? null : c.newAudience ?? c.audience ?? 'west')})`;
    const planId = id('ip','plan-parity');
    const revision = Number(c.expected ?? 1);
    if (c.action === 'informalPlanRead') return `pg_temp.informal_plan_read(${planId})`;
    if (c.action === 'informalPlanCreate') return `public.create_informal_plan(${id('ipr','new-plan-parity')},${input})`;
    if (c.action === 'informalPlanEdit') return `public.edit_informal_plan(${planId},${revision},${input})`;
    if (c.action === 'informalPlanAnswer') return `public.answer_informal_plan(${planId},${revision},${c.answer === null ? 'null' : q(c.answer)})`;
    if (c.action === 'informalPlanCancel') return `public.cancel_informal_plan(${planId},${revision})`;
  }
  if (c.action === 'guestMeetupApprove') return `public.approve_guest_meetup(${id('r','guest-parity')},${id('gp','guest-parity')})`;
  if (c.action === 'guestRecognitionApprove') return `public.approve_guest_meetup_recognition(${id('gp','guest-parity')},${id('gr','guest-parity')})`;
  if (c.action === 'helpPostRead') return `pg_temp.help_read(${id('hp','help-parity')},${c.openOnly ? 'true' : 'false'})`;
  if (c.action === 'helpPostChange') return `public.set_help_post_status(${id('hp','help-parity')},jsonb_build_object('action',${q(c.change)},'expires_on',${q(addDays(today,Number(c.expiresDays ?? 7)))})${c.newAudience === undefined ? '' : ` || jsonb_build_object('audience_chapter_id',${chapter(c.newAudience === 'club' ? null : c.newAudience)})`})`;
  if (c.action === 'helpPostReport') return `public.report_content('help_post',${id('hp','help-parity')},'Not on')`;
  if (c.action === 'helpPostRemove') return `public.take_down_help_post(${id('hp','help-parity')})`;
  if (c.action === 'helpPostSave') return `public.save_help_post(jsonb_build_object('id',${c.edit ? id('hp','help-parity') : 'null'},'kind','request','category','tools','skill',null,'title','A hand with a bike','details','','area',null,'audience_chapter_id',${chapter(c.audience === 'club' ? null : c.audience ?? 'west')},'expires_on',${q(addDays(today,Number(c.expiresDays ?? 7)))}))`;
  if (c.action === 'setBookmark') return `public.set_member_bookmark(${q(c.kind)}, ${id(c.kind === 'route' ? 'rt' : c.kind === 'document' ? 'doc' : c.kind === 'listing' ? 'listing' : 'msg', c.target)}, ${c.saved})`;
  if (SHOP_ACTIONS.has(String(c.action))) return shopCall(resolveCase(c, today) as ParityCase & Record<string, any>);
  if (ADMIN_CASE_ACTIONS.has(String(c.action))) return adminCall(resolveCase(c, today) as ParityCase & Record<string, any>);
  const audit = auditCall(resolveCase(c, today) as ParityCase & Record<string, any>);
  if (audit) return audit;
  const stage4 = stage4Call(resolveCase(c, today) as ParityCase & Record<string, any>);
  if (stage4) return stage4;
  const planning = planningCall(c);
  if (planning) return planning;
  const busExtras = busExtrasCall(c);
  if (busExtras) return busExtras;
  switch (c.action) {
    case 'appoint':
      return `public.appoint_position(${id('m', c.member)}, ${chapter(c.chapter)}, ${q(c.role)})`;
    // Acting roles: dates count from the database's own today, as actingExtras does.
    case 'appointActing':
      return (
        `public.appoint_acting(${id('m', c.member)}, ${chapter(c.chapter)}, ${q(c.role)}, ` +
        `private.club_date() + ${Number(c.untilDays)}, ${q(c.why)})`
      );
    case 'requestCover':
      return `public.request_cover(${id('p', c.seat)}, ${id('m', c.member)}, private.club_date() + ${Number(c.untilDays)}, ${q(c.why)})`;
    case 'requestActing':
      return (
        `public.request_acting(${id('m', c.member)}, ${chapter(c.chapter)}, ${q(c.role)}, ${c.covers ? id('p', c.covers) : 'null'}, ` +
        `private.club_date() + ${Number(c.untilDays)}, ${q(c.why)})`
      );
    case 'withdrawActingRequest':
      return `public.withdraw_acting_request(${id('ar', c.request)})`;
    case 'confirmActing':
      return `public.confirm_acting(${id('ar', c.request)})`;
    case 'setActingUntil':
      return `public.set_acting_until(${id('p', c.position)}, private.club_date() + ${Number(c.untilDays)})`;
    case 'openActingVote':
      return `public.open_acting_vote(${id('ar', c.request)}, ${Number(c.quorum)}, now() + interval '${Number(c.days) * 24} hours', null)`;
    case 'endTerm':
      return `public.end_position(${id('p', c.position)})`;
    case 'approve':
      return `public.approve_member(${id('m', c.member)}, ${q(c.status)})`;
    case 'decline':
      return `public.decline_member(${id('m', c.member)})`;
    case 'setStatus':
      return `public.set_member_status(${id('m', c.member)}, ${q(c.status)}, ${c.byRequest ? 'true' : 'false'})`;
    case 'removeBike':
      return `public.remove_bike(${id('b', c.bike)})`;
    case 'offerRideIn': {
      const ride = id('r', c.ride);
      const depart = `(select starts_at from public.rides where id = ${ride}) - make_interval(mins => ${Number(c.minutesBefore)})`;
      return `public.offer_ride_in(${ride}, ${id('offer', c.name)}, 'Station car park', ${depart})`;
    }
    case 'rsvp':
      return `public.set_rsvp(${id('r', c.ride)}, ${q(c.answer)})`;
    case 'crew':
      return `public.set_crew(${id('r', c.ride)}, ${id('m', c.member)}, ${q(c.role)})`;
    case 'leaveCrew':
      return `public.leave_crew(${id('r', c.ride)}, ${id('m', c.member)})`;
    case 'saveRoute':
      return saveRouteCall(c);
    case 'archiveRoute':
      return `public.archive_route(${id('rt', c.route)})`;
    case 'setRideRoute':
      return `public.set_ride_route(${id('r', c.ride)}, ${c.route ? id('rt', c.route) : 'null'})`;
    case 'saveBriefing':
      // The texts as typed, untrimmed: the database must clean them the same way the app does.
      return (
        `public.save_briefing(${id('r', c.ride)}, ${textArray(c.hazards)}, ${text(c.changes, c.repeat)}, ` +
        `${text(c.notes, c.repeat)}, ${seen(c.seen)})`
      );
    case 'readBriefing':
      return `public.read_briefing(${id('r', c.ride)}, ${seen(c.seen)})`;
    case 'publishRoadRules':
      // The texts and the switch as typed: the database must clean them the same way the app does.
      return (
        `public.publish_road_rules(${text(c.body, c.repeat)}, ${text(c.changes, c.repeat)}, ${c.fresh}, ${c.seen})`
      );
    case 'signRoadRules':
      return `public.sign_road_rules(${c.version})`;
    case 'bookBus':
    case 'decideBus':
    case 'cancelBus':
      return busCall(c);
    case 'removeContact':
      return `public.remove_contact(${id('c', c.contact)})`;
    case 'saveBike':
      return `public.save_bike(${c.bike ? id('b', c.bike) : 'null'}, ${q(c.make)}, ${q(c.model)}, ${c.year ?? 'null'}, null, false, null, null)`;
    case 'saveContact':
      return `public.save_contact(${c.contact ? id('c', c.contact) : 'null'}, ${q(c.contactName)}, ${q(c.relationship)}, ${q(c.phone)})`;
    case 'apply':
      return (
        `public.apply_to_join(${chapter(c.chapter)}, ${q(c.fullName)}, null, null, null, null, 'introduced', ` +
        `${c.make ? q(c.make) : 'null'}, ${c.model ? q(c.model) : 'null'}, ${c.year ?? 'null'})`
      );
    // Stage 5: meetings and votes
    case 'saveMeeting':
      return `public.save_meeting(null, ${chapter(c.chapter)}, ${q(c.kind)}, ${q(c.title)}, ${q(c.startsAt)}::timestamptz, null, '[]')`;
    case 'approveMinutes':
      return `public.approve_minutes(${id('mt', c.meeting)})`;
    case 'shareMinutes':
      return `public.share_minutes(${id('mt', c.meeting)})`;
    case 'saveActionItem':
      return `public.save_action_item(null, ${chapter(c.chapter)}, ${c.meeting ? id('mt', c.meeting) : 'null'}, ${q(c.title)}, ${id('m', c.owner)}, null)`;
    case 'openVote':
      return (
        `public.open_vote(${chapter(c.chapter)}, null, ${c.subject ? id('m', c.subject) : 'null'}, 'Shall we?', null, ` +
        `${q(c.electorate)}, ${q(c.threshold)}, ${c.secret ? 'true' : 'false'}, ${c.quorum}, now() + interval '${Number(c.days) * 24} hours', ` +
        `${c.role ? q(c.role) : 'null'})`
      );
    case 'castBallot':
      return `public.cast_ballot(${id('v', c.vote)}, ${q(c.choice)})`;
    case 'closeVote':
      return `public.close_vote(${id('v', c.vote)}, ${c.casting ? q(c.casting) : 'null'})`;
    // Stage 5B: the treasurer's books. Dates come as …Days from today.
    case 'recordCredit':
    case 'recordDebit':
    case 'approveDebit':
    case 'payDebit':
    case 'voidEntry':
    case 'addFeePayment':
    case 'setOpening':
    case 'setCashFloat':
    case 'saveBudget':
    case 'approveBudget':
    case 'reopenBudget':
    case 'presentReport':
    case 'saveMeetingReport':
      return ledgerCall(resolveCase(c, today) as ParityCase & Record<string, any>);
    // Stage 5C: the document library. Dates come as …Days from today.
    case 'createDocument':
    case 'publishDocumentVersion':
    case 'recordDocumentApproval':
    case 'markDocumentReviewed':
    case 'signDocument':
      return documentCall(resolveCase(c, today) as ParityCase & Record<string, any>);
    case 'chatMute':
      return `public.set_chat_mute(${caseChat}, ${c.duration == null ? 'null' : q(c.duration)})`;
    case 'chatSend':
      return `public.send_message(${caseChat}, ${text(c.body, c.repeat)}, ${voiceNote(c.voice)} || ${gifs(c.gifs)}, ${c.replyTo ? id('msg', c.replyTo) : 'null'})`;
    case 'chatRemove':
      return `public.remove_message(${id('msg', c.message)})`;
    case 'chatEdit':
      return `public.edit_message(${id('msg', c.message)}, ${text(c.body, c.repeat)})`;
    case 'chatReact':
      return `public.toggle_reaction(${id('msg', c.message)}, ${q(c.emoji)})`;
    case 'chatDirect':
      return `public.open_direct_chat(${id('m', c.member)})`;
    case 'chatPin':
      return `public.pin_message(${caseChat}, ${c.message ? id('msg', c.message) : 'null'})`;
    case 'chatReport':
      return `public.report_message(${id('msg', c.message)}, ${text(c.reason, c.repeat)})`;
    case 'chatBlock':
      return `public.set_block(${id('m', c.member)}, ${c.blocked})`;
    case 'chatStartTopic':
      return `public.start_topic(${caseChat}, ${text(c.topic, c.repeat)})`;
    case 'chatStartPoll':
      return `public.start_poll(${caseChat}, ${text(c.question, c.repeat)}, array[${(c.answers as string[]).map(q).join(', ')}]::text[], ${c.multi ? 'true' : 'false'})`;
    case 'chatSeen':
      return `(select count(*) from public.chat_seen(${caseChat}))`;
    // Member content rules (App Store Guideline 1.2)
    case 'agreePostingRules':
      return 'public.accept_posting_rules()';
    case 'suspendAccess':
      return `public.suspend_member_access(${id('m', c.member)})`;
    case 'restoreAccess':
      return `public.restore_member_access(${id('m', c.member)})`;
    case 'setRoadName':
      return `public.set_member_road_name(${id('m', c.member)}, ${q(c.roadName)})`;
    case 'socialReportContent': {
      const kind = String(c.kind);
      const prefix = kind === 'listing' ? 'listing' : kind === 'build_update' ? 'build' : kind === 'nomination' ? 'nom' : kind === 'mechanic' ? 'mech' : 'm';
      const target = c.target === null ? 'gen_random_uuid()' : (REPORT_KINDS as readonly string[]).includes(kind) ? id(prefix, String(c.target)) : id('m', String(c.target));
      return `public.report_content(${q(kind)}, ${target}, ${text(c.reason, c.repeat)})`;
    }
    case 'socialResolveReport':
      return `public.resolve_content_report(${id('cr', c.report)}, ${c.remove})`;
    // Stage 7: social extras
    case 'socialSetBirthday':
      return `public.set_birthday(${c.month ?? 'null'}, ${c.day ?? 'null'})`;
    case 'socialSetSkills':
      return `public.set_skills(array[${(c.skills as string[]).map(q).join(', ')}]::text[])`;
    case 'socialSaveMechanic':
      return (
        `public.save_mechanic(${c.mechanic ? id('mech', c.mechanic) : 'null'}, ${text(c.workshop, c.repeat)}, ${q(c.suburb)}, ` +
        `${q(c.phone)}, ${q(c.website)}, ${q(c.speciality)}, ${q(c.notes)})`
      );
    case 'socialArchiveMechanic':
      return `public.archive_mechanic(${id('mech', c.mechanic)})`;
    case 'socialVouchMechanic':
      return `public.vouch_mechanic(${id('mech', c.mechanic)}, ${c.on})`;
    case 'socialSaveListing':
      return (
        `public.save_listing(${c.listing ? id('listing', c.listing) : 'null'}, ${q(c.kind)}, ${q(c.title)}, ` +
        `${c.price ?? 'null'}, ${q(c.details)}, ${json((c.photos as string[]).map((n) => ({ path: listingPhotoPath(c.as, n), width: 800, height: 600 })))})`
      );
    case 'socialMarkListingSold':
      return `public.mark_listing_sold(${id('listing', c.listing)}, ${c.sold})`;
    case 'socialTakeDownListing':
      return `public.take_down_listing(${id('listing', c.listing)})`;
    case 'socialPostBuildUpdate':
      return (
        `public.post_build_update(${id('b', c.bike)}, ${q(c.body)}, ` +
        `${json((c.photos as string[]).map((n) => ({ path: listingPhotoPath(c.as, n), width: 800, height: 600 })))})`
      );
    case 'socialTakeDownBuildUpdate':
      return `public.take_down_build_update(${id('build', c.update)})`;
    case 'socialSaveHistoryEntry':
      return (
        `public.save_history_entry(${c.entry ? id('history', c.entry) : 'null'}, ${q(c.happenedOn)}, ${q(c.precision)}, ` +
        `${q(c.title)}, ${q(c.story)})`
      );
    case 'socialArchiveHistoryEntry':
      return `public.archive_history_entry(${id('history', c.entry)})`;
    case 'socialSaveHonour':
      return (
        `public.save_honour(${c.honour ? id('honour', c.honour) : 'null'}, ${c.member ? id('m', c.member) : 'null'}, ` +
        `${q(c.who)}, ${q(c.title)}, ${c.year ?? 'null'}, ${q(c.note)})`
      );
    case 'socialArchiveHonour':
      return `public.archive_honour(${id('honour', c.honour)})`;
    case 'socialOpenAward':
      return (
        `public.open_award(${q(c.kind)}, ${q(c.title)}, ${c.year ?? 'null'}, ${q(addDays(today, c.nominationsCloseDays))}, ` +
        `${q(addDays(today, c.votingCloseDays))})`
      );
    case 'socialArchiveAward':
      return `public.archive_award(${id('award', c.award)})`;
    case 'socialNominate':
      return (
        `public.nominate(${id('award', c.award)}, ${c.ride ? id('r', c.ride) : 'null'}, ${q(c.title)}, ` +
        `${c.photo ? `${json({ path: listingPhotoPath(c.as, c.photo), width: 800, height: 600 })}` : 'null'}, ${q(c.story)}, ${q(c.reason)})`
      );
    case 'socialWithdrawNomination':
      return `public.withdraw_nomination(${id('nom', c.nomination)})`;
    case 'socialCastBragVote':
      return `public.cast_brag_vote(${id('nom', c.nomination)})`;
    // Invites to and from other clubs
    case 'socialSaveOtherClub':
      return (
        `public.save_other_club(${c.otherClub ? id('oc', c.otherClub) : 'null'}, ${q(c.club)}, ${q(c.town)}, ${q(c.contact)}, ` +
        `${q(c.note)})`
      );
    case 'socialArchiveOtherClub':
      return `public.archive_other_club(${id('oc', c.otherClub)})`;
    case 'socialSaveInviteIn': {
      const r = resolveCase(c, today) as ParityCase & Record<string, any>; // eventOnDays: days from today
      return (
        `public.save_invite_in(${r.invite ? id('inv', r.invite) : 'null'}, ${id('oc', r.otherClub)}, ${chapter(r.chapter)}, ` +
        `${q(r.title)}, ${q(r.eventOn)}, ${q(r.place)}, ${q(r.details)}, ${r.ride ? id('r', r.ride) : 'null'})`
      );
    }
    case 'socialInviteClub':
      return `public.invite_club(${id('r', c.ride)}, ${id('oc', c.otherClub)}, ${q(c.note)})`;
    case 'socialAnswerInvite':
      return (
        `public.answer_invite(${id('inv', c.invite)}, ${q(c.answer)}, ${c.label === null ? 'null' : q(c.label)}, ` +
        `${c.bikes ?? 'null'}, ${q(c.note)})`
      );
    case 'socialArchiveInvite':
      return `public.archive_invite(${id('inv', c.invite)})`;
    default:
      throw new Error(`Unknown action ${c.action} in "${c.name}"`);
  }
};

// Ride planning extras, inserted as the owner.
const planned = `${q(PLANNED_AT)}::timestamptz`;
for (const r of fx.bikeRanges ?? []) sql(`update public.bikes set range_km = ${r.rangeKm} where id = ${id('b', r.bike)};`);
for (const p of fx.ridePlans ?? []) {
  sql(`insert into public.ride_plans (ride_id, stops, updated_at) values (${id('r', p.ride)}, ${json(p.stops)}, ${planned});`);
}
for (const r of fx.routeRatings ?? []) {
  sql(`insert into public.route_ratings (route_id, member_id, stars, rated_at) values (${id('rt', r.route)}, ${id('m', r.member)}, ${r.stars}, ${planned});`);
}
for (const c of fx.rideCalls ?? []) {
  sql(`insert into public.ride_calls (ride_id, state, reason, called_at) values (${id('r', c.ride)}, ${q(c.state)}, ${c.reason ? q(c.reason) : 'null'}, ${planned});`);
}
for (const h of fx.rideHubs ?? []) {
  sql(`insert into public.ride_hubs (ride_id, members_only, beds, updated_at) values (${id('r', h.ride)}, ${h.membersOnly}, ${h.beds ?? 'null'}, ${planned});`);
}
for (const r of fx.hubRegistrations ?? []) {
  sql(
    `insert into public.hub_registrations (ride_id, member_id, staying, pillion, registered_at) values (` +
      `${id('r', r.ride)}, ${id('m', r.member)}, ${q(r.staying)}, ${r.pillion}, ${planned});`,
  );
}
for (const w of fx.crewSwaps ?? []) {
  sql(
    `insert into public.crew_swaps (id, ride_id, asked_by, role, asked_to, their_role, state, asked_at, answered_at) values (` +
      `${id('sw', w.key)}, ${id('r', w.ride)}, ${id('m', w.askedBy)}, ${q(w.role)}, ${id('m', w.askedTo)}, ` +
      `${w.theirRole ? q(w.theirRole) : 'null'}, ${q(w.state)}, ${planned}, ${w.state === 'asked' ? 'null' : planned});`,
  );
}

// Charity ride sign-ups, inserted as the owner.
for (const c of fx.charityRides ?? []) {
  sql(
    `insert into public.charity_rides (ride_id, cause, places, jobs, updated_at) values (` +
      `${id('r', c.ride)}, ${q(c.cause)}, ${c.places ?? 'null'}, ${textArray(c.jobs)}, ${planned});`,
  );
}
for (const s of fx.charitySignups ?? []) {
  sql(
    `insert into public.charity_signups (ride_id, member_id, riding, pillion, guests, job, signed_at) values (` +
      `${id('r', s.ride)}, ${id('m', s.member)}, ${s.riding}, ${s.pillion}, ${s.guests}, ${s.job === null ? 'null' : q(s.job)}, ${planned});`,
  );
}

/** A ride planning extras call, its texts as typed (the database trims them). */
const planningCall = (c: ParityCase & Record<string, any>): string | null => {
  switch (c.action) {
    case 'setBikeRange':
      return `public.set_bike_range(${id('b', c.bike)}, ${c.rangeKm ?? 'null'})`;
    case 'saveRidePlan': {
      const stops = c.repeatStops ? Array.from({ length: c.repeatStops }, () => c.stops[0]) : c.stops;
      return `public.save_ride_plan(${id('r', c.ride)}, ${json(stops)}, ${seen(c.seen)})`;
    }
    case 'rateRoute':
      return `public.rate_route(${id('rt', c.route)}, ${c.stars}, ${text(c.comment, c.repeat)})`;
    case 'callRide':
      return `public.call_ride(${id('r', c.ride)}, ${q(c.state)}, ${text(c.reason, c.repeat)}, ${date(c.newDay ?? null)})`;
    case 'saveHub':
      return (
        `public.save_hub(${id('r', c.ride)}, ${c.membersOnly}, ${date(c.closesOn ?? null)}, ${c.beds ?? 'null'}, ` +
        `${q(c.accommodation)}, ${q(c.notes)})`
      );
    case 'registerHub':
      return `public.register_hub(${id('r', c.ride)}, ${q(c.staying)}, ${c.pillion}, ${q(c.shareWith)}, ${q(c.notes)})`;
    case 'withdrawHub':
      return `public.withdraw_hub(${id('r', c.ride)})`;
    case 'askSwap':
      return `public.ask_swap(${id('r', c.ride)}, ${id('m', c.to)}, ${text(c.note, c.repeat)})`;
    case 'answerSwap':
      return `public.answer_swap(${id('sw', c.swap)}, ${c.yes})`;
    case 'withdrawSwap':
      return `public.withdraw_swap(${id('sw', c.swap)})`;
    // Charity ride sign-ups
    case 'saveCharity':
      return (
        `public.save_charity(${id('r', c.ride)}, ${q(c.cause)}, ${text(c.about, c.repeat)}, ${date(c.closesOn ?? null)}, ` +
        `${c.places ?? 'null'}, ${textArray(c.jobs)}, ${c.website ?? false})`
      );
    case 'signUpCharity':
      return (
        `public.sign_up_charity(${id('r', c.ride)}, ${c.riding}, ${c.pillion}, ${c.guests}, ${q(c.guestNames)}, ` +
        `${c.job === null ? 'null' : q(c.job)}, ${text(c.notes, c.repeat)})`
      );
    case 'withdrawCharity':
      return `public.withdraw_charity(${id('r', c.ride)})`;
    // Rides made in the app
    case 'saveRide': {
      const n = c.repeat ?? 1;
      const field = c.repeatField ?? 'title';
      const rep = (f: string, v: string | null) => (v === null ? 'null' : q(field === f ? v.repeat(n) : v));
      const ts = (v: string | null) => (v === null ? 'null::timestamptz' : `${q(v)}::timestamptz`);
      const withLabels = c.labels !== undefined || c.guestsWelcome !== undefined;
      const extra = withLabels ? `, ${c.labels == null ? 'null' : `array[${c.labels.map(q).join(',')}]::public.ride_category[]`}, ${c.guestsWelcome ?? 'null'}` : '';
      return (
        `public.${withLabels ? 'save_ride_with_labels' : 'save_ride'}(${c.ride === null ? 'null::uuid' : id('r', c.ride)}, ${rep('title', c.title)}, ${ts(c.startsAt)}, ${ts(c.endsAt)}, ` +
        `${c.allDay}, ${q(c.category)}, ${rep('location', c.location)}, ${rep('notes', c.notes)}, ${c.website}${extra})`
      );
    }
    case 'setRideCalledOff':
      return `public.set_ride_called_off(${id('r', c.ride)}, ${c.off})`;
    case 'takeOverRide':
      return `public.take_over_ride(${id('r', c.ride)})`;
    case 'setRideLegs':
      return `public.set_ride_legs(array[${c.rides.map((k: string) => id('r', k)).join(', ')}]::uuid[])`;
    default:
      return null;
  }
};

// Stage 5C: the document library, inserted as the owner.
for (const d of fx.documents ?? []) {
  sql(
    `insert into public.documents (id, chapter_id, kind, title, asks_sign_off, review_months, created_at) values (` +
      `${id('doc', d.key)}, ${chapter(d.chapter)}, ${q(d.kind)}, ${q(d.title)}, ${d.asksSignOff}, ${d.reviewMonths ?? 'null'}, ${q(DOCS_AT)}::timestamptz);`,
  );
}
const dayOrNull = (n: number | undefined) => (n === undefined ? 'null' : date(addDays(today, n)));
for (const v of fx.documentVersions ?? []) {
  sql(
    `insert into public.document_versions (id, document_id, number, label, body, fresh_sign_off, approving_body, approved_on, ` +
      `commences_on, published_at) values (${id('dv', v.key)}, ${id('doc', v.document)}, ${v.number}, ${q(v.label)}, ${q(v.body)}, ` +
      `${v.fresh}, ${textOrNull(v.approvingBody)}, ${dayOrNull(v.approvedDays)}, ${dayOrNull(v.commencesDays)}, ${q(DOCS_AT)}::timestamptz);`,
  );
}
for (const s of fx.documentSignoffs ?? []) {
  sql(`insert into public.document_signoffs (version_id, member_id, signed_at) values (${id('dv', s.version)}, ${id('m', s.member)}, ${q(DOCS_AT)}::timestamptz);`);
}

// Stage 5B: the treasurer's books, inserted as the owner.
for (const e of fx.ledger ?? []) {
  const credit = e.code.startsWith('CR');
  sql(
    `insert into public.ledger_entries (id, chapter_id, code, description, amount_cents, received_on, entry_on, payee_member_id, ` +
      `payee_name, payment_id, state, recorded_at, updated_at, void_reason) values (` +
      `${id('le', e.key)}, ${chapter(e.chapter)}, ${q(e.code)}, ${q(e.key)}, ${e.amountCents}, ${credit ? date(e.entryOn) : 'null'}, ` +
      `${date(e.entryOn)}, ${e.payee ? id('m', e.payee) : 'null'}, ${e.payee || credit ? 'null' : "'Payee'"}, ` +
      `${e.payment ? id('pay', e.payment) : 'null'}, ${q(e.state)}, ${q(LEDGER_AT)}::timestamptz, ${q(LEDGER_AT)}::timestamptz, ` +
      `${e.state === 'void' ? "'Fixture'" : 'null'});`,
  );
  for (const m of e.approvals ?? []) {
    sql(`insert into public.ledger_approvals (entry_id, member_id, approved_at) values (${id('le', e.key)}, ${id('m', m)}, ${q(LEDGER_AT)}::timestamptz);`);
  }
}
for (const o of fx.fundOpenings ?? []) {
  sql(`insert into public.fund_openings (chapter_id, fy, amount_cents) values (${chapter(o.chapter)}, ${o.fy}, ${o.amountCents});`);
}
for (const f of fx.cashFloats ?? []) {
  sql(`insert into public.cash_floats (fy, amount_cents) values (${f.fy}, ${f.amountCents});`);
}
for (const b of fx.budgets ?? []) {
  sql(
    `insert into public.budgets (chapter_id, fy, lines, approved_at, updated_at) values (${chapter(b.chapter)}, ${fyOf(today) + b.fyOffset}, ` +
      `${json(b.lines)}, ${b.approved ? `${q(LEDGER_AT)}::timestamptz` : 'null'}, ${q(b.changedAt ?? BUDGET_AT)}::timestamptz);`,
  );
}
for (const r of fx.treasurerReports ?? []) {
  sql(`insert into public.treasurer_reports (month, presented_at) values (${date(monthFrom(today, r.monthOffset))}, ${q(LEDGER_AT)}::timestamptz);`);
}
// The monthly report: the database works out the same numbers as the demo.
if (fx.reportMonth) {
  const r = monthReport(fx.reportMonth, fixtureData([], today));
  const funds = Object.entries(r.funds).map(([k, v]) => [k === 'club' ? null : k, v] as const);
  sql('do $report$ declare r jsonb := private.month_report(' + date(fx.reportMonth) + '); begin');
  const check = (expr: string, want: string, what: string) =>
    sql(`  if (${expr}) is distinct from ${want} then raise exception 'PARITY: the report''s ${what} differs: %', ${expr}; end if;`);
  check(`(r->>'opening_cents')::bigint`, String(r.openingCents), 'opening');
  check(`(r->>'credit_total')::bigint`, String(r.creditTotal), 'credit total');
  check(`(r->>'debit_total')::bigint`, String(r.debitTotal), 'debit total');
  check(`(r->>'total_cents')::bigint`, String(r.totalCents), 'total');
  check(`(r->>'float_cents')::bigint`, String(r.floatCents), 'float');
  check(`(r->>'bank_cents')::bigint`, String(r.bankCents), 'bank balance');
  check(`r->'credits'`, json(r.credits), 'credits by code');
  check(`r->'debits'`, json(r.debits), 'debits by code');
  for (const [slug, cents] of funds) {
    const key = slug === null ? q('club') : `(select id::text from public.chapters where slug = ${q(slug)})`;
    check(`(r->'funds'->>${key})::bigint`, String(cents), `${slug ?? 'Club'} fund`);
  }
  sql('end $report$;');
  sql(`\\echo '  The ${fx.reportMonth.slice(0, 7)} Treasurer''s Report adds up the same in the demo and the database'`);
}
// The Treasurer's Report for a meeting: the same figures for a period that cuts months short.
if (fx.reportPeriod) {
  const { from, to } = fx.reportPeriod;
  const f = meetingFigures(from, to, fixtureData([], today));
  sql('do $period$ declare r jsonb := private.meeting_report(' + date(from) + ', ' + date(to) + '); begin');
  const check = (expr: string, want: string, what: string) =>
    sql(`  if (${expr}) is distinct from ${want} then raise exception 'PARITY: the meeting report''s ${what} differs: %', ${expr}; end if;`);
  check(`(r->>'opening_cents')::bigint`, String(f.openingCents), 'opening');
  check(`(r->>'closing_cents')::bigint`, String(f.closingCents), 'closing');
  check(`(r->>'receipts_cents')::bigint`, String(f.receiptsCents), 'receipts');
  check(`(r->>'payments_cents')::bigint`, String(f.paymentsCents), 'payments');
  check(`(r->>'float_cents')::bigint`, String(f.floatCents), 'float');
  check(`(r->>'line_count')::bigint`, String(f.lineCount), 'line count');
  check(`r->'credits'`, json(f.credits), 'credits by code');
  check(`r->'debits'`, json(f.debits), 'debits by code');
  const months = f.months.map((m) => ({ month: m.month, from: m.from, to: m.to, receipts_cents: m.receiptsCents, payments_cents: m.paymentsCents }));
  check(`r->'months'`, json(months), 'months');
  for (const [k, m] of Object.entries(f.funds)) {
    const key = k === 'club' ? q('club') : `(select id::text from public.chapters where slug = ${q(k)})`;
    const want = { opening_cents: m.openingCents, receipts_cents: m.receiptsCents, payments_cents: m.paymentsCents, closing_cents: m.closingCents };
    check(`r->'funds'->${key}`, json(want), `${k} fund`);
  }
  sql('end $period$;');
  sql(`\\echo '  The Treasurer''s Report for ${from} to ${to} adds up the same in the demo and the database'`);
}

// Stage 7: social extras. The fixture's workshops, inserted as the owner.
for (const m of (fx as typeof fx & { mechanics?: { key: string; name: string; addedBy: string | null; archived: boolean }[] }).mechanics ?? []) {
  sql(
    `insert into public.mechanics (id, name, added_by, archived_at) values (${id('mech', m.key)}, ${q(m.name)}, ` +
      `${m.addedBy ? id('m', m.addedBy) : 'null'}, ${m.archived ? 'now()' : 'null'});`,
  );
}

// The fixture's build updates, with their photos uploaded by their posters.
type FixtureBuildUpdate = { key: string; bike: string; author: string; photos: string[]; takenDown: boolean };
for (const u of (fx as typeof fx & { buildUpdates?: FixtureBuildUpdate[] }).buildUpdates ?? []) {
  const photos = u.photos.map((n) => ({ path: listingPhotoPath(u.author, n), width: 800, height: 600 }));
  for (const p of photos) upload('build-media', u.author, p.path);
  sql(
    `insert into public.build_updates (id, bike_id, author_id, body, photos, taken_down_at) values (${id('build', u.key)}, ` +
      `${id('b', u.bike)}, ${id('m', u.author)}, 'Fixture update', ${json(photos)}, ${u.takenDown ? 'now()' : 'null'});`,
  );
}

// Invites to and from other clubs: every incoming invite is for 01/01/2030.
type FixtureOtherClub = { key: string; name: string; addedBy: string | null; archived: boolean };
for (const c of (fx as typeof fx & { otherClubs?: FixtureOtherClub[] }).otherClubs ?? []) {
  sql(
    `insert into public.other_clubs (id, name, added_by, archived_at) values (${id('oc', c.key)}, ${q(c.name)}, ` +
      `${c.addedBy ? id('m', c.addedBy) : 'null'}, ${c.archived ? 'now()' : 'null'});`,
  );
}
type FixtureInvite = {
  key: string; direction: string; club: string; chapter: string | null; ride: string | null; answer: string; label: string | null;
  addedBy: string | null; archived: boolean;
};
for (const i of (fx as typeof fx & { invites?: FixtureInvite[] }).invites ?? []) {
  const incoming = i.direction === 'in';
  sql(
    `insert into public.club_invites (id, direction, club_id, chapter_id, ride_id, title, event_on, answer, calendar_label, ` +
      `added_by, answered_by, answered_at, archived_at) values (${id('inv', i.key)}, ${q(i.direction)}, ${id('oc', i.club)}, ` +
      `${chapter(i.chapter)}, ${i.ride ? id('r', i.ride) : 'null'}, ${incoming ? "'Fixture event'" : 'null'}, ` +
      `${incoming ? "date '2030-01-01'" : 'null'}, ${q(i.answer)}, ${i.label ? q(i.label) : 'null'}, ${i.addedBy ? id('m', i.addedBy) : 'null'}, ` +
      `${i.answer === 'waiting' ? 'null, null' : `${id('m', 'rusty')}, now()`}, ${i.archived ? 'now()' : 'null'});`,
  );
}

// The fixture's timeline entries and honours, kept by Rusty.
type FixtureHistory = { key: string; title: string; archived: boolean };
for (const e of (fx as typeof fx & { history?: FixtureHistory[] }).history ?? []) {
  sql(
    `insert into public.club_history (id, happened_on, precision, title, added_by, archived_at) values (${id('history', e.key)}, ` +
      `'2019-05-11', 'day', ${q(e.title)}, ${id('m', 'rusty')}, ${e.archived ? 'now()' : 'null'});`,
  );
}
type FixtureHonour = { key: string; member: string | null; who: string | null; archived: boolean };
for (const h of (fx as typeof fx & { honours?: FixtureHonour[] }).honours ?? []) {
  sql(
    `insert into public.club_honours (id, member_id, name, honour, year, added_by, archived_at) values (${id('honour', h.key)}, ` +
      `${h.member ? id('m', h.member) : 'null'}, ${h.who === null ? 'null' : q(h.who)}, 'Life member', 2024, ${id('m', 'rusty')}, ` +
      `${h.archived ? 'now()' : 'null'});`,
  );
}

// The fixture's awards, their dates counted from today, and their nominations.
type FixtureAward = { key: string; kind: string; title: string; year: number; nominationsDays: number; votingDays: number; archived: boolean };
for (const a of (fx as typeof fx & { awards?: FixtureAward[] }).awards ?? []) {
  sql(
    `insert into public.brag_awards (id, kind, title, year, nominations_close, voting_close, opened_by, archived_at) values (` +
      `${id('award', a.key)}, ${q(a.kind)}, ${q(a.title)}, ${a.year}, ${date(addDays(today, a.nominationsDays))}, ` +
      `${date(addDays(today, a.votingDays))}, ${id('m', 'rusty')}, ${a.archived ? 'now()' : 'null'});`,
  );
}
type FixtureNomination = { key: string; award: string; by: string; ride: string | null; withdrawn: boolean };
for (const n of (fx as typeof fx & { nominations?: FixtureNomination[] }).nominations ?? []) {
  sql(
    `insert into public.brag_nominations (id, award_id, nominated_by, ride_id, title, story, withdrawn_at) values (${id('nom', n.key)}, ` +
      `${id('award', n.award)}, ${id('m', n.by)}, ${n.ride ? id('r', n.ride) : 'null'}, ${n.ride ? 'null' : "'Fixture'"}, ` +
      `${n.ride ? 'null' : "'Fixture'"}, ${n.withdrawn ? 'now()' : 'null'});`,
  );
}

for (const v of (fx as typeof fx & { bragVotes?: { award: string; member: string; nomination: string }[] }).bragVotes ?? []) {
  sql(
    `insert into public.brag_votes (award_id, member_id, nomination_id) values (${id('award', v.award)}, ${id('m', v.member)}, ` +
      `${id('nom', v.nomination)});`,
  );
}

// The fixture's listings, with their photos uploaded by their sellers.
type FixtureListing = { key: string; seller: string; kind: string; title: string; price: number | null; photos: string[]; takenDown: boolean };
for (const l of (fx as typeof fx & { listings?: FixtureListing[] }).listings ?? []) {
  const photos = l.photos.map((n) => ({ path: listingPhotoPath(l.seller, n), width: 800, height: 600 }));
  for (const p of photos) uploadSwap(l.seller, p.path);
  sql(
    `insert into public.listings (id, seller_id, kind, title, price_dollars, photos, taken_down_at) values (${id('listing', l.key)}, ` +
      `${id('m', l.seller)}, ${q(l.kind)}, ${q(l.title)}, ${l.price ?? 'null'}, ${json(photos)}, ${l.takenDown ? 'now()' : 'null'});`,
  );
}

// Stage 5D: conduct records, merch, contributions and chapter proposals, inserted as the owner.
const ad = fx.admin;
if (ad) {
  for (const r of ad.conduct) {
    sql(
      `insert into public.conduct_records (id, member_id, chapter_id, kind, summary, decided_on, notice_on, recorded_by, recorded_at) ` +
        `select ${id('cr', r.key)}, id, chapter_id, ${q(r.kind)}, ${q(r.key)}, ${date(addDays(today, r.decidedDays))}, ` +
        `${date(addDays(today, r.noticeDays))}, ${id('m', r.recordedBy)}, ${q(ADMIN_AT)}::timestamptz from public.members where id = ${id('m', r.member)};`,
    );
    if (r.appeal) {
      sql(
        `insert into public.conduct_appeals (record_id, lodged_on, lodged_by, grounds, panel, hearing_on) values (${id('cr', r.key)}, ` +
          `${date(addDays(today, r.appeal.lodgedDays))}, ${id('m', r.appeal.lodgedBy)}, 'Fixture', ${uuids(r.appeal.panel)}, ` +
          `${r.appeal.hearingDays === null ? 'null' : date(addDays(today, r.appeal.hearingDays))});`,
      );
    }
  }
  for (const i of ad.merchItems) {
    sql(
      `insert into public.merch_items (id, chapter_id, name, sizes, price_cents, patched_only, status, proposed_by, proposed_at, decided_at) values (` +
        `${id('mi', i.key)}, ${chapter(i.chapter)}, ${q(i.name)}, ${texts(i.sizes)}, ${i.priceCents}, ${i.patchedOnly}, ${q(i.status)}, ` +
        `${id('m', i.proposedBy)}, ${q(ADMIN_AT)}::timestamptz, ${i.status === 'proposed' ? 'null' : `${q(ADMIN_AT)}::timestamptz`});`,
    );
  }
  for (const o of ad.merchOrders) {
    sql(
      `insert into public.merch_orders (id, item_id, member_id, size, qty, unit_cents, status, ordered_at, decided_at, paid_on) values (` +
        `${id('mo', o.key)}, ${id('mi', o.item)}, ${id('m', o.member)}, ${o.size === null ? 'null' : q(o.size)}, ${o.qty}, ` +
        `${ad.merchItems.find((i) => i.key === o.item)!.priceCents}, ${q(o.status)}, ${q(ADMIN_AT)}::timestamptz, ` +
        `${o.status === 'waiting' ? 'null' : `${q(ADMIN_AT)}::timestamptz`}, ${o.status === 'paid' ? `private.club_date(${q(ADMIN_AT)}::timestamptz)` : 'null'});`,
    );
  }
  const demo = fixtureData([], today);
  for (const k of ad.contributions) {
    sql(
      `insert into public.national_contributions (id, title, purpose, total_cents, proposed_at, shares) values (` +
        `${id('nc', k.key)}, ${q(k.key)}, 'Fixture', ${k.totalCents}, ${q(ADMIN_AT)}::timestamptz, private.contribution_shares(${k.totalCents}));`,
    );
    for (const x of k.decided) {
      sql(
        `insert into public.contribution_decisions (contribution_id, chapter_id, yes, vote_id, recorded_at) values (` +
          `${id('nc', k.key)}, ${chapter(x.chapter)}, ${x.yes}, ${id('v', x.vote)}, ${q(ADMIN_AT)}::timestamptz);`,
      );
    }
    // The database shares it out the same as the demo, to the cent.
    const want = demo.contributions!.find((c) => c.id === k.key)!.shares;
    for (const s of want) {
      sql(
        `do $shares$ begin if (select (e->>'cents')::int from public.national_contributions k, jsonb_array_elements(k.shares) e ` +
          `where k.id = ${id('nc', k.key)} and e->>'chapter_id' = ${chapter(s.chapterId)}::text) is distinct from ${s.cents} then ` +
          `raise exception 'PARITY: ${k.key}''s ${s.chapterId} share differs from the demo''s ${s.cents} cents'; end if; end $shares$;`,
      );
    }
  }
  for (const p of ad.chapterProposals) {
    sql(
      `insert into public.chapter_proposals (id, name, area, state, plan, founder_ids, president_id, saa_id, proposed_by, proposed_at) values (` +
        `${id('cp', p.key)}, ${q(p.name)}, 'Fixture', 'VIC', ${json(ADMIN_PLAN)}, ${uuids(p.founders)}, ${id('m', p.president)}, ` +
        `${id('m', p.saa)}, ${id('m', p.proposedBy)}, ${q(ADMIN_AT)}::timestamptz);`,
    );
  }
}

// The club shop: catalogue, runners and orders, inserted as the owner. Every fixture order is one
// Member Tee (M, Black), as in the demo (withShop).
const sh = fx.shop;
if (sh) {
  sh.designs.forEach((d, i) => {
    sql(
      `insert into public.shop_designs (id, name, eligibility, blurb, sort, on_sale, updated_at) values (` +
        `${id('sd', d.key)}, ${q(d.name)}, ${q(d.eligibility)}, '', ${i}, ${d.onSale ?? true}, ${q(SHOP_AT)}::timestamptz);`,
    );
  });
  sh.garments.forEach((g, i) => {
    sql(
      `insert into public.shop_garments (id, design_id, name, price_cents, sizes, colours, sort, on_sale) values (` +
        `${id('sg', g.key)}, ${id('sd', g.design)}, ${q(g.name)}, ${g.priceCents}, ${texts(g.sizes)}, ${texts(g.colours)}, ${i}, ${g.onSale ?? true});`,
    );
  });
  for (const r of sh.shipping) {
    sql(`insert into public.shop_shipping (state, method, cents) values (${q(r.state)}, ${q(r.method)}, ${r.cents});`);
  }
  for (const m of sh.runners) {
    sql(`insert into public.shop_runners (member_id, named_on) values (${id('m', m)}, date '2026-10-01');`);
  }
  const tee = sh.garments.find((g) => g.key === 'member-tee')!;
  const teeDesign = sh.designs.find((d) => d.key === tee.design)!;
  const vic = sh.shipping.find((r) => r.state === 'VIC' && r.method === 'standard')?.cents ?? 0;
  for (const o of sh.orders) {
    const ship = o.delivery === 'ship';
    const at = `${q(o.today ? shopTodayAt(today) : SHOP_AT)}::timestamptz`;
    const paid = ['paid', 'posted', 'collected'].includes(o.status);
    const over = ['posted', 'collected'].includes(o.status);
    sql(
      `insert into public.shop_orders (id, member_id, client_ref, buyer_name, road_name, email, delivery, street, suburb, state, postcode, ` +
        `shipping_method, subtotal_cents, shipping_cents, status, make_sent_at, make_error, paid_on, paid_cents, handed_over_on, cancelled_at, ` +
        `cancelled_by, ordered_at) select ${id('so', o.key)}, id, ${id('cref', o.key)}, full_name, road_name, ${q(`${o.member}@example.com`)}, ` +
        `${q(o.delivery)}, ${ship ? "'1 Main St'" : 'null'}, ${ship ? "'Sunshine'" : 'null'}, ${ship ? "'VIC'" : 'null'}, ${ship ? "'3020'" : 'null'}, ` +
        `${ship ? "'standard'" : 'null'}, ${tee.priceCents}, ${ship ? vic : 0}, ${q(o.status)}, ${o.status === 'held' ? 'null' : at}, ` +
        `${o.status === 'held' ? "'HTTP 500'" : 'null'}, ${paid ? `private.club_date(${at})` : 'null'}, ${paid ? tee.priceCents : 'null'}, ` +
        `${over ? `private.club_date(${at})` : 'null'}, ${o.status === 'cancelled' ? at : 'null'}, ${o.status === 'cancelled' ? 'id' : 'null'}, ${at} ` +
        `from public.members where id = ${id('m', o.member)};`,
    );
    sql(
      `insert into public.shop_order_lines (order_id, garment_id, design_name, garment_name, size, colour, qty, unit_cents) values (` +
        `${id('so', o.key)}, ${id('sg', tee.key)}, ${q(teeDesign.name)}, ${q(tee.name)}, 'M', 'Black', 1, ${tee.priceCents});`,
    );
  }
}

// Acting roles: a case's extra rows, requests and votes, as the owner, in the order their keys need
// (rows, then requests that may cover them, then votes that may name a request, then each row's
// vote and request). Dates count from the database's own today, instants from now, as
// fixtureData does on the app side.
function actingExtras(c: ParityCase) {
  const day = (n: number) => `private.club_date() + ${n}`;
  const at = (n: number) => `now() + ${n} * interval '1 day'`;
  const orNull = <T,>(v: T | undefined | null, f: (x: T) => string) => (v === undefined || v === null ? 'null' : f(v));
  const rows = c.with ?? [];
  // An ended row that another extra row covers goes in open, so the cover can point at it (as
  // check_covers asks), and ends once every row is in, as a writer would end it.
  const endsAfter = rows.filter((r) => r.endedDays !== undefined && rows.some((x) => x.covers === r.key));
  for (const r of rows) {
    const open = endsAfter.includes(r);
    sql(
      `insert into public.positions (id, member_id, chapter_id, role, started_on, ended_on, acting_until, covers, acting_why, ` +
        `appointed_by, ended_reason) values (${id('p', r.key)}, ${id('m', r.member)}, ${chapter(r.chapter)}, ${q(r.role)}, ` +
        `${day(r.startedDays ?? 0)}, ${open ? 'null' : orNull(r.endedDays, day)}, ${orNull(r.actingUntilDays, day)}, ${orNull(r.covers, (k) => id('p', k))}, ` +
        `${orNull(r.why, q)}, ${orNull(r.appointedBy, (k) => id('m', k))}, ${open ? 'null' : orNull(rowEndedReason(r), q)});`,
    );
  }
  for (const r of endsAfter) {
    sql(`update public.positions set ended_on = ${day(r.endedDays!)}, ended_reason = ${q(rowEndedReason(r))} where id = ${id('p', r.key)};`);
  }
  for (const x of c.withRequests ?? []) {
    sql(
      `insert into public.acting_requests (id, chapter_id, role, member_id, covers, until, why, requested_by) values (` +
        `${id('ar', x.key)}, ${chapter(x.chapter)}, ${q(x.role)}, ${id('m', x.member)}, ${orNull(x.covers, (k) => id('p', k))}, ` +
        `${day(x.untilDays)}, ${q(x.why)}, ${id('m', x.requestedBy)});`,
    );
  }
  for (const r of rows.filter((x) => x.requestedBy)) {
    sql(
      `insert into public.acting_requests (id, chapter_id, role, member_id, covers, until, why, requested_by, closed_at, outcome) values (` +
        `${id('ar', r.key)}, ${chapter(r.chapter)}, ${q(r.role)}, ${id('m', r.member)}, ${orNull(r.covers, (k) => id('p', k))}, ` +
        `${day(r.actingUntilDays!)}, ${q(r.why)}, ${id('m', r.requestedBy!)}, now(), 'confirmed');`,
    );
  }
  for (const v of c.withVotes ?? []) {
    const d = voteDays(v);
    sql(
      `insert into public.votes (id, chapter_id, subject_member_id, subject_role, question, electorate, threshold, quorum, opened_at, ` +
        `closes_at, closed_at, result, acting_request) values (${id('v', v.key)}, ${chapter(v.chapter)}, ${orNull(v.subject, (k) => id('m', k))}, ` +
        `${orNull(v.role, q)}, ${q(v.key)}, ${q(v.electorate)}, ${q(v.threshold)}, ${v.quorum ?? v.electors.length}, ${at(d.opened)}, ` +
        `${at(d.closes)}, ${orNull(d.closed, at)}, ${orNull(v.result, q)}, ${orNull(v.actingRequest, (k) => id('ar', k))});`,
    );
    for (const e of v.electors) {
      const voted = (v.voted ?? []).includes(e);
      const forChapter = v.electorate === 'nec' ? `(select chapter_id from public.members where id = ${id('m', e)})` : 'null';
      sql(
        `insert into public.vote_electors (vote_id, member_id, voted_at, for_chapter) values (` +
          `${id('v', v.key)}, ${id('m', e)}, ${voted ? (d.closed === null ? 'now()' : at(d.closed)) : 'null'}, ${forChapter});`,
      );
    }
    for (const e of v.voted ?? []) {
      sql(`insert into public.vote_ballots (vote_id, member_id, choice) values (${id('v', v.key)}, ${id('m', e)}, 'yes');`);
    }
  }
  const linked = rows.filter((x) => x.actingVote || x.requestedBy);
  for (const r of linked) {
    sql(
      `update public.positions set acting_vote = ${orNull(r.actingVote, (k) => id('v', k))}, ` +
        `acting_request = ${r.requestedBy ? id('ar', r.key) : 'null'} where id = ${id('p', r.key)};`,
    );
  }
  // Every extra went in, so no case passes because one was dropped.
  const votes = c.withVotes ?? [];
  if (rows.length === 0 && (c.withRequests ?? []).length === 0 && votes.length === 0) return;
  const ids = (kind: string, keys: string[]) => (keys.length === 0 ? 'null' : keys.map((k) => id(kind, k)).join(', '));
  const voteIds = ids('v', votes.map((v) => v.key));
  const landed: [string, string, number][] = [
    ['row', `select count(*) from public.positions where id in (${ids('p', rows.map((r) => r.key))})`, rows.length],
    [
      'row link',
      `select count(*) from public.positions where false` +
        linked
          .map(
            (r) =>
              ` or (id = ${id('p', r.key)} and acting_vote is not distinct from ${orNull(r.actingVote, (k) => id('v', k))}` +
              ` and acting_request is not distinct from ${r.requestedBy ? id('ar', r.key) : 'null'})`,
          )
          .join(''),
      linked.length,
    ],
    [
      'open request',
      `select count(*) from public.acting_requests where closed_at is null and id in (${ids('ar', (c.withRequests ?? []).map((x) => x.key))})`,
      (c.withRequests ?? []).length,
    ],
    [
      'confirmed request',
      `select count(*) from public.acting_requests where outcome = 'confirmed' and id in (${ids('ar', rows.filter((r) => r.requestedBy).map((r) => r.key))})`,
      rows.filter((r) => r.requestedBy).length,
    ],
    ['vote', `select count(*) from public.votes where id in (${voteIds})`, votes.length],
    ['elector', `select count(*) from public.vote_electors where vote_id in (${voteIds})`, votes.reduce((n, v) => n + v.electors.length, 0)],
    [
      'NEC elector’s chapter',
      `select count(*) from public.vote_electors where for_chapter is not null and vote_id in (${voteIds})`,
      votes.reduce((n, v) => n + (v.electorate === 'nec' ? v.electors.length : 0), 0),
    ],
    ['ballot', `select count(*) from public.vote_ballots where vote_id in (${voteIds})`, votes.reduce((n, v) => n + (v.voted ?? []).length, 0)],
  ];
  sql('do $extras$ begin');
  for (const [what, query, n] of landed) {
    sql(`  if (${query}) <> ${n} then raise exception 'PARITY: "%": not every % went in', ${q(c.name)}, ${q(what)}; end if;`);
  }
  sql('end $extras$;');
}

sql('\\echo Parity: the demo and the database agree on who can do what');
// Read APIs hide unavailable content rather than throwing. This test-only adapter turns that
// absence into the same refusal used by the demo visibility cases, without widening authority.
sql(`create function pg_temp.help_read(p_id uuid,p_open boolean) returns void language plpgsql as $$
begin
  if (case when p_open then not exists(select 1 from jsonb_array_elements(public.help_posts_page()->'items') x where x->>'id'=p_id::text)
    else public.help_post(p_id) is null end) then raise exception 'That post is no longer available.'; end if;
end $$;`);
sql('grant execute on function pg_temp.help_read(uuid,boolean) to authenticated;');
sql(`create function pg_temp.informal_plan_read(p_id uuid) returns void language plpgsql as $$
begin
  if public.informal_plan(p_id) is null then raise exception 'That catch-up is unavailable.'; end if;
end $$;`);
sql('grant execute on function pg_temp.informal_plan_read(uuid) to authenticated;');
sql(clubAssetParityFunction);
sql(maintenanceParityFunctions);
sql(maintenanceCostsParityFunctions);
sql(maintenanceAttachmentsParityFunctions);
sql(myRideJobsParityFunctions);
sql(lostPropertyParityFunctions);
sql(galleryRemovalParityFunctions);
sql(guestRideBuddyParityFunctions);
sql(lendingParityFunctions);
sql(homeSafeParityFunctions);
sql(availabilityParityFunctions);
sql(hubBedWaitlistParityFunctions);
sql(charityParityFunctions);
for (const c of fx.cases) {
  const name = q(c.name);
  const expected = await demoAnswerAsync(c);
  if ((expected === null) !== c.allowed) {
    throw new Error(`The demo doesn't give the listed answer for "${c.name}" (npm test shows which).`);
  }
  sql('begin;');
  if (String(c.action).startsWith('charityPlaceWait')) charityPlaceWaitCaseSetup(c).forEach(sql);
  if (String(c.action).startsWith('hubBedWaitlist')) hubBedWaitlistCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('availability')) availabilityCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('rideJobs')) rideJobsCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('quietHours')) quietChatHoursCaseSetup(c, { id, q }).forEach(sql);
  if ((c.action === 'clubAssetCustody' || c.action === 'clubAssetService')) clubAssetCaseSetup(c).forEach(sql);
  if (String(c.action).startsWith('chosenReminder')) chosenSetup(c);
  if (String(c.action).startsWith('savedCollection')) savedCollectionCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('myRideJobs')) myRideJobsCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('lostProperty')) lostPropertyCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('galleryRemoval')) galleryRemovalCaseSetup(c, { id, q }).forEach(sql);
  if (String(c.action).startsWith('guestRideBuddy')) guestRideBuddyCaseSetup(c, { id, q }).forEach(sql);
  const homeSafe = String(c.action).startsWith('homeSafe');
  if (homeSafe) {
    sql('set local plpgsql.check_asserts = on;');
    // The erasure scenario needs a recipient who can delete their account. Keep Torque's past seat.
    if (c.eraseRecipient) sql(`delete from public.positions where id = ${id('p', 'torque-secretary')};`);
    homeSafeCaseSetup(c, { id, q }).forEach(sql);
  }
  if (String(c.action).startsWith('lending')) lendingCaseSetup(c,{id,q,today}).forEach(sql);
  if (String(c.action).startsWith('maintenance')) {
    const ownerApproval=fx.members.find(m=>m.key===String(c.owner??'spanner'))!.approval;
    (String(c.action).startsWith('maintenanceAttachment') ? maintenanceAttachmentsCaseSetup
      : String(c.action).startsWith('maintenanceCost') ? maintenanceCostsCaseSetup : maintenanceCaseSetup)(c,{id,q,today,ownerApproval}).forEach(sql);
  }
  if (c.action === 'guestMeetupApprove' || c.action === 'guestRecognitionApprove') {
    sql(`insert into public.rides(id,source,website,title,starts_at,all_day,category) values(${id('r','guest-parity')},'app',true,'Public event',now()+interval '10 days',false,'west');`);
    sql(`insert into public.charity_rides(ride_id,cause,jobs,website) values(${id('r','guest-parity')},'Public cause',array[]::text[],${c.unpublished ? 'false' : 'true'});`);
    sql(`insert into private.ride_in_offers(id,ride_id,host_id,place,departs_at) values(${id('go','guest-parity')},${id('r','guest-parity')},${id('m',c.hostChanged ? 'gravel' : 'spanner')},${q(c.placeChanged ? 'Changed place' : 'Public station')},now()+interval '9 days');`);
    sql(`insert into private.guest_meetup_publications(id,ride_id,offer_id,host_id,host_name,place,departs_at,contact_text,withdrawn_at) values(${id('gp','guest-parity')},${id('r','guest-parity')},${id('go','guest-parity')},${id('m','spanner')},'Host','Public station',now()+interval '9 days','',${c.withdrawn ? 'now()' : 'null'});`);
    if (c.action === 'guestRecognitionApprove') {
      for (const kind of ['portrait','bike']) sql(`insert into private.guest_meetup_media(id,publication_id,host_id,kind,path,content_hash,width,height,byte_size,ready_at) values(${id('gm',kind)},${id('gp','guest-parity')},${id('m','spanner')},${q(kind)},${q(kind+'.jpg')},repeat('a',64),80,60,200,${c.photoMissing && kind === 'bike' ? 'null' : 'now()'});`);
      sql(`insert into private.guest_meetup_recognition(id,publication_id,portrait_id,bike_id,description,withdrawn_at) values(${id('gr','guest-parity')},${id('gp','guest-parity')},${id('gm','portrait')},${id('gm','bike')},'Blue bike',${c.photoWithdrawn ? 'now()' : 'null'});`);
    }
  }
  if (String(c.action).startsWith('informalPlan')) {
    const owner = String(c.owner ?? 'spanner');
    const day = addDays(today, c.ended ? -1 : 1);
    sql(`insert into public.informal_plans(id,owner_id,request_id,original_input,title,details,place,starts_at,ends_at,audience_chapter_id,schedule_locked,cancelled_at,taken_down_at)
      values(${id('ip','plan-parity')},${id('m',owner)},${id('ipr','fixture-plan-parity')},'{}','Coffee','','Town cafe',${q(day+'T01:00:00.000Z')},${q(day+'T03:00:00.000Z')},
      ${chapter(c.audience === 'club' ? null : String(c.audience ?? 'west'))},${c.locked ? 'true' : 'false'},${c.cancelled ? 'now()' : 'null'},${c.removed ? 'now()' : 'null'});`);
    if (c.block && c.as) sql(`insert into public.member_blocks(blocker_id,blocked_id) values(${id('m',c.block === 'owner' ? owner : c.as)},${id('m',c.block === 'owner' ? c.as : owner)}) on conflict do nothing;`);
    if (c.reported && c.as) sql(`insert into public.content_reports(kind,target_id,author_id,reporter_id,snapshot) values('informal_plan',${id('ip','plan-parity')},${id('m',owner)},${id('m',c.as)},'Coffee');`);
  }
  if (String(c.action).startsWith('helpPost')) {
    const owner = String(c.owner ?? 'spanner');
    sql(`insert into public.help_posts(id,owner_id,kind,category,title,audience_chapter_id,expires_on,status,taken_down_at)
      values(${id('hp','help-parity')},${id('m',owner)},'request','tools','A hand with a bike',${chapter(c.audience === 'club' ? null : String(c.audience ?? 'west'))},
      ${q(addDays(today,Number(c.postExpiresDays ?? 7)))}::date,${q(c.postStatus ?? 'open')},${c.removed ? 'now()' : 'null'});`);
    if (c.block && c.as) sql(`insert into public.member_blocks(blocker_id,blocked_id) values(${id('m',c.block === 'owner' ? owner : c.as)},${id('m',c.block === 'owner' ? c.as : owner)}) on conflict do nothing;`);
    if (c.reported && c.as) sql(`insert into public.content_reports(kind,target_id,author_id,reporter_id,snapshot) values('help_post',${id('hp','help-parity')},${id('m',owner)},${id('m',c.as)},'A hand with a bike');`);
  }
  for (const key of c.without ?? []) sql(`delete from public.positions where id = ${id('p', key)};`);
  actingExtras(c);
  if (c.noRoadRules) {
    // Nothing published yet, for this case only (rolled back with it).
    sql('delete from public.road_rules_signoffs;');
    sql('delete from public.road_rules_versions;');
  }
  if (!homeSafe && c.rulesNotAgreed && c.as) {
    // Hasn't agreed to the club rules for chats and posts, for this case only (rolled back with it).
    sql(`update public.members set posting_rules_accepted_on = null where id = ${id('m', c.as)};`);
  }
  sql(`select set_config('parity.chat', coalesce(${c.chat ? chatId(String(c.chat)) : 'null'}::text, ''), true);`);
  // No one signed in (as: null): an empty claim, so auth.uid() is null.
  sql(`select set_config('request.jwt.claim.sub', ${c.as === null ? "''" : `${id('m', c.as)}::text`}, true);`);
  // A listing's photos are uploaded first (by their owner), as the phone does.
  if (c.action === 'socialSaveListing') {
    for (const n of c.photos as string[]) uploadSwap(n.startsWith('other:') ? 'someone-else' : c.as, listingPhotoPath(c.as, n));
  }
  if (c.action === 'socialNominate' && c.photo) {
    upload('brag-media', String(c.photo).startsWith('other:') ? 'someone-else' : c.as, listingPhotoPath(c.as, String(c.photo)));
  }
  if (c.action === 'chatSend' && c.voice !== undefined && c.as) {
    sql(
      `insert into storage.objects (bucket_id, name, owner, owner_id) select 'chat-media', ${voicePath}, ${id('m', c.as)}, ${id('m', c.as)}::text;`,
    );
  }
  if (c.action === 'socialPostBuildUpdate') {
    for (const n of c.photos as string[]) upload('build-media', n.startsWith('other:') ? 'someone-else' : c.as, listingPhotoPath(c.as, n));
  }
  sql('set local role authenticated;');
  sql('do $parity$ begin');
  sql('  begin');
  sql(`    perform ${call(c as ParityCase & Record<string, any>)};`);
  sql('  exception when others then');
  if (expected === null) {
    sql(`    raise exception 'PARITY: "%" should be allowed (as in the demo) but the database refused: %', ${name}, sqlerrm;`);
  } else {
    sql(`    if sqlerrm <> ${q(expected)} then`);
    sql(`      raise exception 'PARITY: "%" refused for a different reason. Demo: "%" Database: "%"', ${name}, ${q(expected)}, sqlerrm;`);
    sql('    end if;');
    sql('    return;');
  }
  sql('  end;');
  if (expected !== null) {
    sql(`  raise exception 'PARITY: "%" should be refused (as in the demo) but the database allowed it', ${name};`);
  }
  sql('end $parity$;');
  if (homeSafe) {
    sql('reset role;');
    homeSafeCaseAssertions(c, { id, q }).forEach(sql);
  }
  if (c.action === 'chosenReminderTransition' && c.borrowedEnabledAt !== undefined) {
    sql(`reset role;do $$ begin assert exists(select from private.chosen_reminder_prefs
      where member_id=${id('m',String(c.as))} and service_enabled_at=${q(c.serviceEnabledAt)}
        and borrowed_enabled_at=${q(c.borrowedEnabledAt)}); end $$;`);
  }
  sql('rollback;');
}
sql(`\\echo '  ${fx.cases.length} cases agree, with the same refusal messages'`);

process.stdout.write(out.join('\n') + '\n');
