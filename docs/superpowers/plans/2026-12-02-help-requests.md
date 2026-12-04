# Help Requests and Offers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add expiring member requests/offers and owner outcomes inside existing Help, preserving existing skills, mechanics and wanted parts.

**Architecture:** Pure domain rules and a shared page contract drive the existing demo/live Social providers. One PostgreSQL table plus RPCs enforces the same audience, expiry, lifecycle and reporting contract. Existing Help and moderation entry points expose the new flow.

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript, existing Supabase/PostgreSQL, Node tests; no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-02-help-requests-design.md`

## Global Constraints

- Root released the shared-file checkpoint after bee559d. Keep changes additive and coordinate parity files with the guest-pass worker.
- Local synthetic work only; no hosted mutation, notification, commit, deployment, native configuration or paid service.
- Reuse Help, skills, mechanics, Wanted/Found and private-chat controls. No new directory, official ride powers, loan booking or public website exposure.
- Default expiry seven Melbourne calendar days ahead; valid today through 90 days ahead; expiry at the start of the following Melbourne day. Every post expires.
- Title 80, details 1,000, optional area 60 Unicode characters; Skill uses the existing skill set. Categories Skill, Tools, Trailer or ute, Lift.
- Approved non-Family access, current owner approval, both block directions, own chapter or whole club audience, current posting consent; filter before counts, pages, details and reports.
- Touch targets at least 44pt, useful text at least 13pt, wrapping at 320/390px, existing stencil/bone/steel/red tokens. Read Impeccable craft-floor immediately before UI edits.
- Reserved migration `20271101110000_help_requests.sql`: create through Supabase CLI then rename; never edit an old migration. Root owns integrated DB runner and phone browser.

## Review Focus

1. A chapter transfer or account suspension during an open form must not retain old audience authority or reveal cached content (Tasks 1, 2, 3).
2. The final second of an expiry day, summer/winter offsets and a reopened expired post must agree in demo and SQL (Tasks 1, 2).
3. A guessed private help-post ID must not expose its text via detail, report errors or moderator-free report calls (Task 2).
4. Equal timestamps, a removed item between pages and a late response after filter/viewer change must not duplicate or reveal stale content (Tasks 1, 3).
5. Introduced members and blocked contacts must get the existing refusal/profile path without an automatic message; narrow phones must retain readable actions (Tasks 1, 4).

## Task 1: Pure contract and fixed-clock rules

**Files:** create `src/domain/social/helpPosts.ts`, `src/domain/social/helpPosts.test.ts`; use existing `help.ts`, `chat.ts`, `access.ts`, `postingRules.ts`, Melbourne date helpers.

**Interfaces:** `HelpPost`, `HelpPostInput`, `HelpPostQuery`, `HelpPostPage`; `helpPostStatus(post, now)`, `helpPostProblem(me,input,existing,now)`, `helpPostTransitionProblem(me,post,action,expiresOn,now)`, `canReadHelpPost(viewer,post,owner,blocks)`, `helpPostsPage(viewer,posts,members,blocks,reports,query,now)`. Transition action is answered/closed/reopen. Page has items,total,nextCursor. Input is content/audience/expiry only; owner/status/timestamps are not caller-controlled.

- [x] After checkpoint release, write failing tests for 02/12/2026 Melbourne: today active until local midnight; exact midnight expired; 90/91-day cutoff; invalid calendar dates; summer/winter boundaries.
- [x] Add failures for owner controls, retained created/outcome timestamps, chapter move, suspended/missing/Family owner, Introduced/Legacy access, both block directions, current consent, Unicode limits and skill/category mismatch.
- [x] Add active/My posts, report-hidden, same-time cursor and exact-total tests; reject malformed cursors rather than silently restarting.
- [x] Run `npx tsx --test src/domain/social/helpPosts.test.ts` and record RED, then implement the smallest pure functions and rerun GREEN. Keep clock injection explicit; do not use a timer/cleanup to make expiry true.

## Task 2: SQL authority and report integration

**Files:** create `supabase/migrations/20271101110000_help_requests.sql`, `supabase/tests/help_requests_test.sql`; extend `src/domain/reports.ts`, `src/domain/reports.test.ts` and coordinated `supabase/tests/parity.json` cases only after freeze release.

**Interfaces:** public `help_posts_page` and `help_post` return the contract above; `save_help_post`, `set_help_post_status`, `take_down_help_post` mutate only permitted fields. New report kind is `help_post`; existing `report_content`, `content_report_target` and `resolve_content_report` gain only its branch. Existing report-kind behavior is unchanged.

- [x] Obtain root's current clean local PostgreSQL template; clone a worker-only database. Confirm only synthetic local address/port 54329 is used.
- [x] Add SQL RED cases mirroring Task 1 and authenticated direct-table denial, wrong/forged owner, guessed cross-chapter/blocked IDs, report snapshot privacy, old report-kind regression and account-removal foreign keys.
- [x] Create via `npx --yes supabase migration new help_requests`, rename the generated new file to reserved timestamp and implement table/indexes/RLS/RPCs, fixed search_path, revokes/grants, row locks and the existing posting-consent/report integration. No push trigger.
- [x] Apply only to the isolated local DB and run its SQL test. Windows uses NUL instead of /dev/null in a temporary test copy only. Add fixed-clock shared parity cases with root's harness, including expiry/access/owner/report/block outcomes.
- [x] Re-run focused SQL/parity and existing reports/Help/Swap regression tests. Send root exact runner registration and isolated-DB evidence; do not claim hosted verification.

## Task 3: Demo/live adapters and current-access reads

**Files:** create `src/data/social/helpPostsApi.ts`, `src/data/social/helpPostsApi.test.ts`; narrowly extend `socialContext.ts`, `DemoSocialProvider.tsx`, `LiveSocialProvider.tsx`, `demoSocialActions.ts`, `demoSocialData.ts` and their relevant tests.

**Interfaces:** Social context exposes `loadHelpPosts(query): Promise<HelpPostPage>`, `loadHelpPost(id): Promise<HelpPost|null>`, `saveHelpPost(input): Promise<string>`, `setHelpPostStatus(id,action,expiresOn?,audienceChapterId?): Promise<void>`, `takeDownHelpPost(id): Promise<void>`. Demo actions call Task 1 with the same fixed-clock/identity contract. Live mapping validates shape and sends only allowed RPC arguments.

- [x] Write RED adapter tests for exact date/null/status mapping, request arguments, empty/error responses, cursor preservation and all retained timestamps; implement and run GREEN.
- [x] Add demo action and SQL parity fixtures for create/answer/close/reopen/report/remove with chapter transfer and both blocks. Keep fictional seeds limited to a few useful open and expired examples.
- [x] Extend existing Social providers without changing unrelated feature methods. Integrate help-post report target/snapshot/removal and reporter hiding in the existing report path.
- [x] Implement/test a small request-generation controller in the new screen or companion: changing query/viewer clears old data, late responses are ignored, page append deduplicates IDs and mutation refreshes are current. Run focused tests and `npm run typecheck`.

## Task 4: Existing Help entry and phone flow

**Files:** create `src/screens/helpPosts.tsx`, focused presentation/flow tests; narrowly modify `src/screens/help.tsx`, `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx`, `PRODUCT.md`, `DESIGN.md` after root releases them.

**Interfaces:** new `HelpPosts`, `HelpPostDetail: {id:string}`, `HelpPostEdit: {id?:string}` stack screens behind existing WhoCanHelp. Existing root navigation remains state-based. Form saves only through Task 3; contact uses existing directProblem/get-or-open direct chat and MemberDetail routes without sending text.

- [x] Read matching Expo 58 docs and Impeccable craft-floor; preserve existing tokens/primitives and existing Help skills/mechanics. Add entry and quiet Wanted parts shortcut to Swap and sell.
- [x] Build Open/My posts list, wrapping categories, count/load more, truthful loading/empty/refusal states; detail owner actions and ReportBox; edit/reopen form with visible audience/expiry labels and inline validation.
- [x] Add focused tests for list accessible labels, request/offer action copy, ended/removed controls, private chat refusal/profile fallback, no automatic send and stale-result clearing. Do not add tests that merely mirror styling source.
- [ ] Give root stable demo navigation steps and synthetic accounts. Root checks 390x844 and 320px: long text, expired own post, request/offer creation, Answered/Close/Reopen, chapter scope, refused contact, report hiding. Demo/live use the same states; native phone behavior remains unverified until exercised.
- [ ] Apply Impeccable critique/audit/polish to observed issues. Run focused domain/adapter/UI/SQL/parity tests, `npm run typecheck` and `npx expo lint`; request root's independent review and integrated suite. Report exact results and limits. No commit/deploy.

## Checkpoint

Root's frozen phone confirmation passed create, Answered, Close, Reopen with fresh expiry, My posts and opening an empty direct chat. Independent review cleared the feature after adding edit-load Retry/pull-refresh. Full combined results and remaining native/failure-injection limits are recorded in `2026-12-02-third-batch-verification.md`; earlier checkpoints below preserve the implementation evidence.

Root approved the design and lifted the shared freeze after bee559d. Domain, adapters, Social integration, UI and migration are implemented. RED/GREEN evidence: focused rule/adapter/demo/request-controller tests; synthetic help_requests_test.sql; 29 new shared cases and all 1,652 SQL parity cases agree. Typecheck and scoped lint passed. Root phone review found a stale refresh after Mark answered; a failing regression reproduced it, and the stale callback guard plus removal of the duplicate refresh passed. Final frozen phone confirmation and independent review remain in progress.

Final SQL check: migration110 applied from scratch to `rustnuts_help_final_review`, cloned from `integrated136_clean`; feature assertions pass, including deleted-account cleanup. Existing member-content-rules SQL regression passes in `rustnuts_help_reports_review`. All work remains local and synthetic. The UI files are frozen for root’s final phone confirmation.
