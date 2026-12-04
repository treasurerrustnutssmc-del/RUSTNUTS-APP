// Test-only (not part of the app build). The shared who-can-do-what cases (supabase/tests/parity.json), and the demo's answer to
// each. src/data/parity.test.ts checks the demo; scripts/parity-sql.mts turns the same cases,
// with the demo's exact refusal messages, into SQL that the database must answer identically.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  BallotChoice, BusPurpose, BusStatus, ChargeKind, CheckinKind, ClubData, CrewRole, Electorate, MeetingKind, Member, MemberStatus, PaymentState, PositionRole,
  RideCategory, Route, RsvpAnswer, Threshold,
  HubStaying, PlanStop, RideCallState, SwapState, // Ride planning extras
  EntryState, LedgerCode, VoteResult, // Stage 5B
  ApprovingBody, DocumentKind, // Stage 5C
  ConductKind, MerchStatus, OrderStatus, // Stage 5D
  Big4Ground, NoticeAbout, NoticeOutcome, // Big 4 RSVP rules and the 5.5 notice
  BusCostKind, // Rusty Bus extras
  ShippingMethod, ShopDelivery, ShopEligibility, ShopOrderStatus, // The club shop
  EndedReason, // Acting roles
} from '../domain/types';
import { runDemoAction, type DemoAction } from './demoActions';
import { rideInDetailsProblem } from '../domain/rideInTogether';
import { guestMeetupManagerProblem } from '../domain/guestEventPass';
import { recognitionApprovalProblem } from '../domain/guestHostRecognition';
import { bookmarkProblem, type BookmarkKind } from '../domain/memberBookmarks';
import { settleActing } from '../domain/acting'; // Acting roles
// Stage 4
import { addDays } from '../domain/dates';
import type { BragKind } from '../domain/social/brag';
import { clubYearOf } from '../domain/clubYear';
import { fyOf } from '../domain/fees';
import { addMonths } from '../domain/profile';
import { melbourneDate } from '../domain/rides';
import { runStage4Action, STAGE4_ACTIONS, type Stage4Action } from './demoStage4';
import { readGpx } from '../domain/gpx';
import type { Conversation } from '../domain/chat';
import { chatMuteProblem } from '../domain/chatMute';
import { directId, runChatAction, type ChatAction, type ChatData } from './chat/demoChatActions';
import { LEDGER_ACTIONS, runLedgerAction, type LedgerAction } from './ledgerActions'; // Stage 5B
import { runSocialAction, type SocialAction, type SocialData } from './social/demoSocialActions'; // Stage 7: social extras
import { loadHelpPost, loadHelpPosts, saveHelpPost, setHelpPostStatus, takeDownHelpPost, reportContent } from './social/demoSocialActions';
import type { HelpPost, HelpPostAction, HelpPostInput } from '../domain/social/helpPosts';
import { PLAN_GONE, planView, type InformalPlan, type PlanAnswer } from '../domain/social/informalPlans';
import { createPlan, editPlan, answerPlan, cancelPlan } from './social/informalPlansDemo';
import { maintenanceParityAnswer } from './bikeMaintenanceParity.testkit';
import { maintenanceCostsParityAnswer } from './maintenanceCostsParity.testkit';
import { maintenanceAttachmentsParityAnswer } from './maintenanceAttachmentsParity.testkit';
import { myRideJobsParityAnswer } from './myRideJobsParity.testkit';
import { lostPropertyParityAnswer } from './lostPropertyParity.testkit';
import { galleryRemovalParityAnswer } from './galleryRemovalParity.testkit';
import { guestRideBuddyParityAnswer } from './guestRideBuddyParity.testkit';
import { lendingParityAnswer } from './lendingParity.testkit';
import { homeSafeParityAnswer } from './homeSafeParity.testkit';
import { availabilityParityAnswer } from './availabilityParity.testkit';
import { rideJobsParityAnswer } from './rideJobsParity.testkit';
import { quietChatHoursParityAnswer } from './quietChatHoursParity.testkit';
import { savedCollectionAnswer } from './savedCollectionsParity.testkit';
import { clubAssetAnswer } from './clubAssetsParity.testkit';
import { chosenReminderAnswer } from './chosenRemindersParity.testkit';
import { charityPlaceWaitAnswer } from './charityPlaceWaitParity.testkit';
import { hubBedWaitlistAnswer } from './hubBedWaitlistParity.testkit';
import type { ListingKind } from '../domain/social/swap'; // Stage 7: social extras
import type { ReportKind } from '../domain/reports'; // Member content rules
import type { CalendarLabel, InviteAnswer, InviteDirection } from '../domain/invites'; // Invites to and from other clubs
import { DOCUMENT_ACTIONS, runDocumentAction, type DocumentAction } from './documentActions'; // Stage 5C
import { ADMIN_ACTIONS, runAdminAction, type AdminAction } from './adminActions'; // Stage 5D
import { sharesFor } from '../domain/national'; // Stage 5D
import { AUDIT_ACTIONS, runAuditAction, type AuditAction } from './auditActions'; // National Auditor
import { BUS_EXTRAS_ACTIONS, runBusExtrasAction, type BusExtrasAction } from './busExtrasActions'; // Rusty Bus extras
import { SHOP_ACTIONS, runShopAction, type ShopAction } from './shopActions'; // The club shop
import { ACTING_ACTIONS, runActingAction, type ActingAction } from './actingActions'; // Acting roles

export interface ParityCase extends Record<string, unknown> {
  name: string;
  /** The member acting, or null for someone not signed in. */
  as: string | null;
  allowed: boolean;
  /** Fixture positions taken away for this case only (to free a seat). */
  without?: string[];
  /** The case starts with no Road Rules published (and so no sign-offs). */
  noRoadRules?: boolean;
  /** The member acting hasn't agreed to the club rules for chats and posts (for this case only). */
  rulesNotAgreed?: boolean;
  // Acting roles. Each side works out the …Days itself: addDays(today, n) here, club_date() + n in the database.
  /** Extra position rows for this case only, inserted in order (a covered row before its cover). */
  with?: ParityRow[];
  /** Open acting requests for this case only. */
  withRequests?: ParityRequest[];
  /** Votes for this case only. */
  withVotes?: ParityVote[];
  /**
   * The demo's exact refusal, which the database must give too (demoAnswer checks the demo gives it).
   * Not `message`: the chat cases already use that for the message they act on.
   */
  refusal?: string;
}

/**
 * An extra position row. Started today unless startedDays; acting with an until date and a why; a
 * cover with `covers` (a position key); `requestedBy` adds the confirmed request it came from, and
 * `actingVote` names a withVotes key.
 */
export interface ParityRow {
  key: string; member: string; chapter: string | null; role: PositionRole;
  startedDays?: number; endedDays?: number; actingUntilDays?: number;
  covers?: string; why?: string; appointedBy?: string; requestedBy?: string; actingVote?: string;
}

/** An open acting request, made now. `covers` is a position key, or none for an empty seat. */
export interface ParityRequest {
  key: string; chapter: string; role: PositionRole; member: string; covers?: string; untilDays: number; why: string; requestedBy: string;
}

/**
 * A vote, at now plus the days given: opened 7 days before it closes unless openedDays, closing in
 * 7 days unless closesDays or closedDays. Quorum is every elector unless given. Each of `voted`
 * cast a yes. An NEC elector's ballot belongs to their own chapter.
 */
export interface ParityVote {
  key: string; chapter: string | null; electorate: Electorate; threshold: Threshold; quorum?: number;
  subject?: string; role?: PositionRole; actingRequest?: string; electors: string[]; voted?: string[]; result?: VoteResult;
  openedDays?: number; closedDays?: number; closesDays?: number;
}

/** A case's extra rows. */
export type ParityExtras = Pick<ParityCase, 'with' | 'withRequests' | 'withVotes'>;

/** When an extra vote opens, closes and closed, in days from now. */
export function voteDays(v: ParityVote): { opened: number; closes: number; closed: number | null } {
  const closes = v.closesDays ?? v.closedDays ?? 7;
  const closed = v.closedDays ?? (v.result ? closes : null);
  return { opened: v.openedDays ?? closes - 7, closes, closed };
}

/** How an extra row that ended, ended: a stint ending the day after its until date lapsed. */
export function rowEndedReason(r: ParityRow): EndedReason | null {
  if (r.endedDays === undefined) return null;
  return r.actingUntilDays !== undefined && r.endedDays === r.actingUntilDays + 1 ? 'lapsed' : 'stepped_down';
}

