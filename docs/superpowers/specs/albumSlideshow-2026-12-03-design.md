# Private ride-album slideshow

Bounded, read-only next-build work. Self-approved under AGENTS.md and the root's autonomous dream-build instruction; Jeff/root may veto. Release remains held.

## Source evidence and approach

`ride_wall` in `20271000000100_gallery.sql` returns all ride media without a bound. `MediaViewerContent` in `photos.tsx` retains passed items and uses the provider's four-minute signed-URL cache. Reusing that snapshot would not provide current-content revalidation.

Use existing `searchPhotos({ rideId }, cursor)` instead: one page with a target of 60 items and whole-message groups, then keep photo references only. Explicit older-page navigation avoids presenting this page as the whole album. The existing `lookupMedia` / `bookmark_source_media` resolver rechecks membership, chat access, removal, own blocks and reports. A fresh exact lookup must precede image URL resolution and follow it before display; changed image metadata fails closed. No SQL, new entitlement, service or native dependency is needed.

Alternative considered: load every ride-wall item. Rejected for its unbounded payload and stale snapshot handling. Alternative considered: change the general media viewer. Rejected because it widens this isolated presentation increment and mixes download/takedown actions into the slideshow.

## Behaviour and access

- Route contract: `AlbumSlideshow: { rideId: string }`; exported `AlbumSlideshowScreen({ rideId, onBack })`. Root owns navigation, album entry and comms integration.
- One image at a time, previous/next, explicit `Play · 8 seconds` / `Pause`, initially paused. Manual movement pauses. No wraparound; stop at the page's end. Older page is deliberate and pauses playback; return-to-latest is explicit.
- Label `Photo X of Y on this page`; explain that videos remain in the album and an older-page control may lead to pages without photos. Never claim all album photos.
- Each load clears the old image and caption before any await. Current owner and lifecycle checks run around awaited source reads. References from a page never authorize a display.
- Displayed photo expires after 30 seconds and is hidden before revalidation. Check source identity, current approved non-Family membership, block/report state, focus, AppState and auth epoch. Blur/background/account change clears all content and pauses. Resume starts fresh and paused. Image errors discard content and expose retry.
- Exact lookup confirms the same source ID, album membership, kind and current path; recheck after URL resolution prevents a removal during URL loading from publishing. No persistent image cache (`cachePolicy="none"`), prefetch, offline fallback or retained screenshot is introduced. Server-side changes can only become known on a read; the 30-second lease bounds their visibility rather than claiming instantaneous remote revocation.

## Review correction: delayed evidence and web HTTP cache

The independent review reproduced an old final-lookup response receiving a new lease on arrival. The lease now starts at the beginning of the entire selected-photo check (earlier than its final exact authorization request). The whole operation has the same deadline; elapsed evidence is rejected, and pending material is cleared at the deadline even if a response never arrives.

Installed `expo-image` 58.0.17 `src/web/ImageWrapper.tsx` passes a plain URI to `<img>`. Its `hooks.ts` only fetches when headers exist and then maps `cachePolicy="none"` to `no-cache`, which still permits HTTP caching. On web only, fetch image bytes with `cache: 'no-store'`, then use a controller-owned temporary blob URL. Abort requests and revoke blob URLs synchronously on selected-photo changes, page changes, focus/auth/background invalidation, expiry, image error and disposal. Reject late fetch/body completions after cleanup; never fall back to the remote signed URL. Native Image handling remains unchanged. Final exact authorization follows materialization, and the original request-start deadline still applies.

## Surface direction

Experience mode within the existing Stencilled on Steel system. The image leads, with quiet bone captions on ink, stencil page position and 48px explicit controls. A normal stack screen keeps native Back; a visible Back to album button remains available in empty/error states. No fades, gestures that hide controls, invented branding, robot, cards inside cards or automatic playback.

## Verification and hold

Test reference projection, page honesty, removal/block/role/account changes, late async results, expired images, page ends, manual pause and older-page boundaries. Run scoped tests, typecheck and focused lint. Root supplies independent review and integrated 390×844 demo/live screen inspection. No commit, deploy, messages, database write, paid operation, download/export/casting or public showcase.
