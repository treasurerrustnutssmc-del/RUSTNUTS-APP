import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import type { CompositeScreenProps, NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { FeedItem } from '../data/chat/chatContext';
import type { BookmarkMediaRef, BookmarkRef } from '../domain/memberBookmarks';
import type { PickedMedia } from '../domain/chat';
import type { CrewRole, PositionRole } from '../domain/types';
import type { NeedsYouKind } from '../domain/boardLayout';
import type { BoardFolderRef } from '../domain/boardFiles';

/** The part of a member's page to open at (from the Board's Needs-you rows). */
export type MemberFocus = 'ride-ready' | 'contacts';

export type TabParams = {
  Home: undefined;
  Chats: undefined; // Stage 3 (lane B), labelled Chat
  Members: undefined;
  Rides: undefined;
  Board: { focus?: NeedsYouKind } | undefined; // Home's board rows open the Board at the matching list
  Shop: undefined; // labelled Merch: the Discord members' shop, the website shop and in-app gear
  Me: undefined;
};

export type RootParams = {
  // signed out
  Welcome: undefined;
  SignIn: { joining?: boolean } | undefined;
  Join: undefined;
  // waiting for approval
  Pending: undefined;
  // signed in, but the club data couldn't be loaded
  LoadError: undefined;
  // signed in
  Tabs: NavigatorScreenParams<TabParams>;
  MemberDetail: { memberId: string; focus?: MemberFocus };
  Chapters: undefined;
  ChapterDetail: { chapterId: string };
  RideDetail: { rideId: string };
  HomeSafe: { sourceRideId?: string } | undefined;
  RideInTogether: { rideId: string };
  EditProfile: undefined;
  Saved: undefined;
  SavedCollections: undefined | { organize: BookmarkRef & { instanceId: string } } | { chooseFor: string };
  SavedCollection: { collectionId: string };
  MyPlans: undefined;
  MyRideJobs: undefined;
  Availability: undefined;
  SavedMessage: { messageId: string };
  DeleteAccount: undefined; // Delete my account
  AskClub: undefined; // Ask the club, the club assistant
  EditBike: { bikeId?: string };
  BikeMaintenance: undefined;
  ServiceReminders: undefined;
  ChosenReminders: import('../domain/notifications').ReminderEntry;
  BikeMaintenanceBook: { bookId: string; bikeId?: never } | { bikeId: string; bookId?: never };
  BikeMaintenanceEntry: { bookId: string; entryId?: string; completeTaskId?: string };
  BikeMaintenanceTask: { bookId: string; taskId?: string };
  BikeMaintenanceOdometer: { bookId: string };
  BikeMaintenanceExport: { bookId: string };
  MaintenanceCosts: { bookId: string; entryId?: string };
  MaintenanceAttachments: { bookId: string; entryId: string };
  EditContact: { contactId?: string };
  ManageMember: { memberId: string };
  // Stage 5: meetings and votes
  Business: undefined;
  WebsiteApp: undefined; // Website and app, off the Board (21 Nov 2026)
  Meeting: { meetingId: string };
  OtterMinutes: { meetingId: string }; // Draft from Otter: minutes from a meeting's transcript
  OtterGuide: undefined; // the secretary's guide to Draft from Otter
  EditMeeting: { meetingId?: string; chapterId?: string | null } | undefined;
  Vote: { voteId: string };
  // A subject and role they hold as acting opens the vote to end that acting (9.3), a chapter board
  // majority: NewVote finds the stint itself (stintAbout), so there's no flag for it.
  NewVote: { chapterId?: string | null; meetingId?: string; subjectMemberId?: string; subjectRole?: PositionRole } | undefined;
  // ride crew
  PickCrew: { rideId: string; role: CrewRole };
  // ride routes
  Routes: undefined;
  Route: { routeId: string };
  EditRoute: { routeId?: string; rideId?: string } | undefined;
  PickRoute: { rideId: string };
  // ride briefings
  Briefing: { rideId: string };
  RidePreparation: { rideId: string };
  RideDaySheet: { rideId: string };
  RideJobs: { rideId: string };
  AfterRide: { rideId: string };
  LostProperty: { rideId: string };
  AlbumSlideshow: { rideId: string };
  AlbumExport: { rideId: string };
  EditBriefing: { rideId: string };
  PlanRide: { rideId: string };
  CallRide: { rideId: string };
  Hub: { rideId: string };
  EditHub: { rideId: string };
  // Rides made in the app: a new ride, or changing one made in the app
  EditRide: { rideId?: string; nextLegOf?: string; repeatOf?: string } | undefined;
  PastRides: undefined;
  // Rides ridden in legs: linking rides as the legs of one trip
  RideLegs: { rideId: string };
  // Charity ride sign-ups
  Charity: { rideId: string };
  CharityRider: undefined;
  HandbookOpen: { key: string };
  GuestCharity: { rideId?: string; guideIntent?: 'booking' | 'pass' | 'declaration' } | undefined;
  GuestEventPass: { rideId: string };
  GuestMeetupReview: { rideId: string };
  RideParticipation: { rideId: string };
  ParticipationDesk: { rideId: string };
  RideIncidents: { rideId: string };
  EditCharity: { rideId: string };
  AskSwap: { rideId: string };
  // Road Rules sign-off. An older version number opens that version read-only.
  RoadRules: { version?: number } | undefined;
  RideCalendar: undefined;
  EditRoadRules: undefined;
  RoadRulesSignoffs: undefined;
  // The illustrated Road Rules (Chris's draft): the rules one at a time, the diagrams, and one diagram to zoom.
  RoadRulesGuide: undefined;
  RoadRulesRule: { number: number };
  RoadRulesDiagrams: undefined;
  RoadRulesDiagram: { id: string };
  // The Rusty Bus. Book opened from a ride starts with that ride and its days.
  ClubAssets: undefined;
  ClubAsset: { id: string };
  ClubAssetCustody: { id: string | null; action: 'register' | 'rename' | 'appoint' | 'hold' | 'offer' | 'receive' | 'retire' };
  ClubAssetService: { id: string; stream: 'open' | 'closed' | 'work' | 'custody' | 'decisions' };
  Bus: undefined;
  BusBooking: { bookingId: string };
  BookBus: { rideId?: string } | undefined;
  // Rusty Bus extras: changing a booking, the keys and odometer, and the running costs.
  ChangeBus: { bookingId: string };
  BusKeys: undefined;
  BusCosts: undefined;
  // Lane E: live ride
  LiveRide: { rideId: string };
  // Ride replay
  RideReplay: { rideId: string };
  // Stage 4: members and money
  CheckIn: undefined;
  RunCheckin: { sessionId: string };
  OpenMeeting: undefined;
  FngReview: { memberId: string };
  MemberFees: { memberId: string };
  ChapterFees: { chapterId: string };
  // Attendance rules, Big 4 rides and the membership card
  Attendance: { chapterId?: string } | undefined;
  MembershipCard: undefined;
  ChapterAchievements: { memberId: string };
  // Big 4 RSVP rules and the 5.5 notice
  GiveNotice: { memberId: string };
  StatusNotice: { noticeId: string };
  // Stage 3 (lane B): chats and photos
  Chat: { chatId: string; /** Lane E: share in. What was shared, as the starting draft. */ shared?: { text: string; media: PickedMedia[] } };
  NewChat: undefined;
  ChatMute: {chatId:string};
  QuietChatHours: undefined;
  /** Board members and the NEC: a new group, or (with chatId) more people for that group. */
  NewGroup: { chatId?: string } | undefined;
  GroupInfo: { chatId: string };
  /** A board, committee or group chat's topics, and one topic's info (2026-11-24-chat-topics-design.md). */
  Topics: { chatId: string };
  TopicInfo: { chatId: string };
  /** Who has seen a message (anyone's) and who hasn't yet. */
  SeenBy: { chatId: string; messageId: string };
  NewPoll: { chatId: string };
  PollVotes: { chatId: string; messageId: string };
  ChatPeople: { chatId: string };
  ChatReports: undefined;
  /** added: how many just went into the gallery (Add to the gallery comes back here). */
  /** `at` tells two adds of the same count apart, so the list reloads each time. */
  Photos: { added?: number; at?: number } | undefined;
  /** The gallery: rideId starts the album on that ride. */
  /** From a ride wall: the ride, which may be older than the album picker's 30 days. */
  AddToGallery: { rideId?: string; rideTitle?: string; rideStartsAt?: string; draftId?: string; sharedBatchId?: string } | undefined;
  RideWall: { rideId: string };
  MediaViewer: { items?: FeedItem[]; index?: number; saved?: BookmarkMediaRef; galleryId?: string };
  ArchivePhoto: { galleryId: string };
  ArchiveTimeline: { kind: 'ride' | 'entry'; id: string };
  ArchiveOffers: undefined;
  RequestGalleryRemoval: { galleryId: string };
  MyGalleryRemovalRequests: undefined;
  ReviewGalleryRemoval: { reportId: string };
  // Website-and-app task 23: club photos on the website
  WebsitePhotos: undefined;
  PickWebsitePhoto: undefined;
  // Stage 7: social extras
  Birthday: undefined;
  OnThisDay: undefined;
  WhoCanHelp: undefined;
  HelpPosts: undefined;
  LendingLibrary: undefined;
  LendingItem: { id: string; dates?: { pickupOn: string; dueOn: string } };
  LendingDates: undefined;
  MyLendingReservations: undefined;
  LendingReservation: { id: string };
  EditLendingItem: { id?: string };
  MyLoans: undefined;
  LendingLoan: { id: string };
  InformalPlans: undefined;
  InformalPlan: { id: string };
  InformalPlanEdit: { id?: string };
  HelpPostDetail: { id: string };
  HelpPostEdit: { id?: string };
  Mechanic: { mechanicId: string };
  EditMechanic: { mechanicId?: string } | undefined;
  MySkills: undefined;
  SwapSell: undefined;
  Listing: { listingId: string; saved?: boolean };
  EditListing: { listingId?: string } | undefined;
  Builds: undefined;
  BuildThread: { bikeId: string };
  PostBuildUpdate: { bikeId: string };
  History: undefined;
  HistoryYearReport: { year?: number } | undefined;
  EditHistoryEntry: { entryId?: string } | undefined;
  EditHonour: { honourId?: string } | undefined;
  Bragging: undefined;
  Award: { awardId: string };
  Nominate: { awardId: string };
  OpenAward: undefined;
  // Lane E: share in
  ShareIn: { batchId?: string; text?: string; media?: PickedMedia[]; notes?: string[] };
  // Stage 5B: treasurer. A fund is 'club' or a chapter id.
  Treasury: undefined;
  Ledger: { fund: string };
  LedgerEntry: { entryId: string };
  NewEntry: { kind?: 'credit' | 'debit'; fund?: string } | undefined;
  MonthReport: { month: string };
  /** A Treasurer's Report for a meeting; no id starts a new one. */
  MeetingReport: { id?: string } | undefined;
  Budget: { fund: string; fy?: number };
  ClubFinances: undefined;
  ClubSpending: undefined;
  // Stage 5D: conduct records, merch, national contributions and new chapters
  Conduct: { mine?: boolean } | undefined;
  ConductRecord: { recordId: string };
  RecordConduct: { memberId?: string } | undefined;
  MerchItem: { itemId: string };
  MerchOrder: { orderId: string };
  ProposeMerch: undefined;
  // The club shop (in-app merch ordering). justSent: the order was just placed, and where it went.
  ShopDesign: { designId: string };
  ShopCart: undefined;
  ShopCheckout: undefined;
  ShopOrder: { orderId: string; justSent?: 'sent' | 'held' };
  ShopAdmin: undefined;
  /** No designId: a new design. */
  ShopDesignEdit: { designId?: string };
  /** No garmentId: a new garment for the design. */
  ShopGarmentEdit: { designId: string; garmentId?: string };
  ShopShipping: undefined;
  National: undefined;
  Contribution: { contributionId: string };
  ProposeContribution: undefined;
  ChapterProposal: { proposalId: string };
  ProposeChapter: undefined;
  // The National Auditor (11.8). A request can start from one of the checks.
  Audit: undefined;
  AuditRecords: undefined;
  NewAuditRequest: { checkKey?: string } | undefined;
  AuditRequest: { requestId: string };
  AuditReport: { reportId?: string } | undefined;
  // Stage 5C: document library. `version` opens that version instead of the one in force.
  Documents: undefined;
  BoardFiles: { guideRole?: PositionRole } | undefined;
  BoardFolder: { chapterId: string | null; role: PositionRole | null };
  OfficerContinuity: BoardFolderRef;
  OfficerPractice: undefined;
  Document: { id: string; version?: string; saved?: boolean; source?: never } | {id:string;version:string;source:'knowledge';saved?:never};
  KnowledgeShelf: undefined;
  KnowledgeEntry: {entryId:string;expectedRevision:number};
  KnowledgeFile: {fileId:string};
  KnowledgeContribution: undefined | {entryId:string;expectedRevision:number};
  KnowledgeReport: {reportId:string};
  NewDocument: undefined;
  PublishDocument: { id: string };
  DocumentApproval: { versionId: string };
  DocumentSignoffs: { id: string };
  // Sponsors
  Sponsors: undefined;
  // The privacy policy (every level, signed in or not)
  PrivacyPolicy: undefined;
  // The 24/7 crisis and support lines (every level, signed in or not; works offline)
  Support: undefined;
  // The club rules for chats and posts (the gate before the tabs, then a page off Me)
  PostingRules: undefined;
  Feedback: undefined;
  MemberHandbook: undefined;
  MemberHandbookTopic: { page: number };
  CharityGuide: { eventTitle?: string } | undefined;
  CharityGuideTopic: { page: number };
  ClubWords: undefined; // what the club’s words and short role names mean
  PostingRulesGate: undefined;
  EditSponsor: { sponsorId?: string } | undefined;
  // Invites to and from other clubs
  OtherClubs: undefined;
  Invite: { inviteId: string };
  EditInvite: { inviteId?: string } | undefined;
  InviteClub: { rideId: string };
  OtherClub: { clubId: string };
  EditOtherClub: { clubId?: string } | undefined;
};

export type RootScreen<K extends keyof RootParams> = NativeStackScreenProps<RootParams, K>;

export type TabScreen<K extends keyof TabParams> = CompositeScreenProps<
  BottomTabScreenProps<TabParams, K>,
  NativeStackScreenProps<RootParams>
>;
