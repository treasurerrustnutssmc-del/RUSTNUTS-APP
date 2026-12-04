// What every screen can ask of the club data, whichever source is behind it:
// the demo members in memory, or the live Supabase database.

import { createContext, useContext } from 'react';
import type { AccessLevel } from '../domain/access';
import type { BriefingInput } from '../domain/briefings';
import type { RoadRulesInput } from '../domain/roadRules';
import type { BusInput } from '../domain/bus';
import type { HubInput, RegisterInput } from '../domain/hubs'; // Ride planning extras
import type { CharityInput, SignupInput } from '../domain/charity'; // Charity ride sign-ups
import type { RideInput } from '../domain/newRide'; // Rides made in the app
import type { PastRide, PastRideCursor, RepeatRideAttempt, RepeatRideSource } from '../domain/repeatRide';
import type { CostInput, KmInput } from '../domain/busLog'; // Rusty Bus extras
import type { ActionItemInput, MeetingInput } from '../domain/meetings';
import type { Casting, VoteInput } from '../domain/votes';
import type { CreditInput, DebitInput } from '../domain/ledger'; // Stage 5B
import type { MeetingReportInput } from '../domain/meetingReport';
import type { PickedPdfFile } from './reportPdfFile';
import type { PickedBoardUpload } from './boardFilePick';
import type { BoardFolderRef } from '../domain/boardFiles';
import type { ApprovalInput, DocumentInput, VersionInput } from '../domain/documents'; // Stage 5C
import type {
  Big4Ground, NoticeOutcome, // Big 4 RSVP rules and the 5.5 notice
  BallotChoice,
  Bike,
  BikeRegistration,
  ClubData,
  CrewRole,
  EmergencyContact,
  LedgerCode, // Stage 5B
  AppealOutcome, // Stage 5D
  LicenceClass,
  Member,
  MemberPrivate,
  MemberStatus,
  PaymentDetails,
  PaymentMethod,
  NotificationPrefs, // Lane E: notifications
  PlanStop, // Ride planning extras
  RideCallState, // Ride planning extras
  PositionRole,
  RsvpAnswer,
  ShopOrderStatus,
  Votes,
} from '../domain/types';
// Stage 4
import type { CheckInAt, OpenCheckinInput } from '../domain/attendance';
import type { NoticeInput } from '../domain/notices';
import type { FngOutcome } from '../domain/joining';
// Stage 5D: board and admin
import type { ConductInput } from '../domain/conduct';
import type { MerchInput, OrderInput } from '../domain/merch';
import type { ChapterInput, ContributionInput } from '../domain/national';
import type { ReportInput, RequestInput } from '../domain/audit'; // National Auditor
import type { AddressInput, DesignInput, GarmentInput, PlaceOrderInput, ShippingInput } from '../domain/shop'; // The club shop
import type { PictureInput } from '../domain/shopPictures'; // Shop pictures
import type { PickedMedia } from '../domain/chat';

export class NotAllowedError extends Error {}

