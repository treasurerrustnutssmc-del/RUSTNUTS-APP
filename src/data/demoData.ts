// Made-up example members for the demo build. Nobody here is a real person.
// Replaced by the live database once Supabase is connected.

// Stage 4
import { melbourneInstant } from '../domain/business';
import { addDays } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import { clubYearLabel, clubYearOf } from '../domain/clubYear';
import { fyOf, receiptNo } from '../domain/fees';
import { readGpx } from '../domain/gpx';
import { noticeRecordFrom } from '../domain/notices';
import { addMonths } from '../domain/profile';
import { standingOf } from '../domain/standing';
import type { Attendance, BusCost, BusCostKind, BusKm, CheckinSession, ClubData, LedgerCode, LedgerEntry, Member, MemberPrivate, MemberStatus, Ride, RideRoute, Route } from '../domain/types';
import { isCredit, monthEnd, monthOf } from '../domain/ledger';
import { dayOrdinal, demoClock, fixed, monthName } from './demoStory';
import { V4_CONSTITUTION } from './demoConstitution';

const member = (m: Partial<Member> & Pick<Member, 'id' | 'chapterId' | 'fullName' | 'status'>): Member => ({
  roadName: null,
  approval: 'approved',
  // Everyone in the demo has agreed to the club rules for chats and posts, except Spanner (the
  // reviewer's persona), who is shown them first.
  postingRulesAcceptedOn: m.id === 'm-spanner' ? null : fixed('2026-10-01'),
  joinedOn: null,
  patchedOn: null,
  fngStartedOn: null,
  bio: null,
  sharePhone: false,
  appliedOn: null,
  onHiatus: false,
  ...m,
});

const priv = (p: Partial<MemberPrivate> & Pick<MemberPrivate, 'memberId'>): MemberPrivate => ({
  email: null,
  phone: null,
  licenceClass: 'full_open',
  licenceExpiry: null,
  firstAidExpiry: null,
  introducedBy: null,
  applicationNote: null,
  ...p,
});

// ---- Made-up routes ----
// Each is a handful of real towns (lat, lng, metres up) joined with in-between points that wander
// a little, as a road does, written out as a GPX file. The summary each route shows is read back
// from that file by the app's own GPX reader, so the demo looks exactly as an uploaded file would.

type Town = [lat: number, lng: number, ele: number];
type Stop = { name: string; lat: number; lng: number };

/** The towns joined up, `between` points on each leg, with a small steady sideways wander. */
function road(towns: Town[], between = 3): Town[] {
  const out: Town[] = [];
  towns.forEach((to, leg) => {
    if (leg === 0) return void out.push(to);
    const from = towns[leg - 1];
    for (let k = 1; k <= between + 1; k++) {
      const t = k / (between + 1);
      const wander = k <= between ? Math.sin(leg * 2.1 + k * 1.7) * 0.006 : 0;
      out.push([
        +(from[0] + (to[0] - from[0]) * t + wander).toFixed(5),
        +(from[1] + (to[1] - from[1]) * t - wander).toFixed(5),
        Math.round(from[2] + (to[2] - from[2]) * t + Math.abs(wander) * 4000),
      ]);
    }
  });
  return out;
}

