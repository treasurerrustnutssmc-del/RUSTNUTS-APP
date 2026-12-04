# Private Gallery Removal Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Do not spawn subagents under the current coordination instruction; root arranges independent review. Root authorized the owned foundation in Tasks 1–4; it is now frozen for review. The checklist describes the complete integration scope, while the dated freeze record below identifies exactly what was implemented and tested. Shared integration and Tasks 5–6 remain incomplete.

**Goal:** Let a current reader privately request standalone gallery photo/video removal, follow its status, and have the existing board queue resolve it with existing withdrawal effects.

**Architecture:** Add a keyed gallery target to the existing `content_reports` system, with a focused submission RPC and own-request history projection. Reuse board resolution and private gallery removal effects; share one source-read predicate across gallery, saved media and storage signing. Use owner-generation guarded app adapters and one canonical demo report store.

**Tech Stack:** Expo 58 / React Native 0.88, React Navigation, TypeScript, installed Supabase JS 2.x, PostgreSQL functions/RLS, Node `--import tsx --test`, existing SQL/edge-function fixtures. No dependencies or native modules.

**Spec:** [2026-12-03-gallery-removal-requests-design.md](../specs/2026-12-03-gallery-removal-requests-design.md). Read the spec and repository `AGENTS.md` before execution.

## Global Constraints

- **Local owned foundation only, explicitly authorized by root.** No hosted call, real report/message/delete, stage, commit, push, deployment or publication.
- Migration **200** was created with local Supabase CLI 3.5.0 and renamed to the reserved `supabase/migrations/20271101200000_gallery_removal_requests.sql`. Its frozen hash is below.
- One existing `content_reports` queue; target kind `gallery_media`, target `gallery_items.id`. Keep `report_content(text,uuid,text)` unchanged in signature and preserve all latest report branches.
- Current approved non-Family readers only; no requester-supplied author/path/URL; nullable former uploader supported; own uploader keeps direct **Take down**.
- `content_reports.reporter_id` references retained `public.members`; there is no automatic auth-deletion cascade. Migration 200 adds gallery-only auth BEFORE DELETE erasure. Submission takes requester auth KEY SHARE before request-key → target → rows; cleanup takes the sorted union of requester-target and uploaded-item locks before report rows, coordinated with G01 180 / G03 190.
- Reason maximum **500 Unicode code points**; optional and normalized identically in app/SQL. Request tuple and key are immutable after dispatch.
- Preserve board intent in gallery-only `resolutionRemove: boolean | null`, future SQL `gallery_resolution_remove`; legacy kinds stay null. Never expose this metadata in own history or media. Exact same intent replays; opposite intent refuses; null from owner/account withdrawal returns the already-removed result harmlessly.
- Request history page size **30**, maximum **100**, stable `(created_at,id)` cursor. Status contains own request metadata, never a media snapshot or signed URL.
- Root alone integrates shared providers/navigation/access/Me/parity/runner/PRODUCT/catalogue changes after coordinating G01/G03. No unrelated refactors or package-lock changes.
- G03 migration **190** and its `lending_item` report target are an integration prerequisite. Migration 200 must preserve their final report kind/target/resolve branches as well as help posts and informal plans; checkpoint 170 is audit evidence, not the final migration base.
- Follow DESIGN.md: existing tokens/artwork, 48-point action targets, no `Alert`, phone review at **390×844** in demo and live modes.
- Before writing Expo/React Native API code, read installed Expo major and matching versioned docs as AGENTS.md requires. Before SQL implementation, refresh the Supabase changelog and applicable function/storage guidance. Do not infer current deployed configuration from source.

## Review Focus

- A restored account after sign-out cannot revive old requests, reasons, media or callbacks; test actual provider/screen boundaries and the installed SDK's final fetch (Tasks 4–5).
- A real auth-account deletion erases gallery request reasons, keys and status even though the member row survives; both submit/delete lock orderings must prevent a late orphan receipt (Tasks 2 and 6).
- A read policy's permissive OR branch must not let a suspended uploader or owner of a removed file sign it; test effective storage policies for original and poster (Task 3).
- Request/decision/removal/copy races must have one stable result with no deadlock, stale authority or resurrected website item; use independent SQL sessions (Tasks 2 and 6).
- A Saved route, old cursor, album cover or copied viewer item must not bypass a hide/block/source change or leak metadata in totals (Tasks 3 and 5).
- Deleted uploaders, failed history/queue loads, very long text and a held video need honest usable states, without private data flashing on a new account (Tasks 1, 4 and 5).

