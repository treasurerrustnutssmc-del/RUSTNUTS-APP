# Gallery Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search all permitted media and browse older empty ride albums.

**Architecture:** Shared query/page types and literal keyword rules, a pure demo implementation, typed RPC adapters and guarded PostgreSQL queries. Photos opts into the new APIs; existing APIs remain compatible.

**Tech Stack:** Expo 58, React Native, TypeScript/node:test, PostgreSQL 17.

**Spec:** `docs/superpowers/specs/2026-12-02-gallery-search-design.md`

## Global Constraints

- Member-private only; public website approval/projection unchanged. No external AI/search, native dependency, live writes or commits.
- Apply existing read/block/removal rules before search, counts and options.
- Photo Posted year differs explicitly from album Ride year; both use Australia/Melbourne.
- Keep whole-message pages and exact source-qualified cursors; old APIs remain unchanged.
- Root owns runner registration, integrated checks and browser review. Preserve the Saved worker's lookupMessage provider additions.

## Review Focus

- Options and totals cannot leak private or blocked content.
- Anonymous authors remain visible without inventing an identity.
- Filter changes cannot append or display a previous query's results.
- Equal timestamps/UUIDs across source tables remain distinct.
- Empty old albums are discoverable without broadening upload/publication permissions.

## Task 1: Contracts and demo rules

**Files:** `src/domain/gallerySearch.ts`, `src/data/chat/gallerySearch.ts` and dedicated tests.

- [x] Write failing tests for search normalization, combined filters, permissions, totals, exact cursors and old/empty albums.
- [x] Implement pure rules and demo queries using all eligible groups before pagination.

## Task 2: Live queries

**Files:** `supabase/migrations/20271101080000_gallery_search.sql`, `supabase/tests/gallery_search_test.sql`, `src/data/chat/gallerySearchApi.ts` and tests.

- [x] Create migration with Supabase CLI, rename to reserved order, and run SQL RED on an isolated synthetic database.
- [x] Implement guarded search, options and album pagination; preserve existing RPCs.
- [x] Prove SQL/demo cases and adapter contract agree, including denied calls and privacy.

## Task 3: Phone integration

**Files:** `src/data/chat/chatContext.ts`, both chat providers, `src/screens/photos.tsx`, narrowly scoped filter UI/state modules and tests.

- [x] Add provider methods and integrate explicit search/filters, totals, empty states, cursor paging and request cancellation.
- [x] Keep the three-column grid, source links, refresh and Saved provider changes intact.
- [x] Run focused checks, typecheck/lint and old gallery/cursor SQL checks.
- [ ] Root runs full suite and registers the new SQL test in its own fresh schema database.
- [ ] Independent review plus root's 320/390px inspection; correct findings before completion.

## Execution evidence

Domain/demo/adapter tests first failed on the missing modules; SQL first reached the missing search RPC after synthetic fixture setup. New SQL tests now pass on local PostgreSQL 17.12 (`rustnuts_gallery_search_review`, cloned from the clean 132-migration template). The unchanged `gallery_test.sql` and `gallery_cursor_test.sql` pass after 0800 in a separate fresh clone. Both demo and SQL prove older matching media remain searchable behind 70 unrelated newer uploads, with unfiltered 60+15 pages yielding all 75 exactly once.

97 focused app tests pass, including gallery, cursor, live mapping, stale-query requests and phone text/touch regressions. Global typecheck and gallery-scoped uncached ESLint pass. A global uncached lint run intersected another worker's `guestCharity.tsx` edit; root owns the final integrated run. No hosted mutation, public publication, native dependency or commit was performed.

Independent review returned clean. Root registered the SQL test in a fresh database section. Root approved the final visible wording alignment: chat's Photos accessibility label says "Photos and ride albums", the chat album link says "Ride album", and the initial RideWall navigator title says "Ride album". Route IDs are unchanged; existing copy guards were observed failing before these text changes. Root owns the remaining actual 320/390px screen check.