/** A GPX 1.1 file of stops and one track, as a route planner writes one. */
function gpxFile(name: string, points: Town[], stops: Stop[]): string {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const wpts = stops.map((w) => `  <wpt lat="${w.lat}" lon="${w.lng}"><name>${esc(w.name)}</name></wpt>`);
  const trkpts = points.map(([lat, lng, ele]) => `      <trkpt lat="${lat}" lon="${lng}"><ele>${ele}</ele></trkpt>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Rustnuts demo" xmlns="http://www.topografix.com/GPX/1/1">',
    ...wpts,
    `  <trk><name>${esc(name)}</name><trkseg>`,
    ...trkpts,
    '  </trkseg></trk>',
    '</gpx>',
    '',
  ].join('\n');
}

const DEMO_ROUTES: { route: Omit<Route, 'distanceM' | 'climbM' | 'line' | 'stops' | 'bounds' | 'archivedAt' | 'updatedAt'>; towns: Town[]; stops: Stop[] }[] = [
  {
    route: { id: 'rt-west-loop', name: 'Daylesford breakfast loop', chapterId: 'ch-west',
      notes: 'Out through Bacchus Marsh and Ballan, breakfast in Daylesford, home over Blackwood and Myrniong.' },
    towns: [
      [-37.835, 144.795, 15], [-37.9, 144.661, 15], [-37.8, 144.556, 110], [-37.675, 144.438, 105], [-37.6, 144.226, 430],
      [-37.341, 144.143, 620], [-37.474, 144.304, 520], [-37.618, 144.35, 300], [-37.683, 144.585, 90], [-37.73, 144.66, 70],
      [-37.835, 144.795, 15],
    ],
    stops: [
      { name: 'KSU, Laverton North servo', lat: -37.835, lng: 144.795 },
      { name: 'Fuel, Bacchus Marsh', lat: -37.675, lng: 144.438 },
      { name: 'Breakfast, Daylesford', lat: -37.341, lng: 144.143 },
    ],
  },
  {
    route: { id: 'rt-north-hills', name: 'Kinglake hills', chapterId: 'ch-north',
      notes: 'Tight and steep up the Kinglake range. Watch for gravel on the corners after rain.' },
    towns: [
      [-37.603, 145.097, 150], [-37.512, 145.118, 200], [-37.493, 145.18, 330], [-37.474, 145.225, 520], [-37.522, 145.34, 550],
      [-37.593, 145.27, 200], [-37.64, 145.193, 100], [-37.673, 145.158, 110], [-37.57, 145.105, 170], [-37.603, 145.097, 150],
    ],
    stops: [
      { name: 'Coffee, Whittlesea', lat: -37.512, lng: 145.118 },
      { name: 'Kinglake lookout', lat: -37.522, lng: 145.34 },
      { name: 'Regroup, Hurstbridge', lat: -37.64, lng: 145.193 },
    ],
  },
  {
    route: { id: 'rt-club-run', name: 'Two chapters run', chapterId: null,
      notes: 'From the clubhouse up to Lancefield for lunch, then across to Kilmore and home through the North.' },
    towns: [
      [-37.866, 144.745, 20], [-37.745, 144.735, 70], [-37.627, 144.719, 180], [-37.577, 144.727, 200], [-37.465, 144.678, 400],
      [-37.351, 144.743, 470], [-37.278, 144.733, 480], [-37.296, 144.953, 400], [-37.416, 144.978, 300], [-37.6, 144.943, 170],
    ],
    stops: [
      { name: 'Regroup, Sunbury', lat: -37.577, lng: 144.727 },
      { name: 'Lunch, Lancefield', lat: -37.278, lng: 144.733 },
      { name: 'Finish, Craigieburn', lat: -37.6, lng: 144.943 },
    ],
  },
  {
    route: { id: 'rt-murray', name: 'Murray run', chapterId: null,
      notes: 'A weekender: up the Hume to Albury, along the river to Echuca for the night, home through Bendigo.' },
    towns: [
      [-37.835, 144.795, 15], [-37.03, 145.14, 300], [-36.55, 145.98, 180], [-36.12, 146.89, 160], [-36.08, 146.92, 160],
      [-36.0, 146.4, 150], [-36.02, 145.6, 110], [-36.11, 144.76, 95], [-36.14, 144.75, 95], [-36.76, 144.28, 220],
      [-37.4, 144.55, 480], [-37.835, 144.795, 15],
    ],
    stops: [
      { name: 'Fuel, Seymour', lat: -37.03, lng: 145.14 },
      { name: 'Lunch, Albury', lat: -36.08, lng: 146.92 },
      { name: 'Overnight, Echuca', lat: -36.14, lng: 144.75 },
    ],
  },
  {
    route: { id: 'rt-coorong', name: 'Coorong and back', chapterId: null,
      notes: 'Three days: the Great Ocean Road to Mount Gambier, up the Coorong to Meningie, home through Horsham.' },
    towns: [
      [-37.835, 144.795, 15], [-38.34, 143.59, 120], [-38.38, 142.48, 20], [-37.83, 140.78, 60], [-36.83, 139.85, 10],
      [-35.69, 139.34, 10], [-36.32, 140.97, 90], [-36.71, 142.2, 140], [-37.28, 143.85, 450], [-37.835, 144.795, 15],
    ],
    stops: [
      { name: 'Overnight, Mount Gambier', lat: -37.83, lng: 140.78 },
      { name: 'Overnight, Meningie', lat: -35.69, lng: 139.34 },
      { name: 'Fuel, Horsham', lat: -36.71, lng: 142.2 },
    ],
  },
];

/** Each demo route's GPX file, by route id. The demo hands these out as `routeGpx`. */
export const DEMO_ROUTE_GPX: Record<string, string> = Object.fromEntries(
  DEMO_ROUTES.map((d) => [d.route.id, gpxFile(d.route.name, road(d.towns), d.stops)]),
);

const demoRoutes: Omit<Route, 'updatedAt'>[] = DEMO_ROUTES.map(({ route }) => {
  const summary = readGpx(DEMO_ROUTE_GPX[route.id]);
  if (typeof summary === 'string') throw new Error(`Demo route ${route.name}: ${summary}`);
  const { name: _fileName, ...shape } = summary; // the route keeps its own name
  return { ...route, ...shape, archivedAt: null };
});

/** The people you can "view as" in the demo, one per access level. */
export const DEMO_PERSONAS = [
  { level: 'public', memberId: null, label: 'Public', blurb: 'Not signed in' },
  { level: 'pending', memberId: 'm-dylan', label: 'Applicant', blurb: 'Dylan, waiting on approval' },
  { level: 'family', memberId: 'm-kerry', label: 'Family', blurb: 'Kerry, Diesel’s partner' },
  { level: 'member', memberId: 'm-spanner', label: 'Member', blurb: 'Spanner, West Tail Gunner' },
  { level: 'board', memberId: 'm-torque', label: 'Board', blurb: 'Torque, West Secretary' },
  { level: 'national', memberId: 'm-rusty', label: 'National', blurb: 'Rusty, West President and NEC Chair' },
  { level: 'member', memberId: 'm-ace', label: 'Auditor', blurb: 'Ace, North Officer and National Auditor' },
] as const;

// Lane E: live ride
/**
 * A made-up ride that's always on now (started an hour ago, ends in three), so live mode can be
 * shown. It never starts before Melbourne midnight, so in the first hour of the day it is still
 * today's ride.
 */
export function demoTodayRide(now: Date): Ride {
  const hour = 3600_000;
  const hourBack = new Date(now.getTime() - hour).toISOString();
  const midnight = melbourneInstant(melbourneDate(now.toISOString()), '00:00')!;
  return {
    id: 'r-today',
    title: 'Today’s coffee run (demo)',
    startsAt: hourBack > midnight ? hourBack : midnight,
    endsAt: new Date(now.getTime() + 3 * hour).toISOString(),
    allDay: false,
    location: 'BP Ravenhall',
    notes: 'A made-up ride for trying out live ride mode.',
    category: 'west',
    cancelledAt: null,
    source: 'feed',
    website: true,
  };
}

/**
 * Ride comms bubbles: a second made-up ride on now, a whole-club one that started two hours ago, so
 * two bubbles (two rides' comms at once) can be seen. Home's live ride stays the coffee run (it
 * started last).
 */
export function demoTodayClubRide(now: Date): Ride {
  const hour = 3600_000;
  const back = new Date(now.getTime() - 2 * hour).toISOString();
  const midnight = melbourneInstant(melbourneDate(now.toISOString()), '00:00')!;
  return {
    id: 'r-today-club',
    title: 'Toy run (demo)',
    startsAt: back > midnight ? back : midnight,
    endsAt: new Date(now.getTime() + 2 * hour).toISOString(),
    allDay: false,
    location: 'Melton Toyota',
    notes: 'A made-up whole-club ride, on at the same time as the coffee run.',
    category: 'club',
    cancelledAt: null,
    source: 'feed',
    website: true,
  };
}

// The Road Rules' sample text (see below).
const RULES_SAMPLE = `# Sample Road Rules (demo only)

A made-up sample to show how the Road Rules look in the app. It is not the club’s text: the NEC publishes the real Road Rules.

# Who’s in charge on the road
The Road Captain (RC) leads the ride and makes the safety calls. When the RC can’t, the call passes in this order: Road Captain, Sergeant-at-Arms, Vice President, President, then the NEC (constitution 7.6).
- Follow a safety direction straight away. Talk it over at the next stop, not on the road.
- The RC may vary a procedure for one ride because of safety, traffic, weather, road conditions or operational need (7.10). They say so at the briefing.

# Before the ride
- Be at the meeting point fuelled up, with time to spare before KSU (kickstands up).
- Come to the briefing. Know the route, the stops and who the Tail Gunner is.

# On the road
- The RC leads. Nobody passes the RC.
- On open roads, ride in a staggered formation: two seconds behind the rider directly ahead of you, one second behind the rider beside you.
- Go to single file through towns, on bends, at roadworks and whenever the RC signals it.
- No overtaking within the group. Keep your place unless the RC moves you.
- The Tail Gunner (TG) rides at the back and stays there. If you stop, the TG stops with you.
- Ride your own ride. If the pace is too quick, drop back and tell the TG at the next stop.

Safety first, then the ride, then the coffee.`;

// The club shop's sizes and the website shop's artwork (see below).
const TEE_SIZES = ['S', 'M', 'L', 'XL', '2XL', '3XL'];
const SITE_SHOP = 'https://www.rustnutssmc.com.au/shop';

/**
 * The whole demo club as it stands at `now`. Everything that follows today is counted from that one
 * instant (fixed history stays as written), so a fresh club is built for each demo session and two
 * parts of it never disagree about the day.
 */
export function buildDemoData(now: Date): ClubData {
  const clock = demoClock(now);
  // The story: written for the week of Sun 25/10/2026 and moved on by whole weeks to today's week,
  // so weekdays and Melbourne clock times hold (d() for a date, t() for an instant).
  const { d, t } = clock;

  // Words generated from the moved dates, so they can never disagree with them.
  const boardMeetingAt = t('2026-11-04T08:30:00.000Z');
  const boardMeetingDay = melbourneDate(boardMeetingAt);
  const patchVoteClosesAt = t('2026-11-04T08:00:00.000Z');
  const throttleFngFrom = d('2026-01-17');
  const generalMeetingAt = t('2026-10-14T08:30:00.000Z');
  const northMeetingAt = t('2026-09-16T09:30:00.000Z');
  const nextGeneralMeetingAt = t('2026-11-11T08:30:00.000Z');

  /**
   * North coffee and curves: the one ride counted from today, not moved with the story, so there's
   * always a ride six days out with no Tail Gunner and crew managers see the "Crew needed" tag
   * whatever the date. 9 am to 2 pm Melbourne, both always real times.
   */
  const coffeeDay = addDays(clock.today, 6);
  const coffeeStarts = melbourneInstant(coffeeDay, '09:00')!;
  const coffeeEnds = melbourneInstant(coffeeDay, '14:00')!;

  // When each library route was last changed: story instants, moved with the rest.
  const routeUpdatedAt: Record<string, string> = {
    'rt-west-loop': t('2026-10-18T09:00:00.000Z'),
    'rt-north-hills': t('2026-10-12T09:00:00.000Z'),
    'rt-club-run': t('2026-10-05T09:00:00.000Z'),
    'rt-murray': t('2026-04-02T09:00:00.000Z'),
    'rt-coorong': t('2026-02-20T09:00:00.000Z'),
  };

  const data: ClubData = {
    chapters: [
      { id: 'ch-west', slug: 'west', name: 'West', area: 'Western Melbourne', state: 'VIC' },
      { id: 'ch-north', slug: 'north', name: 'North', area: 'Northern Melbourne', state: 'VIC' },
    ],

    members: [
      // West
      member({ id: 'm-rusty', chapterId: 'ch-west', fullName: 'Gary Kowalski', roadName: 'Rusty', status: 'full', joinedOn: fixed('2019-05-11'), patchedOn: fixed('2020-04-18'), sharePhone: true, bio: 'Founding member. If it has two wheels and leaks oil, I want it.' }),
      member({ id: 'm-torque', chapterId: 'ch-west', fullName: 'Tania Walsh', roadName: 'Torque', status: 'full', joinedOn: fixed('2020-02-08'), patchedOn: fixed('2021-02-20') }),
      member({ id: 'm-diesel', chapterId: 'ch-west', fullName: 'Dean Mercer', roadName: 'Diesel', status: 'full', joinedOn: fixed('2019-09-14'), patchedOn: fixed('2020-09-26'), sharePhone: true }),
      member({ id: 'm-sparks', chapterId: 'ch-west', fullName: 'Lisa Romano', roadName: 'Sparks', status: 'full', joinedOn: fixed('2021-06-05'), patchedOn: fixed('2022-06-18'), sharePhone: true }),
      member({ id: 'm-gravel', chapterId: 'ch-west', fullName: 'Brett Hughes', roadName: 'Gravel', status: 'full', joinedOn: fixed('2020-11-21'), patchedOn: fixed('2021-11-27') }),
      member({ id: 'm-spanner', chapterId: 'ch-west', fullName: 'Mick Doherty', roadName: 'Spanner', status: 'full', joinedOn: fixed('2022-03-12'), patchedOn: fixed('2023-03-25'), sharePhone: true, bio: 'Tail Gunner. Carries the first aid kit and the cable ties.' }),
      member({ id: 'm-chook', chapterId: 'ch-west', fullName: 'Shane Fitzgerald', roadName: 'Chook', status: 'full', joinedOn: fixed('2022-08-20'), patchedOn: fixed('2023-09-02') }),
      member({ id: 'm-throttle', chapterId: 'ch-west', fullName: 'Nikki Barnes', roadName: 'Throttle', status: 'fng', joinedOn: d('2025-12-13'), fngStartedOn: throttleFngFrom, sharePhone: true }),
      member({ id: 'm-patches', chapterId: 'ch-west', fullName: 'Paul Nguyen', roadName: 'Patches', status: 'supporter', joinedOn: fixed('2024-04-06') }),
      member({ id: 'm-kerry', chapterId: 'ch-west', fullName: 'Kerry Mercer', status: 'family', joinedOn: fixed('2021-01-16') }),
      member({ id: 'm-rooster', chapterId: 'ch-west', fullName: 'Rob Kennedy', roadName: 'Rooster', status: 'legacy', joinedOn: fixed('2019-06-15'), patchedOn: fixed('2020-01-18'), bio: 'Patched in 2020. Moved on in 2025, still drops in for a beer.' }),
      // North
      member({ id: 'm-smokey', chapterId: 'ch-north', fullName: 'Steve Brennan', roadName: 'Smokey', status: 'full', joinedOn: fixed('2023-01-28'), patchedOn: fixed('2024-02-10'), sharePhone: true }),
      member({ id: 'm-jet', chapterId: 'ch-north', fullName: 'Jodie Harper', roadName: 'Jet', status: 'full', joinedOn: fixed('2023-02-25'), patchedOn: fixed('2024-03-09'), sharePhone: true }),
      member({ id: 'm-crank', chapterId: 'ch-north', fullName: 'Craig Morrison', roadName: 'Crank', status: 'full', joinedOn: fixed('2023-04-15'), patchedOn: fixed('2024-05-04') }),
      member({ id: 'm-ace', chapterId: 'ch-north', fullName: 'Aaron Delaney', roadName: 'Ace', status: 'full', joinedOn: fixed('2024-01-20'), patchedOn: fixed('2025-02-01'), sharePhone: true }),
      member({ id: 'm-ratchet', chapterId: 'ch-north', fullName: 'Ray Simmons', roadName: 'Ratchet', status: 'nomad', joinedOn: fixed('2023-03-11'), patchedOn: fixed('2024-03-23'), bio: 'Moved to the Sunshine Coast in 2025. Phones in to North meetings.' }),
      member({ id: 'm-lefty', chapterId: 'ch-north', fullName: 'Luke Carter', roadName: 'Lefty', status: 'fng', joinedOn: d('2026-04-18'), fngStartedOn: d('2026-07-25') }),
      member({ id: 'm-ben', chapterId: 'ch-north', fullName: 'Ben Whitfield', status: 'introduced', joinedOn: d('2026-09-26') }),
      // Waiting for approval
      member({ id: 'm-dylan', chapterId: 'ch-west', fullName: 'Dylan Pryce', status: 'introduced', approval: 'pending', appliedOn: d('2026-10-21') }),
      member({ id: 'm-josh', chapterId: 'ch-north', fullName: 'Josh Tran', status: 'family', approval: 'pending', appliedOn: d('2026-10-23') }),
    ],

    privates: [
      priv({ memberId: 'm-rusty', email: 'rusty@example.com', phone: '0412 555 100', licenceExpiry: d('2029-06-30') }),
      priv({ memberId: 'm-torque', email: 'torque@example.com', phone: '0423 555 214', licenceExpiry: d('2027-09-03') }),
      priv({ memberId: 'm-diesel', email: 'diesel@example.com', phone: '0438 555 377', licenceExpiry: d('2028-05-19'), firstAidExpiry: d('2027-02-11') }),
      priv({ memberId: 'm-sparks', email: 'sparks@example.com', phone: '0401 555 468', licenceExpiry: d('2030-01-08') }),
      priv({ memberId: 'm-gravel', email: 'gravel@example.com', phone: '0415 555 592', licenceExpiry: d('2026-11-15') }),
      priv({ memberId: 'm-spanner', email: 'spanner@example.com', phone: '0427 555 603', licenceExpiry: d('2028-02-14'), firstAidExpiry: d('2027-07-01') }),
      priv({ memberId: 'm-chook', email: 'chook@example.com', phone: '0433 555 719', licenceExpiry: null }),
      priv({ memberId: 'm-throttle', email: 'throttle@example.com', phone: '0409 555 826', licenceClass: 'probationary_open', licenceExpiry: d('2027-01-30') }),
      priv({ memberId: 'm-patches', email: 'patches@example.com', phone: '0419 555 937', licenceExpiry: d('2028-08-22') }),
      priv({ memberId: 'm-kerry', email: 'kerry@example.com', phone: '0402 555 048', licenceClass: null }),
      priv({ memberId: 'm-smokey', email: 'smokey@example.com', phone: '0414 555 151', licenceExpiry: d('2027-12-01') }),
      priv({ memberId: 'm-jet', email: 'jet@example.com', phone: '0425 555 262', licenceExpiry: d('2029-03-17') }),
      priv({ memberId: 'm-crank', email: 'crank@example.com', phone: '0436 555 373', licenceExpiry: d('2027-06-09'), firstAidExpiry: d('2026-11-20') }),
      priv({ memberId: 'm-ace', email: 'ace@example.com', phone: '0447 555 484', licenceExpiry: d('2028-10-30') }),
      priv({ memberId: 'm-ratchet', email: 'ratchet@example.com', phone: '0458 555 595', licenceExpiry: d('2027-04-12') }),
      priv({ memberId: 'm-lefty', email: 'lefty@example.com', phone: '0469 555 606', licenceClass: 'probationary_open', licenceExpiry: d('2027-07-25') }),
      priv({ memberId: 'm-ben', email: 'ben@example.com', phone: '0470 555 717', licenceExpiry: d('2028-01-04') }),
      priv({ memberId: 'm-dylan', email: 'dylan@example.com', phone: '0481 555 828', licenceExpiry: d('2029-02-19'), introducedBy: 'Spanner', applicationNote: 'Been riding with the West crew for a few months. Ride a 2019 Street Bob.' }),
      priv({ memberId: 'm-josh', email: 'josh@example.com', phone: '0492 555 939', licenceClass: null, introducedBy: 'Jet', applicationNote: "Jet's partner. Keen to see ride days and come along to the family BBQs." }),
    ],

    bikes: [
      { id: 'b-1', memberId: 'm-rusty', make: 'Harley-Davidson', model: 'Road King', year: 2014, nickname: 'The Barge', isProject: false, rangeKm: 320 },
      { id: 'b-2', memberId: 'm-torque', make: 'Triumph', model: 'Bonneville T120', year: 2019, nickname: 'Bonnie', isProject: false },
      { id: 'b-3', memberId: 'm-diesel', make: 'Harley-Davidson', model: 'Street Glide', year: 2017, nickname: 'Midnight', isProject: false, rangeKm: 300 },
      { id: 'b-4', memberId: 'm-sparks', make: 'Indian', model: 'Scout Bobber', year: 2021, nickname: null, isProject: false },
      { id: 'b-5', memberId: 'm-gravel', make: 'Harley-Davidson', model: 'Fat Boy', year: 2012, nickname: 'Tank', isProject: false },
      { id: 'b-6', memberId: 'm-spanner', make: 'Harley-Davidson', model: 'Softail Slim', year: 2016, nickname: 'Old Faithful', isProject: false, rangeKm: 230 },
      { id: 'b-7', memberId: 'm-spanner', make: 'Honda', model: 'CB750', year: 1978, nickname: 'The Resurrection', isProject: true },
      { id: 'b-8', memberId: 'm-chook', make: 'Yamaha', model: 'XVS1300', year: 2010, nickname: null, isProject: false, rangeKm: 280 },
      { id: 'b-9', memberId: 'm-throttle', make: 'Kawasaki', model: 'Vulcan S', year: 2020, nickname: 'Little Red', isProject: false, rangeKm: 180 },
      { id: 'b-10', memberId: 'm-patches', make: 'BMW', model: 'R1200GS', year: 2015, nickname: null, isProject: false },
      { id: 'b-11', memberId: 'm-smokey', make: 'Harley-Davidson', model: 'Heritage Classic', year: 2018, nickname: 'Smoke Signal', isProject: false },
      { id: 'b-12', memberId: 'm-jet', make: 'Harley-Davidson', model: 'Sport Glide', year: 2022, nickname: null, isProject: false },
      // Stage 7: a second project bike, for the demo's garage build threads.
      { id: 'b-20', memberId: 'm-diesel', make: 'BSA', model: 'A65 Lightning', year: 1968, nickname: 'Lazarus', isProject: true },
      { id: 'b-13', memberId: 'm-crank', make: 'Victory', model: 'Cross Country', year: 2013, nickname: 'Big Vic', isProject: false },
      { id: 'b-14', memberId: 'm-ace', make: 'Triumph', model: 'Speed Triple', year: 2019, nickname: null, isProject: false },
      { id: 'b-15', memberId: 'm-ratchet', make: 'Harley-Davidson', model: 'Electra Glide', year: 2011, nickname: 'The Lounge', isProject: false },
      { id: 'b-16', memberId: 'm-lefty', make: 'Royal Enfield', model: 'Interceptor 650', year: 2023, nickname: null, isProject: false },
      { id: 'b-17', memberId: 'm-ben', make: 'Honda', model: 'Rebel 1100', year: 2022, nickname: null, isProject: false },
      { id: 'b-18', memberId: 'm-dylan', make: 'Harley-Davidson', model: 'Street Bob', year: 2019, nickname: null, isProject: false },
    ],

    registrations: [
      { bikeId: 'b-1', rego: '1RN 7GK', regoExpiry: d('2027-03-02') },
      { bikeId: 'b-2', rego: '2TW 4BN', regoExpiry: d('2027-01-14') },
      { bikeId: 'b-3', rego: '9DM 3MN', regoExpiry: d('2026-11-19') },
      { bikeId: 'b-4', rego: '4LR 8SB', regoExpiry: d('2027-05-20') },
      { bikeId: 'b-5', rego: '6BH 1FT', regoExpiry: d('2026-10-12') },
      { bikeId: 'b-6', rego: '3MD 5SS', regoExpiry: d('2026-11-08') },
      { bikeId: 'b-8', rego: '7SF 2XV', regoExpiry: d('2027-04-02') },
      { bikeId: 'b-9', rego: '5NB 6VS', regoExpiry: d('2027-02-27') },
      { bikeId: 'b-10', rego: '8PN 9GS', regoExpiry: d('2027-08-15') },
      { bikeId: 'b-11', rego: '1SB 4HC', regoExpiry: d('2027-06-03') },
      { bikeId: 'b-12', rego: '2JH 7SG', regoExpiry: d('2027-03-29') },
      { bikeId: 'b-13', rego: '3CM 1VX', regoExpiry: d('2026-12-18') },
      { bikeId: 'b-14', rego: '4AD 8ST', regoExpiry: d('2027-09-10') },
      { bikeId: 'b-15', rego: '772 RAY', regoExpiry: d('2027-02-05') },
      { bikeId: 'b-16', rego: '6LC 2IE', regoExpiry: d('2027-07-25') },
      { bikeId: 'b-17', rego: '7BW 3HR', regoExpiry: d('2027-09-26') },
      { bikeId: 'b-18', rego: '8DP 4SB', regoExpiry: d('2027-05-01') },
    ],

    emergencyContacts: [
      { id: 'e-1', memberId: 'm-rusty', name: 'Debbie Kowalski', relationship: 'Wife', phone: '0412 555 101' },
      { id: 'e-2', memberId: 'm-torque', name: 'Mark Walsh', relationship: 'Husband', phone: '0423 555 215' },
      { id: 'e-3', memberId: 'm-diesel', name: 'Kerry Mercer', relationship: 'Partner', phone: '0402 555 048' },
      { id: 'e-4', memberId: 'm-sparks', name: 'Anthony Romano', relationship: 'Brother', phone: '0401 555 469' },
      { id: 'e-5', memberId: 'm-gravel', name: 'Sue Hughes', relationship: 'Mum', phone: '0415 555 593' },
      { id: 'e-6', memberId: 'm-spanner', name: 'Jen Doherty', relationship: 'Wife', phone: '0427 555 604' },
      { id: 'e-7', memberId: 'm-throttle', name: 'Carol Barnes', relationship: 'Mum', phone: '0409 555 827' },
      { id: 'e-8', memberId: 'm-smokey', name: 'Michelle Brennan', relationship: 'Wife', phone: '0414 555 152' },
      { id: 'e-9', memberId: 'm-jet', name: 'Josh Tran', relationship: 'Partner', phone: '0492 555 939' },
      { id: 'e-10', memberId: 'm-crank', name: 'Helen Morrison', relationship: 'Wife', phone: '0436 555 374' },
      { id: 'e-11', memberId: 'm-ace', name: 'Rob Delaney', relationship: 'Dad', phone: '0447 555 485' },
      { id: 'e-12', memberId: 'm-ratchet', name: 'Donna Simmons', relationship: 'Wife', phone: '0458 555 596' },
      { id: 'e-13', memberId: 'm-lefty', name: 'Amy Carter', relationship: 'Sister', phone: '0469 555 607' },
    ],

    positions: [
      { id: 'p-1', memberId: 'm-rusty', chapterId: 'ch-west', role: 'president', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-2', memberId: 'm-rusty', chapterId: null, role: 'nec_chair', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-3', memberId: 'm-torque', chapterId: 'ch-west', role: 'secretary', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-4', memberId: 'm-diesel', chapterId: 'ch-west', role: 'road_captain', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-5', memberId: 'm-sparks', chapterId: 'ch-west', role: 'treasurer', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-6', memberId: 'm-gravel', chapterId: 'ch-west', role: 'sergeant_at_arms', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-7', memberId: 'm-spanner', chapterId: 'ch-west', role: 'tail_gunner', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-8', memberId: 'm-chook', chapterId: 'ch-west', role: 'officer', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-9', memberId: 'm-smokey', chapterId: 'ch-north', role: 'president', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-10', memberId: 'm-jet', chapterId: 'ch-north', role: 'vice_president', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-11', memberId: 'm-crank', chapterId: 'ch-north', role: 'road_captain', startedOn: fixed('2025-08-16'), endedOn: null },
      { id: 'p-12', memberId: 'm-ace', chapterId: 'ch-north', role: 'officer', startedOn: fixed('2025-08-16'), endedOn: null },
      // The club's history: made-up founders and past office holders for the hall of fame.
      { id: 'p-13', memberId: 'm-rusty', chapterId: null, role: 'founder', startedOn: fixed('2019-03-09'), endedOn: null },
      { id: 'p-14', memberId: 'm-torque', chapterId: null, role: 'founder', startedOn: fixed('2019-03-09'), endedOn: null },
      { id: 'p-15', memberId: 'm-torque', chapterId: 'ch-west', role: 'president', startedOn: fixed('2019-03-09'), endedOn: fixed('2023-08-19') },
      { id: 'p-16', memberId: 'm-diesel', chapterId: 'ch-west', role: 'president', startedOn: fixed('2023-08-19'), endedOn: fixed('2025-08-16') },
      { id: 'p-17', memberId: 'm-gravel', chapterId: 'ch-west', role: 'treasurer', startedOn: fixed('2019-03-09'), endedOn: fixed('2021-08-21') },
    ],
    // Made-up rides, spread over the website's five colours. Times are Melbourne local, as instants,
    // moved on with the story so each ride stays on its weekday at its clock time.
    rides: [
      { id: 'r-1', title: 'West breakfast run', startsAt: t('2026-11-07T21:30:00.000Z'), endsAt: t('2026-11-08T01:00:00.000Z'), allDay: false,
        location: 'Caltex Laverton North', notes: 'KSU 8:30. Breakfast at Daylesford, home by lunch.', category: 'west', cancelledAt: null, source: 'feed', website: true },
      // Six days out, 9 am to 2 pm Melbourne, so it always needs crew soon.
      { id: 'r-2', title: 'North coffee and curves', startsAt: coffeeStarts, endsAt: coffeeEnds, allDay: false,
        location: 'Kilmore Bakery', notes: 'Up through Pyalong and back via Lancefield.', category: 'north', cancelledAt: null, source: 'feed', website: true },
      { id: 'r-3', title: 'Toy Run (Non-Nuts)', startsAt: t('2026-11-28T23:00:00.000Z'), endsAt: null, allDay: false,
        location: 'Werribee Racecourse', notes: 'Another club’s charity run. Bring a wrapped toy.', category: 'non_nuts', cancelledAt: null, source: 'feed', website: true },
      { id: 'r-4', title: 'Rustnuts club lunch ride', startsAt: t('2026-12-05T23:00:00.000Z'), endsAt: t('2026-12-06T06:00:00.000Z'), allDay: false,
        location: 'Clubhouse, Williams Landing', notes: 'Both chapters. Lunch and the raffle after.', category: 'club', cancelledAt: null,
        source: 'app', website: true },
      { id: 'r-5', title: 'West twisties', startsAt: t('2026-12-12T22:00:00.000Z'), endsAt: null, allDay: false,
        location: 'Bacchus Marsh McDonald’s', notes: null, category: 'west', cancelledAt: t('2026-10-19T03:00:00.000Z'), source: 'feed', website: true },
      { id: 'r-6', title: 'Ride for Kids (supported)', startsAt: t('2027-01-16T23:00:00.000Z'), endsAt: null, allDay: false,
        location: 'Geelong Waterfront', notes: 'Supporting a mate’s club. Rusty Bus on recovery.', category: 'supported', cancelledAt: null, source: 'feed', website: true },
      { id: 'r-7', title: 'Big 4: Phillip Island weekend', startsAt: t('2027-01-29T13:00:00.000Z'), endsAt: t('2027-01-31T13:00:00.000Z'), allDay: true,
        location: 'Phillip Island', notes: 'Two nights. Book your own room.', category: 'club', cancelledAt: null, source: 'feed', website: true },
      { id: 'r-8', title: 'North night ride', startsAt: t('2027-02-13T08:00:00.000Z'), endsAt: null, allDay: false,
        location: 'Wallan servo', notes: null, category: 'north', cancelledAt: null, source: 'feed', website: true },
    ],
    rsvps: [
      { rideId: 'r-1', memberId: 'm-rusty', answer: 'going', updatedAt: t('2026-10-20T08:00:00.000Z') },
      { rideId: 'r-1', memberId: 'm-spanner', answer: 'going', updatedAt: t('2026-10-20T09:00:00.000Z') },
      { rideId: 'r-1', memberId: 'm-gravel', answer: 'maybe', updatedAt: t('2026-10-21T09:00:00.000Z') },
      { rideId: 'r-1', memberId: 'm-throttle', answer: 'going', updatedAt: t('2026-10-21T10:00:00.000Z') },
      { rideId: 'r-1', memberId: 'm-diesel', answer: 'going', updatedAt: t('2026-10-21T11:00:00.000Z') },
      { rideId: 'r-1', memberId: 'm-chook', answer: 'going', updatedAt: t('2026-10-21T12:00:00.000Z') },
      { rideId: 'r-2', memberId: 'm-crank', answer: 'going', updatedAt: t('2026-10-22T09:00:00.000Z') },
      { rideId: 'r-2', memberId: 'm-smokey', answer: 'going', updatedAt: t('2026-10-22T10:00:00.000Z') },
      { rideId: 'r-2', memberId: 'm-jet', answer: 'going', updatedAt: t('2026-10-22T11:00:00.000Z') },
      { rideId: 'r-4', memberId: 'm-rusty', answer: 'going', updatedAt: t('2026-10-22T12:00:00.000Z') },
      { rideId: 'r-4', memberId: 'm-crank', answer: 'going', updatedAt: t('2026-10-22T12:30:00.000Z') },
      { rideId: 'r-4', memberId: 'm-chook', answer: 'no', updatedAt: t('2026-10-23T08:00:00.000Z') },
    ],

    // Stage 5: made-up meetings, action items and votes. Times are Melbourne local, as instants, moved
    // on with the story. Meeting titles and the agenda notes that name a month or day are made from
    // the moved dates.
    meetings: [
      { id: 'mt-1', chapterId: 'ch-west', kind: 'board', title: `${monthName(boardMeetingDay)} board meeting`, startsAt: boardMeetingAt,
        location: 'Clubhouse, Williams Landing', minutes: null, minutesApprovedAt: null, minutesApprovedBy: null, cancelledAt: null,
        createdBy: 'm-torque', agenda: [
          // The figures for the month before the meeting's month.
          { title: 'Treasurer’s report', notes: `Sparks to table the ${monthName(addDays(`${boardMeetingDay.slice(0, 7)}-01`, -1))} figures.` },
          { title: 'Gazebo for charity rides', notes: null },
          { title: 'Throttle’s patch vote', notes: `Result due by the ${dayOrdinal(melbourneDate(patchVoteClosesAt))}.` },
        ] },
      { id: 'mt-2', chapterId: 'ch-west', kind: 'general', title: `${monthName(melbourneDate(generalMeetingAt))} general meeting`, startsAt: generalMeetingAt,
        location: 'Clubhouse, Williams Landing', agenda: [{ title: 'Club lunch ride', notes: null }, { title: 'Toy Run', notes: null }],
        minutes: 'Present: 14 members.\n\nClub lunch ride: lunch at the clubhouse, raffle tickets $5.\nToy Run: West rides together, KSU 9:00 from Laverton.',
        minutesApprovedAt: null, minutesApprovedBy: null, cancelledAt: null, createdBy: 'm-torque' },
      { id: 'mt-3', chapterId: 'ch-north', kind: 'general', title: `${monthName(melbourneDate(northMeetingAt))} general meeting`, startsAt: northMeetingAt,
        location: 'Kilmore Bakery', agenda: [{ title: 'Night ride route', notes: null }],
        minutes: 'Night ride route agreed: Wallan, Whittlesea, home by 11.', minutesApprovedAt: t('2026-09-20T00:00:00.000Z'),
        minutesApprovedBy: 'm-jet', cancelledAt: null, createdBy: 'm-jet' },
      { id: 'mt-4', chapterId: null, kind: 'nec', title: 'NEC meeting', startsAt: t('2026-11-11T08:00:00.000Z'), location: 'Video call',
        agenda: [{ title: 'Chapter contributions', notes: null }], minutes: null, minutesApprovedAt: null, minutesApprovedBy: null,
        cancelledAt: null, createdBy: 'm-rusty' },
      // West's next general meeting, with a member's item the board already added (Ask for an
      // agenda item: src/data/agendaRequestsData.ts holds the requests).
      { id: 'mt-5', chapterId: 'ch-west', kind: 'general', title: `${monthName(melbourneDate(nextGeneralMeetingAt))} general meeting`,
        startsAt: nextGeneralMeetingAt, location: 'Clubhouse, Williams Landing',
        agenda: [{ title: 'Toy Run wrap-up', notes: null }, { title: 'Clubhouse working bee', notes: 'Raised by Diesel.' }],
        minutes: null, minutesApprovedAt: null, minutesApprovedBy: null, cancelledAt: null, createdBy: 'm-torque' },
    ],
    actionItems: [
      { id: 'ai-1', meetingId: 'mt-2', chapterId: 'ch-west', title: 'Restock the first aid kit', ownerId: 'm-spanner', dueOn: d('2026-11-01'), doneOn: null },
      { id: 'ai-2', meetingId: 'mt-2', chapterId: 'ch-west', title: 'Get three quotes for a gazebo', ownerId: 'm-sparks', dueOn: d('2026-10-20'), doneOn: null },
      { id: 'ai-3', meetingId: 'mt-2', chapterId: 'ch-west', title: 'Book the clubhouse for the club lunch ride', ownerId: 'm-torque', dueOn: d('2026-10-21'), doneOn: d('2026-10-19') },
      { id: 'ai-4', meetingId: 'mt-3', chapterId: 'ch-north', title: 'Scout the night ride fuel stop', ownerId: 'm-crank', dueOn: d('2026-11-08'), doneOn: null },
    ],
    votes: [
      { id: 'v-1', chapterId: 'ch-west', meetingId: null, subjectMemberId: 'm-throttle', subjectRole: null, question: 'Patch Throttle as a Full member?',
        details: `Nine months as an FNG, every ride since ${monthName(throttleFngFrom)}.`,
        electorate: 'chapter_patched', threshold: 'unanimous', secret: true, quorum: 3, openedAt: t('2026-10-21T08:00:00.000Z'),
        closesAt: patchVoteClosesAt, closedAt: null, result: null, castingVote: null, tally: null,
        electorIds: ['m-chook', 'm-diesel', 'm-gravel', 'm-rusty', 'm-spanner', 'm-sparks', 'm-torque'],
        votedIds: ['m-diesel', 'm-rusty', 'm-torque'],
        ballots: [{ memberId: null, choice: 'yes' }, { memberId: null, choice: 'yes' }, { memberId: null, choice: 'yes' }],
        createdBy: 'm-torque' },
      { id: 'v-2', chapterId: 'ch-west', meetingId: 'mt-1', subjectMemberId: null, subjectRole: null, question: 'Spend up to $600 on a club gazebo?',
        details: 'For charity rides and the Toy Run stall.', electorate: 'chapter_board', threshold: 'majority', secret: false, quorum: 3,
        openedAt: t('2026-10-22T08:00:00.000Z'), closesAt: t('2026-11-02T08:00:00.000Z'), closedAt: null, result: null, castingVote: null,
        tally: null, electorIds: ['m-diesel', 'm-gravel', 'm-rusty', 'm-sparks', 'm-torque'], votedIds: ['m-sparks'],
        ballots: [{ memberId: 'm-sparks', choice: 'yes' }], createdBy: 'm-torque' },
      { id: 'v-3', chapterId: null, meetingId: null, subjectMemberId: null, subjectRole: null, question: 'Move the club lunch ride a week earlier?',
        details: null, electorate: 'club_patched', threshold: 'majority', secret: true, quorum: 7, openedAt: t('2026-10-01T08:00:00.000Z'),
        closesAt: t('2026-10-15T08:00:00.000Z'), closedAt: t('2026-10-15T09:00:00.000Z'), result: 'carried', castingVote: null,
        tally: { yes: 8, no: 2, abstain: 1 },
        electorIds: ['m-ace', 'm-chook', 'm-crank', 'm-diesel', 'm-gravel', 'm-jet', 'm-ratchet', 'm-rusty', 'm-smokey', 'm-spanner', 'm-sparks', 'm-torque'],
        votedIds: ['m-ace', 'm-chook', 'm-crank', 'm-diesel', 'm-gravel', 'm-jet', 'm-rusty', 'm-smokey', 'm-spanner', 'm-sparks', 'm-torque'],
        ballots: [], createdBy: 'm-rusty' },
      // Everyone's voted and it's tied, so it waits on the chair (9.10).
      { id: 'v-4', chapterId: 'ch-west', meetingId: null, subjectMemberId: null, subjectRole: null, question: 'Move board meetings to Tuesdays?',
        details: null, electorate: 'chapter_board', threshold: 'majority', secret: false, quorum: 3,
        openedAt: t('2026-10-20T08:00:00.000Z'), closesAt: t('2026-11-03T08:00:00.000Z'), closedAt: null, result: null, castingVote: null,
        tally: null, electorIds: ['m-diesel', 'm-gravel', 'm-rusty', 'm-sparks', 'm-torque'],
        votedIds: ['m-diesel', 'm-gravel', 'm-rusty', 'm-sparks', 'm-torque'],
        ballots: [
          { memberId: 'm-diesel', choice: 'yes' }, { memberId: 'm-gravel', choice: 'no' }, { memberId: 'm-rusty', choice: 'abstain' },
          { memberId: 'm-sparks', choice: 'yes' }, { memberId: 'm-torque', choice: 'no' },
        ], createdBy: 'm-torque' },
    ],
    // The West breakfast run is fully crewed; North coffee and curves (always about a week out) still needs a Tail Gunner.
    // Tail Gunners here have first aid dates that pass.
    crew: [
      { rideId: 'r-1', memberId: 'm-diesel', role: 'road_captain', assignedBy: 'm-torque', assignedAt: t('2026-10-21T11:30:00.000Z') },
      { rideId: 'r-1', memberId: 'm-spanner', role: 'tail_gunner', assignedBy: 'm-spanner', assignedAt: t('2026-10-20T09:30:00.000Z') },
      { rideId: 'r-1', memberId: 'm-chook', role: 'officer', assignedBy: 'm-torque', assignedAt: t('2026-10-21T12:30:00.000Z') },
      { rideId: 'r-2', memberId: 'm-crank', role: 'road_captain', assignedBy: 'm-smokey', assignedAt: t('2026-10-22T09:30:00.000Z') },
    ],
    // The library, and the West breakfast run uses the West loop. North coffee and curves has no route yet.
    routes: demoRoutes.map(({ id, name, chapterId, notes, ...shape }) => {
      const updatedAt = routeUpdatedAt[id];
      if (!updatedAt) throw new Error(`Demo route ${id} has no updated stamp`);
      return { id, name, chapterId, updatedAt, notes, ...shape };
    }),
    rideRoutes: [{ rideId: 'r-1', routeId: 'rt-west-loop' }],
    // The West breakfast run's briefing. Diesel (its Road Captain) read an earlier version, then
    // Torque added the roadworks on the Friday evening before the story's week; Spanner read it at
    // 7:42 am the next morning. Story instants, moved with the ride, so all three stay before now
    // and well before the ride. North coffee and curves has none.
    briefings: [
      {
        rideId: 'r-1',
        hazards: [
          'Fresh gravel on the Ballan–Daylesford Rd after Korweinguboora',
          'Kangaroos at dusk on the way home',
          'Roadworks at Bacchus Marsh: 40 km/h',
        ],
        changes: 'Single file through Myrniong, no staggered formation',
        notes: 'Breakfast at the Daylesford bakery, cash only.',
        updatedAt: t('2026-10-23T09:15:00.000Z'),
        updatedBy: 'm-torque',
      },
    ],
    briefingReads: [
      { rideId: 'r-1', memberId: 'm-diesel', readAt: t('2026-10-22T10:05:00.000Z') },
      { rideId: 'r-1', memberId: 'm-spanner', readAt: t('2026-10-23T20:42:00.000Z') },
    ],
    // Ride planning extras. Diesel planned the West breakfast run's stops; Throttle's Vulcan has the
    // smallest tank in that pack. Three members have rated the West loop. The club lunch ride takes
    // registrations for the clubhouse sleepover, closing on the Saturday eight days before it.
    ridePlans: [
      {
        rideId: 'r-1',
        stops: [
          { kind: 'fuel', name: 'BP Bacchus Marsh', km: 46, time: '09:10' },
          { kind: 'coffee', name: 'Breakfast, Daylesford bakery', km: 96, time: '10:15' },
          { kind: 'fuel', name: 'Ballan servo', km: 140, time: '11:30' },
        ],
        updatedAt: t('2026-10-22T08:30:00.000Z'),
        updatedBy: 'm-diesel',
      },
    ],
    routeRatings: [
      { routeId: 'rt-west-loop', memberId: 'm-diesel', stars: 5, comment: 'Best breakfast loop we’ve got.', ratedAt: t('2026-10-19T09:00:00.000Z') },
      { routeId: 'rt-west-loop', memberId: 'm-spanner', stars: 4, comment: 'Watch the gravel after Korweinguboora.', ratedAt: t('2026-10-20T09:00:00.000Z') },
      { routeId: 'rt-west-loop', memberId: 'm-chook', stars: 4, comment: '', ratedAt: t('2026-10-21T09:00:00.000Z') },
    ],
    rideCalls: [],
    rideHubs: [
      {
        rideId: 'r-4', membersOnly: true, closesOn: d('2026-11-28'), beds: 12,
        accommodation: 'Swags and spare rooms at the clubhouse, Williams Landing. Showers on site.',
        notes: 'Bring a plate for the lunch.', updatedBy: 'm-torque', updatedAt: t('2026-10-22T08:00:00.000Z'),
      },
    ],
    hubRegistrations: [
      { rideId: 'r-4', memberId: 'm-crank', staying: 'group', pillion: true, shareWith: 'Smokey', notes: '', registeredAt: t('2026-10-22T12:40:00.000Z'), withdrawnAt: null },
    ],
    crewSwaps: [],
    // Charity ride sign-ups: Ride for Kids, with riders, a guest and helpers. Spanner isn't in yet.
    charityRides: [
      {
        rideId: 'r-6', cause: 'Royal Children’s Hospital Good Friday Appeal',
        about: 'Gold coin at the gate, BBQ after. The Rusty Bus carries the toys and anyone’s bike that gives up.',
        closesOn: null, places: 60, jobs: ['BBQ', 'Marshal', 'Collection bucket', 'Rusty Bus'], website: true, updatedBy: 'm-torque', updatedAt: t('2026-10-20T08:00:00.000Z'),
      },
    ],
    // People who signed up on the club website (not in the app); the ride's organisers see them.
    websiteSignups: [
      { id: 'w-1', rideId: 'r-6', name: 'Sam Rider', email: 'sam.rider@example.com', phone: '0400 000 001', riding: true, pillion: true, guests: 0, guestNames: '', job: null, notes: 'Coming from Geelong', createdAt: t('2026-10-23T03:00:00.000Z'), updatedAt: t('2026-10-23T03:00:00.000Z') },
      { id: 'w-2', rideId: 'r-6', name: 'Kim Nguyen', email: 'kim.n@example.com', phone: '', riding: false, pillion: false, guests: 0, guestNames: '', job: 'BBQ', notes: '', createdAt: t('2026-10-24T05:30:00.000Z'), updatedAt: t('2026-10-24T05:30:00.000Z') },
    ],
    charitySignups: [
      { rideId: 'r-6', memberId: 'm-diesel', riding: true, pillion: true, guests: 1, guestNames: 'Mate from work', job: null, notes: '', signedAt: t('2026-10-20T09:00:00.000Z'), withdrawnAt: null },
      { rideId: 'r-6', memberId: 'm-chook', riding: true, pillion: false, guests: 0, guestNames: '', job: 'Marshal', notes: '', signedAt: t('2026-10-20T10:00:00.000Z'), withdrawnAt: null },
      { rideId: 'r-6', memberId: 'm-sparks', riding: false, pillion: false, guests: 0, guestNames: '', job: 'Rusty Bus', notes: 'Driving the bus', signedAt: t('2026-10-21T07:30:00.000Z'), withdrawnAt: null },
      { rideId: 'r-6', memberId: 'm-jet', riding: false, pillion: false, guests: 0, guestNames: '', job: 'BBQ', notes: '', signedAt: t('2026-10-21T08:00:00.000Z'), withdrawnAt: null },
      { rideId: 'r-6', memberId: 'm-patches', riding: true, pillion: false, guests: 2, guestNames: 'Kids, on the back of their mum’s', job: null, notes: '', signedAt: t('2026-10-22T06:00:00.000Z'), withdrawnAt: null },
    ],
  };

  // ---------------------------------------------------------------------------
  // Stage 4: check-ins, decisions and fees, dated from today so the demo always has a meeting on.
  // ---------------------------------------------------------------------------

  const s4Today = clock.today; // the same "today" as the app
  const s4Fy = fyOf(s4Today); // the treasurer's books
  const s4Year = clubYearOf(s4Today, []); // fees run AGM to AGM; no AGM recorded in the demo, so 1 August
  // The fees' due day, the seed's own assumption (not a club rule): 31/12 of the club year until it
  // has passed, then the last day of next month, never after the club year's last day (31/07), so
  // Home never opens on a red Overdue.
  const s4December = `${s4Year}-12-31`;
  const s4Due = s4Today <= s4December
    ? s4December
    : [monthEnd(monthOf(addDays(monthOf(s4Today), 40))), `${s4Year + 1}-07-31`].sort()[0];
  const ago = (days: number) => addDays(s4Today, -days);
  const paid = (monthDay: string) => (`${s4Year}-${monthDay}` > s4Today ? s4Today : `${s4Year}-${monthDay}`); // early in the year, never ahead of today
  const at = (date: string, time = '09:30:00') => `${date}T${time}.000Z`;
  /** at() for something that has happened: never stamped ahead of now (09:30 UTC is still to come in Melbourne's morning). */
  const was = (date: string, time?: string) => clock.notAfterNow(at(date, time));
  const went = (sessionId: string, memberIds: string[], date: string) =>
    memberIds.map((memberId) => ({ sessionId, memberId, checkedInAt: was(date), markedBy: null }));
  const annual = (id: string, memberId: string, chapterId: string, amountCents: number) => ({
    id, memberId, chapterId, fy: s4Year, kind: 'annual' as const, description: null, amountCents, dueOn: s4Due,
    createdAt: was(`${s4Year}-08-01`), waivedAt: null,
  });
  const rate = (chapterId: string, status: MemberStatus, amountCents: number) => ({ chapterId, fy: s4Year, status, amountCents, dueOn: s4Due });

  Object.assign(data, {
    checkinSessions: [
      { id: 'cs-today', kind: 'meeting', chapterId: 'ch-west', rideId: null, title: 'West monthly meeting', heldOn: s4Today,
        openedBy: 'm-torque', closedAt: null, code: 'RN2026' },
      { id: 'cs-week', kind: 'meeting', chapterId: 'ch-west', rideId: null, title: 'West committee catch-up', heldOn: ago(2),
        openedBy: 'm-torque', closedAt: at(ago(2), '11:00:00'), code: 'WK8M4Q' },
      { id: 'cs-month', kind: 'meeting', chapterId: 'ch-west', rideId: null, title: 'West monthly meeting', heldOn: ago(28),
        openedBy: 'm-torque', closedAt: at(ago(28), '11:00:00'), code: 'MN3X7P' },
      { id: 'cs-north', kind: 'meeting', chapterId: 'ch-north', rideId: null, title: 'North monthly meeting', heldOn: ago(21),
        openedBy: 'm-smokey', closedAt: at(ago(21), '11:00:00'), code: 'NT5R2K' },
    ],
    attendance: [
      ...went('cs-today', ['m-torque', 'm-rusty'], s4Today),
      ...went('cs-week', ['m-torque', 'm-rusty', 'm-dylan', 'm-sparks'], ago(2)),
      ...went('cs-month', ['m-rusty', 'm-torque', 'm-diesel', 'm-sparks', 'm-gravel', 'm-spanner', 'm-chook', 'm-throttle'], ago(28)),
      ...went('cs-north', ['m-smokey', 'm-jet', 'm-crank', 'm-ace', 'm-lefty', 'm-ben'], ago(21)),
    ],
    decisions: [],
    feeRates: ['ch-west', 'ch-north'].flatMap((c) => [
      rate(c, 'full', 25000), rate(c, 'nomad', 25000), rate(c, 'fng', 15000), rate(c, 'supporter', 5000), rate(c, 'family', 5000),
    ]),
    agms: [],
    charges: [
      annual('ch-1', 'm-rusty', 'ch-west', 25000),
      annual('ch-2', 'm-torque', 'ch-west', 25000),
      annual('ch-3', 'm-spanner', 'ch-west', 25000),
      annual('ch-4', 'm-gravel', 'ch-west', 25000),
      annual('ch-5', 'm-throttle', 'ch-west', 15000),
      { ...annual('ch-6', 'm-patches', 'ch-west', 5000), waivedAt: was(`${s4Year}-08-02`) },
      annual('ch-7', 'm-jet', 'ch-north', 25000),
      annual('ch-8', 'm-crank', 'ch-north', 25000),
    ],
    payments: [
      { id: 'pay-1', chargeId: 'ch-1', amountCents: 25000, paidOn: paid('08-02'), method: 'payid', reference: 'RUSTY FEES',
        state: 'confirmed', claimedBy: 'm-rusty', receiptNo: receiptNo('west', s4Year, 1), decidedAt: was(paid('08-03')) },
      { id: 'pay-2', chargeId: 'ch-3', amountCents: 12500, paidOn: paid('08-10'), method: 'cash', reference: null,
        state: 'confirmed', claimedBy: null, receiptNo: receiptNo('west', s4Year, 2), decidedAt: was(paid('08-10')) },
      { id: 'pay-3', chargeId: 'ch-4', amountCents: 10000, paidOn: paid('09-01'), method: 'payid', reference: 'GRAVEL FEES',
        state: 'confirmed', claimedBy: 'm-gravel', receiptNo: receiptNo('west', s4Year, 3), decidedAt: was(paid('09-02')) },
      { id: 'pay-4', chargeId: 'ch-4', amountCents: 15000, paidOn: ago(1), method: 'payid', reference: 'GRAVEL FEES',
        state: 'claimed', claimedBy: 'm-gravel', receiptNo: null, decidedAt: null },
      { id: 'pay-5', chargeId: 'ch-7', amountCents: 25000, paidOn: paid('08-15'), method: 'payid', reference: 'JET FEES',
        state: 'confirmed', claimedBy: 'm-jet', receiptNo: receiptNo('north', s4Year, 1), decidedAt: was(paid('08-16')) },
    ],
    paymentDetails: [
      { chapterId: 'ch-west', payid: 'west@rustnuts.example', payidName: 'Rustnuts SMC West', bsb: '000-000', accountNo: '12345678' },
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // The Road Rules: a made-up sample text, dated from today so the sign-off states always hold.
  // Torque is signed, Spanner is due soon, Rusty's sign-off has run out and Diesel never signed.
  // ---------------------------------------------------------------------------

  // Dated from the same today as Stage 4 (s4Today), at the same time of day (at(): 09:30 UTC, the
  // evening of that date in Melbourne).
  Object.assign(data, {
    roadRules: [
      {
        number: 1,
        body: RULES_SAMPLE,
        changes: '',
        fresh: true,
        publishedAt: at(addMonths(s4Today, -16)),
        publishedBy: 'm-rusty',
      },
      {
        number: 2,
        body: RULES_SAMPLE.replace('Nobody passes the RC.', 'Nobody overtakes the RC.'),
        changes: 'A wording fix: “Nobody passes the RC” now reads “Nobody overtakes the RC”. Your sign-off carries over.',
        fresh: false,
        publishedAt: at(addDays(s4Today, -24)),
        publishedBy: 'm-rusty',
      },
    ],
    roadRulesSignoffs: [
      { memberId: 'm-torque', version: 2, signedAt: at(addDays(s4Today, -5)) },
      { memberId: 'm-spanner', version: 1, signedAt: at(addDays(addMonths(s4Today, -11), -20)) },
      { memberId: 'm-rusty', version: 1, signedAt: at(addMonths(s4Today, -13)) },
      // Everyone else who's asked has signed, so the crew picker has people to pick. Diesel (never)
      // and Rusty (ran out) are left to show the Going gate's prompt.
      ...(
        [
          ['m-sparks', 2, -3], ['m-gravel', 2, -10], ['m-chook', 2, -18], ['m-throttle', 1, -150],
          ['m-patches', 1, -200], ['m-kerry', 1, -200], ['m-smokey', 2, -7], ['m-jet', 2, -12],
          ['m-crank', 1, -90], ['m-ace', 1, -240], ['m-ratchet', 1, -60], ['m-lefty', 1, -80], ['m-ben', 2, -20],
        ] as const
      ).map(([memberId, version, days]) => ({ memberId, version, signedAt: at(addDays(s4Today, days)) })),
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // The Rusty Bus: Booked for Ride for Kids on its own date, out today on a recovery that Diesel is
  // driving, a Waiting request of Spanner's that clashes with the charity booking, and a no to
  // Spanner from last week. Dated from the same today as Stage 4 (s4Today), with at()'s times in UTC.
  // Ride for Kids moves with the story and is always weeks ahead, so the charity booking and the
  // clashing request are always still to come and never share a day with today's recovery (two
  // Booked bookings never share a day).
  // Also: a request of Spanner's from a fortnight ago that nobody answered, and a Booked charity ride
  // whose ride the website moved half an hour (the sync cancels the old ride and adds a new one), so
  // the booking hangs off a cancelled ride and the new ride shows "Rusty Bus booked those days".
  // ---------------------------------------------------------------------------

  const rideForKids = data.rides.find((r) => r.id === 'r-6')!;
  const charityDay = melbourneDate(rideForKids.startsAt);
  /** Today's recovery was booked earlier today: three hours ago, or just now in Melbourne's first hours. */
  const recoveryBookedAt = (() => {
    const nowMs = new Date(clock.now).getTime();
    const stamps = [3 * 3600_000, 60_000, 0].map((ms) => new Date(nowMs - ms).toISOString());
    return stamps.find((t) => melbourneDate(t) === s4Today) ?? stamps[stamps.length - 1];
  })();
  const noBusDecision = { decidedBy: null, decidedAt: null, declineReason: '', cancelledBy: null, cancelledAt: null };
  // The moved ride's day: past the fortnight (so it never shows Crew needed), clear of the charity
  // booking and Spanner's request around it.
  const movedDay = [16, 19].map((n) => addDays(s4Today, n)).find((d) => d < addDays(charityDay, -1) || d > charityDay)!;
  const pinkRibbon = {
    title: 'West Pink Ribbon ride', endsAt: null, allDay: false, location: 'Caltex Laverton North',
    notes: 'Raising money for breast cancer research. Wear something pink.', category: 'west' as const, source: 'feed' as const, website: true,
  };
  data.rides.push(
    // 22:30 and 23:00 UTC the day before: 9:30 and 10 am Melbourne in summer time, 8:30 and 9 in winter.
    { id: 'r-9', ...pinkRibbon, startsAt: at(addDays(movedDay, -1), '22:30:00'), cancelledAt: at(ago(2), '03:00:00') },
    { id: 'r-10', ...pinkRibbon, startsAt: at(addDays(movedDay, -1), '23:00:00'), cancelledAt: null },
  );

  Object.assign(data, {
    busBookings: [
      {
        // Booked by the West Secretary, a bus manager, so it was Booked straight away.
        id: 'bus-1', firstDay: charityDay, lastDay: charityDay, purpose: 'charity_ride', rideId: 'r-6',
        driverId: 'm-gravel',
        notes: 'Support vehicle for Ride for Kids: water, spares, and room in the back for a bike that gives up.',
        status: 'approved', bookedBy: 'm-torque', bookedAt: at(ago(20), '08:00:00'),
        decidedBy: 'm-torque', decidedAt: at(ago(20), '08:00:00'), declineReason: '', cancelledBy: null, cancelledAt: null,
      },
      {
        // A recovery for today, so it was Booked straight away.
        id: 'bus-2', firstDay: s4Today, lastDay: s4Today, purpose: 'recovery', rideId: null, driverId: 'm-diesel',
        notes: 'Chook’s bike died near Bacchus Marsh on the way home last night. Bringing it back to the clubhouse.',
        status: 'approved', bookedBy: 'm-chook', bookedAt: recoveryBookedAt,
        decidedBy: 'm-chook', decidedAt: recoveryBookedAt, declineReason: '', cancelledBy: null, cancelledAt: null,
      },
      {
        id: 'bus-3', firstDay: addDays(charityDay, -1), lastDay: charityDay, purpose: 'club_event', rideId: null, driverId: 'm-spanner',
        notes: 'West family day at the clubhouse: the marquee, the barbecue and the eskies.',
        status: 'requested', bookedBy: 'm-spanner', bookedAt: at(ago(3)), ...noBusDecision,
      },
      {
        id: 'bus-4', firstDay: ago(6), lastDay: ago(5), purpose: 'other', rideId: null, driverId: 'm-spanner',
        notes: 'Moving house: a couch, a fridge and the CB750 project.',
        status: 'declined', bookedBy: 'm-spanner', bookedAt: at(ago(10)),
        decidedBy: 'm-rusty', decidedAt: at(ago(8)),
        declineReason: 'The bus is for club runs and recoveries, not moving house. Sorry, mate.',
        cancelledBy: null, cancelledAt: null,
      },
      {
        // Booked straight away by Torque for the Pink Ribbon ride, before the website moved it.
        id: 'bus-5', firstDay: movedDay, lastDay: movedDay, purpose: 'charity_ride', rideId: 'r-9', driverId: 'm-sparks',
        notes: 'Support vehicle for the Pink Ribbon ride: water, the first aid kit and a box of pink balloons.',
        status: 'approved', bookedBy: 'm-torque', bookedAt: at(ago(15), '07:00:00'),
        decidedBy: 'm-torque', decidedAt: at(ago(15), '07:00:00'), declineReason: '', cancelledBy: null, cancelledAt: null,
      },
      {
        // Asked for and never answered: its days went by a fortnight ago.
        id: 'bus-6', firstDay: ago(13), lastDay: ago(12), purpose: 'club_event', rideId: null, driverId: 'm-spanner',
        notes: 'The West stall at the Werribee swap meet: the gazebo and the merch tubs.',
        status: 'requested', bookedBy: 'm-spanner', bookedAt: at(ago(24)), ...noBusDecision,
      },
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // Rusty Bus extras: Diesel has the keys for today's recovery; readings back over 15 months (one
  // typo struck out); rego, insurance, a service, tyres, tolls and fuel this year and last.
  // ---------------------------------------------------------------------------

  const busEntry = { bookingId: null, note: '', struckBy: null, struckAt: null };
  const kmOn = (id: string, km: number, daysAgo: number, loggedBy: string, over: Partial<BusKm> = {}): BusKm => ({
    ...busEntry, id, km, readOn: ago(daysAgo), loggedBy, loggedAt: at(ago(daysAgo), '07:00:00'), ...over,
  });
  const spent = (id: string, kind: BusCostKind, amountCents: number, daysAgo: number, loggedBy: string, over: Partial<BusCost> = {}): BusCost => ({
    ...busEntry, id, spentOn: ago(daysAgo), kind, amountCents, litres: null, loggedBy, loggedAt: at(ago(daysAgo), '08:00:00'), ...over,
  });

  Object.assign(data, {
    busKeys: [
      { id: 'keys-1', toId: 'm-rusty', note: 'Back on the hook at the clubhouse.', loggedBy: 'm-torque', loggedAt: at(ago(60), '06:00:00') },
      { id: 'keys-2', toId: 'm-gravel', note: '', loggedBy: 'm-rusty', loggedAt: at(ago(12), '05:00:00') },
      { id: 'keys-3', toId: 'm-diesel', note: 'Off to Bacchus Marsh for Chook’s bike.', loggedBy: 'm-chook', loggedAt: recoveryBookedAt },
    ],
    busKm: [
      kmOn('km-1', 118_240, 420, 'm-rusty'),
      kmOn('km-2', 119_910, 300, 'm-rusty'),
      kmOn('km-3', 121_385, 190, 'm-torque'),
      kmOn('km-4', 123_050, 90, 'm-rusty', { note: 'At the rego check.' }),
      kmOn('km-5', 123_612, 60, 'm-rusty'),
      kmOn('km-6', 142_180, 30, 'm-gravel', { note: 'Typo', struckBy: 'm-gravel', struckAt: at(ago(30), '07:05:00') }),
      kmOn('km-7', 124_180, 30, 'm-gravel'),
      kmOn('km-8', 124_402, 0, 'm-diesel', { bookingId: 'bus-2', note: 'Leaving for Bacchus Marsh.', loggedAt: recoveryBookedAt }),
    ],
    busCosts: [
      spent('cost-1', 'fuel', 8_420, 300, 'm-rusty', { litres: 46.2 }),
      spent('cost-2', 'tyres', 112_000, 260, 'm-torque', { note: 'Two new rears at Laverton Tyres.' }),
      spent('cost-3', 'rego', 92_450, 100, 'm-torque', { note: 'Twelve months.' }),
      spent('cost-4', 'insurance', 118_000, 95, 'm-torque', { note: 'Comprehensive, club policy.' }),
      spent('cost-5', 'service', 48_900, 70, 'm-rusty', { note: 'Logbook service, Laverton Auto.' }),
      spent('cost-6', 'fuel', 9_850, 60, 'm-rusty', { litres: 52.4 }),
      spent('cost-7', 'fuel', 11_200, 30, 'm-gravel', { litres: 61 }),
      spent('cost-8', 'fuel', 11_200, 30, 'm-gravel', { litres: 61, note: 'Logged twice', struckBy: 'm-gravel', struckAt: at(ago(30), '08:05:00') }),
      spent('cost-9', 'tolls', 1_875, 30, 'm-gravel', { note: 'CityLink both ways.' }),
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // Stage 5B: the treasurer's books. Openings on 1 July, a $400 float, a few months of entries dated
  // back from today, a gazebo payment waiting on a second approval, last month presented to
  // members, and West's budget still a draft. Fee payments pay-2, pay-3 and pay-5 aren't in yet.
  // ---------------------------------------------------------------------------

  const thisMonth = `${s4Today.slice(0, 7)}-01`;
  const lastMonth = `${addDays(thisMonth, -1).slice(0, 7)}-01`;
  const rustyPaid = paid('08-02'); // pay-1
  const book = (id: string, chapterId: string | null, code: LedgerCode, description: string, amountCents: number, daysAgo: number,
    over: Partial<LedgerEntry> = {}): LedgerEntry => ({
    id, chapterId, code, description, amountCents, receivedOn: isCredit(code) ? ago(daysAgo) : null, entryOn: ago(daysAgo),
    payeeMemberId: null, payeeName: null, paymentId: null, state: 'paid', recordedBy: 'm-sparks', recordedAt: at(ago(daysAgo)),
    updatedAt: at(ago(daysAgo)), voidReason: null, voidedBy: null, approvals: [], ...over,
  });
  // Openings and the float are for the financial year of the oldest entry (70 days ago), so in July
  // the June report still counts from them and no fund closes below zero.
  const booksFy = fyOf(ago(70));
  const twoOk = (daysAgo: number) => [{ memberId: 'm-sparks', approvedAt: at(ago(daysAgo)) }, { memberId: 'm-torque', approvedAt: at(ago(daysAgo)) }];

  Object.assign(data, {
    fundOpenings: [
      { chapterId: null, fy: booksFy, amountCents: 466031 },
      { chapterId: 'ch-west', fy: booksFy, amountCents: 254000 },
      { chapterId: 'ch-north', fy: booksFy, amountCents: 90000 },
    ],
    cashFloats: [{ fy: booksFy, amountCents: 40000 }],
    ledger: [
      book('le-1', 'ch-west', 'CR-001', 'Member fees: Rusty', 25000, 70, { paymentId: 'pay-1', receivedOn: rustyPaid, entryOn: rustyPaid }),
      book('le-2', 'ch-north', 'CR-001', 'Member fees', 36000, 66),
      book('le-3', null, 'CR-005', 'Hoodie order', 82000, 60),
      book('le-4', null, 'DB-005', 'Hoodies from the printer', 61100, 58, { payeeName: 'Ink & Iron Printing', approvals: twoOk(59) }),
      book('le-5', null, 'DB-004', 'Account fee', 40, 54, { payeeName: 'Bank' }),
      book('le-6', 'ch-west', 'CR-006', 'Meeting sausage sizzle', 9500, 41, { receivedOn: ago(51) }), // banked late: ten days is more than five working days, whatever the weekday
      book('le-7', 'ch-west', 'DB-007', 'Clubhouse hire', 15000, 33, { payeeName: 'Laverton Community Hall', approvals: twoOk(34) }),
      book('le-8', null, 'DB-002', 'Ride for Kids donation', 50000, 26, { payeeName: 'Ride for Kids', approvals: twoOk(27) }),
      book('le-9', 'ch-west', 'DB-003', 'Cable ties, entered twice', 1200, 20, {
        state: 'void', voidReason: 'Entered twice', voidedBy: 'm-sparks', payeeMemberId: 'm-spanner', approvals: twoOk(21),
      }),
      book('le-10', 'ch-west', 'DB-006', 'Refund of a double payment', 12500, 9, {
        state: 'approved', entryOn: null, payeeMemberId: 'm-gravel', approvals: twoOk(8),
      }),
      book('le-11', 'ch-west', 'DB-001', 'Club gazebo', 59900, 2, {
        state: 'awaiting', entryOn: null, payeeName: 'Gazebo Warehouse', approvals: [{ memberId: 'm-sparks', approvedAt: at(ago(2)) }],
      }),
    ],
    budgets: [
      { chapterId: 'ch-west', fy: s4Fy, lines: { 'CR-001': 500000, 'CR-006': 30000, 'DB-001': 120000, 'DB-007': 60000, 'DB-002': 50000 },
        approvedVoteId: null, approvedAt: null, approvedBy: null, updatedAt: at(ago(60)) },
    ],
    treasurerReports: [{ month: lastMonth, presentedAt: was(thisMonth), presentedBy: 'm-sparks' }],
    // Last month's meeting report, presented with Sparks's notes. A new one runs on from it.
    meetingReports: [{
      id: 'mr-1', fromOn: lastMonth, toOn: addDays(thisMonth, -1),
      notes: 'The hoodie money came in ahead of the printer’s bill, so the Club fund looks flush. It isn’t: the second run is still to pay.\n\nGravel paid twice by mistake. His refund is on the way.',
      savedBy: 'm-sparks', savedAt: was(thisMonth), presentedBy: 'm-sparks', presentedAt: was(thisMonth),
    }],
    // Board files: the club's paperwork, kept by seat. These have no bytes behind them, so they say they don't open.
    boardFiles: [
      { id: 'bf-d1', chapterId: null, role: null, path: 'demo/club/info/insurance.pdf', name: 'Public liability certificate.pdf', sizeBytes: 412_000, addedBy: 'm-torque', addedAt: at(ago(40)) },
      { id: 'bf-d2', chapterId: null, role: null, path: 'demo/club/info/incorporation.pdf', name: 'Certificate of incorporation.pdf', sizeBytes: 188_000, addedBy: 'm-torque', addedAt: at(ago(120)) },
      { id: 'bf-d3', chapterId: null, role: null, path: 'demo/club/info/business.docx', name: 'Club business details.docx', sizeBytes: 24_000, addedBy: 'm-rusty', addedAt: at(ago(12)) },
      { id: 'bf-d4', chapterId: 'ch-west', role: 'treasurer', path: 'demo/west/treasurer/budget.xlsx', name: 'West budget workings.xlsx', sizeBytes: 61_000, addedBy: 'm-sparks', addedAt: at(ago(20)) },
      { id: 'bf-d5', chapterId: 'ch-west', role: 'treasurer', path: 'demo/west/treasurer/bank.pdf', name: 'Bank account letter.pdf', sizeBytes: 96_000, addedBy: 'm-gravel', addedAt: at(ago(700)) },
      { id: 'bf-d6', chapterId: 'ch-west', role: 'secretary', path: 'demo/west/secretary/minutes.docx', name: 'Minutes template.docx', sizeBytes: 31_000, addedBy: 'm-torque', addedAt: at(ago(90)) },
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // Stage 5D: a vest direction on Chook with its review waiting for a hearing, a club tee on sale
  // with orders at each step, a hoodie waiting for a second yes, an open national contribution,
  // and a proposed Geelong chapter.
  // ---------------------------------------------------------------------------

  Object.assign(data, {
    conduct: [
      {
        id: 'cr-1', memberId: 'm-chook', chapterId: 'ch-west', kind: 'vest',
        summary: 'Wore the vest into the pub after the Kinglake ride, against the SAA’s direction. Told to hand it to the SAA until the next meeting.',
        rule: '6.9 vest direction', decidedOn: ago(9), noticeOn: ago(8), suspendedUntil: null, recordedBy: 'm-gravel',
        recordedAt: at(ago(8)), holdUntil: null, holdReason: '',
        appeal: {
          lodgedOn: ago(5), lodgedBy: 'm-chook', grounds: 'I had the permission from Rusty that night. Happy to talk it through.',
          panelIds: [], hearingOn: null, outcome: null, outcomeNote: '', decidedOn: null, decidedBy: null, withdrawnOn: null,
        },
      },
      {
        id: 'cr-2', memberId: 'm-ace', chapterId: 'ch-north', kind: 'ride_safety', summary: 'Passed the Road Captain on the Black Spur.',
        rule: '7.9', decidedOn: ago(120), noticeOn: ago(120), suspendedUntil: null, recordedBy: 'm-smokey', recordedAt: at(ago(119)),
        holdUntil: null, holdReason: '', appeal: null,
      },
    ],
    merchItems: [
      {
        id: 'mi-tee', chapterId: null, name: 'Club tee', details: 'Black tee with the EST 2019 logo on the back.', sizes: ['S', 'M', 'L', 'XL', '2XL'],
        priceCents: 3500, patchedOnly: false, status: 'on_sale', proposedBy: 'm-rusty', proposedAt: at(ago(40)), decidedBy: 'm-smokey',
        decidedAt: at(ago(38)), declineReason: '',
      },
      {
        id: 'mi-hoodie', chapterId: 'ch-west', name: 'West hoodie', details: 'Heavy black hoodie with the patch on the back. Patched members only.',
        sizes: ['M', 'L', 'XL', '2XL', '3XL'], priceCents: 8500, patchedOnly: true, status: 'proposed', proposedBy: 'm-torque',
        proposedAt: at(ago(3)), decidedBy: null, decidedAt: null, declineReason: '',
      },
    ],
    merchOrders: [
      {
        id: 'mo-1', itemId: 'mi-tee', memberId: 'm-spanner', size: 'XL', qty: 2, unitCents: 3500, note: 'One for the missus.',
        status: 'waiting', orderedAt: at(ago(1)), decidedBy: null, decidedAt: null, declineReason: '', paidOn: null, ledgerEntryId: null, handedOverOn: null,
      },
      {
        id: 'mo-2', itemId: 'mi-tee', memberId: 'm-throttle', size: 'M', qty: 1, unitCents: 3500, note: '',
        status: 'approved', orderedAt: at(ago(6)), decidedBy: 'm-rusty', decidedAt: at(ago(5)), declineReason: '', paidOn: null, ledgerEntryId: null, handedOverOn: null,
      },
    ],
    contributions: [
      {
        id: 'nc-1', title: `National run ${Number(s4Today.slice(0, 4)) + 1}`, purpose: 'Deposit on the campground at Bright for the first national run, and the patches for it.',
        totalCents: 120000, status: 'proposed', proposedBy: 'm-rusty', proposedAt: at(ago(4)), settledAt: null,
        shares: [{ chapterId: 'ch-north', votingMembers: 5, cents: 50000 }, { chapterId: 'ch-west', votingMembers: 7, cents: 70000 }],
        decisions: [],
      },
    ],
    chapterProposals: [
      {
        id: 'cp-1', name: 'Geelong', area: 'Geelong and the Bellarine', state: 'VIC',
        plan: {
          location: 'Geelong, meeting at the Corio pub on the first Tuesday.',
          membership: 'Five patched members moving across from West, with three riders introduced and waiting.',
          leadership: 'Diesel as President and Gravel as Sergeant-at-Arms to start, with an election at the first AGM.',
          budget: '$300 start-up from the founders for patches and a flag. Fees as West until the board sets its own.',
          operations: 'Monthly ride on the third Sunday, out along the Great Ocean Road, joining West for club runs.',
        },
        founderIds: ['m-diesel', 'm-gravel', 'm-spanner', 'm-chook', 'm-sparks'], presidentId: 'm-diesel', saaId: 'm-gravel',
        status: 'proposed', proposedBy: 'm-diesel', proposedAt: at(ago(2)), voteId: null, decidedBy: null, decidedAt: null, chapterId: null,
      },
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // The National Auditor (11.8): Ace, eleven months into his twelve, so his renewal is coming up. He
  // asked West about the late-banked sausage sizzle (answered) and the NEC for a bank statement (the
  // month before the one he asked in; overdue), issued a first findings report and has a second one
  // in draft.
  // ---------------------------------------------------------------------------

  const statementMonth = monthName(addDays(monthOf(ago(17)), -1));

  Object.assign(data, {
    positions: [
      ...data.positions,
      { id: 'p-18', memberId: 'm-ace', chapterId: null, role: 'nec_auditor', startedOn: ago(330), endedOn: null },
      // Acting in an empty seat: North has no Treasurer, so Smokey recorded Crank,
      // already North's Road Captain (9.5 combined duties), as Acting Treasurer, four weeks each side
      // of today. He keeps North's books, not the Club fund's (that reads club-wide seats), and no ballot count moves.
      {
        id: 'p-19', memberId: 'm-crank', chapterId: 'ch-north', role: 'treasurer', startedOn: ago(28), endedOn: null,
        actingUntil: ago(-28), actingWhy: 'No Treasurer since the ACM', covers: null, endedReason: null, appointedBy: 'm-smokey',
      },
    ],
    auditRequests: [
      {
        id: 'ar-1', chapterId: 'ch-west', kind: 'correction', area: 'bank', title: 'Sausage sizzle banked late',
        details: 'The meeting sausage sizzle came in ten days before it was banked. Please say why, and how the next one gets banked within five working days (13.1).',
        dueOn: ago(-7), ledgerEntryId: 'le-6', raisedBy: 'm-ace', raisedAt: at(ago(12)),
        answer: 'The float tin sat with Sparks for more than a week. From next month the Treasurer banks it on the Monday after the meeting.',
        answeredBy: 'm-sparks', answeredAt: at(ago(10)), closedAt: null, closedBy: null, closeNote: null,
      },
      {
        id: 'ar-2', chapterId: null, kind: 'information', area: 'bank', title: `${statementMonth} bank statement`,
        details: `Please send the Club fund’s ${statementMonth} statement so I can match it to the books.`,
        dueOn: ago(3), ledgerEntryId: null, raisedBy: 'm-ace', raisedAt: at(ago(17)),
        answer: null, answeredBy: null, answeredAt: null, closedAt: null, closedBy: null, closeNote: null,
      },
    ],
    auditReports: [
      {
        id: 'rep-1', title: 'First review of the books', fromOn: ago(120), toOn: ago(60),
        findings: 'Every payment had two approvals and none was approved by its payee. Two months’ reports were presented on time. One deposit was banked late.',
        recommendations: 'Bank meeting takings on the Monday after the meeting.', writtenBy: 'm-ace', savedAt: at(ago(55)), issuedAt: at(ago(55)),
      },
      {
        id: 'rep-2', title: 'Membership and attendance review', fromOn: ago(60), toOn: ago(1),
        findings: 'Draft. Checking FNG trial dates against the check-ins.', recommendations: null, writtenBy: 'm-ace', savedAt: at(ago(1)), issuedAt: null,
      },
    ],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // Stage 5C: the document library. Constitution v4 is the real text, waiting for its adoption to
  // be recorded (its own control table says the publication date isn't the commencement date). The
  // rest are made-up samples, dated from today: West's bylaws are in force at v2 (no fresh sign-off,
  // so Diesel's and Spanner's v1 sign-offs still count, and Torque hasn't signed), and the NEC's fee
  // schedule is overdue for review.
  // ---------------------------------------------------------------------------

  const docDay = (months: number) => addMonths(s4Today, months);
  const docAt = (months: number) => `${docDay(months)}T09:30:00.000Z`;
  const noApproval = { approvingBody: null, approvedOn: null, commencesOn: null };

  data.documents = [
    { id: 'doc-v4', chapterId: null, kind: 'constitution', title: 'Constitution', asksSignOff: false, reviewMonths: 12, reviewedOn: null, createdBy: null, createdAt: fixed('2026-10-25T03:00:00.000Z') },
    { id: 'doc-fees', chapterId: null, kind: 'policy', title: 'Fee schedule', asksSignOff: false, reviewMonths: 12, reviewedOn: null, createdBy: 'm-rusty', createdAt: docAt(-15) },
    { id: 'doc-west', chapterId: 'ch-west', kind: 'policy', title: 'West Chapter bylaws', asksSignOff: true, reviewMonths: 24, reviewedOn: null, createdBy: 'm-torque', createdAt: docAt(-14) },
    { id: 'doc-incident', chapterId: null, kind: 'procedure', title: 'Incident report', asksSignOff: false, reviewMonths: null, reviewedOn: null, createdBy: 'm-rusty', createdAt: docAt(-6) },
  ];

  data.documentVersions = [
    {
      id: 'dv-v4', documentId: 'doc-v4', number: 1, label: 'v4', body: V4_CONSTITUTION, whatChanged: '', freshSignOff: true,
      ...noApproval, publishedBy: null, publishedAt: fixed('2026-10-25T03:00:00.000Z'),
    },
    {
      id: 'dv-fees-1', documentId: 'doc-fees', number: 1, label: clubYearLabel(clubYearOf(docDay(-14), [])), whatChanged: '', freshSignOff: true,
      body: `# Sample fee schedule (demo only)

A made-up sample to show how an NEC schedule looks in the app. The NEC publishes the real one.

# Annual fees
- Full Member: $360 a club year, AGM to AGM. Patching mid-year is pro rata.
- FNG: a one-off $180 after twelve months.
- Everyone else: free.`,
      approvingBody: 'nec', approvedOn: docDay(-14), commencesOn: docDay(-14), publishedBy: 'm-rusty', publishedAt: docAt(-14),
    },
    {
      id: 'dv-west-1', documentId: 'doc-west', number: 1, label: 'v1', whatChanged: '', freshSignOff: true,
      body: `# Sample West Chapter bylaws (demo only)

A made-up sample. West's board publishes the real bylaws.

# Meetings
West meets on the last Thursday of the month at the clubrooms.`,
      approvingBody: 'chapter_board', approvedOn: docDay(-13), commencesOn: docDay(-13), publishedBy: 'm-torque', publishedAt: docAt(-13),
    },
    {
      id: 'dv-west-2', documentId: 'doc-west', number: 2, label: 'v2', whatChanged: 'Meetings move to the last Wednesday.', freshSignOff: false,
      body: `# Sample West Chapter bylaws (demo only)

A made-up sample. West's board publishes the real bylaws.

# Meetings
West meets on the last Wednesday of the month at the clubrooms. A pre-meeting ride leaves at 6 pm.

# Guests
- Members may bring a guest to an ordinary meeting.
- Tell the Secretary beforehand.`,
      approvingBody: 'chapter_board', approvedOn: docDay(-2), commencesOn: docDay(-1), publishedBy: 'm-torque', publishedAt: docAt(-2),
    },
    {
      id: 'dv-incident-1', documentId: 'doc-incident', number: 1, label: 'v1', whatChanged: '', freshSignOff: true,
      body: `# Sample incident report (demo only)

After any crash, injury or near miss on a club ride, the Road Captain writes down what happened within 48 hours.
- Where and when it happened.
- Who was involved and who helped.
- What first aid was given and who was called.`,
      approvingBody: 'nec', approvedOn: docDay(-6), commencesOn: docDay(-6), publishedBy: 'm-rusty', publishedAt: docAt(-6),
    },
  ];

  data.documentSignoffs = [
    { versionId: 'dv-west-1', documentId: 'doc-west', memberId: 'm-diesel', signedAt: docAt(-12) },
    { versionId: 'dv-west-1', documentId: 'doc-west', memberId: 'm-spanner', signedAt: docAt(-12) },
  ];

  // ---------------------------------------------------------------------------
  // Attendance rules and Big 4 rides: Phillip Island is a Big 4 for everyone, and so was a run six
  // weeks ago (with its check-in). Meetings are classified; Gravel was excused from today's (work).
  // ---------------------------------------------------------------------------

  const big4Past = { id: 'r-big4-past', title: 'Big 4: Great Ocean Road', startsAt: at(ago(42), '22:00:00'), endsAt: null, allDay: false,
    location: 'Torquay', notes: 'Down the coast and back.', category: 'club' as const, cancelledAt: null, source: 'feed' as const, website: true };
  Object.assign(data, {
    rides: [...data.rides, big4Past],
    big4Rides: [
      { rideId: 'r-7', chapterId: null, designatedBy: 'm-rusty', designatedAt: was(`${s4Year}-08-02`) },
      // Designated on 2 August, or a week before its ride when that came first (early in a club year).
      { rideId: big4Past.id, chapterId: null, designatedBy: 'm-rusty',
        designatedAt: clock.notAfterNow([at(`${s4Year}-08-02`), at(addDays(melbourneDate(big4Past.startsAt), -7))].sort()[0]) },
    ],
    checkinSessions: [
      ...(data.checkinSessions ?? []).map((s) => ({ ...s, meetingType: s.id === 'cs-week' ? ('special' as const) : ('ordinary' as const) })),
      { id: 'cs-2month', kind: 'meeting' as const, chapterId: 'ch-west', rideId: null, title: 'West monthly meeting', heldOn: ago(56),
        openedBy: 'm-torque', closedAt: at(ago(56), '11:00:00'), code: 'MN2Y6T', meetingType: 'ordinary' as const },
      { id: 'cs-bbq', kind: 'meeting' as const, chapterId: 'ch-west', rideId: null, title: 'West family barbie', heldOn: ago(14),
        openedBy: 'm-torque', closedAt: at(ago(14), '15:00:00'), code: 'BBQ7KH', meetingType: 'event' as const },
      { id: 'cs-big4', kind: 'ride' as const, chapterId: null, rideId: big4Past.id, title: big4Past.title, heldOn: addDays(ago(42), 1),
        openedBy: 'm-rusty', closedAt: at(addDays(ago(42), 1), '08:00:00'), code: 'GOR4BG', meetingType: null },
    ],
    attendance: [
      ...(data.attendance ?? []),
      ...went('cs-2month', ['m-rusty', 'm-torque', 'm-diesel', 'm-spanner', 'm-chook', 'm-throttle'], ago(56)),
      ...went('cs-bbq', ['m-torque', 'm-spanner', 'm-kerry', 'm-patches'], ago(14)),
      ...went('cs-big4', ['m-rusty', 'm-torque', 'm-spanner', 'm-sparks', 'm-throttle', 'm-jet', 'm-ratchet'], addDays(ago(42), 1)),
    ],
    exemptions: [{ sessionId: 'cs-today', memberId: 'm-gravel', reason: 'Working away', grantedBy: 'm-torque', grantedAt: was(s4Today, '08:00:00') }],
  } satisfies Partial<ClubData>);

  // ---------------------------------------------------------------------------
  // Bragging rights: a few made-up club rides earlier this year, for Ride of the year.
  // ---------------------------------------------------------------------------

  data.rides.push(
    { id: 'r-brag-1', title: 'Grampians loop', startsAt: at(ago(70), '21:30:00'), endsAt: null, allDay: false,
      location: 'Halls Gap', notes: 'Up through the gaps and back for tea.', category: 'club', cancelledAt: null, source: 'feed', website: true },
    { id: 'r-brag-2', title: 'Cape Otway run', startsAt: at(ago(100), '21:30:00'), endsAt: null, allDay: false,
      location: 'Apollo Bay', notes: null, category: 'west', cancelledAt: null, source: 'feed', website: true },
    { id: 'r-brag-3', title: 'High Country run', startsAt: at(ago(20), '21:00:00'), endsAt: null, allDay: false,
      location: 'Mansfield', notes: 'Two nights. Bring layers.', category: 'club', cancelledAt: null, source: 'feed', website: true },
  );

  // ---------------------------------------------------------------------------
  // Badges: a season of rides Spanner (the Member persona) and a few others checked in to, with
  // their routes, so every badge track has something in it.
  // ---------------------------------------------------------------------------

  {
    const routeFor = ['rt-west-loop', 'rt-north-hills', 'rt-club-run', null] as const;
    const pastRides: Ride[] = [];
    const pastRoutes: RideRoute[] = [];
    const pastSessions: CheckinSession[] = [];
    const pastAttendance: Attendance[] = [];
    // Fixed dates in 2025, a fortnight apart: before Throttle's and Lefty's FNG year and outside this
    // club year, so FNG and Big 4 standings stay as they were. Each ride starts at 22:00 UTC on a
    // Saturday, which is Sunday morning in Melbourne (the day its check-in is held).
    const seasonFirstDay = fixed('2025-01-11');
    const titles = ['Sunday run', 'Bacchus Marsh breakfast', 'Lal Lal loop', 'Ballan bakery run', 'You Yangs sunset', 'Sunday run', 'Werribee Gorge run'];
    for (let i = 0; i < 22; i++) {
      const day = addDays(seasonFirstDay, i * 14);
      const id = `r-season-${i + 1}`;
      const big = i === 3 || i === 9;
      const trip = i === 5 ? 'rt-murray' : i === 12 ? 'rt-coorong' : null;
      pastRides.push({
        id, title: big ? (i === 3 ? 'Big 4: Summer send-off' : 'Big 4: Winter warmer') : trip === 'rt-murray' ? 'Murray run' : trip === 'rt-coorong' ? 'Coorong and back' : titles[i % titles.length],
        startsAt: at(day, '22:00:00'), endsAt: null, allDay: false, location: 'Laverton North', notes: null, source: 'feed', website: true,
        category: i % 3 === 0 ? 'club' : 'west', cancelledAt: null,
      });
      const chapterId = i % 3 === 0 ? null : 'ch-west';
      const route = trip ?? routeFor[i % routeFor.length];
      if (route) pastRoutes.push({ rideId: id, routeId: route });
      pastSessions.push({ id: `cs-season-${i + 1}`, kind: 'ride', chapterId, rideId: id, title: pastRides[i].title, heldOn: addDays(day, 1),
        openedBy: 'm-gravel', closedAt: at(addDays(day, 1), '08:00:00'), code: null, meetingType: null });
      pastAttendance.push(...went(`cs-season-${i + 1}`, i % 4 === 1 ? ['m-spanner', 'm-gravel'] : ['m-spanner', 'm-gravel', 'm-chook'], addDays(day, 1)));
    }
    Object.assign(data, {
      rides: [...data.rides, ...pastRides],
      rideRoutes: [...(data.rideRoutes ?? []), ...pastRoutes],
      big4Rides: [
        ...(data.big4Rides ?? []),
        // Designated 30 days before the ride's Sunday.
        ...[3, 9].map((i) => ({ rideId: `r-season-${i + 1}`, chapterId: null, designatedBy: 'm-rusty', designatedAt: at(addDays(seasonFirstDay, i * 14 - 29)) })),
      ],
      checkinSessions: [...(data.checkinSessions ?? []), ...pastSessions],
      attendance: [...(data.attendance ?? []), ...pastAttendance],
    } satisfies Partial<ClubData>);
  }

  // ---------------------------------------------------------------------------
  // Big 4 RSVP rules and the 5.5 notice: Gravel has an open attendance notice from the Secretary.
  // Its record is the app's own, taken as at the notice day, or as at the 31 July before it when a
  // new club year has only just started and he can't be behind yet. Worked out last, once every
  // check-in, ride and the 2025 season are in.
  // ---------------------------------------------------------------------------

  {
    const gravel = data.members.find((m) => m.id === 'm-gravel')!;
    const noticeDay = addDays(s4Today, -3);
    const asAt = (day: string) => standingOf(gravel, data, day)!;
    const behind = (day: string) => asAt(day).lines.find((l) => l.key === 'meetings')?.state === 'behind';
    const recordDay = behind(noticeDay) ? noticeDay : `${clubYearOf(noticeDay, data.agms)}-07-31`;
    Object.assign(data, {
      big4Waivers: [],
      statusNotices: [{
        id: 'sn-gravel', memberId: 'm-gravel', chapterId: 'ch-west', about: 'attendance' as const,
        record: noticeRecordFrom(asAt(recordDay)),
        proposal: 'Move to Supporter status from the next meeting after the reply date, unless the board grants relief (4.12).',
        givenOn: noticeDay, respondBy: addDays(s4Today, 11), givenBy: 'm-torque', response: '', respondedAt: null,
        outcome: null, outcomeNote: '', closedOn: null, closedBy: null,
      }],
    } satisfies Partial<ClubData>);
  }

  // ---------------------------------------------------------------------------
  // The club shop (in-app merch ordering). Made-up demo designs, garments and prices: the real
  // catalogue is loaded into the live database from Chris's Discord shop. Spanner has one order sent
  // (waiting for the treasurer) and Torque one paid and posted, so every screen has something to show.
  // ---------------------------------------------------------------------------

  const shopAt = at(ago(3));
  Object.assign(data, {
    shopDesigns: [
      { id: 'sd-member', name: 'Member', eligibility: 'patched', blurb: 'The club patch design. For Full and Nomad members.', sort: 1, onSale: true, updatedBy: 'm-rusty', updatedAt: shopAt },
      { id: 'sd-family', name: 'Family', eligibility: 'family', blurb: 'For our families, and the patched members who ride with them.', sort: 2, onSale: true, updatedBy: 'm-rusty', updatedAt: shopAt },
      { id: 'sd-better', name: 'Better with you', eligibility: 'any', blurb: 'Better with you. Wear it, start a conversation.', sort: 3, onSale: true, updatedBy: 'm-rusty', updatedAt: shopAt },
      { id: 'sd-ruok', name: 'R U OK', eligibility: 'any', blurb: 'Supporting R U OK? Ask the question.', sort: 4, onSale: true, updatedBy: 'm-rusty', updatedAt: shopAt },
    ],
    shopGarments: [
      { id: 'sg-member-hoodie', designId: 'sd-member', name: 'Hoodie', priceCents: 6500, sizes: TEE_SIZES, colours: ['Black'], sort: 1, onSale: true },
      { id: 'sg-member-tee', designId: 'sd-member', name: 'Tee', priceCents: 3500, sizes: TEE_SIZES, colours: ['Black', 'Charcoal'], sort: 2, onSale: true },
      { id: 'sg-member-cap', designId: 'sd-member', name: 'Cap', priceCents: 3000, sizes: [], colours: [], sort: 3, onSale: true },
      { id: 'sg-family-tee', designId: 'sd-family', name: 'Tee', priceCents: 3500, sizes: ['XS', ...TEE_SIZES], colours: ['Black'], sort: 1, onSale: true },
      { id: 'sg-better-tee', designId: 'sd-better', name: 'Tee', priceCents: 3500, sizes: TEE_SIZES, colours: ['Black', 'White'], sort: 1, onSale: true },
      { id: 'sg-ruok-tee', designId: 'sd-ruok', name: 'Tee', priceCents: 3500, sizes: TEE_SIZES, colours: ['Yellow'], sort: 1, onSale: true },
    ],
    // The real artwork from the club website's shop, so the demo shows pictures as the live shop does.
    shopPictures: [
      { id: 'sp-member-front', designId: 'sd-member', garmentId: null, colour: null, side: 'front', path: null, url: `${SITE_SHOP}/member-front.jpg`, sort: 0 },
      { id: 'sp-member-back', designId: 'sd-member', garmentId: null, colour: null, side: 'back', path: null, url: `${SITE_SHOP}/member-back.jpg`, sort: 1 },
      { id: 'sp-family-front', designId: 'sd-family', garmentId: null, colour: null, side: 'front', path: null, url: `${SITE_SHOP}/family-front.jpg`, sort: 0 },
      { id: 'sp-family-back', designId: 'sd-family', garmentId: null, colour: null, side: 'back', path: null, url: `${SITE_SHOP}/family-back.jpg`, sort: 1 },
      { id: 'sp-better-front', designId: 'sd-better', garmentId: null, colour: 'Black', side: 'front', path: null, url: `${SITE_SHOP}/supporter-front.jpg`, sort: 0 },
      { id: 'sp-better-back', designId: 'sd-better', garmentId: null, colour: 'Black', side: 'back', path: null, url: `${SITE_SHOP}/supporter-back.jpg`, sort: 1 },
      { id: 'sp-ruok-front', designId: 'sd-ruok', garmentId: null, colour: null, side: 'front', path: null, url: `${SITE_SHOP}/fourth-design-front.jpg`, sort: 0 },
    ],
    shopShipping: ['ACT', 'NSW', 'NT', 'QLD', 'SA', 'TAS', 'VIC', 'WA'].flatMap((state) => [
      { state, method: 'standard' as const, cents: state === 'VIC' ? 1200 : 1500 },
      { state, method: 'express' as const, cents: state === 'VIC' ? 1800 : 2400 },
    ]),
    shopRunners: [],
    shopOrders: [
      {
        id: '5a7e0c21-4d2b-4e8a-9c1f-2b6d8e4a0001', memberId: 'm-spanner', clientRef: '00000000-0000-4000-8000-000000000001', buyerName: 'Mick Doherty',
        roadName: 'Spanner', email: 'spanner@example.com', phone: null, delivery: 'collect', street: null, suburb: null, state: null,
        postcode: null, shippingMethod: null, subtotalCents: 6500, shippingCents: 0, status: 'sent', makeSentAt: at(ago(2)), makeError: null,
        paidOn: null, paidCents: null, ledgerEntryId: null, handedOverOn: null, cancelledAt: null, cancelledBy: null, orderedAt: at(ago(2)),
        lines: [{ id: 'sl-demo-1', orderId: '5a7e0c21-4d2b-4e8a-9c1f-2b6d8e4a0001', garmentId: 'sg-member-hoodie', designName: 'Member', garmentName: 'Hoodie', size: 'XL', colour: 'Black', qty: 1, unitCents: 6500 }],
      },
      {
        id: '7c3b9f40-1e6a-4b2d-8f5c-3a9e1d7b0002', memberId: 'm-torque', clientRef: '00000000-0000-4000-8000-000000000002', buyerName: 'Tania Walsh',
        roadName: 'Torque', email: 'torque@example.com', phone: '0423 555 214', delivery: 'ship', street: '14 Gear St', suburb: 'Footscray',
        state: 'VIC', postcode: '3011', shippingMethod: 'standard', subtotalCents: 7000, shippingCents: 1200, status: 'posted',
        makeSentAt: at(ago(20)), makeError: null, paidOn: ago(18), paidCents: 8200, ledgerEntryId: null, handedOverOn: ago(15),
        cancelledAt: null, cancelledBy: null, orderedAt: at(ago(20)),
        lines: [
          { id: 'sl-demo-2', orderId: '7c3b9f40-1e6a-4b2d-8f5c-3a9e1d7b0002', garmentId: 'sg-better-tee', designName: 'Better with you', garmentName: 'Tee', size: 'M', colour: 'Black', qty: 1, unitCents: 3500 },
          { id: 'sl-demo-3', orderId: '7c3b9f40-1e6a-4b2d-8f5c-3a9e1d7b0002', garmentId: 'sg-ruok-tee', designName: 'R U OK', garmentName: 'Tee', size: 'M', colour: 'Yellow', qty: 1, unitCents: 3500 },
        ],
      },
    ],
  } satisfies Partial<ClubData>);
  return data;
}
