# Saved source extensions implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Root owns independent review, combined verification, commits and release. Steps use checkbox syntax.

**Goal:** Save/open/remove documents, exact chat/gallery photos or videos and Swap listings through the existing private Saved model.

**Architecture:** Extend existing typed references and current-source resolver; add fresh focused detail reads within the existing adapter/provider; reuse Document, Listing and MediaViewer with reference-only Saved entry params. One bookmark table/provider, no copied Saved content persistence.

**Tech Stack:** Existing Expo 58, React Native, React Navigation, TypeScript/node tests, Supabase RPC and isolated local PostgreSQL 17. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-02-saved-source-extensions-design.md`.

## Global constraints

- Extend `member_saved_items`; no second bookmark model/provider or collections.
- No hosted SQL, real records, messages, public release, source permission expansion or new dependencies.
- Family gets only sources already permitted by live rules; documents/listings/gallery remain non-Family.
- Source references persist; copied private content does not. Unavailable entries remain generically removable.
- Preserve route/message APIs, idempotence, request/account guards and existing source mutation authority.
- Root migration reservation: `20271101140000_saved_source_extensions.sql`. Root owns runner/commits/full checks.
- Coordinate optional `navigation/types.ts` params with repeat_ride. No RootNavigator/App edits expected.

## Review focus

- Same UUID in gallery and chat resolves to the requested origin and exact attachment, never a neighbour.
- Saved document opens the current version; changing versions or publishing during a read never leaks another document/body.
- Old sold/found listing remains clearly completed; seller suspension, reports, blocks and removal clear it.
- Permission loss, account switch or save removal during an asynchronous content read cannot restore old content.
- Offline/failed source refresh shows retry without title/body/media from a prior successful detail read.

## Task 1: Current source rules and typed reference extension

**Files:** modify `src/domain/memberBookmarks.ts`; extend `src/domain/memberBookmarks.test.ts`; add focused source-detail helpers/tests as needed under `src/domain/` and `src/data/`.

**Interfaces:** retain `bookmarkKey`, `bookmarkTarget`, `bookmarkProblem`, `listBookmarks`, `setBookmark`; extend kinds with `document | listing | gallery_media | chat_media`. Extend `BookmarkSources` with current gallery/listing/report data and date. Metadata keeps existing fields and optional current version/status/media kind. Expose one helper mapping `FeedItem` to exact BookmarkRef.

- [x] Add red tests for each source's current permission, metadata, idempotence, removal, Family boundaries, reports/blocks, colliding media UUIDs and one-of-many attachments. Assert record keys remain memberId/kind/targetId/savedAt only.
- [x] Run `node --import tsx --test src/domain/memberBookmarks.test.ts`; observe intended assertion failures.
- [x] Implement pure source validation using existing chat/document/gallery/listing rules with explicit live Family boundaries; share listing eligibility with tests rather than applying its feed age cutoff.
- [x] Repeat focused tests; require all pass, including original route/message cases.

## Task 2: Database source resolution and exact reads

**Files:** create `supabase/migrations/20271101140000_saved_source_extensions.sql`, `supabase/tests/saved_source_extensions_test.sql`; existing migration 060 remains unchanged.

**Interfaces:** preserve `set_member_bookmark(text,uuid,boolean)`, `member_bookmarks()`, `member_bookmark_target(text,uuid)`; extend `private.bookmark_target`. Add narrowly typed current source content RPC/helper only where required for fresh exact media/listing/document reads, using the same resolver and requiring owner bookmark for Saved content.

- [x] Write transaction-wrapped synthetic SQL assertions for the Task 1 cases, current detail payloads, anonymous/direct grant refusal and missing own reference.
- [x] Run against a lane-owned clone of `integrated138_clean`; observe failure before migration.
- [x] Create the migration through Supabase CLI, rename to reserved timestamp, alter the kind constraint and resolver/write validation, and add explicit fixed-search-path/grant-safe detail functions. Do not add persistent preview columns or notifications.
- [x] Apply migration to own clone and run new plus original `member_bookmarks_test.sql`; require all assertions pass and fixture transactions roll back.
- [x] Give root the exact new test filename and shared parity case proposal; root serialises runner/shared parity registration.

## Task 3: Fresh adapters, demo sources and focused read lifecycle

**Files:** `src/data/memberBookmarksApi.ts`, `memberBookmarksDemo.ts`, `MemberBookmarksProvider.tsx`; add `src/data/memberBookmarksContent.ts` and tests, plus a small reusable focused-read hook in `src/ui/`; targeted `src/data/chat/chatContext.ts`, `DemoChatProvider.tsx`, `LiveChatProvider.tsx` for exact media lookup.

**Interfaces:** existing `BookmarksApi.list/set/resolve` remain. Add typed content reads for document/listing/media; `lookupMedia(ref)` returns exact current `FeedItem | null` from current chat/gallery data. `readSavedContent(ref, resolve, lookup)` checks own reference/current permission before and after source lookup, validates returned identity/origin and rejects mismatch. Lifecycle owns focus/account/request tokens and clears on failure/blur.

- [x] Add red adapter/detail tests: strict payload identity, current version, source collision, source disappearing between reads, save removal during lookup, rejected/malformed RPC and old-response ownership.
- [x] Run the new focused tests and confirm intended failures.
- [x] Implement mappings using existing document/listing/feed converters, fresh demo source resolution, and narrow chat lookup. Do not read real data or mutate Club/Social caches solely for Saved detail.
- [x] Update provider source invalidation for listing/report/gallery changes while preserving account/session and concurrent-key guards.
- [x] Run all `memberBookmarks*.test.ts` and exact-media tests. No source content survives failed freshness validation.

## Task 4: Existing source screen integration

**Files:** `src/screens/savedItems.tsx`, `documents.tsx`, `swap.tsx`, `photos.tsx`, `src/navigation/types.ts`, `src/screens/me.tsx`, `family.tsx`; reuse `src/ui/SaveItemButton.tsx`.

**Interfaces:** Document/Listing/MediaViewer accept optional reference-only Saved entry mode. Existing normal source navigation and actions stay compatible. Saved routing is one exhaustive kind mapping, covered by a small domain/navigation helper test where useful.

- [x] Read Impeccable craft floor immediately before UI edits; check current Expo 58 docs before touching any Expo/React Native APIs.
- [x] Add the new filter/type/action labels and current-source opening paths. Do not put fetched content in Saved navigation params.
- [x] Add standard SaveItemButton on permitted document/listing/media details; document clarifies current-version semantics. Rename download to `Save to phone`.
- [x] Use the focused read lifecycle in existing source readers for Saved entry; clear data on blur/failure/revocation. Reuse source rendering and source action checks. Keep media controls above the safe area with actual wrap height accounted for.
- [x] Verify by focused tests plus `npm run typecheck` and scoped lint; coordinate full lint with root.

## Task 5: Review and evidence

**Files:** this plan/spec and lane-owned verification note if needed. Root updates shared ledger/PRODUCT/DESIGN centrally after integration.

- [x] Run original/new Saved tests and isolated SQL after final edits; run `git diff --check` and typecheck/scoped lint. Record exact results and limits.
- [x] Send root a reviewable diff, test commands, SQL clone/test names and the 320px/390px demo journeys: document version/save/open/remove; one chat attachment and direct gallery video; sold/found/removal; Family message/picture; failure/retry and account switch.
- [x] Independent reviewer receives requirements and diff. Fix Critical/Important findings with regressions; root owns broader suite and final phone inspection.
- [x] Update this plan with completed checkboxes and honest native/live limits. Do not claim shipping, hosted migration or native-device verification.

## Plan self-review

All source categories have permission, identity, current-content, lifecycle, UI and local SQL coverage. Current-version and old-sold semantics are explicit. Collections, global source-policy cleanup and changing storage URL lifetimes remain outside this slice. Native hardware tests and deployed live checks remain release work. Root approved the written plan before implementation.

## Implementation checkpoint

Root approved the written design and plan before product code. Implemented in the shared release checkout; root owns commits, runner and shared parity registration. No files were staged. No hosted data or messages were touched.

- Red evidence: four new domain source tests failed against the original resolver; the new SQL suite failed on document save before migration; content and focused-read modules were missing when their tests first ran. A further photo/video identity mismatch assertion failed before the stricter result check. These now pass.
- Final focused command: `node --import tsx --test src/domain/memberBookmarks.test.ts src/domain/memberBookmarksSources.test.ts src/data/memberBookmarksApi.test.ts src/data/memberBookmarksContent.test.ts src/data/memberBookmarksDemo.test.ts src/data/memberBookmarksState.test.ts src/data/memberBookmarksMessage.test.ts src/data/memberBookmarksReadState.test.ts` — **31 passed, 0 failed**.
- Local PostgreSQL clone `saved_extensions_140` of `integrated138_clean`: migration 140 applied; `supabase/tests/saved_source_extensions_test.sql` and original `member_bookmarks_test.sql` both passed. Fixture transactions rolled back. Coverage includes exact-origin UUID collision, Family attachment access, source reports, either listing block, seller suspension, document version advancement/historical pin, revocation and unavailable removal.
- `npm run typecheck`, Saved-scoped Expo lint across all changed source/test files and `git diff --check` passed after final source edits. Root separately reports 142 fresh migrations and the shared SQL/TS cases green.
- Source audit preserved the existing typography, tokens, virtualized Saved list, wrapping choices/actions and standard buttons. Media controls now reserve their measured height. `Save to phone` and `Save for later` are distinct. A Saved source's SaveItemButton skips its own focus refresh to avoid a refresh/remount loop. Full-screen failed/unavailable media provides Close and Remove.
- No visual or native-device pass is claimed by this lane. Root owns the frozen combined demo export, phone-size review, independent code review and final full checks. Live/native accessibility, URL lifetime and hardware playback remain release limits.

Ruling: approved non-Family document access follows live SQL rather than the older overbroad TypeScript helper; no source permission was broadened. Document IDs follow the current version when first opened, then pin the selected version while reading. Old sold/found listings remain readable source records even after leaving the 30-day browse window. Media kinds stay separate to prevent same-UUID cross-origin confusion. These choices were approved in the spec.

## Independent review fixes

Root assigned the four findings from the independent Saved-source review. Verified each against current source, added regression tests and observed the failures before implementing the corrections.

- Document signing controls, publisher counts/review state and version history now derive from the same fresh authorised library as the displayed body. The v1-to-v2 regression checks fresh-signoff requirements, the current version, signature counts, review date and complete v3/v2/v1 history. A related action preflight defect was also corrected: live Sign and Mark reviewed read current `club_documents` metadata before applying their existing domain rules and existing RPC. The fresh v2 action passes despite a v1 cache; superseded/revoked/error cases fail closed and non-NEC review remains refused.
- Exact gallery lookup carries the source album title through the existing feed adapter and demo Saved reconstruction. The seeded `demo-g-1` regression keeps `Run to Lorne` even when that past ride is absent from the provider's current ride list.
- Saved listing content validates its title, price label and sold/found state against the final metadata read. A change during the deferred final read clears the result and offers Try again; it cannot pair a fresh status/title/price with the older listing body. No new persistent snapshot or permission was added.
- Successful removal now displays `Removed from Saved` and removes the redundant Remove action. An existing reference whose source is unavailable remains removable; an unloaded/failed list is not treated as proof of removal.

Validation after these fixes: **77 focused tests passed, 0 failed**, covering all Saved tests plus document controls/actions/rules, chat list and gallery rules. `npm run typecheck`, scoped Expo lint over all 14 review-changed TS/TSX files and `git diff --check` passed. The first lint run reported duplicate test imports; those imports were consolidated and the final lint run was clean. No SQL changed in this pass; the already-passing dedicated SQL suite remains `supabase/tests/saved_source_extensions_test.sql`. Root owns the final integrated recheck and screen inspection; this lane still makes no native/live visual claim.

The focused re-review found an account ownership gap in the new asynchronous action preflight. Sign and Mark reviewed now capture the initiating member and auth generation, reject a stale initiating reader, and recheck the owner immediately after the awaited metadata read before dispatching the mutation. Identity changes, sign-out and auth-subscription teardown invalidate the generation, including A → B → A transitions. Four new deferred regressions were red before the guard, then green: both actions suppress writes after switching accounts or switching back, preserve same-account success and preserve preflight refusal. Final focused Saved/document/session run: **24 passed, 0 failed**; typecheck, three-file scoped lint and diff check passed. No other action, SQL rule or permission changed.