export interface ParityFixture {
  chapters: { slug: string; name: string; area: string }[];
  signups?: { key: string }[];
  members: {
    key: string; chapter: string; name: string; status: MemberStatus; approval: Member['approval']; sharePhone: boolean;
    fngStartedOn?: string;
    /** On hiatus (crew checks). */
    onHiatus?: boolean;
    /** When present, the member gets a private record with this first aid date (null: none on file). */
    firstAidExpiry?: string | null;
  }[];
  positions: { key: string; member: string; chapter: string | null; role: PositionRole; startedOn: string; endedOn: string | null }[];
  bikes: { key: string; member: string; make: string; model: string; year: number; project?: boolean }[];
  contacts: { key: string; member: string; name: string; relationship: string; phone: string }[];
  rides: { key: string; title: string; startsAt: string; category: RideCategory; cancelled: boolean; source?: 'feed' | 'app' }[];
  // Stage 5: meetings and votes
  meetings: { key: string; chapter: string | null; kind: MeetingKind; title: string; startsAt: string; minutes: string | null; approved: boolean }[];
  votes: {
    key: string; chapter: string | null; electorate: Electorate; threshold: Threshold; quorum: number; closesAt: string;
    electors: string[]; ballots: { member: string; choice: BallotChoice }[];
    /** Stage 5B: a vote that has closed with this result. */
    result?: VoteResult;
  }[];
  /** Who is already crewing which ride. */
  crew?: { ride: string; member: string; role: CrewRole }[];
  /** Answers already given. */
  rsvps?: { ride: string; member: string; answer: RsvpAnswer }[];
  /**
   * GPX files by name. A saveRoute case names one in `file` (null: no file). Use only files the
   * app's reader and Postgres judge alike: valid, or clearly malformed.
   */
  gpxFiles?: Record<string, string>;
  /** The route library. Every route's file is gpxFiles.valid. */
  routes?: { key: string; name: string; chapter: string | null; archived: boolean }[];
  /** Which route each ride uses. */
  rideRoutes?: { ride: string; route: string }[];
  /** Briefings already written, all at BRIEFED_AT. Empty texts are stored as null in the database. */
  briefings?: { ride: string; hazards: string[]; changes: string; notes: string }[];
  /** Got it taps already made, all at BRIEFED_AT. */
  briefingReads?: { ride: string; member: string }[];
  /** Road Rules versions already published, all at RULES_AT by no one. Empty What changed is stored as null. */
  roadRules?: { number: number; body: string; changes: string; fresh: boolean }[];
  /**
   * Road Rules sign-offs already made: at RULES_AT, or `signedDays` from today (negative: days ago),
   * so a sign-off stays current, due soon or run out whenever the cases are run.
   */
  roadRulesSignoffs?: { member: string; version: number; signedDays?: number }[];
  /**
   * Rusty Bus bookings already made, with their days counted from today, all booked (and decided
   * or cancelled, by no one) at BUS_AT. A declined one has the reason "Not this time."
   */
  busBookings?: {
    key: string; firstDays: number; lastDays: number; purpose: BusPurpose; ride: string | null; driver: string | null;
    bookedBy: string | null; status: BusStatus;
  }[];
  cases: ParityCase[];
  // Rusty Bus extras. Handovers are logged a minute apart from BUS_AT, in order, by no one; readings
  // and costs on days counted from today, at BUS_AT, struck out (by no one, at BUS_AT) when marked.
  busKeys?: { key: string; to: string }[];
  busKm?: { key: string; km: number; onDays: number; loggedBy: string; struck?: boolean }[];
  busCosts?: { key: string; onDays: number; kind: BusCostKind; cents: number; litres: number | null; loggedBy: string; struck?: boolean }[];
  // Ride planning extras, all made at PLANNED_AT by no one (a swap by its asker).
  bikeRanges?: { bike: string; rangeKm: number }[];
  ridePlans?: { ride: string; stops: PlanStop[] }[];
  routeRatings?: { route: string; member: string; stars: number }[];
  rideCalls?: { ride: string; state: RideCallState; reason: string }[];
  rideHubs?: { ride: string; membersOnly: boolean; beds: number | null }[];
  hubRegistrations?: { ride: string; member: string; staying: HubStaying; pillion: boolean }[];
  crewSwaps?: { key: string; ride: string; askedBy: string; role: CrewRole; askedTo: string; theirRole: CrewRole | null; state: SwapState }[];
  // Charity ride sign-ups, made at PLANNED_AT by no one.
  charityRides?: { ride: string; cause: string; places: number | null; jobs: string[] }[];
  charitySignups?: { ride: string; member: string; riding: boolean; pillion: boolean; guests: number; job: string | null }[];
  stage4?: Stage4Fixture;
  // Stage 3 (lane B): chats. A chat is named `club`, `nec`, `committee:ride`, `committee:charity`,
  // `chapter:<slug>`, `board:<slug>`, `ride:<ride key>` or `direct:<key>:<key>` (keys in order).
  directs?: [string, string][];
  blocks?: { blocker: string; blocked: string }[];
  /** `minutesAgo`: sent that long before the case runs (the demo's chat clock, or the database's now()); otherwise long ago. */
  messages?: { key: string; chat: string; author: string; body: string; removed?: boolean; minutesAgo?: number }[];
  // Stage 5B: the treasurer's books. Entries are dated as given; all recorded at LEDGER_AT.
  ledger?: {
    key: string; chapter: string | null; code: LedgerCode; amountCents: number; state: EntryState; entryOn: string | null;
    payee?: string; approvals?: string[]; payment?: string;
  }[];
  fundOpenings?: { chapter: string | null; fy: number; amountCents: number }[];
  cashFloats?: { fy: number; amountCents: number }[];
  /** Budgets for a year counted from today's; approved ones were approved at LEDGER_AT. */
  budgets?: { chapter: string | null; fyOffset: number; lines: Partial<Record<LedgerCode, number>>; approved: boolean; changedAt?: string }[];
  /** Months presented, counted from this month (-1: last month). */
  treasurerReports?: { monthOffset: number }[];
  /** A month whose report the demo and the database must work out the same. */
  reportMonth?: string;
  /** A period whose meeting report the demo and the database must work out the same. */
  reportPeriod?: { from: string; to: string };
  // Stage 5C: the document library, all created and published at DOCS_AT.
  documents?: { key: string; chapter: string | null; kind: DocumentKind; title: string; asksSignOff: boolean; reviewMonths: number | null }[];
  /** Versions, their approval dates counted from today (none: awaiting approval). */
  documentVersions?: {
    key: string; document: string; number: number; label: string; body: string; fresh: boolean;
    approvingBody?: ApprovingBody; approvedDays?: number; commencesDays?: number;
  }[];
  documentSignoffs?: { version: string; member: string }[];
  /** Stage 5D: dates are days from today; everything else was made at ADMIN_AT. */
  admin?: AdminFixture;
  /** The club shop: catalogue, runners and orders (made at SHOP_AT, or today when `today`). */
  shop?: ShopFixture;
  /** Big 4 RSVP rules and the 5.5 notice. Notice dates are days from today. */
  big4Rsvp?: {
    big4Rides: { ride: string; chapter: string | null }[];
    waivers: { ride: string; member: string; ground: Big4Ground }[];
    notices: { key: string; member: string; about: NoticeAbout; givenDays: number; respondByDays: number; outcome: NoticeOutcome | null }[];
  };
}

export interface AdminFixture {
  conduct: {
    key: string; member: string; kind: ConductKind; decidedDays: number; noticeDays: number; recordedBy: string;
    appeal?: { lodgedDays: number; lodgedBy: string; panel: string[]; hearingDays: number | null };
  }[];
  merchItems: { key: string; chapter: string | null; name: string; sizes: string[]; priceCents: number; patchedOnly: boolean; status: MerchStatus; proposedBy: string }[];
  merchOrders: { key: string; item: string; member: string; size: string | null; qty: number; status: OrderStatus }[];
  /** Shares are worked out from the fixture's members, as when proposed. */
  contributions: { key: string; totalCents: number; decided: { chapter: string; yes: boolean; vote: string }[] }[];
  chapterProposals: { key: string; name: string; founders: string[]; president: string; saa: string; proposedBy: string }[];
}

export interface ShopFixture {
  designs: { key: string; name: string; eligibility: ShopEligibility; onSale?: boolean }[];
  garments: { key: string; design: string; name: string; priceCents: number; sizes: string[]; colours: string[]; onSale?: boolean }[];
  shipping: { state: string; method: ShippingMethod; cents: number }[];
  runners: string[];
  /** Every fixture order is one Member Tee (M, Black); `today` puts it on today's date (the daily limit). */
  orders: { key: string; member: string; status: ShopOrderStatus; delivery: ShopDelivery; today?: boolean }[];
}

/** When the fixture's shop orders were placed (unless `today`). */
export const SHOP_AT = '2026-10-20T00:00:00.000Z';
/** The Melbourne morning of `today`, as an instant. */
export const shopTodayAt = (today: string): string => `${today}T01:00:00.000Z`;

/** When the fixture's Stage 5D items, orders, contributions and proposals were made: before its votes closed. */
export const ADMIN_AT = '2025-11-15T00:00:00.000Z';

