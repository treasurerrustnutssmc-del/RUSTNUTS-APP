// Reads everything the signed-in person is allowed to see, in one go, and turns the
// database rows (snake_case) into the app's records (camelCase).

import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanBriefing, isVersionRefusal, type BriefingInput } from '../domain/briefings';
import { cleanRoadRules, type RoadRulesInput } from '../domain/roadRules';
import type { BusInput } from '../domain/bus';
import type { ClubData, MeetingType, MemberPrivate, Route } from '../domain/types';
import { toBusiness } from './businessLive';
import { toLedger, toMeetingReports, toSpending } from './ledgerLive'; // Stage 5B
import { toBoardFiles } from './boardFileActions';
import { loadPlanning } from './planningLive'; // Ride planning extras
import { loadCharity } from './charityLive'; // Charity ride sign-ups
import { loadBusExtras } from './busExtrasLive'; // Rusty Bus extras
import { toAdmin } from './adminLive'; // Stage 5D
import { toAudit } from './auditLive'; // National Auditor
import { toShop } from './shopLive'; // The club shop
import { loadedBodies, toDocuments } from './documentsLive'; // Stage 5C
import { EMPTY_DATA } from './clubContext';
import { chatPerson } from './familyData'; // Family chat
import type { Database, MembersMoneyRows } from './database.types';

/** Postgres timestamps ("2026-11-07T21:30:00+00:00") as the app's ISO instants. */
const instant = (ts: string) => new Date(ts).toISOString();

/** PostgREST's and Postgres's "no such function" codes. */
const MISSING_FUNCTION = ['PGRST202', '42883'];
/** PostgREST's and Postgres's "no such table" codes. */
const MISSING_TABLE = ['PGRST205', '42P01'];
/**
 * The library's columns: everything but the GPX file, which members can't select (it can be
 * 5 MB a route; one route's file comes through route_gpx). select('*') would be refused.
 */
export const ROUTE_COLUMNS = 'id, name, chapter_id, notes, distance_m, climb_m, line, stops, bounds, archived_at, updated_at';

/** A route's bounds, taken from its line when none were stored. */
function boundsOf(line: [number, number][]): Route['bounds'] {
  if (line.length === 0) return { minLat: 0, minLng: 0, maxLat: 0, maxLng: 0 };
  const lats = line.map((p) => p[0]);
  const lngs = line.map((p) => p[1]);
  return { minLat: Math.min(...lats), minLng: Math.min(...lngs), maxLat: Math.max(...lats), maxLng: Math.max(...lngs) };
}

function toError(error: { message?: string }): Error {
  return new Error(error.message ?? 'Couldn’t load the club data.');
}