## Ownership and file map

All paths below are repository-relative. New files are future lane-owned work; modifications are a **root-owned integration packet**, not concurrent edits to G01/G03.

| Owner | Files | Responsibility |
| --- | --- | --- |
| V12, new | `src/domain/galleryRemoval.ts`, `.test.ts` | Request/status types, current readability, validation, immutable retry and result rules. |
| V12, new | `src/data/galleryRemovalApi.ts`, `.test.ts`; `galleryRemovalState.ts`, `.test.ts` | Focused RPC mapping, guarded reads/writes, owner-scoped uncertain request controller. |
| V12, new | `src/data/galleryRemovalDemo.ts`, `.test.ts`; `demoContentReports.ts`, `.test.ts`; `demoGalleryModeration.ts`, `.test.ts` | Pure report/gallery transitions, single canonical report store and internal source bridge. |
| V12, new | `src/ui/GalleryRemovalBox.tsx`; `src/screens/galleryRemoval.tsx`; `src/screens/galleryRemovalLifecycle.test.ts` | Request form, own history, source-scoped board preview/action and lifecycle tests. |
| V12, future only | `supabase/migrations/20271101200000_gallery_removal_requests.sql`; `supabase/tests/gallery_removal_requests_test.sql`; `scripts/test-gallery-removal-concurrency.mjs` | Migration, SQL permissions/status/storage tests, real two-session races. |
| Root, integrate | `src/domain/reports.ts`, `src/data/social/socialContext.ts`, `LiveSocialProvider.tsx`, `DemoSocialProvider.tsx`, `demoSocialActions.ts` | New target labels; expose focused adapter/status; existing queue integration without changing legacy calls. |
| Root, integrate | `src/data/chat/ChatProvider.tsx`, `chatContext.ts`, `LiveChatProvider.tsx`, `DemoChatProvider.tsx`, `chatList.ts`, `gallerySearch.ts` | Demo bridge/store, shared read filtering, media invalidation; keep unrelated gallery submission logic intact. |
| Root, integrate | `src/domain/memberBookmarks.ts`, `src/data/MemberBookmarksProvider.tsx`, `src/data/memberBookmarksContent.ts` | Supply reported-gallery IDs and re-resolve current source; retain reference-only Saved behavior. |
| Root, integrate | `src/screens/photos.tsx`, `src/screens/chat.tsx`, `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx` | Viewer entry/invalidation, Photos history row, shared board queue and routes. No new tab or Me row. |
| Root, integrate | `src/data/parity.test.ts`, `src/data/parityFixture.testkit.ts`, `supabase/tests/parity.json`, `scripts/parity-sql.mts`, `scripts/test-db.sh`, `PRODUCT.md`, catalogue/ledger | Shared cases, runner invocation, capability and validation record. Confirm exact current runner/parity layout before edits. |

Historical migrations are read-only references. All SQL redefinitions belong in reserved migration 200 and must preserve the newest deployed-source definitions. G03 reserves its own migration; never renumber its files.

### Task 1: Specify executable domain and demo transition rules

**Files:** New `src/domain/galleryRemoval.ts`, `src/domain/galleryRemoval.test.ts`, `src/data/galleryRemovalDemo.ts`, `src/data/galleryRemovalDemo.test.ts`; root integrates `src/domain/reports.ts`.

**Interfaces:** Export `GalleryRemovalInput { targetId: string; clientRef: string; reason: string }`; `GalleryRemovalStatus { id: string; targetId: string; reason: string | null; createdAt: string; resolvedAt: string | null; outcome: 'removed' | 'dismissed' | null }`; `GalleryRemovalCursor { createdAt: string; id: string }`; `GalleryRemovalPage { items: GalleryRemovalStatus[]; nextCursor: GalleryRemovalCursor | null }`. `canReadGalleryItem(me: Member | null, item: GalleryItem | undefined, blocks: Block[], ownOpenReports: OpenReportRef[], authExists: boolean): boolean`; `galleryRemovalProblem(me: Member | null, item: GalleryItem | undefined, blocks: Block[], input: GalleryRemovalInput, authExists: boolean): string | null`; `sameGalleryRemoval(a: GalleryRemovalInput,b: GalleryRemovalInput): boolean` compares normalized input within the captured owner scope. Demo transitions take current auth-existence/member/club/gallery/reports plus input and return new gallery/reports/status, never mutate a hidden shadow store. The live client never supplies a trusted auth-existence flag to SQL; the RPC checks `auth.users` itself.