/** The plan on every fixture chapter proposal. */
export const ADMIN_PLAN = { location: 'Geelong.', membership: 'Five.', leadership: 'Named.', budget: '$500.', operations: 'Monthly.' };

/** When the fixture's ledger entries were recorded and its budgets approved. */
export const LEDGER_AT = '2026-10-01T00:00:00.000Z';

/** When the fixture's budgets were last saved, unless they say otherwise: before its votes closed. */
export const BUDGET_AT = '2025-12-01T00:00:00.000Z';

/** The first day of the month `offset` months from today's. */
export function monthFrom(today: string, offset: number): string {
  const [y, m] = today.split('-').map(Number);
  const total = y * 12 + (m - 1) + offset;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

/** When the fixture's documents were created, published and signed. */
export const DOCS_AT = '2026-10-01T00:00:00.000Z';

/** When the fixture's briefings were written and read. */
export const BRIEFED_AT = '2026-10-01T00:00:00.000Z';

/** When the fixture's Road Rules were published and signed. */
export const RULES_AT = '2026-10-01T00:00:00.000Z';

/** When a fixture sign-off was made: RULES_AT, or its signedDays from today, at midday in Melbourne. */
export const fixtureSignedAt = (s: { signedDays?: number }, today: string): string =>
  s.signedDays === undefined ? RULES_AT : `${addDays(today, s.signedDays)}T02:00:00.000Z`;

/** When the fixture's ride planning extras were made. */
export const PLANNED_AT = '2026-10-01T00:00:00.000Z';

/** When the fixture's Rusty Bus bookings were made, decided and cancelled. */
export const BUS_AT = '2026-10-01T00:00:00.000Z';

/** The reason on the fixture's declined bookings. */
export const BUS_DECLINE_REASON = 'Not this time.';

/** The Rusty Bus actions, whose cases count their days from today (firstDays, lastDays). */
export const BUS_ACTIONS = new Set(['bookBus', 'decideBus', 'cancelBus']);

/** Stage 4's part of the fixture. Dates are days (or months, for FNG starts) from today. */
export interface Stage4Fixture {
  members: { key: string; chapter: string; name: string; status: MemberStatus; approval: Member['approval']; fngStartMonths?: number }[];
  positions: { key: string; member: string; chapter: string | null; role: PositionRole }[];
  rides: { key: string; title: string; startsAt: string; category: RideCategory; cancelled: boolean; source?: 'feed' | 'app' }[];
  sessions: { key: string; kind: CheckinKind; chapter: string | null; ride: string | null; title: string; heldOnDays: number; code: string; closed: boolean }[];
  attendance: { session: string; member: string }[];
  rates: { chapter: string; fyOffset: number; status: MemberStatus; amountCents: number; dueOnDays: number }[];
  charges: { key: string; member: string; chapter: string; kind: ChargeKind; amountCents: number; dueOnDays: number; waived: boolean }[];
  payments: { key: string; charge: string; amountCents: number; state: PaymentState; receiptNo: string | null }[];
}

/** Today in Melbourne, which is what the database goes by. */
export const parityToday = (): string => melbourneDate(new Date().toISOString());

/** Fee actions count years AGM to AGM; the treasurer's books by financial year. */
const CLUB_YEAR_ACTIONS = new Set(['setFeeRate', 'raiseFees']);

/** A case with its …Days fields turned into dates and fyOffset into a year (club or financial). */
export function resolveCase(c: ParityCase, today: string): ParityCase {
  const out: Record<string, unknown> = { ...c };
  for (const [k, v] of Object.entries(c)) {
    if (k.endsWith('Days') && typeof v === 'number') out[k.slice(0, -4)] = addDays(today, v);
  }
  if (typeof c.fyOffset === 'number') {
    out.fy = (CLUB_YEAR_ACTIONS.has(String(c.action)) ? clubYearOf(today) : fyOf(today)) + c.fyOffset;
  }
  if (typeof c.monthOffset === 'number') out.month = monthFrom(today, c.monthOffset);
  return out as ParityCase;
}

/** When an FNG in the Stage 4 fixture started. */
export const fngStart = (months: number | undefined, today: string): string | null =>
  months === undefined ? null : addMonths(today, months);

export const fixture: ParityFixture = JSON.parse(
  readFileSync(join(__dirname, '../../supabase/tests/parity.json'), 'utf8'),
);

export function fixtureData(without: string[] = [], today: string = parityToday(), extras: ParityExtras = {}): ClubData {
  const base: ClubData = {
    chapters: [
      { id: 'west', slug: 'west', name: 'West', area: 'Western Melbourne', state: 'VIC' },
      { id: 'north', slug: 'north', name: 'North', area: 'Northern Melbourne', state: 'VIC' },
      ...fixture.chapters.map((c) => ({ id: c.slug, slug: c.slug, name: c.name, area: c.area, state: 'VIC' })),
    ],
    members: fixture.members.map((m) => ({
      id: m.key,
      chapterId: m.chapter,
      fullName: m.name,
      roadName: null,
      status: m.status,
      approval: m.approval,
      joinedOn: m.approval === 'approved' ? '2024-01-01' : null,
      patchedOn: null,
      fngStartedOn: m.fngStartedOn ?? null,
      bio: null,
      sharePhone: m.sharePhone,
      appliedOn: '2024-01-01',
      onHiatus: m.onHiatus ?? false,
      // Every approved member agreed to the club rules for chats and posts (a case's rulesNotAgreed undoes it).
      postingRulesAcceptedOn: m.approval === 'approved' ? '2024-01-01' : null,
    })),
    privates: fixture.members
      .filter((m) => m.firstAidExpiry !== undefined)
      .map((m) => ({
        memberId: m.key, email: null, phone: null, licenceClass: null, licenceExpiry: null,
        firstAidExpiry: m.firstAidExpiry ?? null, introducedBy: null, applicationNote: null,
      })),
    bikes: fixture.bikes.map((b) => ({
      id: b.key, memberId: b.member, make: b.make, model: b.model, year: b.year, nickname: null, isProject: b.project ?? false,
    })),
    registrations: [],
    emergencyContacts: fixture.contacts.map((c) => ({
      id: c.key, memberId: c.member, name: c.name, relationship: c.relationship, phone: c.phone,
    })),
    positions: fixture.positions
      .filter((p) => !without.includes(p.key))
      .map((p) => ({ id: p.key, memberId: p.member, chapterId: p.chapter, role: p.role, startedOn: p.startedOn, endedOn: p.endedOn })),
    // Fixture rides are made in the app unless the fixture says they came from the calendar (parity-sql.mts inserts them the same way).
    rides: fixture.rides.map((r) => ({
      id: r.key, title: r.title, startsAt: r.startsAt, endsAt: null, allDay: false, location: null, notes: null,
      category: r.category, cancelledAt: r.cancelled ? '2026-01-01T00:00:00.000Z' : null, source: r.source ?? 'app', website: true,
    })),
    // Stage 5: meetings and votes
    meetings: fixture.meetings.map((x) => ({
      id: x.key, chapterId: x.chapter, kind: x.kind, title: x.title, startsAt: new Date(x.startsAt).toISOString(),
      location: null, agenda: [], minutes: x.minutes, minutesApprovedAt: x.approved ? '2026-03-01T00:00:00.000Z' : null,
      minutesApprovedBy: null, cancelledAt: null, createdBy: null,
    })),
    actionItems: [],
    votes: fixture.votes.map((v) => ({
      id: v.key, chapterId: v.chapter, meetingId: null, subjectMemberId: null, subjectRole: null, question: v.key, details: null,
      electorate: v.electorate, threshold: v.threshold, secret: false, quorum: v.quorum, openedAt: '2025-12-01T00:00:00.000Z',
      closesAt: new Date(v.closesAt).toISOString(), closedAt: v.result ? '2026-01-01T00:00:00.000Z' : null, result: v.result ?? null,
      castingVote: null, tally: null,
      electorIds: [...v.electors].sort(), votedIds: v.ballots.map((b) => b.member).sort(),
      ballots: v.ballots.map((b) => ({ memberId: b.member, choice: b.choice })), createdBy: null,
    })),
    rsvps: (fixture.rsvps ?? []).map((r) => ({
      rideId: r.ride, memberId: r.member, answer: r.answer, updatedAt: '2026-10-01T00:00:00.000Z',
    })),
    crew: (fixture.crew ?? []).map((k) => ({
      rideId: k.ride, memberId: k.member, role: k.role, assignedBy: null, assignedAt: '2026-10-01T00:00:00.000Z',
    })),
    routes: fixtureRoutes(),
    rideRoutes: (fixture.rideRoutes ?? []).map((r) => ({ rideId: r.ride, routeId: r.route })),
    briefings: (fixture.briefings ?? []).map((b) => ({
      rideId: b.ride, hazards: b.hazards, changes: b.changes, notes: b.notes, updatedAt: BRIEFED_AT, updatedBy: null,
    })),
    briefingReads: (fixture.briefingReads ?? []).map((r) => ({ rideId: r.ride, memberId: r.member, readAt: BRIEFED_AT })),
    roadRules: (fixture.roadRules ?? []).map((v) => ({ ...v, publishedAt: RULES_AT, publishedBy: null })),
    roadRulesSignoffs: (fixture.roadRulesSignoffs ?? []).map((s) => ({
      memberId: s.member, version: s.version, signedAt: fixtureSignedAt(s, today),
    })),
    busBookings: (fixture.busBookings ?? []).map((b) => ({
      id: b.key, firstDay: addDays(today, b.firstDays), lastDay: addDays(today, b.lastDays), purpose: b.purpose, rideId: b.ride,
      driverId: b.driver, notes: '', status: b.status, bookedBy: b.bookedBy, bookedAt: BUS_AT,
      decidedBy: null, decidedAt: b.status === 'approved' || b.status === 'declined' ? BUS_AT : null,
      declineReason: b.status === 'declined' ? BUS_DECLINE_REASON : '',
      cancelledBy: null, cancelledAt: b.status === 'cancelled' ? BUS_AT : null,
    })),
  };
  const built = withShop(withBusExtras(withBig4Rsvp(withPlanning(withAdmin(withDocuments(withLedger(withStage4(base, today, without), today), today), today)), today), today), today);
  return withActing(built, today, extras);
}

/** Acting roles: a case's extra rows, requests and votes, as scripts/parity-sql.mts inserts them. */
function withActing(data: ClubData, today: string, extras: ParityExtras): ClubData {
  const rows = extras.with ?? [];
  const requests = extras.withRequests ?? [];
  const votes = extras.withVotes ?? [];
  if (rows.length === 0 && requests.length === 0 && votes.length === 0) return data;
  const nowMs = Date.now();
  const at = (days: number) => new Date(nowMs + days * 86_400_000).toISOString();
  const now = at(0);
  for (const r of rows) {
    if ((r.actingUntilDays === undefined) !== (r.why === undefined)) throw new Error(`${r.key}: an acting row has an until date and a why`);
  }
  const chapterOf = (member: string) => data.members.find((m) => m.id === member)?.chapterId ?? null;
  return {
    ...data,
    positions: [
      ...data.positions,
      ...rows.map((r) => ({
        id: r.key, memberId: r.member, chapterId: r.chapter, role: r.role, startedOn: addDays(today, r.startedDays ?? 0),
        endedOn: r.endedDays === undefined ? null : addDays(today, r.endedDays),
        actingUntil: r.actingUntilDays === undefined ? null : addDays(today, r.actingUntilDays), covers: r.covers ?? null,
        actingWhy: r.why ?? null, actingVote: r.actingVote ?? null, actingRequestId: r.requestedBy ? r.key : null,
        appointedBy: r.appointedBy ?? null, endedReason: rowEndedReason(r),
      })),
    ],
    actingRequests: [
      ...(data.actingRequests ?? []),
      ...requests.map((q) => ({
        id: q.key, chapterId: q.chapter, role: q.role, memberId: q.member, covers: q.covers ?? null, until: addDays(today, q.untilDays),
        why: q.why, requestedBy: q.requestedBy, createdAt: now, closedAt: null, outcome: null,
      })),
      ...rows.filter((r) => r.requestedBy).map((r) => ({
        id: r.key, chapterId: r.chapter!, role: r.role, memberId: r.member, covers: r.covers ?? null,
        until: addDays(today, r.actingUntilDays!), why: r.why!, requestedBy: r.requestedBy!, createdAt: now, closedAt: now,
        outcome: 'confirmed' as const,
      })),
    ],
    votes: [
      ...(data.votes ?? []),
      ...votes.map((v) => {
        const days = voteDays(v);
        const voted = [...(v.voted ?? [])].sort();
        return {
          id: v.key, chapterId: v.chapter, meetingId: null, subjectMemberId: v.subject ?? null, subjectRole: v.role ?? null,
          question: v.key, details: null, electorate: v.electorate, threshold: v.threshold, secret: false,
          quorum: v.quorum ?? v.electors.length, openedAt: at(days.opened), closesAt: at(days.closes),
          closedAt: days.closed === null ? null : at(days.closed), result: v.result ?? null, castingVote: null, tally: null,
          electorIds: [...v.electors].sort(), votedIds: voted, ballots: voted.map((m) => ({ memberId: m, choice: 'yes' as const })),
          createdBy: null, actingRequestId: v.actingRequest ?? null,
          electorChapters:
            v.electorate === 'nec' ? Object.fromEntries(v.electors.flatMap((e) => (chapterOf(e) ? [[e, chapterOf(e)!]] : []))) : {},
        };
      }),
    ],
  };
}

/** When the fixture's Big 4s, 5.4 excuses and 5.5 notices were made. */
export const BIG4_RSVP_AT = '2026-01-01T00:00:00.000Z';

// Big 4 RSVP rules and the 5.5 notice.
function withBig4Rsvp(data: ClubData, today: string): ClubData {
  const b = fixture.big4Rsvp;
  if (!b) return data;
  return {
    ...data,
    big4Rides: b.big4Rides.map((r) => ({ rideId: r.ride, chapterId: r.chapter, designatedBy: null, designatedAt: BIG4_RSVP_AT })),
    big4Waivers: b.waivers.map((w) => ({ rideId: w.ride, memberId: w.member, ground: w.ground, grantedBy: null, grantedAt: BIG4_RSVP_AT })),
    statusNotices: b.notices.map((n) => ({
      id: n.key, memberId: n.member, chapterId: data.members.find((m) => m.id === n.member)!.chapterId, about: n.about,
      record: n.key, proposal: n.key, givenOn: addDays(today, n.givenDays), respondBy: addDays(today, n.respondByDays), givenBy: null,
      response: '', respondedAt: null, outcome: n.outcome, outcomeNote: '', closedOn: n.outcome ? addDays(today, n.givenDays) : null, closedBy: null,
    })),
  };
}

/** When the fixture's nth key handover was logged: a minute apart from BUS_AT. */
export const busKeyAt = (n: number): string => new Date(Date.parse(BUS_AT) + n * 60_000).toISOString();

// Rusty Bus extras.
function withBusExtras(data: ClubData, today: string): ClubData {
  const struck = (e: { struck?: boolean }) => (e.struck ? { struckBy: null, struckAt: BUS_AT } : { struckBy: null, struckAt: null });
  return {
    ...data,
    busKeys: (fixture.busKeys ?? []).map((k, i) => ({ id: k.key, toId: k.to, note: '', loggedBy: null, loggedAt: busKeyAt(i) })),
    busKm: (fixture.busKm ?? []).map((r) => ({
      id: r.key, km: r.km, readOn: addDays(today, r.onDays), bookingId: null, note: '', loggedBy: r.loggedBy, loggedAt: BUS_AT, ...struck(r),
    })),
    busCosts: (fixture.busCosts ?? []).map((c) => ({
      id: c.key, spentOn: addDays(today, c.onDays), kind: c.kind, amountCents: c.cents, litres: c.litres, bookingId: null, note: '',
      loggedBy: c.loggedBy, loggedAt: BUS_AT, ...struck(c),
    })),
  };
}

// Ride planning extras.
function withPlanning(data: ClubData): ClubData {
  const range = (bikeId: string) => (fixture.bikeRanges ?? []).find((r) => r.bike === bikeId)?.rangeKm ?? null;
  return {
    ...data,
    bikes: data.bikes.map((b) => ({ ...b, rangeKm: range(b.id) })),
    ridePlans: (fixture.ridePlans ?? []).map((p) => ({ rideId: p.ride, stops: p.stops, updatedAt: PLANNED_AT, updatedBy: null })),
    routeRatings: (fixture.routeRatings ?? []).map((r) => ({ routeId: r.route, memberId: r.member, stars: r.stars, comment: '', ratedAt: PLANNED_AT })),
    rideCalls: (fixture.rideCalls ?? []).map((c) => ({ rideId: c.ride, state: c.state, reason: c.reason, newDay: null, calledBy: null, calledAt: PLANNED_AT })),
    rideHubs: (fixture.rideHubs ?? []).map((h) => ({
      rideId: h.ride, membersOnly: h.membersOnly, closesOn: null, beds: h.beds, accommodation: '', notes: '', updatedBy: null, updatedAt: PLANNED_AT,
    })),
    hubRegistrations: (fixture.hubRegistrations ?? []).map((r) => ({
      rideId: r.ride, memberId: r.member, staying: r.staying, pillion: r.pillion, shareWith: '', notes: '', registeredAt: PLANNED_AT, withdrawnAt: null,
    })),
    charityRides: (fixture.charityRides ?? []).map((c) => ({
      rideId: c.ride, cause: c.cause, about: '', closesOn: null, places: c.places, jobs: c.jobs, website: false,
      updatedBy: null, updatedAt: PLANNED_AT,
    })),
    charitySignups: (fixture.charitySignups ?? []).map((s) => ({
      rideId: s.ride, memberId: s.member, riding: s.riding, pillion: s.pillion, guests: s.guests, guestNames: '', job: s.job, notes: '',
      signedAt: PLANNED_AT, withdrawnAt: null,
    })),
    crewSwaps: (fixture.crewSwaps ?? []).map((s) => ({
      id: s.key, rideId: s.ride, askedBy: s.askedBy, role: s.role, askedTo: s.askedTo, theirRole: s.theirRole, note: '', state: s.state,
      askedAt: PLANNED_AT, answeredAt: s.state === 'asked' ? null : PLANNED_AT,
    })),
  };
}

// The club shop: catalogue, runners and orders. Every member has their fixture email saved, as the
// database does (member_private), so an order with no email typed goes to it.
function withShop(data: ClubData, today: string): ClubData {
  const s = fixture.shop;
  if (!s) return data;
  const privates = data.members.map((m) => ({
    ...(data.privates.find((p) => p.memberId === m.id) ?? {
      memberId: m.id, phone: null, licenceClass: null, licenceExpiry: null, firstAidExpiry: null, introducedBy: null, applicationNote: null,
    }),
    email: `${m.id}@example.com`,
  }));
  const tee = s.garments.find((g) => g.key === 'member-tee')!;
  const teeDesign = s.designs.find((d) => d.key === tee.design)!;
  return {
    ...data,
    privates,
    shopDesigns: s.designs.map((d, i) => ({
      id: d.key, name: d.name, eligibility: d.eligibility, blurb: '', sort: i, onSale: d.onSale ?? true, updatedBy: null, updatedAt: SHOP_AT,
    })),
    shopGarments: s.garments.map((g, i) => ({
      id: g.key, designId: g.design, name: g.name, priceCents: g.priceCents, sizes: g.sizes, colours: g.colours, sort: i, onSale: g.onSale ?? true,
    })),
    shopShipping: s.shipping.map((r) => ({ ...r })),
    shopRunners: s.runners.map((m) => ({ memberId: m, namedBy: null, namedOn: '2026-10-01' })),
    shopOrders: s.orders.map((o) => {
      const buyer = data.members.find((m) => m.id === o.member)!;
      const ship = o.delivery === 'ship';
      const at = o.today ? shopTodayAt(today) : SHOP_AT;
      return {
        id: o.key, memberId: o.member, clientRef: o.key, buyerName: buyer.fullName, roadName: buyer.roadName, email: `${o.member}@example.com`,
        phone: null, delivery: o.delivery, street: ship ? '1 Main St' : null, suburb: ship ? 'Sunshine' : null, state: ship ? 'VIC' : null,
        postcode: ship ? '3020' : null, shippingMethod: ship ? 'standard' : null, subtotalCents: tee.priceCents,
        shippingCents: ship ? s.shipping.find((r) => r.state === 'VIC' && r.method === 'standard')?.cents ?? 0 : 0,
        status: o.status, makeSentAt: o.status === 'held' ? null : at, makeError: o.status === 'held' ? 'HTTP 500' : null,
        paidOn: ['paid', 'at_supplier', 'posted', 'collected'].includes(o.status) ? melbourneDate(at) : null,
        paidCents: ['paid', 'at_supplier', 'posted', 'collected'].includes(o.status) ? tee.priceCents : null,
        ledgerEntryId: null, handedOverOn: o.status === 'posted' || o.status === 'collected' ? melbourneDate(at) : null,
        cancelledAt: o.status === 'cancelled' ? at : null, cancelledBy: o.status === 'cancelled' ? o.member : null, orderedAt: at,
        lines: [{
          id: `${o.key}-line`, orderId: o.key, garmentId: tee.key, designName: teeDesign.name, garmentName: tee.name, size: 'M', colour: 'Black',
          qty: 1, unitCents: tee.priceCents,
        }],
      };
    }),
  };
}

// Stage 5D: conduct records, merch, contributions and chapter proposals.
function withAdmin(data: ClubData, today: string): ClubData {
  const a = fixture.admin;
  if (!a) return data;
  return {
    ...data,
    conduct: a.conduct.map((r) => ({
      id: r.key, memberId: r.member, chapterId: data.members.find((m) => m.id === r.member)!.chapterId, kind: r.kind, summary: r.key,
      rule: '', decidedOn: addDays(today, r.decidedDays), noticeOn: addDays(today, r.noticeDays), suspendedUntil: null,
      recordedBy: r.recordedBy, recordedAt: ADMIN_AT, holdUntil: null, holdReason: '',
      appeal: r.appeal
        ? {
            lodgedOn: addDays(today, r.appeal.lodgedDays), lodgedBy: r.appeal.lodgedBy, grounds: 'Fixture', panelIds: r.appeal.panel,
            hearingOn: r.appeal.hearingDays === null ? null : addDays(today, r.appeal.hearingDays), outcome: null, outcomeNote: '',
            decidedOn: null, decidedBy: null, withdrawnOn: null,
          }
        : null,
    })),
    merchItems: a.merchItems.map((i) => ({
      id: i.key, chapterId: i.chapter, name: i.name, details: '', sizes: i.sizes, priceCents: i.priceCents, patchedOnly: i.patchedOnly,
      status: i.status, proposedBy: i.proposedBy, proposedAt: ADMIN_AT, decidedBy: null, decidedAt: i.status === 'proposed' ? null : ADMIN_AT,
      declineReason: '',
    })),
    merchOrders: a.merchOrders.map((o) => ({
      id: o.key, itemId: o.item, memberId: o.member, size: o.size, qty: o.qty,
      unitCents: a.merchItems.find((i) => i.key === o.item)!.priceCents, note: '', status: o.status, orderedAt: ADMIN_AT,
      decidedBy: null, decidedAt: o.status === 'waiting' ? null : ADMIN_AT, declineReason: '',
      paidOn: o.status === 'paid' ? melbourneDate(ADMIN_AT) : null, ledgerEntryId: null, handedOverOn: null,
    })),
    contributions: a.contributions.map((k) => ({
      id: k.key, title: k.key, purpose: 'Fixture', totalCents: k.totalCents, status: 'proposed', proposedBy: null, proposedAt: ADMIN_AT,
      settledAt: null, shares: sharesFor(k.totalCents, data),
      decisions: k.decided.map((d) => ({ chapterId: d.chapter, yes: d.yes, voteId: d.vote, recordedBy: null, recordedAt: ADMIN_AT })),
    })),
    chapterProposals: a.chapterProposals.map((p) => ({
      id: p.key, name: p.name, area: 'Fixture', state: 'VIC', plan: ADMIN_PLAN, founderIds: p.founders, presidentId: p.president,
      saaId: p.saa, status: 'proposed', proposedBy: p.proposedBy, proposedAt: ADMIN_AT, voteId: null, decidedBy: null, decidedAt: null,
      chapterId: null,
    })),
  };
}

// Stage 5C: the document library.
function withDocuments(data: ClubData, today: string): ClubData {
  const day = (n: number | undefined) => (n === undefined ? null : addDays(today, n));
  return {
    ...data,
    documents: (fixture.documents ?? []).map((d) => ({
      id: d.key, chapterId: d.chapter, kind: d.kind, title: d.title, asksSignOff: d.asksSignOff, reviewMonths: d.reviewMonths,
      reviewedOn: null, createdBy: null, createdAt: DOCS_AT,
    })),
    documentVersions: (fixture.documentVersions ?? []).map((v) => ({
      id: v.key, documentId: v.document, number: v.number, label: v.label, body: v.body, whatChanged: '', freshSignOff: v.fresh,
      approvingBody: v.approvingBody ?? null, approvedOn: day(v.approvedDays), commencesOn: day(v.commencesDays),
      publishedBy: null, publishedAt: DOCS_AT,
    })),
    documentSignoffs: (fixture.documentSignoffs ?? []).map((s) => ({
      versionId: s.version, documentId: fixture.documentVersions!.find((v) => v.key === s.version)!.document, memberId: s.member, signedAt: DOCS_AT,
    })),
  };
}

// Stage 5B: the treasurer's books.
function withLedger(data: ClubData, today: string): ClubData {
  return {
    ...data,
    ledger: (fixture.ledger ?? []).map((e) => ({
      id: e.key, chapterId: e.chapter, code: e.code, description: e.key, amountCents: e.amountCents,
      receivedOn: e.code.startsWith('CR') ? e.entryOn : null, entryOn: e.entryOn, payeeMemberId: e.payee ?? null, payeeName: e.payee || !e.code.startsWith('DB') ? null : 'Payee',
      paymentId: e.payment ?? null, state: e.state, recordedBy: null, recordedAt: LEDGER_AT, updatedAt: LEDGER_AT,
      voidReason: e.state === 'void' ? 'Fixture' : null, voidedBy: null,
      approvals: (e.approvals ?? []).map((memberId) => ({ memberId, approvedAt: LEDGER_AT })),
    })),
    fundOpenings: (fixture.fundOpenings ?? []).map((o) => ({ chapterId: o.chapter, fy: o.fy, amountCents: o.amountCents })),
    cashFloats: fixture.cashFloats ?? [],
    budgets: (fixture.budgets ?? []).map((b) => ({
      chapterId: b.chapter, fy: fyOf(today) + b.fyOffset, lines: b.lines, approvedVoteId: null,
      approvedAt: b.approved ? LEDGER_AT : null, approvedBy: null, updatedAt: b.changedAt ?? BUDGET_AT,
    })),
    treasurerReports: (fixture.treasurerReports ?? []).map((r) => ({ month: monthFrom(today, r.monthOffset), presentedAt: LEDGER_AT, presentedBy: null })),
  };
}

function withStage4(data: ClubData, today: string, without: string[] = []): ClubData {
  const s4 = fixture.stage4;
  if (!s4) return data;
  const fy = clubYearOf(today); // fees run AGM to AGM (no AGM in the fixture: 1 August)
  return {
    ...data,
    members: [
      ...data.members,
      ...s4.members.map((m) => ({
        id: m.key, chapterId: m.chapter, fullName: m.name, roadName: null, status: m.status, approval: m.approval,
        joinedOn: m.approval === 'approved' ? '2024-01-01' : null, patchedOn: null, fngStartedOn: fngStart(m.fngStartMonths, today),
        bio: null, sharePhone: false, appliedOn: '2024-01-01', onHiatus: false,
      })),
    ],
    positions: [
      ...data.positions,
      ...s4.positions
        .filter((p) => !without.includes(p.key)) // as parity-sql.mts deletes a case's `without` rows, wherever they came from
        .map((p) => ({ id: p.key, memberId: p.member, chapterId: p.chapter, role: p.role, startedOn: '2025-01-01', endedOn: null })),
    ],
    rides: [
      ...data.rides,
      ...s4.rides.map((r) => ({
        id: r.key, title: r.title, startsAt: r.startsAt, endsAt: null, allDay: false, location: null, notes: null,
        category: r.category, cancelledAt: r.cancelled ? '2026-01-01T00:00:00.000Z' : null, source: r.source ?? ('app' as const), website: true,
      })),
    ],
    checkinSessions: s4.sessions.map((x) => ({
      id: x.key, kind: x.kind, chapterId: x.chapter, rideId: x.ride, title: x.title, heldOn: addDays(today, x.heldOnDays),
      openedBy: null, closedAt: x.closed ? '2026-01-01T00:00:00.000Z' : null, code: x.code,
    })),
    attendance: s4.attendance.map((a) => ({ sessionId: a.session, memberId: a.member, checkedInAt: '2026-01-01T00:00:00.000Z', markedBy: null })),
    decisions: [],
    feeRates: s4.rates.map((r) => ({ chapterId: r.chapter, fy: fy + r.fyOffset, status: r.status, amountCents: r.amountCents, dueOn: addDays(today, r.dueOnDays) })),
    charges: s4.charges.map((c) => ({
      id: c.key, memberId: c.member, chapterId: c.chapter, fy, kind: c.kind, description: c.kind === 'other' ? 'Fixture' : null,
      amountCents: c.amountCents, dueOn: addDays(today, c.dueOnDays), createdAt: '2026-01-01T00:00:00.000Z',
      waivedAt: c.waived ? '2026-01-01T00:00:00.000Z' : null,
    })),
    payments: s4.payments.map((p) => ({
      id: p.key, chargeId: p.charge, amountCents: p.amountCents, paidOn: today, method: 'payid' as const, reference: null,
      state: p.state, claimedBy: null, receiptNo: p.receiptNo, decidedAt: p.state === 'claimed' ? null : '2026-01-01T00:00:00.000Z',
    })),
    paymentDetails: [],
  };
}

/** The fixture's valid GPX file, which every fixture route is made from. */
export function fixtureGpx(name: string | null | undefined): string | null {
  if (name === null || name === undefined) return null;
  const text = fixture.gpxFiles?.[name];
  if (text === undefined) throw new Error(`No GPX file "${name}" in parity.json`);
  return text;
}

function fixtureRoutes(): Route[] {
  const summary = readGpx(fixtureGpx('valid') ?? '');
  if (typeof summary === 'string') throw new Error(`parity.json's valid GPX file: ${summary}`);
  const { name: _fileName, ...shape } = summary; // each route keeps its own name
  return (fixture.routes ?? []).map((r) => ({
    id: r.key, name: r.name, chapterId: r.chapter, notes: '', ...shape,
    archivedAt: r.archived ? '2026-01-01T00:00:00.000Z' : null, updatedAt: '2026-01-01T00:00:00.000Z',
  }));
}

/** The case as the demo action it names: a saveRoute case's `file` becomes the file's text. */
export function caseAction(c: ParityCase): DemoAction {
  if (c.action === 'saveRoute') return { ...(c as unknown as DemoAction), gpx: fixtureGpx(c.file as string | null) } as DemoAction;
  return c as unknown as DemoAction;
}

/** The chat actions whose cases name the message they act on as `message`. */
const MESSAGE_ACTIONS = new Set(['chatRemove', 'chatEdit', 'chatReact', 'chatPin', 'chatReport']);

/** Async fixture stores use their real API; established synchronous fixtures keep their contract. */
export async function demoAnswerAsync(c: ParityCase): Promise<string | null> {
  const action = String(c.action);
  const adapter = [
    { prefix: 'charityPlaceWait', answer: charityPlaceWaitAnswer },
    { prefix: 'hubBedWaitlist', answer: (c: ParityCase, _data: ClubData, today: string) => hubBedWaitlistAnswer(c, { today }) },
    { prefix: 'lending', answer: lendingParityAnswer },
    { prefix: 'maintenanceAttachment', answer: maintenanceAttachmentsParityAnswer },
    { prefix: 'maintenanceCost', answer: maintenanceCostsParityAnswer },
    { prefix: 'maintenance', answer: maintenanceParityAnswer },
    { prefix: 'myRideJobs', answer: myRideJobsParityAnswer },
    { prefix: 'lostProperty', answer: lostPropertyParityAnswer },
    { prefix: 'galleryRemoval', answer: galleryRemovalParityAnswer },
    { prefix: 'guestRideBuddy', answer: guestRideBuddyParityAnswer },
    { prefix: 'homeSafe', answer: homeSafeParityAnswer },
    { prefix: 'availability', answer: availabilityParityAnswer },
    { prefix: 'rideJobs', answer: rideJobsParityAnswer },
    { prefix: 'quietHours', answer: quietChatHoursParityAnswer },
    { prefix: 'savedCollection', answer: savedCollectionAnswer },
    { prefix: 'clubAsset', answer: (c: ParityCase, data: ClubData, today: string) => clubAssetAnswer(c, data, today, fixture.blocks ?? []) },
    { prefix: 'chosenReminder', answer: chosenReminderAnswer },
  ].find(({ prefix }) => action.startsWith(prefix));
  if (!adapter) return demoAnswer(c);
  const today = parityToday();
  const data = fixtureData(c.without ?? [], today, c);
  const answer = await adapter.answer(c, data, today);
  if (c.refusal !== undefined && answer !== c.refusal)
    throw new Error(`"${c.name}": the demo should refuse with "${c.refusal}", but ${answer === null ? 'allowed it' : `said "${answer}"`}.`);
  return answer;
}

/** What the demo says to this case: null when it allows it, otherwise its refusal message. */
export function demoAnswer(c: ParityCase): string | null {
  if (c.message !== undefined && !MESSAGE_ACTIONS.has(String(c.action))) {
    throw new Error(`"${c.name}": a refusal the case names goes in \`refusal\`; \`message\` is the chat message a chat case acts on.`);
  }
  const answer = demoAnswerOf(c);
  if (c.refusal !== undefined && answer !== c.refusal) {
    throw new Error(`"${c.name}": the demo should refuse with "${c.refusal}", but ${answer === null ? 'allowed it' : `said "${answer}"`}.`);
  }
  return answer;
}

function demoAnswerOf(c: ParityCase): string | null {
  const today = parityToday();
  // Settled first, as the providers do: a stint past its until date has ended.
  const fixed0 = settleActing(fixtureData(c.without ?? [], today, c), today);
  const fixed = c.rulesNotAgreed
    ? { ...fixed0, members: fixed0.members.map((m) => (m.id === c.as ? { ...m, postingRulesAcceptedOn: null } : m)) }
    : fixed0;
  const data = c.noRoadRules ? { ...fixed, roadRules: [], roadRulesSignoffs: [] } : fixed;
  const me = data.members.find((m) => m.id === c.as) ?? null;
  try {
    if (c.action === 'guestMeetupApprove' || c.action === 'guestRecognitionApprove') {
      const now = new Date().toISOString();
      const ride = { ...data.rides[0], id: 'guest-parity', category: 'west' as const, source: 'app' as const, website: true,
        startsAt: new Date(Date.now() + 864000000).toISOString(), endsAt: null, allDay: false, cancelledAt: null };
      const departure = new Date(Date.now() + 777600000).toISOString();
      const offer = { id: 'guest-offer', hostId: c.hostChanged ? 'gravel' : 'spanner', place: c.placeChanged ? 'Changed place' : 'Public station',
        departsAt: departure, cancelledAt: null, guests: [] };
      const publication = { id: 'guest-publication', rideId: ride.id, offerId: offer.id, hostId: 'spanner', hostName: 'Host', place: 'Public station',
        departsAt: departure, contactText: '', approved: false, withdrawn: c.withdrawn === true };
      const context = { ...data, rides: [...data.rides, ride], charityRides: [...(data.charityRides ?? []),
        { rideId: ride.id, cause: 'Public cause', about: '', jobs: [], places: null, closesOn: null, website: c.unpublished !== true,
          updatedBy: null, updatedAt: now }] };
      const problem = guestMeetupManagerProblem('approve', me, ride, context, publication, offer, now);
      if (c.action === 'guestRecognitionApprove') return recognitionApprovalProblem(problem === null || problem === 'That guest meet-up is unavailable.', problem === null, !c.photoWithdrawn && !c.photoMissing);
      return problem;
    }
    if (String(c.action).startsWith('informalPlan')) {
      const now = `${today}T01:00:00.000Z`;
      const day = addDays(today, c.ended ? -1 : 1);
      const ownerId = String(c.owner ?? 'spanner');
      const plan: InformalPlan = {
        id: 'plan-parity', ownerId, title: 'Coffee', details: '', place: 'Town cafe',
        startsAt: `${day}T01:00:00.000Z`, endsAt: `${day}T03:00:00.000Z`,
        audienceChapterId: c.audience === 'club' ? null : String(c.audience ?? 'west'),
        revision: 1, scheduleLocked: !!c.locked, cancelledAt: c.cancelled ? now : null,
        takenDownAt: c.removed ? now : null, createdAt: now, updatedAt: now,
      };
      const blocks = c.block && me ? [{ blockerId: c.block === 'owner' ? ownerId : me.id, blockedId: c.block === 'owner' ? me.id : ownerId }] : [];
      const ctx = { me, members: data.members, blocks, reports: c.reported ? [{ kind: 'informal_plan', targetId: plan.id }] : [] };
      const store = { plans: [plan], answers: [], receipts: [] };
      const input = { ...plan, place: String(c.newPlace ?? plan.place),
        audienceChapterId: c.newAudience === undefined ? plan.audienceChapterId : c.newAudience === 'club' ? null : String(c.newAudience) };
      const revision = Number(c.expected ?? 1);
      if (c.action === 'informalPlanRead') return planView(plan, [], ctx) ? null : PLAN_GONE;
      if (c.action === 'informalPlanCreate') createPlan(store, ctx, 'new-plan-parity', input, now);
      if (c.action === 'informalPlanEdit') editPlan(store, ctx, plan.id, revision, input, now);
      if (c.action === 'informalPlanAnswer') answerPlan(store, ctx, plan.id, revision, c.answer as PlanAnswer | null, now);
      if (c.action === 'informalPlanCancel') cancelPlan(store, ctx, plan.id, revision, now);
      return null;
    }
    if (String(c.action).startsWith('helpPost')) {
      const now = `${today}T01:00:00.000Z`;
      const ownerId = String(c.owner ?? 'spanner');
      const post: HelpPost = {
        id: 'help-parity', ownerId, kind: 'request', category: 'tools', skill: null, title: 'A hand with a bike', details: '', area: null,
        audienceChapterId: c.audience === 'club' ? null : String(c.audience ?? 'west'), expiresOn: addDays(today, Number(c.postExpiresDays ?? 7)),
        status: (c.postStatus ?? 'open') as HelpPost['status'], createdAt: now, openedAt: now, updatedAt: now,
        answeredAt: null, closedAt: null, takenDownAt: c.removed ? now : null,
      };
      const social = { ...fixtureSocial(today), helpPosts: [post] };
      if (c.reported && me) social.contentReports.push({ id:'help-report',kind:'help_post',targetId:post.id,authorId:ownerId,reporterId:me.id,reason:null,snapshot:post.title,createdAt:now,resolvedAt:null,resolvedBy:null,outcome:null });
      const blocks = c.block && me ? [{ blockerId:c.block === 'owner' ? ownerId : me.id, blockedId:c.block === 'owner' ? me.id : ownerId }] : [];
      const ctx = { me,club:data,social,blocks,today,now };
      if (c.action === 'helpPostRead') {
        const visible = c.openOnly ? loadHelpPosts(ctx,{ scope:'open' }).items.some(p=>p.id===post.id) : !!loadHelpPost(ctx,post.id);
        return visible ? null : 'That post is no longer available.';
      }
      if (c.action === 'helpPostChange') setHelpPostStatus(ctx,post.id,c.change as HelpPostAction,addDays(today,Number(c.expiresDays ?? 7)),c.newAudience === undefined ? undefined : c.newAudience === 'club' ? null : String(c.newAudience));
      if (c.action === 'helpPostReport') reportContent(ctx,'help_post',post.id,'Not on');
      if (c.action === 'helpPostRemove') takeDownHelpPost(ctx,post.id);
      if (c.action === 'helpPostSave') {
        const input: HelpPostInput = { ...post,id:c.edit ? post.id : null,expiresOn:addDays(today,Number(c.expiresDays ?? 7)) };
        saveHelpPost(ctx,input);
      }
      return null;
    }
    if (c.action === 'setBookmark') {
      const chat = fixtureChat();
      return bookmarkProblem(me, { kind: c.kind as BookmarkKind, targetId: String(c.target) }, c.saved === true,
        { club: data, conversations: chat.conversations, messages: chat.messages, blocks: chat.blocks, reportedMessageIds: [],
          listings: fixtureSocial(today).listings, reportedListingIds: [], today });
    }
    if (c.action === 'offerRideIn') {
      const ride = data.rides.find(r => r.id === c.ride)!;
      const depart = new Date(Date.parse(ride.startsAt) - Number(c.minutesBefore) * 60000);
      return rideInDetailsProblem({ me, ride, data }, 'Station car park', depart.toISOString(), new Date());
    }
    if (STAGE4_ACTIONS.has(String(c.action))) {
      runStage4Action({ data, me, today }, resolveCase(c, today) as unknown as Stage4Action);
      return null;
    }
    if (ADMIN_ACTIONS.has(String(c.action))) {
      runAdminAction({ data, me, today }, resolveCase(c, today) as unknown as AdminAction);
      return null;
    }
    if (AUDIT_ACTIONS.has(String(c.action))) {
      runAuditAction({ data, me, today }, resolveCase(c, today) as unknown as AuditAction);
      return null;
    }
    if (LEDGER_ACTIONS.has(String(c.action))) {
      runLedgerAction({ data, me, today }, resolveCase(c, today) as unknown as LedgerAction);
      return null;
    }
    if (ACTING_ACTIONS.has(String(c.action))) {
      runActingAction({ data, me, today }, resolveCase(c, today) as unknown as ActingAction);
      return null;
    }
    // Stage 7: social extras
    if (String(c.action).startsWith('social')) {
      runSocialAction({ social: fixtureSocial(today), club: data, me, today }, resolveCase(c, today) as unknown as SocialAction);
      return null;
    }
    if (BUS_EXTRAS_ACTIONS.has(String(c.action))) {
      runBusExtrasAction({ data, me, today }, resolveCase(c, today) as unknown as BusExtrasAction);
      return null;
    }
    if (SHOP_ACTIONS.has(String(c.action))) {
      runShopAction({ data, me, today }, resolveCase(c, today) as unknown as ShopAction);
      return null;
    }
    if (DOCUMENT_ACTIONS.has(String(c.action))) {
      runDocumentAction({ data, me, today }, resolveCase(c, today) as unknown as DocumentAction);
      return null;
    }
    if (c.action === 'chatMute') {
      return chatMuteProblem(me, fixtureChat().conversations.find(chat => chat.id === c.chat), data, c.duration);
    }
    if (String(c.action).startsWith('chat')) {
      runChatAction({ chat: fixtureChat(), club: data, me, now: PARITY_CHAT_NOW }, c as unknown as ChatAction);
      return null;
    }
    runDemoAction({ data, me, today }, caseAction(BUS_ACTIONS.has(String(c.action)) ? resolveCase(c, today) : c));
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

// Stage 3 (lane B): the fixture's chats, each with its fixture name as its id.
/** The demo's clock in the chat cases. */
export const PARITY_CHAT_NOW = '2026-10-24T01:00:00.000Z';

export function fixtureChat(): ChatData {
  const chat = (id: string, over: Partial<Conversation> & Pick<Conversation, 'kind'>): Conversation => ({
    id, chapterId: null, rideId: null, committee: null, pinnedMessageId: null, memberIds: [], name: null, createdBy: null, ...over,
  });
  const chapters = fixtureData().chapters;
  return {
    conversations: [
      chat('club', { kind: 'club' }),
      chat('nec', { kind: 'nec' }),
      chat('boards', { kind: 'boards' }),
      chat('committee:ride', { kind: 'committee', committee: 'ride' }),
      chat('committee:charity', { kind: 'committee', committee: 'charity' }),
      ...chapters.flatMap((c) => [
        chat(`chapter:${c.slug}`, { kind: 'chapter', chapterId: c.id }),
        chat(`board:${c.slug}`, { kind: 'board', chapterId: c.id }),
      ]),
      ...fixture.rides.map((r) => chat(`ride:${r.key}`, { kind: 'ride', rideId: r.key })),
      ...(fixture.directs ?? []).map(([a, b]) => chat(directId(a, b), { kind: 'direct', memberIds: [a, b] })),
    ],
    messages: (fixture.messages ?? []).map((m, i) => ({
      id: m.key,
      conversationId: m.chat,
      authorId: m.author,
      body: m.removed ? null : m.body,
      createdAt: m.minutesAgo === undefined
        ? new Date(Date.UTC(2026, 9, 24, 0, i)).toISOString()
        : new Date(Date.parse(PARITY_CHAT_NOW) - m.minutesAgo * 60_000).toISOString(),
      removedAt: m.removed ? '2026-10-24T00:30:00.000Z' : null,
      editedAt: null,
      replyToId: null,
      media: [],
      reactions: [],
    })),
    reads: [],
    blocks: (fixture.blocks ?? []).map((b) => ({ blockerId: b.blocker, blockedId: b.blocked })),
    reports: [],
  };
}

// Stage 7: social extras. The fixture's workshops, each with its fixture key as its id.
export function fixtureSocial(today: string = parityToday()): SocialData {
  const f = fixture as ParityFixture & { mechanics?: { key: string; name: string; addedBy: string | null; archived: boolean }[] };
  return {
    birthdays: [],
    pastPhotos: [],
    skills: [],
    mechanics: (f.mechanics ?? []).map((m) => ({
      id: m.key, name: m.name, suburb: null, phone: null, website: null, speciality: null, notes: null,
      addedBy: m.addedBy, addedAt: '2026-10-01T00:00:00.000Z', archivedAt: m.archived ? '2026-10-02T00:00:00.000Z' : null,
    })),
    vouches: [],
    // The fixture's listings: photo names sit in the seller's own folder.
    listings: ((f as { listings?: FixtureListing[] }).listings ?? []).map((l) => ({
      id: l.key, sellerId: l.seller, kind: l.kind as ListingKind, title: l.title, priceDollars: l.price, details: null,
      photos: l.photos.map((name) => ({ path: `${l.seller}/${name}`, width: 800, height: 600 })),
      listedAt: '2026-10-01T00:00:00.000Z', soldAt: null, takenDownAt: l.takenDown ? '2026-10-02T00:00:00.000Z' : null,
    })),
    buildUpdates: ((f as { buildUpdates?: FixtureBuildUpdate[] }).buildUpdates ?? []).map((u) => ({
      id: u.key, bikeId: u.bike, authorId: u.author, body: 'Fixture update',
      photos: u.photos.map((name) => ({ path: `${u.author}/${name}`, width: 800, height: 600 })),
      postedAt: '2026-10-01T00:00:00.000Z', takenDownAt: u.takenDown ? '2026-10-02T00:00:00.000Z' : null,
    })),
    history: ((f as { history?: FixtureHistory[] }).history ?? []).map((e) => ({
      id: e.key, happenedOn: '2019-05-11', precision: 'day', title: e.title, story: null, addedBy: 'rusty',
      archivedAt: e.archived ? '2026-10-02T00:00:00.000Z' : null,
    })),
    honours: ((f as { honours?: FixtureHonour[] }).honours ?? []).map((h) => ({
      id: h.key, memberId: h.member, name: h.who, honour: 'Life member', year: 2024, note: null, addedBy: 'rusty',
      archivedAt: h.archived ? '2026-10-02T00:00:00.000Z' : null,
    })),
    // Award dates are days from today, so each award is in the same phase whatever the day.
    awards: ((f as { awards?: FixtureAward[] }).awards ?? []).map((a) => ({
      id: a.key, kind: a.kind as BragKind, title: a.title, year: a.year, nominationsClose: addDays(today, a.nominationsDays),
      votingClose: addDays(today, a.votingDays), openedBy: 'rusty', archivedAt: a.archived ? '2026-10-02T00:00:00.000Z' : null,
    })),
    nominations: ((f as { nominations?: FixtureNomination[] }).nominations ?? []).map((n) => ({
      id: n.key, awardId: n.award, nominatedBy: n.by, rideId: n.ride, title: n.ride ? null : 'Fixture', photo: null,
      story: n.ride ? null : 'Fixture', reason: null, nominatedAt: '2026-10-01T00:00:00.000Z',
      withdrawnAt: n.withdrawn ? '2026-10-02T00:00:00.000Z' : null,
    })),
    bragVotes: ((f as { bragVotes?: { award: string; member: string; nomination: string }[] }).bragVotes ?? []).map((v) => ({
      awardId: v.award, memberId: v.member, nominationId: v.nomination,
    })),
    // Invites to and from other clubs
    otherClubs: ((f as { otherClubs?: FixtureOtherClub[] }).otherClubs ?? []).map((c) => ({
      id: c.key, name: c.name, town: null, contact: null, note: null, addedBy: c.addedBy, addedAt: '2026-10-01T00:00:00.000Z',
      archivedAt: c.archived ? '2026-10-02T00:00:00.000Z' : null,
    })),
    invites: ((f as { invites?: FixtureInvite[] }).invites ?? []).map((i) => ({
      id: i.key, direction: i.direction, clubId: i.club, chapterId: i.chapter, rideId: i.ride,
      title: i.direction === 'in' ? 'Fixture event' : null, eventOn: i.direction === 'in' ? '2030-01-01' : null, place: null,
      details: null, answer: i.answer, calendarLabel: i.label, bikes: null, note: null, addedBy: i.addedBy,
      addedAt: '2026-10-01T00:00:00.000Z', answeredBy: i.answer === 'waiting' ? null : 'rusty',
      answeredAt: i.answer === 'waiting' ? null : '2026-10-02T00:00:00.000Z', archivedAt: i.archived ? '2026-10-02T00:00:00.000Z' : null,
    })),
    // Member content rules: reports on what members post outside the chats
    contentReports: ((f as { contentReports?: FixtureContentReport[] }).contentReports ?? []).map((r) => ({
      id: r.key, kind: r.kind, targetId: r.target, authorId: r.author, reporterId: r.reporter, reason: null, snapshot: 'Fixture',
      createdAt: '2026-10-01T00:00:00.000Z', resolvedAt: r.resolved ? '2026-10-02T00:00:00.000Z' : null,
      resolvedBy: r.resolved ? 'rusty' : null, outcome: r.resolved ? 'dismissed' : null,
    })),
  };
}

interface FixtureContentReport { key: string; kind: ReportKind; target: string; author: string; reporter: string; resolved: boolean }

// Invites to and from other clubs: every incoming invite is for 01/01/2030.
interface FixtureOtherClub {
  key: string;
  name: string;
  /** null: whoever added it has left. */
  addedBy: string | null;
  archived: boolean;
}

interface FixtureInvite {
  key: string;
  direction: InviteDirection;
  club: string;
  chapter: string | null;
  ride: string | null;
  answer: InviteAnswer;
  label: CalendarLabel | null;
  addedBy: string | null;
  archived: boolean;
}

interface FixtureAward {
  key: string;
  kind: string;
  title: string;
  year: number;
  nominationsDays: number;
  votingDays: number;
  archived: boolean;
}

interface FixtureNomination {
  key: string;
  award: string;
  by: string;
  ride: string | null;
  withdrawn: boolean;
}

interface FixtureHistory {
  key: string;
  title: string;
  archived: boolean;
}

interface FixtureHonour {
  key: string;
  member: string | null;
  who: string | null;
  archived: boolean;
}

interface FixtureBuildUpdate {
  key: string;
  bike: string;
  author: string;
  photos: string[];
  takenDown: boolean;
}

interface FixtureListing {
  key: string;
  seller: string;
  kind: string;
  title: string;
  price: number | null;
  photos: string[];
  takenDown: boolean;
}
