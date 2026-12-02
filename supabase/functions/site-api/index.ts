// site-api: the club website's one door into the app. Deployed with JWT checks OFF (the website has
// no sign-in): GET /site-api/sponsors gives the public sponsor list, GET /site-api/rides the public
// ride list, POST /site-api/enquiry takes a
// "Ride With Us" join enquiry, GET /site-api/charity-rides the charity rides taking website sign-ups
// POST /site-api/charity-signup one such sign-up, GET /site-api/documents the Constitution for
// the site's page, GET /site-api/news the board's notices, POST /site-api/visit a page view and
// GET /site-api/photos the photos the Social Media Officer picked for the site. Everything it does is decided in ../_shared/siteApi.ts, which
// `npm test` checks; the database checks the enquiry again (public.site_enquiry) and keeps the
// spam limits. Only the club website's origins get CORS headers.

import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { handleSiteApi, LOGO_URL_LIFE_S, type PublicCharityRide, type PublicDocument, type PublicNews, type PublicRide, type PublicSitePhotoRow, type SponsorRow } from '../_shared/siteApi.ts';
import { readGuestPassBody } from '../_shared/guestPassEndpoint.ts';
import { RECOGNITION_BUCKET, RECOGNITION_URL_SECONDS } from '../_shared/guestRecognition.ts';

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // The path after the function's own name: /site-api/sponsors -> /sponsors.
  const path = url.pathname.replace(/^\/+site-api(?=\/|$)/, '') || '/';

  // As anon: list_sponsors() hides the member deals, the same as a signed-out phone.
  const asAnon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
  });
  // The service role only for site_enquiry() (nobody else may call it) and for signing logo links.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  const body = req.method === 'POST' ? path.startsWith('/guest-pass/') ? await readGuestPassBody(req) : await req.json().catch(() => null) : null;
  const out = await handleSiteApi(
    { method: req.method, path, origin: req.headers.get('origin'), body },
    {
      guestPass: {
        signPhoto: async path => {
          const r = await admin.storage.from(RECOGNITION_BUCKET).createSignedUrl(path, RECOGNITION_URL_SECONDS);
          if (r.error || !r.data) throw new Error();
          return r.data.signedUrl;
        },
        hash: async token => {
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
          return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        },
        rpc: async (name, args) => {
          const result = await admin.rpc(name, args);
          return { data: result.data, error: result.error ? { message: result.error.message } : null };
        },
      },
      listSponsors: async () => {
        const r = await asAnon.rpc('list_sponsors');
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []) as SponsorRow[];
      },
      listRides: async () => {
        const r = await asAnon.rpc('public_rides_labeled');
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []) as PublicRide[];
      },
      signLogo: async (logoPath) => {
        const r = await admin.storage.from('sponsor-logos').createSignedUrl(logoPath, LOGO_URL_LIFE_S);
        return r.error ? null : r.data.signedUrl;
      },
      enquire: async (e) => {
        const r = await admin.rpc('site_enquiry', { p_name: e.name, p_email: e.email, p_chapter: e.chapter, p_about: e.about });
        return r.error ? r.error.message : null;
      },
      listCharityRides: async () => {
        const r = await asAnon.rpc('public_charity_rides');
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []) as PublicCharityRide[];
      },
      listGuestCharityEvents: async () => {
        const r = await asAnon.rpc('guest_charity_events', { p_ride: null });
        if (r.error) throw new Error(r.error.message);
        return r.data ?? [];
      },
      guestCharitySignup: async (s) => {
        const r = await admin.rpc('guest_charity_signup', {
          p_ride: s.ride, p_name: s.name, p_email: s.email, p_phone: s.phone, p_riding: s.riding, p_pillion: s.pillion,
          p_guests: s.guests, p_guest_names: s.guest_names, p_job: s.job, p_notes: s.notes,
        });
        return r.error ? r.error.message : null;
      },
      listParticipationEvents: async () => {
        const r = await asAnon.rpc('participation_events').abortSignal(AbortSignal.timeout(3000));
        if (r.error) throw new Error(r.error.message);
        return Array.isArray(r.data) ? r.data : [];
      },
      websiteSignup: async (s) => {
        const r = await admin.rpc('website_signup', {
          p_ride: s.ride, p_name: s.name, p_email: s.email, p_phone: s.phone, p_riding: s.riding, p_pillion: s.pillion,
          p_guests: s.guests, p_guest_names: s.guest_names, p_job: s.job, p_notes: s.notes,
        });
        return r.error ? r.error.message : null;
      },
      listDocuments: async () => {
        const r = await asAnon.rpc('public_documents');
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []) as PublicDocument[];
      },
      listNews: async () => {
        const r = await asAnon.rpc('public_site_news');
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []) as PublicNews[];
      },
      countVisit: async (page) => {
        const r = await admin.rpc('site_visit', { p_page: page });
        if (r.error) throw new Error(r.error.message);
      },
      listPhotos: async () => {
        const r = await asAnon.rpc('public_site_photos');
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []) as PublicSitePhotoRow[];
      },
      signPhoto: async (bucket, path, download) => {
        if (bucket !== 'chat-media' && bucket !== 'site-media') return null;
        const r = await admin.storage.from(bucket).createSignedUrl(path, LOGO_URL_LIFE_S, download ? { download } : undefined);
        return r.error ? null : r.data.signedUrl;
      },
    },
  );
  if (out.status === 204) return new Response(null, { status: 204, headers: out.headers });
  return Response.json(out.body, { status: out.status, headers: out.headers });
});