/** A new route was saved to the library, but putting it on the ride it was added for was refused. */
export class RouteNotOnRideError extends Error {
  constructor(
    readonly routeId: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ApplicationInput {
  chapterId: string;
  fullName: string;
  roadName: string;
  email: string;
  phone: string;
  introducedBy: string;
  note: string;
  status: Extract<MemberStatus, 'introduced' | 'supporter' | 'family'>;
  bike?: { make: string; model: string; year: number | null } | null;
}

export interface ProfileInput {
  fullName: string;
  roadName: string | null;
  bio: string | null;
  sharePhone: boolean;
}

export type PrivateInput = Pick<MemberPrivate, 'email' | 'phone' | 'licenceExpiry' | 'firstAidExpiry'> & {
  licenceClass: LicenceClass | null;
};

export type BikeInput = Omit<Bike, 'memberId' | 'id'> & { id: string | null };
export type RegoInput = Omit<BikeRegistration, 'bikeId'>;
export type ContactInput = Omit<EmergencyContact, 'memberId' | 'id'> & { id: string | null };

/**
 * A route to add (id null) or change. `gpx` is the GPX file's text, read on the phone before
 * saving; null keeps the route's file and changes only the name, chapter and notes.
 */
export interface RouteInput {
  id: string | null;
  name: string;
  chapterId: string | null;
  notes: string;
  gpx: string | null;
}

export interface ClubContextValue {
  knowledgeShelfSource: import('./knowledgeShelf/controller').KnowledgeSource;
  mode: 'demo' | 'live';
  isDemo: boolean;
  /** True until the first load finishes. */
  loading: boolean;
  data: ClubData;
  me: Member | null;
  level: AccessLevel;
  /** The club's date (Melbourne), moving on at Melbourne midnight and when the app comes back to the front; `data` is settled on it. */
  today: string;
  /** Email of whoever is signed in (live mode). */
  authEmail: string | null;
  /** Signed in with a confirmed email, but hasn't asked to join yet (live mode). */
  needsApplication: boolean;
  /** The club data couldn't be loaded for whoever is signed in (live mode). Retry with refresh(). */
  loadError: string | null;
  /** A refresh failed while data is still on screen (live mode). */
  refreshError: string | null;
  // Lane E: offline
  /** When the data on screen was saved on the phone, while showing that copy after a failed load. */
  savedAt?: string | null;
  // Lane E: notifications
  /** Saves the signed-in member's notification settings. */
  saveNotificationPrefs?: (prefs: NotificationPrefs) => Promise<void>;
  /** The signed-in member's private ride calendar link token; fresh makes a new one and stops the old (live mode only). */
  calendarToken?: (fresh: boolean) => Promise<string>;

  // signing in
  signInAs: (memberId: string | null) => void; // demo only
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Delete my account: deletes the sign-in and the member's own details, keeps the club's records as "Former member", then signs out. */
  deleteMyAccount: () => Promise<void>;
  refresh: (options?: { throwOnError?: boolean }) => Promise<void>;

  // actions
  submitApplication: (input: ApplicationInput) => Promise<void>;
  approveMember: (memberId: string, status: MemberStatus) => Promise<void>;
  // Member content rules (App Store Guideline 1.2)
  /** Records that I agree to the club rules for chats and posts (src/domain/postingRules.ts). */
  acceptPostingRules: () => Promise<void>;
  /** The chapter board pauses a member's app access (approval 'suspended'), or gives it back. */
  suspendAccess: (memberId: string) => Promise<void>;
  restoreAccess: (memberId: string) => Promise<void>;
  /** The member's chapter board or the NEC sets (or, blank, clears) someone else's road name. */
  setRoadName: (memberId: string, roadName: string) => Promise<void>;
  /** Demo only: a removed profile report clears the bio on the demo's own club data. */
  demoClearBio?: (memberId: string) => void;
  declineMember: (memberId: string) => Promise<void>;
  /** `byRequest` records that a step down to Supporter, Legacy or FNG is at the member's own request, which takes the place of a decided 5.5 notice. */
  setMemberStatus: (memberId: string, status: MemberStatus, byRequest?: boolean) => Promise<void>;
  /** Saves profile and (when given) private details together: both or neither. */
  saveProfile: (profile: ProfileInput, priv: PrivateInput | null) => Promise<void>;
  saveBike: (bike: BikeInput, reg: RegoInput) => Promise<void>;
  removeBike: (bikeId: string) => Promise<void>;
  saveContact: (contact: ContactInput) => Promise<void>;
  removeContact: (contactId: string) => Promise<void>;
  appoint: (memberId: string, chapterId: string | null, role: PositionRole) => Promise<void>;
  endPosition: (positionId: string) => Promise<void>;
  /** Your answer to a ride: going, maybe or no. */
  setRsvp: (rideId: string, answer: RsvpAnswer) => Promise<void>;

  // Stage 5: meetings and votes
  /** Saves a new meeting (id null) or changes one; resolves to its id. */
  saveMeeting: (input: MeetingInput) => Promise<string>;
  cancelMeeting: (meetingId: string) => Promise<void>;
  saveMinutes: (meetingId: string, text: string) => Promise<void>;
  /** Sends the draft minutes to members (10.8). */
  shareMinutes: (meetingId: string) => Promise<void>;
  approveMinutes: (meetingId: string) => Promise<void>;
  saveActionItem: (input: ActionItemInput) => Promise<void>;
  setActionDone: (itemId: string, done: boolean) => Promise<void>;
  /** Opens a vote; resolves to its id. */
  openVote: (input: VoteInput) => Promise<string>;
  /** A ballot is final. */
  castBallot: (voteId: string, choice: BallotChoice) => Promise<void>;
  /** On a tie the chair passes a casting vote, or 'decline' to let it fall. */
  closeVote: (voteId: string, casting: Casting | null) => Promise<void>;
  // Stage 4: members and money
  /** Opens a check-in at a ride or meeting. Resolves to the new session's id. */
  openCheckin: (input: OpenCheckinInput) => Promise<string>;
  /** The session's code, for the people running it. */
  checkinCode: (sessionId: string) => Promise<string>;
  /** Checks you in with a typed or scanned code. Resolves to the session's id. */
  checkIn: (code: string) => Promise<string>;
  /** I'm here: at a ride (its check-in opens itself) or an open check-in. A leader confirms it,
   *  unless you confirm check-ins yourself. Resolves to the session's id. */
  askCheckIn: (at: CheckInAt) => Promise<string>;
  /** Confirms (here) or turns down someone's I'm here. */
  answerCheckin: (sessionId: string, memberId: string, here: boolean) => Promise<void>;
  markAttendance: (sessionId: string, memberId: string, present: boolean) => Promise<void>;
  closeCheckin: (sessionId: string) => Promise<void>;
  // Attendance rules and Big 4 rides
  /** Makes a ride a Big 4 (chapterId null = every chapter), or changes its chapter. */
  designateBig4: (rideId: string, chapterId: string | null) => Promise<void>;
  undesignateBig4: (rideId: string) => Promise<void>;
  /** Excuses a member from a check-in with a reason; null or blank clears it. */
  setExemption: (sessionId: string, memberId: string, reason: string | null) => Promise<void>;
  // Big 4 RSVP rules and the 5.5 notice
  /** Excuses a member from 5.4 for one Big 4 on a ground; null clears it. */
  setBig4Waiver: (rideId: string, memberId: string, ground: Big4Ground | null) => Promise<void>;
  /** Gives a member a 5.5 notice. Resolves to its id. */
  giveStatusNotice: (memberId: string, input: NoticeInput) => Promise<string>;
  /** The member's reply; a new one replaces the last. */
  respondToNotice: (noticeId: string, response: string) => Promise<void>;
  closeStatusNotice: (noticeId: string, outcome: NoticeOutcome, note: string) => Promise<void>;
  /** Approves an applicant as `status`, or declines them (null), recording the board's tally. */
  decideApplication: (memberId: string, status: MemberStatus | null, votes: Votes, note: string) => Promise<void>;
  recordFngReview: (memberId: string, atMonths: number, outcome: FngOutcome, votes: Votes, note: string) => Promise<void>;
  setFeeRate: (chapterId: string, fy: number, status: MemberStatus, amountCents: number, dueOn: string) => Promise<void>;
  setPaymentDetails: (details: PaymentDetails) => Promise<void>;
  /** Resolves to how many charges were added. */
  raiseFees: (chapterId: string, fy: number) => Promise<number>;
  /** Records the date of a year's AGM, which starts that club year (fees run AGM to AGM). */
  recordAgm: (heldOn: string) => Promise<void>;
  raiseCharge: (memberId: string, description: string, amountCents: number, dueOn: string) => Promise<void>;
  waiveCharge: (chargeId: string) => Promise<void>;
  claimPayment: (chargeId: string, amountCents: number, paidOn: string, method: PaymentMethod, reference: string) => Promise<void>;
  recordPayment: (chargeId: string, amountCents: number, paidOn: string, method: PaymentMethod, reference: string) => Promise<void>;
  confirmPayment: (paymentId: string) => Promise<void>;
  rejectPayment: (paymentId: string) => Promise<void>;
  /** Puts a member in a spot on a ride's crew (yourself, or anyone if you manage the ride). They are then going. */
  setCrew: (rideId: string, memberId: string, role: CrewRole) => Promise<void>;
  /** Takes a member off a ride's crew (yourself, or anyone if you manage the ride). */
  leaveCrew: (rideId: string, memberId: string) => Promise<void>;
  /**
   * Adds or changes a route in the library (route managers only). Resolves to the route's id.
   * With `rideId`, a new route then goes straight onto that ride; if only that step is refused it
   * throws RouteNotOnRideError, and the route stays in the library.
   */
  saveRoute: (input: RouteInput, rideId?: string) => Promise<string>;
  /** Hides a route from the library and from choosing. Rides that use it keep it. */
  archiveRoute: (routeId: string) => Promise<void>;
  /** Chooses a ride's route, or clears it with null (the ride's crew managers only). */
  setRideRoute: (rideId: string, routeId: string | null) => Promise<void>;
  /** One route's GPX file, for opening in a maps app. Archived routes still read. */
  routeGpx: (routeId: string) => Promise<string>;
  /**
   * Writes or replaces a ride's briefing (its crew managers and its Road Captain only), until the
   * ride day ends. `seen` is the `updatedAt` the editor opened on (null when there was none);
   * refused if someone else has saved since. Also marks the writer's own read.
   */
  saveBriefing: (rideId: string, input: BriefingInput, seen: string | null) => Promise<void>;
  /**
   * Got it: marks the ride's briefing read by you, now. `seen` is the `updatedAt` of the briefing
   * on screen; refused if it has changed since. Works on past and cancelled rides too.
   */
  readBriefing: (rideId: string, seen: string | null) => Promise<void>;
  /**
   * Publishes the next version of the Road Rules (the NEC only). `seen` is the current version
   * number the editor opened on (0 when there were none); refused if someone else has published
   * since. Version 1 always asks everyone to sign.
   */
  publishRoadRules: (input: RoadRulesInput, seen: number) => Promise<void>;
  /**
   * Signs the Road Rules, now. `version` is the number on screen; refused if a newer version has
   * been published since. Signing again while signed moves the date on.
   */
  signRoadRules: (version: number) => Promise<void>;
  /**
   * Books the Rusty Bus; resolves to the new booking's id. It's Booked straight away when a bus
   * manager books or it's a recovery for today or tomorrow, and otherwise waits for a yes.
   */
  bookBus: (input: BusInput) => Promise<string>;
  /** A bus manager's yes or no to a Waiting booking. The reason only counts on a no. */
  decideBus: (bookingId: string, yes: boolean, reason: string) => Promise<void>;
  /** Calls off a Waiting or Booked booking (whoever booked it, its driver or the board). */
  cancelBus: (bookingId: string) => Promise<void>;
  // Rusty Bus extras
  /** Changes a booking's days and details (whoever booked it, or the board). Its status stays. */
  changeBus: (bookingId: string, input: BusInput) => Promise<void>;
  /** Logs the bus keys passing to someone. */
  handBusKeys: (toId: string, note: string) => Promise<void>;
  /** Logs an odometer reading. */
  logBusKm: (input: KmInput) => Promise<void>;
  /** Logs a running cost; litres are rounded to two decimals. */
  logBusCost: (input: CostInput) => Promise<void>;
  /** Strikes out a reading or a cost logged by mistake. */
  strikeBusKm: (id: string) => Promise<void>;
  strikeBusCost: (id: string) => Promise<void>;
  // Ride planning extras
  /** Sets (or with null clears) the range of one of your own bikes, in km. */
  setBikeRange: (bikeId: string, rangeKm: number | null) => Promise<void>;
  /** Writes or replaces a ride's stops. `seen` is the plan's `updatedAt` the editor opened on (null: none). */
  saveRidePlan: (rideId: string, stops: PlanStop[], seen: string | null) => Promise<void>;
  /** Rates a route 1 to 5 stars, or changes your rating. */
  rateRoute: (routeId: string, stars: number, comment: string) => Promise<void>;
  /** Calls a ride Off, Postponed (with an optional new day) or Back on, and posts it in the ride's chat. */
  callRide: (rideId: string, state: RideCallState, reason: string, newDay: string | null) => Promise<void>;
  /** Opens or changes a ride's hub (its crew managers). */
  saveHub: (rideId: string, input: HubInput) => Promise<void>;
  /** Registers you for a ride's hub, or changes your registration. */
  registerHub: (rideId: string, input: RegisterInput) => Promise<void>;
  withdrawHub: (rideId: string) => Promise<void>;
  // Rides made in the app
  /** Makes a ride (no id) or changes a ride made in the app; resolves to the ride's id. */
  saveRide: (input: RideInput, id?: string) => Promise<string>;
  listPastRides: (cursor: PastRideCursor | null) => Promise<PastRide[]>;
  repeatRideSource: (id: string) => Promise<RepeatRideSource>;
  /** Confirmed id before refreshing; retries use the same reviewed attempt. */
  repeatRide: (attempt: RepeatRideAttempt) => Promise<string>;
  /** Calls an app ride off (off true) or puts it back on. */
  setRideCalledOff: (id: string, off: boolean) => Promise<void>;
  /** Takes a calendar ride over: it becomes a ride made in the app, and the calendar sync leaves it alone. */
  takeOverRide: (id: string) => Promise<void>;
  /** Links rides, in this order, as the legs of one trip; one ride or none unlinks. */
  setRideLegs: (rideIds: string[]) => Promise<void>;
  // Charity ride sign-ups
  /** Makes a ride a charity ride, or changes its sign-ups (its crew managers and the Charity Committee). */
  saveCharity: (rideId: string, input: CharityInput) => Promise<void>;
  /** Signs you up to ride or help, or changes your sign-up. */
  signUpCharity: (rideId: string, input: SignupInput) => Promise<void>;
  withdrawCharity: (rideId: string) => Promise<void>;
  /** Public guest reservations use the event's published helper jobs and shared capacity. */
  bookGuestPlace: (rideId: string, input: import('../domain/websiteSignups').WebsiteSignupInput, jobs?: string[]) => Promise<string | void>;
  listGuestCharityEvents: (rideId?: string) => Promise<import('../domain/guestCharity').PublicGuestEvent[]>;
  /** Removes a sign-up that came from the club website (the ride's organisers). */
  removeWebsiteSignup: (id: string) => Promise<void>;
  /** Asks someone to take your crew spot (or trade); resolves to the ask's id. */
  askSwap: (rideId: string, toId: string, note: string) => Promise<string>;
  /** The person asked says yes or no. */
  answerSwap: (swapId: string, yes: boolean) => Promise<void>;
  withdrawSwap: (swapId: string) => Promise<void>;
  // Stage 5B: treasurer
  /** Money in, banked. Resolves to the entry's id. */
  recordCredit: (input: CreditInput) => Promise<string>;
  /** Money out, waiting for two approvals (bank fees are paid straight away). Resolves to the entry's id. */
  recordDebit: (input: DebitInput) => Promise<string>;
  approveDebit: (entryId: string) => Promise<void>;
  payDebit: (entryId: string, paidOn: string) => Promise<void>;
  voidEntry: (entryId: string, reason: string) => Promise<void>;
  /** Puts a confirmed fee payment in the ledger as CR-001. */
  addFeePayment: (paymentId: string) => Promise<void>;
  setOpening: (chapterId: string | null, fy: number, amountCents: number) => Promise<void>;
  setCashFloat: (fy: number, amountCents: number) => Promise<void>;
  saveBudget: (chapterId: string | null, fy: number, lines: Partial<Record<LedgerCode, number>>) => Promise<void>;
  /** Approves a budget by a carried board (or NEC) vote, and locks it (13.4). */
  approveBudget: (chapterId: string | null, fy: number, voteId: string) => Promise<void>;
  reopenBudget: (chapterId: string | null, fy: number) => Promise<void>;
  /** Presents a month's Treasurer's Report to members (13.8). `month` is its first day. */
  presentReport: (month: string) => Promise<void>;
  /** Saves a new Treasurer's Report for a meeting (id null) or changes a draft. Resolves to its id. */
  saveMeetingReport: (id: string | null, input: MeetingReportInput) => Promise<string>;
  /** Presents a meeting report to members (13.8). It's locked from then on. */
  presentMeetingReport: (id: string) => Promise<void>;
  deleteMeetingReport: (id: string) => Promise<void>;
  /** Attaches (or replaces) the treasurer's own PDF on a draft meeting report. */
  attachMeetingReportPdf: (id: string, file: PickedPdfFile) => Promise<void>;
  removeMeetingReportPdf: (id: string) => Promise<void>;
  /** An address that opens a report's attached PDF (a signed one, for ten minutes, when live). */
  meetingReportPdfUrl: (path: string) => Promise<string>;
  // Board files: a folder for every seat, and Club info
  /** Files a picked file or photo in a folder. Resolves to its id. */
  addBoardFile: (folder: BoardFolderRef, file: PickedBoardUpload) => Promise<string>;
  removeBoardFile: (id: string) => Promise<void>;
  /** An address that opens a board file (a signed one, for ten minutes, when live). */
  boardFileUrl: (path: string) => Promise<string>;
  // Stage 5D: board and admin
  /** Writes up a conduct matter on a member's record (6.5, 6.6, 6.9). Resolves to the record's id. */
  recordConduct: (input: ConductInput) => Promise<string>;
  /** Keeps a record past its 12 months for a stated reason, or lets it go again (until null). */
  holdConduct: (recordId: string, until: string | null, reason: string) => Promise<void>;
  removeConduct: (recordId: string) => Promise<void>;
  /** The member's own appeal, inside 7 days (formal) or 14 days of written notice (internal). */
  lodgeAppeal: (recordId: string, grounds: string) => Promise<void>;
  setHearing: (recordId: string, panelIds: string[], hearingOn: string) => Promise<void>;
  decideAppeal: (recordId: string, outcome: AppealOutcome, note: string) => Promise<void>;
  withdrawAppeal: (recordId: string) => Promise<void>;
  /** Proposes an item for the board's yes (CR-005). Resolves to the item's id. */
  proposeMerch: (input: MerchInput) => Promise<string>;
  decideMerch: (itemId: string, yes: boolean, reason: string) => Promise<void>;
  closeMerch: (itemId: string) => Promise<void>;
  orderMerch: (input: OrderInput) => Promise<string>;
  decideOrder: (orderId: string, yes: boolean, reason: string) => Promise<void>;
  /** The treasurer marks an approved order paid; it goes in the ledger as CR-005. Resolves to the entry's id. */
  payOrder: (orderId: string, paidOn: string) => Promise<string>;
  handOver: (orderId: string) => Promise<void>;
  cancelOrder: (orderId: string) => Promise<void>;
  // The club shop (in-app merch ordering, into Chris's Make pipeline)
  /**
   * Sends the cart. Resolves to the order and where it stands: `sent` (Make has it; the invoice is on
   * its way) or `held` (kept in the app; the shop sends it on). A repeat clientRef gets the first order.
   */
  placeShopOrder: (input: PlaceOrderInput) => Promise<{ orderId: string; status: ShopOrderStatus }>;
  /** The buyer while it's held or sent, or the shop before it's paid. */
  cancelShopOrder: (orderId: string) => Promise<void>;
  /** Hide or restore a cancelled order's routine-list entry; history is retained. Shop runners only. */
  setShopOrderArchived: (orderId: string, archived: boolean) => Promise<void>;
  /** The member's own saved delivery address: all four parts, or all empty to clear it. */
  saveDeliveryAddress: (address: AddressInput) => Promise<void>;
  /** A books-keeper marks a sent order paid for the amount received; one CR-005 line in the Club fund. Resolves to the entry's id. */
  payShopOrder: (orderId: string, paidOn: string, cents: number) => Promise<string>;
  /** The shop marks a paid order posted (shipped) or collected (collect). */
  handOverShopOrder: (orderId: string) => Promise<void>;
  /** Checked with the supplier: a paid order is now with them. */
  markShopOrderAtSupplier: (orderId: string) => Promise<void>;
  /** The shop sends a held order to Make again. Resolves to where it stands now. */
  resendShopOrder: (orderId: string) => Promise<ShopOrderStatus>;
  /** Adds (id null) or changes a design. Resolves to its id. */
  setShopDesign: (input: DesignInput) => Promise<string>;
  /** Adds (id null) or changes a garment. Resolves to its id. */
  setShopGarment: (input: GarmentInput) => Promise<string>;
  setShopShipping: (input: ShippingInput) => Promise<void>;
  /** Uploads a product picture (shrunk to a JPEG) for a design or one garment, a colour or any, front or back. */
  addShopPicture: (input: PictureInput, picked: PickedMedia) => Promise<void>;
  /** Takes a product picture out of the shop and clears its upload. */
  removeShopPicture: (pictureId: string) => Promise<void>;
  nameShopRunner: (memberId: string) => Promise<void>;
  unnameShopRunner: (memberId: string) => Promise<void>;
  /** The NEC asks the chapters for a national contribution, split by voting members. Resolves to its id. */
  proposeContribution: (input: ContributionInput) => Promise<string>;
  /** Puts a chapter board's carried or lost vote against the contribution. */
  decideContribution: (contributionId: string, chapterId: string, voteId: string) => Promise<void>;
  withdrawContribution: (contributionId: string) => Promise<void>;
  /** Proposes a new chapter with its plan and founders (11.4). Resolves to the proposal's id. */
  proposeChapter: (input: ChapterInput) => Promise<string>;
  /** Puts the NEC's vote against the proposal. Resolves to the new chapter's id when it carried. */
  settleChapter: (proposalId: string, voteId: string) => Promise<string | null>;
  withdrawChapter: (proposalId: string) => Promise<void>;
  // Stage 5C: document library
  /** Adds a document to the library. Resolves to its id. */
  createDocument: (input: DocumentInput) => Promise<string>;
  /** Publishes the next version. `expected` is the version number the editor opened on (0 for none). Resolves to its id. */
  publishDocumentVersion: (documentId: string, expected: number, input: VersionInput) => Promise<string>;
  recordDocumentApproval: (versionId: string, approval: ApprovalInput) => Promise<void>;
  markDocumentReviewed: (documentId: string) => Promise<void>;
  signDocument: (versionId: string) => Promise<void>;
  /** A version's text. Live loads it on first open and keeps it for the session. */
  loadDocumentBody: (versionId: string) => Promise<string>;
  // The National Auditor (11.8)
  /** The Auditor's written information or correction request to a board or the NEC. Resolves to its id. */
  raiseAuditRequest: (input: RequestInput) => Promise<string>;
  /** That board's (or the NEC's) written answer; it can be updated until the Auditor closes it. */
  answerAuditRequest: (requestId: string, answer: string) => Promise<void>;
  closeAuditRequest: (requestId: string, note: string) => Promise<void>;
  /** Saves a findings report draft (a new one when input.id is null). Resolves to its id. */
  saveAuditReport: (input: ReportInput) => Promise<string>;
  /** Issues a draft to the NEC and every board. Final. */
  issueAuditReport: (reportId: string) => Promise<void>;
  deleteAuditReport: (reportId: string) => Promise<void>;
  /** The Chairman renews the sitting Auditor for twelve months after a fresh two-thirds NEC vote. */
  renewAuditor: () => Promise<void>;

  // Acting in a role, until a date (docs/superpowers/specs/2026-11-15-acting-roles-design.md)
  /** Route 1: a board member records someone acting in an empty seat, from today to `until` (the last acting day). */
  appointActing: (memberId: string, chapterId: string, role: PositionRole, until: string, why: string) => Promise<void>;
  /** Route 2: the holder asks, from their own board seat, for a board member to cover it until a date. */
  requestCover: (positionId: string, memberId: string, until: string, why: string) => Promise<void>;
  /** Route 3: a board member proposes acting that needs a board vote; `coversId` null for an empty seat. */
  requestActing: (memberId: string, chapterId: string, role: PositionRole, coversId: string | null, until: string, why: string) => Promise<void>;
  /** The stand-in, the holder or (before a vote on it) the person who asked closes a request. */
  withdrawActingRequest: (requestId: string) => Promise<void>;
  /** A board member who is neither the stand-in nor the holder confirms a request; the stint starts today. */
  confirmActing: (requestId: string) => Promise<void>;
  /** Moves a stint's last day, keeping its start. */
  setActingUntil: (positionId: string, until: string) => Promise<void>;
  /** Opens the chapter board's vote on a request. Resolves to the vote's id. */
  openActingVote: (requestId: string, quorum: number, closesAt: string, meetingId: string | null) => Promise<string>;
}

export const ClubContext = createContext<ClubContextValue | null>(null);

export function useClub(): ClubContextValue {
  const ctx = useContext(ClubContext);
  if (!ctx) throw new Error('useClub must be used inside ClubProvider');
  return ctx;
}

export const EMPTY_DATA: ClubData = {
  chapters: [],
  members: [],
  privates: [],
  bikes: [],
  registrations: [],
  emergencyContacts: [],
  positions: [],
  rides: [],
  rsvps: [],
  // Stage 5: meetings and votes
  meetings: [],
  actionItems: [],
  votes: [],
  // Stage 4
  checkinSessions: [],
  attendance: [],
  decisions: [],
  feeRates: [],
  charges: [],
  payments: [],
  paymentDetails: [],
  crew: [],
  routes: [],
  rideRoutes: [],
  briefings: [],
  briefingReads: [],
  roadRules: [],
  roadRulesSignoffs: [],
  busBookings: [],
};

/** Oldest motorcycle ever made, to next year's models. The database checks the same range. */
function bikeYearProblem(year: number | null, today: string): string | null {
  if (year === null) return null;
  const latest = Number(today.slice(0, 4)) + 1;
  if (!Number.isInteger(year) || year < 1885 || year > latest) return `Check the year: 1885 to ${latest}.`;
  return null;
}

export function validateBike(bike: Pick<BikeInput, 'make' | 'model' | 'year'>, today: string): string | null {
  if (!bike.make.trim() || !bike.model.trim()) return 'Add the make and model.';
  return bikeYearProblem(bike.year, today);
}

/** The join form's bike is optional, but it's all or nothing. */
export function validateApplicationBike(
  bike: { make: string; model: string; year: number | null } | null,
  today: string,
): string | null {
  if (!bike) return null;
  if (!bike.make.trim() && !bike.model.trim()) {
    return bike.year === null ? null : 'Add the bike’s make and model too, or clear the year.';
  }
  if (!bike.make.trim() || !bike.model.trim()) return 'Add the bike’s make and model, or leave both blank.';
  return bikeYearProblem(bike.year, today);
}

/** The app is for adults (Play target audience 18+, Jeff 3 Nov 2026), Family accounts included. */
export function validateAdult(confirmed: boolean): string | null {
  return confirmed ? null : 'The app is for adults. Turn this on to say you’re 18 or over.';
}

export function validateContact(contact: ContactInput): string | null {
  if (!contact.name.trim() || !contact.phone.trim()) return 'Add their name and number.';
  return null;
}