- [ ] Write failing table cases for signed-out/pending/suspended/Family rejection, approved Legacy acceptance, own upload rejection, one-way block, removed/missing source, null former uploader, photo/video acceptance and chat attachment refusal.
- [ ] Write `reason_counts_code_points`: 500 non-BMP characters accepted; 501 refused; whitespace normalization agrees with SQL; optional blank maps to null.
- [ ] Write `exact_retry_returns_original_report_after_resolution`: same key/tuple returns identical ID and final status; changed target/reason refuses; a different key while open refuses; a deliberate new key after dismissal creates a new request. Ineligible current caller cannot replay a receipt.
- [ ] Write transition cases for all-target report closure, owner removal, source deletion, first decision wins and no publication/consent changes. Historical dismissal is not rewritten by later removal. Distinguish requester auth erasure (delete that requester's gallery report rows only) from uploader erasure (close other surviving requesters' open reports on their removed sources); absent auth refuses even if a member object remains.
- [ ] Pin the approved intent/outcome edge: Leave it up on a gone source records false intent and removed outcome on all open siblings; retry false succeeds, true refuses. Owner/account withdrawal records null; either later authorized decision returns unchanged removed status. Own history and media omit intent/key metadata.
- [ ] Run `node --import tsx --test src/domain/galleryRemoval.test.ts src/data/galleryRemovalDemo.test.ts`; observe the missing-rule failures, implement the minimal rules, rerun to green.
- [ ] Give root the explicit `gallery_media` label/target type patch; do not expand all-board direct `gallery.removeProblem` authority. Review before continuing.

### Task 2: Implement the same report queue transaction and own status projection

**Files:** Future migration 200 and `supabase/tests/gallery_removal_requests_test.sql`. Root coordinates creation and schema order.

**Interfaces:** `request_gallery_removal(uuid,text,uuid) -> jsonb` returns the own-status shape from the spec; `my_gallery_removal_requests(timestamptz default null,uuid default null,int default 30) -> jsonb`; `gallery_report_media(uuid) -> jsonb|null`. Existing `content_reports()`, `my_open_reports()` and `resolve_content_report(uuid,boolean)` remain the shared queue interfaces. Private target lock and removal-effect helpers have no client grants.

- [ ] Add failing SQL fixture cases matching Task 1 and exact JSON projections. Use a **real synthetic `DELETE FROM auth.users`**, not `DELETE FROM members` or a direct helper call: seed both open and resolved gallery reports with reason/snapshot/key/outcome; assert the anonymized `members` row survives but all that requester's gallery report rows disappear. An unrelated non-gallery report by the same requester and other requesters' gallery rows retain existing policy. Also test own-history isolation, source deletion leaving surviving requesters' minimal history, inaccessible IDs and no direct table reads.
- [ ] Add failing grant tests: anon/public cannot execute new functions; authenticated cannot execute removal/target helpers or SELECT reports; service-only video/purge grants remain service-only. Only the boolean file predicate directly invoked by Storage RLS receives necessary authenticated EXECUTE, and it returns no metadata or mutation capability. A board role does not gain direct `remove_gallery_item` permission on an unrelated source.
- [ ] Add `gallery_request_key` and the gallery-only unique index to existing `content_reports`, preserving the existing open-target unique index. Add `gallery_media` to the kind check. No new report/receipt table.
- [ ] Add nullable `gallery_resolution_remove boolean` with legacy kinds/open gallery rows null; set the exact requested boolean on every sibling report closed by a board decision. Keep null for owner/account withdrawal. Match Task 1 intent replay/projection tests instead of inferring intent from the final outcome.
- [ ] Implement focused `request_gallery_removal`: lock the authenticated requester's existing `auth.users` row **FOR KEY SHARE first**, then canonical immutable input, request-key lock, target lock and row locks. Recheck auth existence, `account_deleted_on IS NULL`, approval/non-Family and source rules after every wait, including exact replay. Then apply replay/conflict, own restriction, duplicate-open refusal, snapshot capped at 500 Unicode code points and insert. Preserve the three-argument legacy function; explicitly refuse gallery submission through it. Do not introduce an overloaded/defaulted `report_content` signature.
- [ ] Add private auth BEFORE DELETE gallery erasure with no client grants. Before any report-row mutation, lock the sorted distinct union of the erased account's gallery-report target IDs (open and resolved) and uploaded gallery IDs. Delete only its `gallery_media` report rows, erasing reason/snapshot/key/status, without request-key locks. Root verifies deterministic trigger ordering after final G01 maintenance/G03 lending BEFORE phases and before existing AFTER forgetting; audit that no normal writer takes auth locks after resource locks. Do not alter broader content-report retention.
- [ ] Implement own-only history (30 default, clamp 1–100, paired stable cursor), board report-scoped media lookup, and the gallery branch in the latest resolver. Require existing auth account and current member eligibility on reads, not only a retained member ID. Preserve every lending/help-post/informal-plan/profile/chat rule. No path or snapshot in own history.
- [ ] Extract removal effects from the current direct wrapper into a private helper. Keep owner/editor authority in that wrapper; use the helper only after board report authorization in the resolver. Gallery resolution/direct removal/site approval take acting-user auth KEY SHARE before target/row locks and recheck after waits. Make `private.forget_gallery` reuse the auth BEFORE phase's sorted target locks and close other surviving requesters' pending reports before deleting owned sources; preserve settled outcomes. Never acquire auth locks from this later forgetting phase.
- [ ] Run fixture via `psql -X -v ON_ERROR_STOP=1 -d <disposable_v12_db> -f supabase/tests/gallery_removal_requests_test.sql`; expect all assertions to pass. Build the disposable DB from current migrations or an explicitly immutable agreed template; never change the template or hosted data. Run existing content-rules, gallery, site-photo and informal-plan SQL regressions before approving this task.

