// The club website's one door into the app, without the network or the database (both are passed
// in), so `npm test` runs exactly what the site-api Edge Function runs.
//   GET  /sponsors  the public sponsor list (no member deals), logos as signed URLs
//   GET  /rides     the public ride list (public.public_rides: no RSVPs, no member data)
//   POST /enquiry   a "Ride With Us" join enquiry, checked here and again in the database
//   GET  /charity-rides   charity rides taking sign-ups from the website (public.public_charity_rides)
//   POST /charity-signup  a sign-up for one of them, checked here and again in the database
//   GET  /documents  the Constitution as the library shows it (public.public_documents), for the site's page
//   GET  /news      club news the board posted for the website (public.public_site_news): newest five, nothing personal
//   POST /visit     one page view for the counter (public.site_visit): the page path only, 204 whatever happens
//   GET  /photos    club photos picked for the website (public.public_site_photos): signed links, captions, nothing personal
// The check words are the app's (src/domain/enquiries.ts, src/domain/websiteSignups.ts); tests keep them the same.

export const ALLOWED_ORIGINS = ['https://www.rustnutssmc.com.au', 'https://rustnutssmc.com.au'];
export const SPONSORS_CACHE = 'public, max-age=900';
/** Signed logo links outlive the cached list, so a cached page never shows a dead logo. */
export const LOGO_URL_LIFE_S = 3600;
import { PUBLIC_CLUB_EMAIL, publicGuestFields, type PublicGuestEvent } from './guestCharity.ts';
import { guestPassEndpoint, type GuestPassEndpointDeps } from './guestPassEndpoint.ts';
export const CLUB_EMAIL = PUBLIC_CLUB_EMAIL;

