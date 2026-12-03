# Album slideshow handoff

Implementation frozen for root integration and fresh review. Release remains held. No SQL or shared file edits were made by this task.

## Contract

Import `AlbumSlideshowScreen` from `src/screens/albumSlideshowScreen.tsx`. Props: `{ rideId: string; onBack(): void }`.

Root integration: `AlbumSlideshow: { rideId: string }` route; album entry label `Photo slideshow`, restricted with existing member access and at least one photo when known; generic route title `Photo slideshow`; pass `navigation.goBack()` for `onBack`; add route to the comms-overlay exclusion. Do not pass media arrays, captions, authors or signed URLs in navigation.

Current API dependency is existing `searchPhotos({rideId}, cursor)` and `lookupMedia`/`bookmark_source_media`. These require their existing gallery-search/Saved-source capabilities, and fail closed if unavailable. This does not depend on held gallery200 or buddy220 SQL.

## Verification

- `node --import tsx --test src/data/albumSlideshow.test.ts src/data/albumSlideshowWebMedia.test.ts src/screens/albumSlideshowScreen.test.ts`: 30 passed after the independent review fixes.
- `npm run typecheck`: exit 0.
- `npx eslint src/domain/albumSlideshow.ts src/data/albumSlideshow.ts src/data/albumSlideshow.test.ts src/data/albumSlideshowWebMedia.ts src/data/albumSlideshowWebMedia.test.ts src/screens/albumSlideshowScreen.tsx src/screens/albumSlideshowScreen.test.ts`: exit 0.
- Impeccable `detect --target src/screens/albumSlideshowScreen.tsx`: exit 0, no output/findings.
- No schema mutation, database test, full suite, bundle/export, commit or deployment.

Actual TSX harness covers pre-effect focus masking, Android blur, role/source changes, live A-to-B-to-A races, page counts and image-load play gating. Controller tests cover missing/removed content, changed image path, signed-URL races, expiry/offline error, late pages, video-only pages, manual pause, page end and pause during a pending automatic transition.

## Independent review fixes

Both Important findings were reproduced and fixed. A final authorization response held for 40 seconds now yields no image, caption or fresh lease. The lease starts at the beginning of the selected-photo check; its deadline also clears pending material if an authorization reply never finishes. Network time consumes that original lease.

The installed Expo 58.0.17 web implementation was inspected: `src/web/ImageWrapper.tsx` renders plain URI sources as ordinary `<img>` requests, while `src/web/hooks.ts` only fetches header-bearing sources and maps `none` to `no-cache`. The new `albumSlideshowWebMedia.ts` instead uses `fetch` with `cache: 'no-store'`, omitted credentials, no referrer, an abort signal and no redirects. Image receives only a temporary blob URL. The controller aborts and revokes before navigation/photo/page switches, blur/background/auth/source invalidation, errors or expiry. Generation/current checks reject late fetch/body results; no signed-URL fallback exists. Native Image handling is unchanged.

New meaningful tests cover 40-second delayed authorization, network-consumed leases, hung authorization cleanup, no-store fetch options, replacement revocation, late fetch/body suppression, actual web screen lifecycle cleanup, auth invalidation during pending blob bytes, display expiry, native separation and Pause during an automatic web download. Tests were red before the lease/loader implementation; the pause cleanup regression was also reproduced before fixing it. Fresh re-review requested against the hashes below.

## Design critique, audit and polish

DEGRADED: single-context source inspection; root explicitly prohibited child agents and owns the fresh final review and integrated screen inspection.

Inherited ink/bone/stencil system, contained full image, explicit button labels, 48px shared controls, wrapping Previous/Next row, scrollable large captions and no animation. Loading/error/empty/last-page states are present. Old image and caption are removed before checks; no-cache image is mounted only after current exact reads. Play is initially off, waits for image load, and Pause remains available during a slow transition. Copy labels counts as this page, never all photos. Questions skipped: autonomous bounded design authorization.

Root must inspect 390×844 demo and live entry, landscape/large text, slow image load, older video-only pages, image failure, return-from-background paused, sign-out/account switch, known block/removal and 30-second lease refresh. Browser/native screenshot inspection was not performed by this task; this handoff is not release clearance.

## Limits

The page target is 60 items with complete message groups. Photos are shown from that page only, with deliberate older-page navigation; the whole-album total is not displayed. Known local access changes hide immediately; remote changes are discovered by current reads and bounded by the 30-second request-start lease, not claimed to be instant. No media prefetch, persistent cache, offline mode, export, user download, public showcase or casting is added. Browser cache behaviour is controlled by the explicit web byte loader; `cachePolicy="none"` alone is not treated as that guarantee. No cache entries from other existing app surfaces are erased by this increment.

## Frozen SHA-256

- `src/domain/albumSlideshow.ts`: `6A76427C59B3470242073185F61ABC1DB515CF6211445B7060BA747F9D331F18`
- `src/data/albumSlideshow.ts`: `3B747CB13BE56A67A3EF977C5B40E80548574B972EE4BD7CFD226A9D6464E6D3`
- `src/data/albumSlideshow.test.ts`: `7234B56858A3883F9AB178B4BD4D74ADE94A7C9A61E85625E6C2721260299AE2`
- `src/data/albumSlideshowWebMedia.ts`: `4C86DBD6A246DED95E2449B802C5F9718595FC424545BB343458505B2319A546`
- `src/data/albumSlideshowWebMedia.test.ts`: `F25DA236A061322FC02A8DAF7933831D14D7D42C4F472F6D41E9E9F2AAF23690`
- `src/screens/albumSlideshowScreen.tsx`: `200BA6AEA2537BD1E8A7C26301D6DC84ECB603376A8584318F12C2ED62964EA3`
- `src/screens/albumSlideshowScreen.test.ts`: `352543FFB208D82FDDAAEC06BE03356B5C79F3BFCF56BE26DD71371D01E934F6`