### Task 3: Make gallery hiding a source and storage rule

**Files:** Migration 200; Task 2 SQL fixture; root patches `chatList.ts`, `gallerySearch.ts`, `memberBookmarks.ts`, relevant provider source inputs; new domain tests in `galleryRemoval.test.ts` plus existing gallery/bookmark suites.

**Interfaces:** One `private.can_read_gallery_item(uuid)` ordinary source predicate mirrors Task 1; a separate exact open-report media predicate supports authorized queue preview. A storage predicate accepts name and owner and never treats a removed listed path as staging. No chat access predicate gains gallery powers.

- [ ] Add failing tests proving an open request hides only that requester's item from search rows, totals, author/year options, album covers, old feed RPCs and Saved source/detail; dismissal restores only current normal entitlement. Verify no cursor skip/duplicate regression for equal timestamps.
- [ ] Add effective `storage.objects` policy tests for original/poster: readable listed source yes; own open request/block/removed source no; current authorized open-report preview yes; closed report cannot bypass; eligible owner's unlisted staging yes; another owner, suspended/Family owner, removed-but-listed owner no. Inspect effective OR policies, including `chat_media_read` owner fallback.
- [ ] Route all gallery readers through the predicate, including still-granted legacy `club_photos`, `club_photos_page`, `ride_wall`, `ride_walls`, newer search/options/pages, bookmark source/content and site-editor gallery candidates where applicable. Keep ordinary hide state separate from the narrowly authorized review lookup.
- [ ] Restrict `gallery_media_read` and exclude `gallery/` from `chat_media_read`; keep existing chat branches, gallery upload, no-upsert and listed-file cleanup protections. Do not widen DELETE, UPDATE or bucket publicity.
- [ ] Update demo source helpers with the same own open-gallery IDs and run `node --import tsx --test src/domain/galleryRemoval.test.ts src/domain/memberBookmarks*.test.ts src/data/chat/gallerySearch*.test.ts`; run Task 2 SQL plus existing saved-source/gallery-cursor fixtures. All checks pass before integration.

### Task 4: Wire guarded live operations and one canonical demo store

**Files:** New `galleryRemovalApi.ts/.test.ts`, `galleryRemovalState.ts/.test.ts`, `demoContentReports.ts/.test.ts`, `demoGalleryModeration.ts/.test.ts`; root applies the provider/context patches in the ownership table.