export const ENQUIRY_WORDS = {
  noName: 'Tell us your name.',
  longName: 'Keep your name to 80 characters.',
  badEmail: 'That email address does not look right.',
  noChapter: 'Pick a chapter: West, North or either.',
  longAbout: 'Keep it to 600 characters.',
  tooMany: 'Too many enquiries just now. Try again later, or email the club.',
} as const;
export const CHARITY_CACHE = 'public, max-age=300';
/** The Constitution changes rarely and weighs 90 KB: an hour. */
export const DOCUMENTS_CACHE = 'public, max-age=3600';
/** A taken-down notice should leave the home page within a few minutes. */
export const NEWS_CACHE = 'public, max-age=300';
/** The photo list changes rarely; signed links last an hour (LOGO_URL_LIFE_S), so a cached page never shows a dead photo. */
export const PHOTOS_CACHE = 'public, max-age=900';
export const SIGNUP_WORDS = {
  notOnWebsite: 'This ride isn’t taking sign-ups from the website.',
  closed: 'Sign-ups have closed.',
  noName: 'Tell us your name.',
  longName: 'Keep your name to 80 characters.',
  badEmail: 'That email address does not look right.',
  longPhone: 'Keep the phone number to 30 characters.',
  nothingPicked: 'Say you’re riding, or pick a job to help with.',
  pillionNeedsRider: 'A pillion needs a rider: say you’re riding too.',
  guests: 'Guests: 0 to 10.',
  jobNotListed: 'That job isn’t on the list.',
  tooLong: 'Keep it short: 200 characters for guests’ names, 200 for notes.',
  tooMany: 'Too many sign-ups just now. Try again later, or email the club.',
  full: 'The ride’s full.',
  alreadyOn: 'That email is already on the list for this ride. To change it, email the club.',
} as const;
const CHAPTERS = ['west', 'north', 'either'];
const VISIT_PAGE = /^\/[a-z0-9/._-]*$/;
/** The page as counted (src/domain/siteVisits.ts cleanVisitPage): a lower-case site path, "/" for home, else null. */
export function cleanVisitPage(raw: string): string | null {
  let page = raw.trim();
  if (page === '' || page === '/index.html') return '/';
  if (!page.startsWith('/')) page = `/${page}`;
  if (page.length > 80 || !VISIT_PAGE.test(page)) return null;
  return page;
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface SponsorRow {
  id: string;
  name: string;
  blurb: string | null;
  url: string | null;
  deal: string | null;
  logo_path: string | null;
}

export interface PublicRide {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  category: string;
  location: string | null;
  notes: string | null;
  cancelled_at: string | null;
  labels?: string[];
  host_category?: string | null;
  guests_welcome?: boolean;
}

/** Only the deliberate public projection may leave this endpoint. */
function publicRideFields(r: PublicRide): PublicRide {
  return { id: r.id, title: r.title, starts_at: r.starts_at, ends_at: r.ends_at, all_day: r.all_day,
    category: r.category, location: r.location, notes: r.notes, cancelled_at: r.cancelled_at,
    ...(Array.isArray(r.labels) ? { labels: r.labels.filter(x => ['north','west','club','supported','non_nuts'].includes(x)) } : {}),
    ...(r.host_category !== undefined ? { host_category: r.host_category === 'north' || r.host_category === 'west' ? r.host_category : null } : {}),
    ...(r.guests_welcome !== undefined ? { guests_welcome: r.guests_welcome === true } : {}) };
}

export interface PublicCharityRide {
  ride_id: string;
  title: string;
  starts_at: string;
  all_day: boolean;
  location: string | null;
  cause: string;
  about: string | null;
  closes_on: string | null;
  jobs: string[];
  places: number | null;
  places_left: number | null;
  open: boolean;
}

export interface PublicDocument {
  kind: string;
  title: string;
  label: string;
  approving_body: string | null;
  approved_on: string | null;
  commences_on: string | null;
  published_at: string;
  body: string;
}

/** One notice as public_site_news() returns it (src/domain/siteNews.ts PublicNews). */
export interface PublicNews {
  id: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
}

/** One photo as public_site_photos() returns it (src/domain/sitePhotos.ts PublicSitePhoto). */
export interface PublicSitePhotoRow {
  id: string;
  bucket: string;
  path: string;
  width: number;
  height: number;
  caption: string | null;
  taken_at: string;
  /** The gallery (20271000000100): videos, their Cloudflare addresses, and the album. */
  kind?: 'photo' | 'video';
  video_url?: string | null;
  poster_url?: string | null;
  poster_path?: string | null;
  album?: string | null;
  album_date?: string | null;
}

/** One photo or video as the website gets it from GET /photos. */
export interface SitePhotoOut {
  id: string;
  kind: 'photo' | 'video';
  /** The picture to show: the photo, or the video's still. */
  url: string | null;
  width: number;
  height: number;
  caption: string | null;
  taken_at: string;
  album: string | null;
  album_date: string | null;
  /** The video itself (Cloudflare), or null for a photo. */
  video: string | null;
  /** A link that saves the file instead of opening it. */
  download: string | null;
}

/** The saved file's name: rustnuts-<date>-<id>.<ending>, as the app's Save names it. */
export const downloadName = (id: string, takenAt: string, path: string) =>
  `rustnuts-${takenAt.slice(0, 10)}-${id.replace(/[^a-z0-9]/gi, '').slice(0, 8)}.${/\.([a-z0-9]{2,4})$/i.exec(path)?.[1]?.toLowerCase() ?? 'jpg'}`;

export interface CleanSignup {
  ride: string;
  name: string;
  email: string;
  phone: string | null;
  riding: boolean;
  pillion: boolean;
  guests: number;
  guest_names: string | null;
  job: string | null;
  notes: string | null;
}

export interface CleanEnquiry {
  name: string;
  email: string;
  chapter: string;
  about: string | null;
}

export interface SiteApiDeps {
  guestPass?: GuestPassEndpointDeps;
  /** public.list_sponsors() as anon. */
  listSponsors: () => Promise<SponsorRow[]>;
  /** public.public_rides_labeled() as anon; older injected adapters may omit added metadata. */
  listRides: () => Promise<PublicRide[]>;
  /** A signed URL for a logo in the sponsor-logos bucket, or null when it won't sign. */
  signLogo: (path: string) => Promise<string | null>;
  /** public.site_enquiry(...) with the service role: the database's refusal, or null when kept. */
  enquire: (enquiry: CleanEnquiry) => Promise<string | null>;
  /** public.public_charity_rides() as anon. */
  listCharityRides: () => Promise<PublicCharityRide[]>;
  /** The strict public guest projection; optional only for older adapters. Never fall back to the broader list. */
  listGuestCharityEvents?: () => Promise<PublicGuestEvent[]>;
  guestCharitySignup?: (signup: CleanSignup) => Promise<string | null>;
  /** Currently open participation forms from public.participation_events() as anon. */
  listParticipationEvents: () => Promise<{ rideId: string; guestsAllowed: boolean }[]>;
  /** public.website_signup(...) with the service role: the database's refusal, or null when kept. */
  websiteSignup: (signup: CleanSignup) => Promise<string | null>;
  /** public.public_documents() as anon. */
  listDocuments: () => Promise<PublicDocument[]>;
  /** public.public_site_news() as anon. */
  listNews: () => Promise<PublicNews[]>;
  /** public.site_visit(page) with the service role. */
  countVisit: (page: string) => Promise<void>;
  /** public.public_site_photos() as anon. */
  listPhotos: () => Promise<PublicSitePhotoRow[]>;
  /** A signed URL for a photo in the chat-media or site-media bucket, or null when it won't sign.
   *  With `download`, the link saves the file under that name instead of opening it. */
  signPhoto: (bucket: string, path: string, download?: string) => Promise<string | null>;
}

export interface SiteRequest {
  method: string;
  /** The path after the function name, like "/sponsors". */
  path: string;
  origin: string | null;
  body: unknown;
}

export interface SiteResponse {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

const webAppOrigin = 'https://treasurerrustnutssmc-del.github.io';
// Kept in step with src/domain/participationLinks.ts by the site API tests.
const webSignIn = webAppOrigin + '/RUSTNUTS-APP/ride-68e58a114b/?charity=';
const canBookFrom = (origin: string) => ALLOWED_ORIGINS.includes(origin) || origin === webAppOrigin;

function corsFor(origin: string | null, booking = false): Record<string, string> {
  if (!origin || !(booking ? canBookFrom(origin) : ALLOWED_ORIGINS.includes(origin))) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    vary: 'origin',
  };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Why this form can't be kept, or null, in the app's order and words. */
export function enquiryProblem(input: { name: string; email: string; chapter: string; about: string }): string | null {
  const name = input.name.trim();
  if (!name) return ENQUIRY_WORDS.noName;
  if (name.length > 80) return ENQUIRY_WORDS.longName;
  const email = input.email.trim();
  if (email.length > 200 || !EMAIL.test(email)) return ENQUIRY_WORDS.badEmail;
  if (!CHAPTERS.includes(input.chapter)) return ENQUIRY_WORDS.noChapter;
  if (input.about.trim().length > 600) return ENQUIRY_WORDS.longAbout;
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SignupForm {
  ride: string;
  name: string;
  email: string;
  phone: string;
  riding: boolean;
  pillion: boolean;
  guests: number;
  guestNames: string;
  job: string;
  notes: string;
}

/**
 * Why a website sign-up form can't be sent on, or null, in the database's order and words. The
 * ride itself (does it take website sign-ups, is it closed, is the job on its list, is it full) is
 * the database's to judge, so here it's the form alone; a job is checked against the list there.
 */
export function signupProblem(f: SignupForm): string | null {
  if (!UUID.test(f.ride)) return SIGNUP_WORDS.notOnWebsite;
  const name = f.name.trim();
  if (!name) return SIGNUP_WORDS.noName;
  if (name.length > 80) return SIGNUP_WORDS.longName;
  const email = f.email.trim();
  if (email.length > 200 || !EMAIL.test(email)) return SIGNUP_WORDS.badEmail;
  if (f.phone.trim().length > 30) return SIGNUP_WORDS.longPhone;
  const job = f.job.trim();
  if (!f.riding && !job) return SIGNUP_WORDS.nothingPicked;
  if (!f.riding && f.pillion) return SIGNUP_WORDS.pillionNeedsRider;
  if (!Number.isInteger(f.guests) || f.guests < 0 || f.guests > 10) return SIGNUP_WORDS.guests;
  if (f.guestNames.trim().length > 200 || f.notes.trim().length > 200) return SIGNUP_WORDS.tooLong;
  return null;
}

export async function handleSiteApi(req: SiteRequest, deps: SiteApiDeps): Promise<SiteResponse> {
  const path = req.path.replace(/\/+$/, '') || '/';
  const cors = corsFor(req.origin, path === '/charity-signup' || path === '/guest-charity-signup' || path.startsWith('/guest-pass/'));
  const reply = (status: number, body: unknown, extra: Record<string, string> = {}): SiteResponse => ({
    status, body, headers: { ...cors, ...extra },
  });
  if (req.method === 'OPTIONS') return reply(204, null);

  if (path.startsWith('/guest-pass/')) {
    const headers = { 'cache-control': 'no-store' };
    if (req.method !== 'POST') return reply(405, { error: 'POST an event pass request.' }, headers);
    if (req.origin && !canBookFrom(req.origin)) return reply(403, { error: 'Event passes come from the club website or app.' }, headers);
    if (!deps.guestPass) return reply(503, { error: 'Event passes are not available just now.' }, headers);
    const result = await guestPassEndpoint(path.slice('/guest-pass/'.length), req.body, deps.guestPass);
    return reply(result.status, result.body, headers);
  }

  if (path === '/sponsors') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the sponsors.' });
    let rows: SponsorRow[];
    try {
      rows = await deps.listSponsors();
    } catch {
      return reply(503, { error: 'The sponsor list is not available just now.' }, { 'cache-control': 'no-store' });
    }
    const sponsors = await Promise.all(rows.map(async (s) => ({
      id: s.id,
      name: s.name,
      blurb: s.blurb,
      url: s.url,
      logo: s.logo_path ? await deps.signLogo(s.logo_path).catch(() => null) : null,
    })));
    return reply(200, { sponsors }, { 'cache-control': SPONSORS_CACHE });
  }

  if (path === '/rides') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the rides.' });
    try {
      return reply(200, { rides: (await deps.listRides()).map(publicRideFields) }, { 'cache-control': SPONSORS_CACHE });
    } catch {
      return reply(503, { error: 'The ride list is not available just now.' }, { 'cache-control': 'no-store' });
    }
  }

  if (path === '/enquiry') {
    if (req.method !== 'POST') return reply(405, { error: 'POST an enquiry.' });
    // A browser on another site: the form is the club website's only.
    if (req.origin && !ALLOWED_ORIGINS.includes(req.origin)) return reply(403, { error: 'Enquiries come from the club website.' });
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    // The honeypot: a field people never see. Filled in means a robot; say thanks and keep nothing.
    if (str(b.website).trim()) return reply(200, { ok: true });
    const input = { name: str(b.name), email: str(b.email), chapter: str(b.chapter), about: str(b.about) };
    const problem = enquiryProblem(input);
    if (problem) return reply(400, { error: problem });
    const about = input.about.trim();
    const clean: CleanEnquiry = {
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      chapter: input.chapter,
      about: about ? about : null,
    };
    let refusal: string | null;
    try {
      refusal = await deps.enquire(clean);
    } catch {
      return reply(503, { error: `Something went wrong on our side. Email the club at ${CLUB_EMAIL}.` });
    }
    if (refusal === ENQUIRY_WORDS.tooMany) return reply(429, { error: refusal });
    if (refusal && (Object.values(ENQUIRY_WORDS) as string[]).includes(refusal)) return reply(400, { error: refusal });
    // Anything else the database said (a grant, a constraint) isn't for the public.
    if (refusal) return reply(503, { error: `Something went wrong on our side. Email the club at ${CLUB_EMAIL}.` });
    return reply(200, { ok: true });
  }

  if (path === '/guest-charity-events') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the charity events.' });
    try {
      if (!deps.listGuestCharityEvents) throw new Error('Guest event adapter unavailable');
      const events = (await deps.listGuestCharityEvents()).filter(e => UUID.test(e.rideId))
        .map(e => ({ ...publicGuestFields(e), event_url: webSignIn + e.rideId }));
      return reply(200, { events }, { 'cache-control': 'no-store' });
    } catch {
      return reply(503, { error: 'The charity event list is not available just now.' }, { 'cache-control': 'no-store' });
    }
  }

  if (path === '/charity-rides') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the charity rides.' });
    try {
      const [rides, forms] = await Promise.all([
        deps.listCharityRides(), deps.listParticipationEvents().catch(() => []),
      ]);
      const guestRides = new Set(forms.filter((form) => form?.guestsAllowed === true).map((form) => form.rideId));
      const listings = rides.map((ride) => guestRides.has(ride.ride_id) && UUID.test(ride.ride_id)
        ? { ...ride, sign_in_url: webSignIn + ride.ride_id } : ride);
      return reply(200, { rides: listings }, { 'cache-control': guestRides.size ? 'no-store' : CHARITY_CACHE });
    } catch {
      return reply(503, { error: 'The charity ride list is not available just now.' }, { 'cache-control': 'no-store' });
    }
  }

  if (path === '/documents') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the documents.' });
    try {
      return reply(200, { documents: await deps.listDocuments() }, { 'cache-control': DOCUMENTS_CACHE });
    } catch {
      return reply(503, { error: 'The club documents are not available just now.' }, { 'cache-control': 'no-store' });
    }
  }

  if (path === '/news') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the news.' });
    try {
      return reply(200, { news: await deps.listNews() }, { 'cache-control': NEWS_CACHE });
    } catch {
      return reply(503, { error: 'Club news is not available just now.' }, { 'cache-control': 'no-store' });
    }
  }

  if (path === '/photos') {
    if (req.method !== 'GET') return reply(405, { error: 'GET the photos.' });
    let rows: PublicSitePhotoRow[];
    try {
      rows = await deps.listPhotos();
    } catch {
      return reply(503, { error: 'The club photos are not available just now.' }, { 'cache-control': 'no-store' });
    }
    const sign = (bucket: string, path: string, download?: string) => deps.signPhoto(bucket, path, download).catch(() => null);
    const out = await Promise.all(rows.map(async (p): Promise<SitePhotoOut | null> => {
      const base = { id: p.id, width: p.width, height: p.height, caption: p.caption, taken_at: p.taken_at, album: p.album ?? null, album_date: p.album_date ?? null };
      if (p.kind === 'video') {
        // A video shows only once it's on the club's Cloudflare storage (the database holds it back till then too).
        if (!p.video_url) return null;
        const still = p.poster_url ?? (p.poster_path ? await sign(p.bucket, p.poster_path) : null);
        return { ...base, kind: 'video', url: still, video: p.video_url, download: `${p.video_url}?download=1` };
      }
      const url = await sign(p.bucket, p.path);
      if (url === null) return null; // a photo that won't sign just isn't shown; the rest still are
      return { ...base, kind: 'photo', url, video: null, download: await sign(p.bucket, p.path, downloadName(p.id, p.taken_at, p.path)) };
    }));
    return reply(200, { photos: out.filter((p): p is SitePhotoOut => p !== null) }, { 'cache-control': PHOTOS_CACHE });
  }

  if (path === '/visit') {
    if (req.method !== 'POST') return reply(405, { error: 'POST a page view.' });
    if (req.origin && !ALLOWED_ORIGINS.includes(req.origin)) return reply(403, { error: 'Page views come from the club website.' });
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const page = cleanVisitPage(str(b.page));
    // Never an error to the page: a bad path or a database hiccup just isn't counted.
    if (page) await deps.countVisit(page).catch(() => undefined);
    return { status: 204, body: null, headers: { ...corsFor(req.origin), 'cache-control': 'no-store' } };
  }

  if (path === '/charity-signup' || path === '/guest-charity-signup') {
    if (req.method !== 'POST') return reply(405, { error: 'POST a sign-up.' });
    if (req.origin && !canBookFrom(req.origin)) return reply(403, { error: 'Sign-ups come from the club website or app.' });
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (str(b.website).trim()) return reply(200, { ok: true });
    const form: SignupForm = {
      ride: str(b.ride), name: str(b.name), email: str(b.email), phone: str(b.phone),
      riding: b.riding === true, pillion: b.pillion === true, guests: typeof b.guests === 'number' ? b.guests : Number.NaN,
      guestNames: str(b.guestNames), job: str(b.job), notes: str(b.notes),
    };
    const problem = signupProblem(form);
    if (problem) return reply(400, { error: problem });
    const orNull = (v: string) => (v.trim() ? v.trim() : null);
    const clean: CleanSignup = {
      ride: form.ride, name: form.name.trim(), email: form.email.trim().toLowerCase(), phone: orNull(form.phone),
      riding: form.riding, pillion: form.riding && form.pillion, guests: form.guests, guest_names: orNull(form.guestNames),
      job: orNull(form.job), notes: orNull(form.notes),
    };
    let refusal: string | null;
    try {
      if (path === '/guest-charity-signup') {
        if (!deps.guestCharitySignup) throw new Error('Guest booking adapter unavailable');
        refusal = await deps.guestCharitySignup(clean);
      } else refusal = await deps.websiteSignup(clean);
    } catch {
      return reply(503, { error: `Something went wrong on our side. Email the club at ${CLUB_EMAIL}.` });
    }
    if (refusal === SIGNUP_WORDS.tooMany) return reply(429, { error: refusal });
    if (refusal && (Object.values(SIGNUP_WORDS) as string[]).includes(refusal)) return reply(400, { error: refusal });
    if (refusal) return reply(503, { error: `Something went wrong on our side. Email the club at ${CLUB_EMAIL}.` });
    return reply(200, { ok: true });
  }

  return reply(404, { error: 'No such page.' });
}
