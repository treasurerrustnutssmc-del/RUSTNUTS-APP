# Private ride-album slideshow implementation plan

> **For agentic workers:** Use superpowers:executing-plans inline; root owns the independent final review. No child agents.

**Goal:** Browse a current private ride-album page as a deliberate photo slideshow.

**Architecture:** Existing gallery page and exact media resolver feed a fail-closed controller. A lifecycle-gated screen renders only its currently leased photo. Shared navigation is root-owned.

**Tech stack:** Existing TypeScript, React Native 0.88, Expo 58 Image, React Navigation.

**Spec:** `docs/superpowers/specs/albumSlideshow-2026-12-03-design.md`.

## Global constraints

New albumSlideshow-prefixed files only. No SQL, native dependency, download/export/public content, automatic initial play or release. Keep page counts truthful. Stop work at 15% remaining usage and report to root.

## Review focus

Account A-to-B-to-A races; permission changes while URLs resolve; remote removal during pause; video-only older pages; small screens and large text.

## Task 1 — controller and current references

- [x] Write failing tests in `src/data/albumSlideshow.test.ts` for reference-only pages, source identity, expiry, late completions, exact removal, changed path, playback and pagination.
- [x] Run the focused test and observe expected missing implementation failure.
- [x] Implement `src/domain/albumSlideshow.ts` and `src/data/albumSlideshow.ts`; use injected sources and clock for meaningful race tests.
- [x] Run focused tests to green.

## Task 2 — private screen

- [x] Implement `src/screens/albumSlideshowScreen.tsx` with focus/AppState/auth/owner guards, current local sources, no-cache image, page copy and controls.
- [x] Run typecheck and focused lint; correct findings.
- [x] Perform manual source critique/audit/polish and provide root the frozen integration contract and visual test checklist.
- [ ] Root integration, fresh independent review and demo/live 390×844 visual verification remain release gates.

## Ledger

- Design evidence: `ride_wall` unbounded; `searchPhotos` bounded by whole-message page; `lookupMedia` already current-access protected. No database change.
- Usage before implementation: 29% remaining.
- TDD evidence: missing domain module failure, then green controller tests; lifetime function missing failure, then green; timed-play-before-image-load assertion and pause-during-transition assertion both failed before their fixes.
- Initial scoped tests: 16 passed. Independent review then identified delayed authorization evidence and web HTTP caching.
- Review corrections: request-start lease with deadline cleanup; web-only no-store fetch/abort/blob lifetime port; native unchanged. Scoped tests now 30 passed, including delayed final authorization, pending auth cleanup, pending web body auth invalidation, expiry cleanup and Pause during download. Typecheck, focused eslint and Impeccable detector exit 0. No SQL/full-suite/export run.
- Last usage read: 24% remaining.