**Interfaces:** `GalleryRemovalApi.request(input): Promise<GalleryRemovalStatus>`; `.mine(cursor?: GalleryRemovalCursor): Promise<GalleryRemovalPage>`; `.reviewMedia(reportId: string): Promise<FeedItem|null>`. State captures owner ID, access generation and immutable input before dispatch; exposes draft/busy/uncertain/confirmed states and explicit retry/reconcile by replaying that same tuple, never by guessing a latest history row. `DemoContentReportsStore` exposes `get(): ContentReport[]`, `update(fn): void`, `subscribe(listener): () => void`; it is the only retained demo report collection. Add the optional internal `galleryRequestKey` to retained report records for gallery receipt matching; do not expose it to board cards or history. An internal gallery bridge reads current Chat-owned gallery refs and applies a validated `{gallery,reports}` transition synchronously. It is not part of public live ChatContext mutation authority.

- [ ] Write deferred tests for A→B and A→sign-out→A during source lookup, session retrieval, SDK access-token await, request response, history response and UI acceptance. Assert zero stale network dispatch after invalidation; captured Authorization stays token A; old promises cannot restore A's reason/preview or navigate after restore.
- [ ] Write lost-reply tests: busy double tap dispatches once; uncertain retry preserves the exact key/target/reason; resolved receipt reconciles without a second report; unrelated account sees no pending reason/history. Changing reason is possible before the first dispatch only. No source URI/bytes are retained by request state.
- [ ] Generate the UUID once with existing `newClientRef` before first dispatch. Implement through `galleryTransport`'s operation-scoped client and `galleryOwnerAction` post-await guard pattern. Do not rely solely on a pre-await check or mutable shared client's next token. Keep old generic report callers unchanged.
- [ ] Create the canonical demo report store above DemoChat/DemoSocial (root integrates its provider placement). Remove retained duplicate reports from DemoSocial local state; materialize current reports for its pure actions and commit results to the store. Existing listing/help/plan reports must still appear once in the same combined queue.
- [ ] Implement the internal gallery bridge and apply source removal/report closure from current refs with no intervening await. Direct demo owner take-down and board resolution use the same effect. Test stale closures, concurrent unrelated report changes and identity changes without overwriting newly created reports/gallery items. Do not fake successful public website deployment in demo.
- [ ] Run `node --import tsx --test src/data/galleryRemoval*.test.ts src/data/demoContentReports.test.ts src/data/demoGalleryModeration.test.ts src/data/chat/galleryOwnerAction.test.ts src/data/chat/galleryTransport.test.ts`; expected green. Root then applies the reviewed provider integration patch and reruns social/gallery regression tests.

### Task 5: Add member status and the existing board queue flow

**Files:** New `src/ui/GalleryRemovalBox.tsx`, `src/screens/galleryRemoval.tsx`, `src/screens/galleryRemovalLifecycle.test.ts`; root integrates Photos/Chat/navigation/Saved files in the table.

**Interfaces:** Routes `RequestGalleryRemoval: { galleryId: string }`, `MyGalleryRemovalRequests: undefined`, `ReviewGalleryRemoval: { reportId: string }`. Route params contain IDs only. `GalleryRemovalBox` uses the Task 4 controller; history uses its paged own projection; review uses the report-scoped lookup and existing resolver. No route carries a report snapshot or signed URL as authority.

- [ ] Add failing lifecycle tests for source removal/block/own report between route open and render; revoked permission during signing/save/send; video unmount on hide; two taps; uncertain retry; unmount; another account's late result. Test the actual effect dependency/cleanup and SDK boundary, not only a mock guard utility.
- [ ] Add tests for history empty/loading/error/next page, accurate queue errors, hidden uploader request action, owner/editor direct take-down retained, chat attachment route unchanged and no generic nomination fallback for gallery **View item**.
- [ ] Build the form/history/review components with the spec's exact copy, 500-code-point count, scroll/keyboard handling, 48-point controls and inline confirmations. No external notification on submit or resolve.
- [ ] Root adds the quiet Photos history row and viewer request action; re-resolves standalone gallery items before display/sign/save/actions rather than trusting `FeedItem` route copies. Invalidate current media, all prefetched gallery pages and signed-URL cache on current authority/source changes; refresh on focus/foreground. Preserve Saved reference ownership and existing chat viewer semantics.
- [ ] Root adds the gallery card to `ChatReportsScreen` and stops treating content-queue load failure as an empty queue. Reuse **Remove it** / **Leave it up**, current authority and status refresh. Missing source is an explicit state, not a broken image or a route to another content kind.
- [ ] Run `node --import tsx --test src/screens/galleryRemovalLifecycle.test.ts`; expected green. Manually inspect synthetic demo and isolated live-fixture builds at 390×844: photo/video, requester, uploader, website crew, board, ordinary other member, Family, suspended, large text, keyboard, slow/error/empty states. Record native playback/device limitations explicitly; browser preview is not a native hardware test.