export async function loadClub(db: SupabaseClient<Database>, signedIn: boolean): Promise<ClubData> {
  const chapters = await db.from('chapters').select('*').order('name');
  if (chapters.error) throw toError(chapters.error);
  const base: ClubData = {
    ...EMPTY_DATA,
    chapters: chapters.data.map((c) => ({ id: c.id, slug: c.slug, name: c.name, area: c.area, state: c.state })),
  };
  if (!signedIn) return base;

  // Someone on the club roster gets their own record the first time they sign in. The database
  // does nothing for anyone who already has a record, and a failure here never blocks loading.
  await db.rpc('claim_roster').then(
    () => undefined,
    () => undefined,
  );

  // Ride planning extras: its own queries (so ride_calendar() stays as it is), read alongside the rest.
  const planningLoad = loadPlanning(db);
  planningLoad.catch(() => undefined); // Awaited below; this only keeps an early failure elsewhere from leaving it unhandled.
  // Charity ride sign-ups: the same, from their own two tables.
  const charityLoad = loadCharity(db);
  charityLoad.catch(() => undefined);
  // The numbers behind every ride's sign-ups, for members who can't see the rows. A database
  // without the function yet hands every row to everyone, so counting the rows is right there.
  const signupCountsLoad = db.rpc('signup_counts').then(
    (r) => {
      if (r.error && !MISSING_FUNCTION.includes(r.error.code ?? '')) console.warn('signup_counts:', r.error.message);
      return r.error ? undefined : (r.data ?? []);
    },
    () => undefined,
  );
  // Rusty Bus extras: keys, odometer and running costs, the same way.
  const busExtrasLoad = loadBusExtras(db);
  busExtrasLoad.catch(() => undefined);
  // The club counts' roster places nobody has claimed yet: none rather than blocking the app.
  const unclaimedLoad = db.rpc('unclaimed_roster_counts').then(
    (r) => {
      if (r.error) console.warn('unclaimed roster counts:', r.error.message);
      return r.error ? [] : (r.data ?? []);
    },
    () => [],
  );
  // The club shop: the catalogue and the orders this person may see. Nothing rather than blocking
  // the app (also before the live database has the shop).
  const shopRead = <T,>(name: 'merch_catalogue' | 'shop_orders') =>
    db.rpc(name).then(
      (r) => {
        if (r.error && !MISSING_FUNCTION.includes(r.error.code ?? '')) console.warn(`${name}:`, r.error.message);
        return r.error ? null : (r.data as T);
      },
      () => null,
    );
  const shopLoad = Promise.all([shopRead<Parameters<typeof toShop>[0]>('merch_catalogue'), shopRead<Parameters<typeof toShop>[1]>('shop_orders')]);
  // Family view: Family get the rides here (ride_calendar() is empty for them). Nothing for anyone
  // else, and nothing rather than blocking the app until the database has it.
  const familyLoad = db.rpc('family_rides').then(
    (r) => {
      if (r.error && !MISSING_FUNCTION.includes(r.error.code ?? '')) console.warn('family_rides:', r.error.message);
      return r.error ? [] : (r.data ?? []);
    },
    () => [],
  );
  // Family chat: Family see the names of whoever posted there (they have no directory). Nothing for
  // anyone else, and nothing rather than blocking the app until the database has it.
  const chatPeopleLoad = db.rpc('family_chat_people').then(
    (r) => {
      if (r.error && !MISSING_FUNCTION.includes(r.error.code ?? '')) console.warn('family_chat_people:', r.error.message);
      return r.error ? [] : (r.data ?? []);
    },
    () => [],
  );
  // Rides ridden in legs: empty rather than blocking the app (also before the live database has the table).
  const legsLoad = db.from('ride_legs').select('ride_id, trip_id, leg_no').then(
    (r) => (r.error ? [] : (r.data ?? [])),
    () => [],
  );
  // Acting roles: the requests and date changes, alongside the rest. Empty rather than blocking the
  // app (also before the live database has the tables).
  const actingLoad = Promise.all([db.from('acting_requests').select('*'), db.from('acting_changes').select('*')]).catch(
    () => [null, null] as const,
  );
  const [
    members, privates, phones, bikes, regos, contacts, positions, routes, calendar, money, rulesVersions, rulesSignoffs, bus,
  ] = await Promise.all([
    db.from('members').select('*'),
    db.from('member_private').select('*'),
    db.rpc('shared_phones'),
    db.from('bikes').select('*').order('created_at'),
    db.from('bike_registrations').select('*'),
    db.from('emergency_contacts').select('*').order('created_at'),
    db.from('positions').select('*'),
    db.from('routes').select(ROUTE_COLUMNS),
    // Rides from today on, their answers and the calendar's freshness, as one value so the API's
    // row limit can't cut the list short.
    db.rpc('ride_calendar'),
    // Stage 4: check-ins, decisions and fees in one value.
    db.rpc('members_money'),
    // The Road Rules: every version and everyone's latest sign-off. Only approved members get rows.
    db.from('road_rules_versions').select('*'),
    db.from('road_rules_signoffs').select('*'),
    // The Rusty Bus: every booking, in any status. Only approved members get rows.
    db.from('bus_bookings').select('*'),
  ]);
  // Until the database has Stage 4, the rest of the app still loads. Any other failure is an error,
  // so nobody is shown "you owe nothing" because a load went wrong.
  if (money.error && !MISSING_FUNCTION.includes(money.error.code ?? '')) throw toError(money.error);
  // The same for the Rusty Bus: until the database has its table, the club loads with no bookings.
  if (bus.error && !MISSING_TABLE.includes(bus.error.code ?? '')) throw toError(bus.error);
  for (const r of [members, privates, phones, bikes, regos, contacts, positions, routes, calendar, rulesVersions, rulesSignoffs]) {
    if (r.error) throw toError(r.error);
  }
  // Stage 5: meetings and votes. A failure here leaves the club business empty rather than
  // blocking the whole app (it also covers the moment before the live database has the tables).
  const business = toBusiness(
    await db.rpc('club_business').then(
      (r) => {
        if (r.error) console.warn('club_business:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
  );

  // Stage 5B: the treasurer's books, the same way: empty rather than blocking the app.
  const ledger = toLedger(
    await db.rpc('club_ledger').then(
      (r) => {
        if (r.error) console.warn('club_ledger:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
  );

  // The Treasurer's Report for a meeting, the same way.
  const meetingReports = toMeetingReports(
    await db.rpc('meeting_reports').then(
      (r) => {
        if (r.error && !MISSING_FUNCTION.includes(r.error.code ?? '')) console.warn('meeting_reports:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
  );

  // Board files, for board members and the NEC (RLS hands nobody else a row); before the migration, none.
  const boardFiles = await db.from('board_files').select('*').then(
    (r) => {
      if (r.error && !MISSING_TABLE.includes(r.error.code ?? '')) console.warn('board_files:', r.error.message);
      return r.error ? [] : toBoardFiles(r.data);
    },
    () => [],
  );

  // Club spending (member names taken out), the same way; before its migration, nothing.
  const spending = toSpending(
    await db.rpc('club_spending').then(
      (r) => {
        if (r.error && !MISSING_FUNCTION.includes(r.error.code ?? '')) console.warn('club_spending:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
  );

  // Stage 5D: conduct records, merch, contributions and new chapters, the same way.
  const admin = toAdmin(
    await db.rpc('club_admin').then(
      (r) => {
        if (r.error) console.warn('club_admin:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
  );

  // The National Auditor's requests and reports, the same way.
  const audit = toAudit(
    await db.rpc('club_audit').then(
      (r) => {
        if (r.error) console.warn('club_audit:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
  );

  // Stage 5C: the document library, the same way. Texts load when a version is opened.
  const documents = toDocuments(
    await db.rpc('club_documents').then(
      (r) => {
        if (r.error) console.warn('club_documents:', r.error.message);
        return r.error ? null : r.data;
      },
      () => null,
    ),
    loadedBodies,
  );
  // Attendance rules and Big 4 rides: empty rather than blocking the app (also before the live
  // database has the tables).
  const [big4, exemptions, meetingTypes, waivers, notices, changes, checkinAsks] = await Promise.all([
    db.from('big4_rides').select('*'),
    db.from('attendance_exemptions').select('*'),
    db.from('checkin_sessions').select('id, meeting_type'),
    // Big 4 RSVP rules and the 5.5 notice
    db.from('big4_waivers').select('*'),
    db.from('status_notices').select('*'),
    db.from('status_changes').select('*'),
    // "I'm here" taps waiting to be confirmed
    db.from('checkin_requests').select('*'),
  ]).catch(() => [null, null, null, null, null, null, null] as const);
  const rowsOf = <T,>(r: { data: T[] | null; error: { message: string } | null } | null, what: string): T[] => {
    if (r?.error) console.warn(`${what}:`, r.error.message);
    return r?.error ? [] : (r?.data ?? []);
  };
  const typeOf = new Map(rowsOf(meetingTypes, 'meeting types').map((t) => [t.id, t.meeting_type]));
  const [actingRequests, actingChanges] = await actingLoad;
  const rideLegs = (await legsLoad).map((l) => ({ rideId: l.ride_id, tripId: l.trip_id, legNo: l.leg_no }));
  const unclaimed = await unclaimedLoad;
  const planning = await planningLoad;
  const charity = await charityLoad;
  const signupCounts = await signupCountsLoad;
  const familyRides = await familyLoad;
  const chatPeople = await chatPeopleLoad;
  const busExtras = await busExtrasLoad;
  const [catalogue, shopOrders] = await shopLoad;
  const { address: _address, runsShop: _runsShop, ...shop } = (() => {
    try {
      return toShop(catalogue, shopOrders);
    } catch (e) {
      console.warn('club shop:', (e as Error).message);
      return toShop(null, null);
    }
  })();

  const privateRows: MemberPrivate[] = (privates.data ?? []).map((p) => ({
    memberId: p.member_id,
    email: p.email,
    phone: p.phone,
    licenceClass: p.licence_class,
    licenceExpiry: p.licence_expiry,
    firstAidExpiry: p.first_aid_expiry,
    introducedBy: p.introduced_by,
    applicationNote: p.application_note,
    // The club shop: the saved delivery address
    street: p.street ?? null,
    suburb: p.suburb ?? null,
    state: p.state ?? null,
    postcode: p.postcode ?? null,
  }));
  // Members who share their number with the club: phone only, nothing else private.
  for (const ph of phones.data ?? []) {
    if (!privateRows.some((p) => p.memberId === ph.member_id)) {
      privateRows.push({
        memberId: ph.member_id,
        email: null,
        phone: ph.phone,
        licenceClass: null,
        licenceExpiry: null,
        firstAidExpiry: null,
        introducedBy: null,
        applicationNote: null,
      });
    }
  }

  return {
    chapters: base.chapters,
    unclaimedRoster: unclaimed.map((t) => ({ chapterId: t.chapter_id, status: t.status, count: t.n })),
    members: (members.data ?? []).map((m) => ({
      id: m.id,
      chapterId: m.chapter_id,
      fullName: m.full_name,
      roadName: m.road_name,
      status: m.status,
      approval: m.approval,
      joinedOn: m.joined_on,
      patchedOn: m.patched_on,
      fngStartedOn: m.fng_started_on,
      bio: m.bio,
      sharePhone: m.share_phone,
      appliedOn: m.applied_on,
      onHiatus: m.on_hiatus,
      postingRulesAcceptedOn: m.posting_rules_accepted_on ?? null,
    })),
    privates: privateRows,
    bikes: (bikes.data ?? []).map((b) => ({
      id: b.id,
      memberId: b.member_id,
      make: b.make,
      model: b.model,
      year: b.year,
      nickname: b.nickname,
      isProject: b.is_project,
      rangeKm: b.range_km ?? null,
    })),
    registrations: (regos.data ?? []).map((r) => ({ bikeId: r.bike_id, rego: r.rego, regoExpiry: r.rego_expiry })),
    emergencyContacts: (contacts.data ?? []).map((c) => ({
      id: c.id,
      memberId: c.member_id,
      name: c.name,
      relationship: c.relationship,
      phone: c.phone,
    })),
    positions: (positions.data ?? []).map((p) => ({
      id: p.id,
      memberId: p.member_id,
      chapterId: p.chapter_id,
      role: p.role,
      startedOn: p.started_on,
      endedOn: p.ended_on,
      // Acting roles. A database from before acting has none of these columns: a normal term, then.
      actingUntil: p.acting_until ?? null,
      covers: p.covers ?? null,
      actingWhy: p.acting_why ?? null,
      actingVote: p.acting_vote ?? null,
      actingRequestId: p.acting_request ?? null,
      appointedBy: p.appointed_by ?? null,
      endedReason: p.ended_reason ?? null,
    })),
    // Acting roles: the requests and date changes this person may read.
    actingRequests: rowsOf(actingRequests, 'acting_requests').map((r) => ({
      id: r.id, chapterId: r.chapter_id, role: r.role, memberId: r.member_id, covers: r.covers, until: r.until, why: r.why,
      requestedBy: r.requested_by, createdAt: instant(r.created_at), closedAt: r.closed_at ? instant(r.closed_at) : null,
      outcome: r.outcome,
    })),
    actingChanges: rowsOf(actingChanges, 'acting_changes').map((c) => ({
      id: String(c.id), positionId: c.position_id, chapterId: c.chapter_id, oldUntil: c.old_until, newUntil: c.new_until,
      changedBy: c.changed_by, changedAt: instant(c.changed_at), note: c.note,
    })),
    rides: [...(calendar.data?.rides ?? []), ...familyRides].map((r) => ({
      id: r.id,
      title: r.title,
      startsAt: instant(r.starts_at),
      endsAt: r.ends_at ? instant(r.ends_at) : null,
      allDay: r.all_day,
      location: r.location,
      notes: r.notes,
      category: r.category,
      ...(r.labels !== undefined ? { labels: r.labels } : {}),
      ...(r.guests_welcome !== undefined ? { guestsWelcome: r.guests_welcome } : {}),
      cancelledAt: r.cancelled_at ? instant(r.cancelled_at) : null,
      // family_rides returns the ride columns only; Family can't run rides, so the defaults are harmless.
      source: (r as { source?: 'feed' | 'app' }).source ?? 'feed',
      website: (r as { website?: boolean }).website ?? true,
    })),
    rsvps: (calendar.data?.rsvps ?? []).map((r) => ({
      rideId: r.ride_id,
      memberId: r.member_id,
      answer: r.answer,
      updatedAt: instant(r.updated_at),
    })),
    crew: (calendar.data?.crew ?? []).map((k) => ({
      rideId: k.ride_id,
      memberId: k.member_id,
      role: k.role,
      assignedBy: k.assigned_by,
      assignedAt: instant(k.assigned_at),
    })),
    routes: (routes.data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      chapterId: r.chapter_id,
      notes: r.notes ?? '',
      distanceM: r.distance_m,
      climbM: r.climb_m,
      line: r.line ?? [],
      stops: r.stops ?? [],
      bounds: r.bounds ?? boundsOf(r.line ?? []),
      archivedAt: r.archived_at ? instant(r.archived_at) : null,
      updatedAt: instant(r.updated_at),
    })),
    // Missing for anyone who isn't an approved member.
    // A cleared route is stored as a row with no route; the calendar leaves those out, and so do we.
    rideLegs,
    rideRoutes: (calendar.data?.ride_routes ?? [])
      .filter((r) => r.route_id != null)
      .map((r) => ({ rideId: r.ride_id, routeId: r.route_id })),
    // Also missing for anyone who isn't an approved member. The database keeps empty texts as null.
    briefings: (calendar.data?.briefings ?? []).map((b) => ({
      rideId: b.ride_id,
      hazards: b.hazards ?? [],
      changes: b.changes ?? '',
      notes: b.notes ?? '',
      updatedAt: instant(b.updated_at),
      updatedBy: b.updated_by,
    })),
    briefingReads: (calendar.data?.briefing_reads ?? []).map((r) => ({
      rideId: r.ride_id,
      memberId: r.member_id,
      readAt: instant(r.read_at),
    })),
    // A blank What changed is stored as null.
    roadRules: (rulesVersions.data ?? []).map((v) => ({
      number: v.number,
      body: v.body,
      changes: v.changes ?? '',
      fresh: v.fresh,
      publishedAt: instant(v.published_at),
      publishedBy: v.published_by,
    })),
    roadRulesSignoffs: (rulesSignoffs.data ?? []).map((s) => ({
      memberId: s.member_id,
      version: s.version,
      signedAt: instant(s.signed_at),
    })),
    // Blank notes and reasons are stored as null.
    busBookings: (bus.error ? [] : bus.data ?? []).map((b) => ({
      id: b.id,
      firstDay: b.first_day,
      lastDay: b.last_day,
      purpose: b.purpose,
      rideId: b.ride_id,
      driverId: b.driver_id,
      notes: b.notes ?? '',
      status: b.status,
      bookedBy: b.booked_by,
      bookedAt: instant(b.booked_at),
      decidedBy: b.decided_by,
      decidedAt: b.decided_at ? instant(b.decided_at) : null,
      declineReason: b.decline_reason ?? '',
      cancelledBy: b.cancelled_by,
      cancelledAt: b.cancelled_at ? instant(b.cancelled_at) : null,
      changedBy: b.changed_by ?? null,
      changedAt: b.changed_at ? instant(b.changed_at) : null,
    })),
    ridesSyncedAt: calendar.data?.synced_at ? instant(calendar.data.synced_at) : null,
    chatPeople: chatPeople.map((p) => chatPerson({ id: p.id, chapterId: p.chapter_id, roadName: p.road_name, firstName: p.first_name, status: p.status })),
    ...planning,
    ...charity,
    ...(signupCounts
      ? {
          signupCounts: signupCounts.map((c) => ({
            rideId: c.ride_id, hubRiders: c.hub_riders, hubPillions: c.hub_pillions, hubGroup: c.hub_group, hubOwn: c.hub_own,
            hubCamping: c.hub_camping, hubDay: c.hub_day, hubGroupBeds: c.hub_group_beds, charityRiding: c.charity_riding,
            charityPillions: c.charity_pillions, charityGuests: c.charity_guests, charityHelping: c.charity_helping,
            charityPeople: c.charity_people,
            // A database from before website sign-ups has no website columns: none, then.
            websiteRiding: c.website_riding ?? 0, websitePillions: c.website_pillions ?? 0, websiteGuests: c.website_guests ?? 0,
            websiteHelping: c.website_helping ?? 0, websitePeople: c.website_people ?? 0, websiteSignups: c.website_signups ?? 0,
          })),
        }
      : {}),
    ...busExtras,
    ...shop, // The club shop
    // Stage 5: meetings and votes
    ...business,
    ...ledger,
    ...meetingReports,
    ...(spending ? { spending } : {}),
    boardFiles,
    ...admin,
    ...audit,
    ...documents,
    ...stage4(money.error ? null : (money.data as MembersMoneyRows | null)),
    ...withMeetingTypes(stage4(money.error ? null : (money.data as MembersMoneyRows | null)), typeOf),
    // Attendance rules and Big 4 rides
    big4Rides: rowsOf(big4, 'big4_rides').map((b) => ({
      rideId: b.ride_id, chapterId: b.chapter_id, designatedBy: b.designated_by, designatedAt: instant(b.designated_at),
    })),
    exemptions: rowsOf(exemptions, 'attendance_exemptions').map((e) => ({
      sessionId: e.session_id, memberId: e.member_id, reason: e.reason, grantedBy: e.granted_by, grantedAt: instant(e.granted_at),
    })),
    // Big 4 RSVP rules and the 5.5 notice. Blank texts are stored as null.
    big4Waivers: rowsOf(waivers, 'big4_waivers').map((w) => ({
      rideId: w.ride_id, memberId: w.member_id, ground: w.ground, grantedBy: w.granted_by, grantedAt: instant(w.granted_at),
    })),
    statusNotices: rowsOf(notices, 'status_notices').map((n) => ({
      id: n.id, memberId: n.member_id, chapterId: n.chapter_id, about: n.about, record: n.record, proposal: n.proposal,
      givenOn: n.given_on, respondBy: n.respond_by, givenBy: n.given_by, response: n.response ?? '',
      respondedAt: n.responded_at ? instant(n.responded_at) : null, outcome: n.outcome, outcomeNote: n.outcome_note ?? '',
      closedOn: n.closed_on, closedBy: n.closed_by,
    })),
    checkinRequests: rowsOf(checkinAsks, 'checkin_requests').map((r) => ({
      sessionId: r.session_id, memberId: r.member_id, askedAt: instant(r.asked_at),
    })),
    statusChanges: rowsOf(changes, 'status_changes').map((c) => ({
      id: c.id, memberId: c.member_id, chapterId: c.chapter_id, fromStatus: c.from_status, toStatus: c.to_status, byRequest: c.by_request,
      noticeId: c.notice_id, changedBy: c.changed_by, changedOn: c.changed_on, changedAt: instant(c.changed_at),
    })),
  };
}

function withMeetingTypes(s4: Partial<ClubData>, typeOf: Map<string, MeetingType | null>): Partial<ClubData> {
  return { ...s4, checkinSessions: s4.checkinSessions?.map((s) => ({ ...s, meetingType: typeOf.get(s.id) ?? null })) };
}

// Stage 4
function stage4(m: MembersMoneyRows | null): Partial<ClubData> {
  return {
    checkinSessions: (m?.sessions ?? []).map((s) => ({
      id: s.id, kind: s.kind, chapterId: s.chapter_id, rideId: s.ride_id, title: s.title, heldOn: s.held_on,
      openedBy: s.opened_by, closedAt: s.closed_at ? instant(s.closed_at) : null,
    })),
    attendance: (m?.attendance ?? []).map((a) => ({
      sessionId: a.session_id, memberId: a.member_id, checkedInAt: instant(a.checked_in_at), markedBy: a.marked_by,
    })),
    decisions: (m?.decisions ?? []).map((d) => ({
      id: d.id, memberId: d.member_id, kind: d.kind, atMonths: d.at_months, outcome: d.outcome, status: d.status,
      votesFor: d.votes_for, votesAgainst: d.votes_against, votesAbstained: d.votes_abstained, note: d.note,
      decidedOn: d.decided_on, recordedBy: d.recorded_by,
    })),
    agms: (m?.agms ?? []).map((a) => ({ year: a.year, heldOn: a.held_on })),
    feeRates: (m?.rates ?? []).map((r) => ({ chapterId: r.chapter_id, fy: r.fy, status: r.status, amountCents: r.amount_cents, dueOn: r.due_on })),
    charges: (m?.charges ?? []).map((c) => ({
      id: c.id, memberId: c.member_id, chapterId: c.chapter_id, fy: c.fy, kind: c.kind, description: c.description,
      amountCents: c.amount_cents, dueOn: c.due_on, createdAt: instant(c.created_at), waivedAt: c.waived_at ? instant(c.waived_at) : null,
    })),
    payments: (m?.payments ?? []).map((p) => ({
      id: p.id, chargeId: p.charge_id, amountCents: p.amount_cents, paidOn: p.paid_on, method: p.method, reference: p.reference,
      state: p.state, claimedBy: p.claimed_by, receiptNo: p.receipt_no, decidedAt: p.decided_at ? instant(p.decided_at) : null,
    })),
    paymentDetails: (m?.details ?? []).map((d) => ({
      chapterId: d.chapter_id, payid: d.payid, payidName: d.payid_name, bsb: d.bsb, accountNo: d.account_no,
    })),
  };
}


// ---------------------------------------------------------------------------
// Ride briefings
// ---------------------------------------------------------------------------

/** save_briefing's arguments: the briefing cleaned, and the version the editor opened on (null: none). */
export function saveBriefingArgs(rideId: string, input: BriefingInput, seen: string | null) {
  const cleaned = cleanBriefing(input);
  return { p_ride: rideId, p_hazards: cleaned.hazards, p_changes: cleaned.changes, p_notes: cleaned.notes, p_seen: seen };
}

/** read_briefing's arguments: the ride, and the version of its briefing on screen. */
export function readBriefingArgs(rideId: string, seen: string | null) {
  return { p_ride: rideId, p_seen: seen };
}

/**
 * Runs a briefing action. When it's refused because a newer briefing has been saved (by the app's
 * own check or by the database), the calendar reloads first so the screen shows the newer one,
 * then the refusal goes on to the screen. `isNewer` says which refusals those are: the briefing
 * ones unless told otherwise.
 */
export async function reloadOnNewerVersion(
  action: () => Promise<void>,
  reload: () => Promise<void>,
  isNewer: (e: unknown) => boolean = isVersionRefusal,
): Promise<void> {
  try {
    await action();
  } catch (e) {
    if (isNewer(e)) await reload();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Road Rules
// ---------------------------------------------------------------------------

/**
 * publish_road_rules's arguments: the texts cleaned (fresh on for version 1), and the current
 * version number the editor opened on (0 when there were none).
 */
export function publishRoadRulesArgs(input: RoadRulesInput, seen: number, data: ClubData) {
  const cleaned = cleanRoadRules(input, data);
  return { p_body: cleaned.body, p_changes: cleaned.changes, p_fresh: cleaned.fresh, p_seen: seen };
}

/** sign_road_rules's arguments: the version on screen. */
export function signRoadRulesArgs(version: number) {
  return { p_version: version };
}

// ---------------------------------------------------------------------------
// The Rusty Bus
// ---------------------------------------------------------------------------

/** book_bus's arguments: the days (missing as none), and the notes trimmed (blank as none). */
export function bookBusArgs(input: BusInput) {
  return {
    p_first: input.firstDay || null,
    p_last: input.lastDay || null,
    p_purpose: input.purpose,
    p_ride: input.rideId,
    p_driver: input.driverId,
    p_notes: input.notes.trim() || null,
  };
}

/** decide_bus's arguments: a no's reason trimmed (blank as none); a yes keeps no reason. */
export function decideBusArgs(bookingId: string, yes: boolean, reason: string) {
  return { p_booking: bookingId, p_yes: yes, p_reason: yes ? null : reason.trim() || null };
}

/** cancel_bus's arguments: the booking. */
export function cancelBusArgs(bookingId: string) {
  return { p_booking: bookingId };
}