### Task 6: Prove races, website withdrawal and whole integration

**Files:** `scripts/test-gallery-removal-concurrency.mjs`, SQL fixture, `src/data/siteVideoCopy.test.ts`; root owns runner/parity/docs changes. Reuse the existing copier fakes; no hosted storage or R2 calls.

**Interfaces:** Runner mirrors `test-gallery-concurrency.mjs`: explicit disposable database argument plus `PSQL`, `PGHOST`, `PGPORT`; independent `psql` sessions with `ON_ERROR_STOP`, bounded locks/timeouts and deterministic synchronization. No timing-only single-connection transaction test.

- [ ] Add red/green races for overlapping exact submissions (one row), changed-key open duplicate, same-key changed payload, lost reply followed by board resolution then retry, simultaneous opposite decisions on sibling reports, owner removal vs request/resolution, uploader deletion vs request, website approval vs removal, and same target with independent reporters.
- [ ] Add `submit_before_auth_delete_erases_committed_request`: one real session holds requester auth KEY SHARE during submission, a second issues `DELETE FROM auth.users` and demonstrably waits; release/commit submission, then let auth deletion finish. Assert the retained anonymized member exists, both previous and just-created gallery requests/receipts are gone, and no reason/snapshot/key/status survives. Do not replace the real delete with a cleanup helper.
- [ ] Add `auth_delete_before_submit_refuses_orphan`: auth DELETE takes its row lock first (hold its BEFORE cleanup at a deterministic target-lock barrier), then a separate submission waits for auth KEY SHARE. Let deletion commit; assert submission refuses and creates no report/receipt, even with the old caller JWT claims. Observe lock waits rather than using sleeps as proof.
- [ ] Add account-erasure overlap with report resolution and uploader forgetting, using an account that both reported others' items and owns reported items; reverse target UUID order to exercise the sorted union. Seed G01 maintenance and G03 lending resources in the integrated fixture, assert bounded deadlock-free completion and preserve their existing cleanup results. Test both open and resolved requests and verify non-gallery report retention is untouched.
- [ ] Hold the target lock; suspend requester/change to Family while submission waits, and remove board/editor authority while decision/direct removal waits. Release and assert refusal, zero stale mutation and no private media return. Restore eligibility and retry the original key to confirm stable receipt behavior. Assert deadlock-free completion under bounded timeouts.
- [ ] SQL proves removal atomically hides source, closes all open target reports, removes `site_photos` from a fresh public feed and creates original/poster purge work once. Existing video worker tests prove removed clear jobs and an in-flight copy whose `done` returns false is deleted; no real storage/R2 calls.
- [ ] Root integrates gallery parity cases and invokes this suite from `scripts/test-db.sh` on its own disposable database. Run `PSQL=<local_psql> PGHOST=<local_host> PGPORT=<local_port> node scripts/test-gallery-removal-concurrency.mjs <disposable_v12_db>` in the runner's shell; expect all named cases passed. On PowerShell set those three task-specific environment variables with native assignments, not POSIX syntax.
- [ ] Root runs `npm test`, `npm run test:db`, `npm run typecheck`, `npx expo lint`, and `git diff --check` on the integrated frozen candidate; retain output, changed-screen evidence and limits. No claim of a feature pass from this design packet alone.
- [ ] Independent review covers exact source/SQL/demo parity, current permission checks, policy OR composition, account restore, lock order, status privacy, no private-chat authority expansion and no consent/publication path. Resolve Important/Critical findings before root schedules any release. Root updates PRODUCT/catalogue/ledger with actual result, not predicted success.

## Plan self-review and handoff

The requested requester, uploader, board and website outcomes map to Tasks 1–6. Status history is explicitly new; it is not confused with the existing open-ID API. Three-argument report dispatch is preserved; new RPCs have distinct names. The storage plan covers the separate chat-policy fallback. Demo reports have one canonical owner, and shared integration belongs to root. The initial auth-deletion cascade assumption was corrected with explicit gallery-only BEFORE DELETE erasure, auth-first submission locking and true auth deletion tests in both overlap orders, coordinated with 180/190. Runtime evidence and remaining integration boundaries are recorded below.

## Frozen owned implementation — 03/12/2026

Root requested this freeze before independent review. All paths below are new V12-owned files; no shared providers, report types, navigation, Photos, Chat, runner, parity, package files or G01/G03 implementation were edited by this lane.

| File | SHA256 |
| --- | --- |
| `supabase/migrations/20271101200000_gallery_removal_requests.sql` | `A5156BCD82F75D1EDC23404F2651C1C10E3E94AE8EE512865B5B3B254A6EE456` |
| `supabase/tests/gallery_removal_requests_test.sql` | `23A90B651F099C12858C666A7EB9706971580BF923279DB58E20C13C13EFCA98` |
| `scripts/test-gallery-removal-concurrency.mjs` | `95BDFD8AA8F515A2E73399AC1CC3EB5C71DF5DB6F35EC8361FAE0B41672D5513` |
| `src/domain/galleryRemoval.ts` | `D7D2A2E0BC7377A2E9EF0B370BD0BDE31937FA71D04D1A0BDDBCD69B6E3B74EF` |
| `src/domain/galleryRemoval.test.ts` | `CC20F065EFBDE673E89AD6938A8A2E54A4900CE3579A34DCF0E427CB9F14C91E` |
| `src/data/galleryRemovalDemo.ts` | `24DE5635059D4A597C345B56CC7D122AC9D2758F805C95075FCBFBC74E49A039` |
| `src/data/galleryRemovalDemo.test.ts` | `65C7439936D2472B89A7FEA87266BB980ABDC260EC0F76D0C51BE74D09A7760B` |
| `src/data/galleryRemovalApi.ts` | `95FA3F7E89525D6C14D0582B4CE73E6D8979B068F08EA383CB751A5B8332B0FF` |
| `src/data/galleryRemovalApi.test.ts` | `39D9DCDA24BD30F717B6CDC812FBBAE9F79976F5C83A81992F69B440BC6AB1BC` |
| `src/data/galleryRemovalState.ts` | `83FED28CA8D2B4B63F82E17476B7F3CA64120B01ECE2DF0C245C609EE607BADF` |
| `src/data/galleryRemovalState.test.ts` | `1FC266E98F4BB54EF873BE7EC0EC802E74CD34C07FA7F1E2816A555EFD070915` |
| `src/data/demoContentReports.ts` | `D25195126778E9C6E067D4D06C8967D5A6DB6BD33B43DE5B8DB43FAF267C850D` |
| `src/data/demoContentReports.test.ts` | `914FF6540317C5845F9FD3C8581E7C9F169E2DA031311AEBDE377EE47AD5B271` |
| `src/data/demoGalleryModeration.ts` | `861A7D848E880AFCB72585EB18729E458403471AC09C1622FDC5E9042CC7F94C` |
| `src/data/demoGalleryModeration.test.ts` | `ED3B252FD251F477352229F3FEE2B0E6EA22049018809720EE63E7AA8B0B70E7` |

The SQL was built against reviewed 190 SHA256 `BF43BB25E56200536F0CB7A5FA335466055AF7FB568C56939181144524F1B587`, preserving its lending target/resolver branches. The local clone `gallery_removal_v12_verify` uses immutable `integrated145sixth_fixed_clean` + 190 + 200; the template was never modified. Root's later 146/147 integration checks are separate evidence.

**Observed red → green:** the new SQL fixture first failed for the missing request RPC. The deletion race later exposed gallery cleanup's dependency on `member_private`, and the publication race exposed V02 receipt payload retention through the retained `members` FK. Root approved a shared idempotent gallery-owner helper invoked after the sorted auth BEFORE target locks and from the old gallery hook; it removes sources, linked website listings and gallery upload receipts, closes surviving requests, and queues gallery paths. Auth KEY SHARE now gates both existing publishing entry points. Tests with and without `member_private` pass. Existing general `forget_member` can also queue the same file; this lane does not refactor that broader retention path. Repeating the gallery helper adds no work, and ordinary owner/board removal queues each original/poster once.

**SQL verification:** the new fixture passed privacy/grant, reason normalization, exact-key replay/conflict, all-sibling intent, missing source, requester history/cursor, feed/search/options/cover/Saved hiding, effective Storage OR policies, website withdrawal, and real auth-erasure assertions. The independent-session runner passed **17 named cases** covering exact overlap, changed tuple/key, independent reporters, opposite decisions, owner removal, website approval, membership/role revocation after waits, requester/uploader erasure, both deletion orderings for the two existing publish RPCs, and cross-reporter/uploader sorted target locks alongside 180 maintenance and 190 lending cleanup.

Ten legacy SQL fixtures passed: gallery, gallery submission, gallery cursor/search, Saved extensions, member bookmarks, member content rules, site photos, lending and bike maintenance. They ran in transaction-wrapped temporary Windows copies (`/dev/null` → `NUL`). One intentional temporary adaptation changed `gallery_test.sql:110` from expecting non-owner access to an unlisted upload to expecting denial. Root owns the canonical correction; the new fixture separately proves eligible-owner staging access, non-owner staging denial, listed-source access and removed-listed denial. No canonical legacy fixture was changed here.

**App verification:** **46 tests passed** across V12 domain/demo/API/state/store/bridge plus the existing gallery owner/transport and website video-copy tests. The API tests exercise the installed SDK's actual fake-fetch boundary, captured token A, invalidated generation dispatch refusal, and stale request/history/preview replies. State tests cover busy double tap, immutable uncertain retry across navigation/account restore and suppression of old results/errors. Store tests prove current refs and joint source/report publication. New modules were first run with missing-module failures before implementation. Whole current `tsc --noEmit`, scoped ESLint and `git diff --check` passed.

**Task 4 review round 1 — 03/12/2026:** independent review found an Important retained-reference bug: replacing a draft removed it from the registry without invalidating its object, so a later old-reference submission could become uncertain and undiscoverable; confirmed erasure also missed that replaced object. Two new actual-module regressions failed before the fix. A safe replacement now calls `retire()`, which clears its local reason/receipt state, invalidates captured guards, and refuses old-reference view/edit/submit. Busy and uncertain sessions cannot retire or be displaced. The shared disposal path also backs explicit confirmed account erasure; ordinary navigation and sign-out still retain an outstanding exact tuple. A third regression proves busy/uncertain replacement attempts preserve resume and the original retry key. All **7 state tests** and **41 focused V12/owner/transport tests** pass; whole current typecheck, touched-file ESLint and diff-check pass. Only the two state files and Task 4 documentation changed in this round; their updated hashes are in the table. Scoped independent re-review remains required.

**Review boundary:** SQL 200 independent review was automatically blocked for possible cybersecurity risk and remains unapproved. This round did not retry that review, inspect/change SQL, run database tests or begin shared integration. The earlier SQL test results are historical implementation evidence, not independent approval.

Reproduction:

```powershell
node --import tsx --test src/domain/galleryRemoval.test.ts src/data/galleryRemovalDemo.test.ts src/data/galleryRemovalApi.test.ts src/data/galleryRemovalState.test.ts src/data/demoContentReports.test.ts src/data/demoGalleryModeration.test.ts src/data/chat/galleryOwnerAction.test.ts src/data/chat/galleryTransport.test.ts src/data/siteVideoCopy.test.ts
$env:PSQL='C:\Users\trish\.codex\tmp\rustnuts-pg-checks\pgsql\bin\psql.exe'
& $env:PSQL -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 54329 -U postgres -d gallery_removal_v12_verify -f supabase/tests/gallery_removal_requests_test.sql
node scripts/test-gallery-removal-concurrency.mjs gallery_removal_v12_verify
```

**Integration still pending:** use `createGalleryRemovalApi` with per-owner captured authority and current session checking; capture and recheck the session guard after the caller's final await before UI acceptance/navigation. Place one `DemoContentReportsStore` above the demo providers, removing retained duplicate reports only in the coordinated shared integration. `updateTogether` requires a synchronous gallery ref replacement with no callbacks; report subscribers run after both sources are installed. Registry `forget(owner)` is for confirmed account erasure, never ordinary sign-out. Current source lookup/signing/save/playback gates, provider refresh/cache invalidation, demo source filtering, shared report-kind/queue wiring, screens, navigation, parity and runner integration remain root-owned and unimplemented here. No phone/native hardware or hosted-service verification was performed by this lane, and this freeze is not a full feature pass.

Before implementation the public Supabase [changelog](https://supabase.com/changelog.md), [database-function guidance](https://supabase.com/docs/guides/database/functions.md) and [Storage access-control guidance](https://supabase.com/docs/guides/storage/security/access-control.md) were refreshed. Local CLI discovery created cache metadata under `supabase/.temp`; it is not a release artifact.
