# Share to album implementation plan

> Use superpowers:executing-plans in this lane. Root supplies independent review; do not spawn agents.

**Goal:** Add incoming phone media to one explicitly selected album with file-level recovery and safe atomic retries.

**Architecture:** Existing share reception and gallery UI, backed by small account-owned foreground controllers. Stage files independently; publish through a per-member exact-payload transaction receipt composing the existing gallery function.

**Tech:** Existing Expo 58, React Native, React Navigation, Supabase/Postgres and Node/tsx test stack. No dependencies or native config changes.

**Spec:** ../specs/2026-12-02-share-to-album-design.md

## Task 1: Submission contract and receipt

- [x] Write failing domain/API/demo tests for exact immutable requests, normalized caption, staged files, current authority and uncertain retry.
- [x] Write failing dedicated SQL fixtures, run on an isolated local clone, then implement migration 160 and mirrored demo receipt behaviour.
- [x] Verify atomic validation failure, exact/mismatched/member-isolated retries, current role/source refusal and denied direct receipt access.

## Task 2: Foreground file staging and auth boundaries

- [x] Write failing controller tests for file-level errors, retaining successful paths, busy taps, no writes before Add, failure/removal/review, uncertain locking and auth generation changes during preparation/upload/commit.
- [x] Add focused gallery submission domain/data modules and narrow provider methods, reusing prepareUpload/storage and existing gallery permissions.
- [x] Confirm matching demo/live request contracts and no change to ordinary chat sending.

## Task 3: Incoming batch handoff and reusable form

- [x] Write failing share-session tests for explicit album/text handling, signed-out/cold-start boundaries, active/pending second shares, consumption and stale callbacks.
- [x] Read current Expo 58 references and Impeccable craft floor; add stable file preparation results, bounded account-owned inbox and receipt-safe form session.
- [x] Add Ride album destination and incoming params to existing AddToGallery, with explicit selection, per-file feedback, Retry, website defaults and current source checks.
- [x] Preserve current chat chooser/composer handoff and ordinary gallery/ride-wall flows.

## Task 4: Review handoff

- [x] Run focused TS and isolated SQL tests, whole typecheck, scoped lint and whitespace check.
- [x] Record exact red/green evidence, mirrored demo/SQL cases and native limitations here.
- [x] Send root changed files, test filename/commands, demo recipes and fresh review packet. Root owns runner/parity registration, combined checks, phone visuals, commits and push.

No edits to PRODUCT, ledger, handover or website. No hosted actions. Reuse the current checkout; .superpowers and supabase/.temp are tool artifacts, not staged work.

## Execution record — 3 December 2026

Implementation and focused verification complete; independent review and frozen phone visuals are root-owned and pending final acceptance. No commit, push, hosted operation, dependency change or native configuration change in this lane.

The existing chooser gains Ride album; the existing Add form owns one album for the whole incoming batch, with no incoming default. Shared words require Use shared text as caption. File rows retain stable identities, previews and individual errors, with 48px removal targets. Successful staged files survive retries; publication is atomic. Website permission and consent start off. Ordinary gallery and historical ride-wall entries use the same receipt pipeline while retaining their album rules. Existing chat handoff still opens the composer and requires Send.

Sessions and the bounded active/pending share inbox live above the account-keyed chat provider. Navigation and temporary access loss cannot forget an uncertain request. A popped ordinary form finds its busy/uncertain session before starting another. Confirmed sessions strip file URIs and caption; uncertain sessions retain the immutable manifest. Discard/removal cleans only definitely unsubmitted staged storage paths, through the initiating account; listed storage is protected by the existing policy. Incoming own-copies are made before slow measurement and the cache is cleared once per JS process, not on every member-tab remount. Native preparation listens for auth invalidation as well as ClubData changes.

Review corrections observed red then green:

- Confirmed-session URI retention and known-unsubmitted cleanup: new controller regressions failed before the fixes, then passed.
- Popped ordinary uncertain form: new registry lookup test failed with missing `unsettled`, then passed; no fresh attempt is substituted.
- Chooser removal survives navigation: missing `selectFiles` failed, then passed without changing the waiting batch or destination.
- Live identity helper microtask: loss/restoration between helper completion and operation start initially dispatched; `galleryOwnerAction` now checks captured generation immediately after the await.
- Actual installed Supabase SDK: internal async token retrieval initially allowed a stale RPC to reach the synthetic fetch. `galleryTransport` now pins the initiating token and guards the final fetch call after SDK awaits. Actual RPC, storage upload and cleanup tests prove no stale dispatch. All gallery storage/RPC calls use this transport; ordinary chat does not change.
- Database lock wait: actual overlapping connections first returned the saved count after membership was suspended while waiting (red). The post-lock eligibility check now refuses suspended and Family replay; restoring approval returns the original receipt without republishing.

Focused command: `node --import tsx --test src/domain/gallerySubmission.test.ts src/domain/shareInbox.test.ts src/domain/shareIn.test.ts src/domain/gallery.test.ts src/data/prepareShareBatch.test.ts src/data/chat/gallerySubmissionApi.test.ts src/data/chat/gallerySubmissionDemo.test.ts src/data/chat/galleryOwnerAction.test.ts src/data/chat/galleryTransport.test.ts` — **51 passed, 0 failed**.

`npm run typecheck` passed. ESLint across all changed/new V02 TS/TSX files, shared navigation files and `scripts/test-gallery-concurrency.mjs` passed with zero warnings/errors. `git diff --check` passed. The single targeted refs lint suppression documents that registry binding stores an I/O getter without invoking it during render.

Dedicated SQL: `supabase/tests/gallery_submission_test.sql`, run with ON_ERROR_STOP in isolated local PG17 clone `gallery160_v02` (template `integrated142final_clean` untouched), passed. Migration 160 was applied locally only. Root registered the SQL suite in its feature loop.

Real concurrency: `PSQL=<local psql binary> node scripts/test-gallery-concurrency.mjs gallery160_v02` — **3 passed**: overlapping two-connection submit returns one row/receipt; suspension while queued refuses replay; Family transition while queued refuses replay. Both restore cases return the original count. The script accepts PGHOST (including the root runner's local Unix socket) and PGPORT, creates fictional random-UUID fixtures and cleans them up. Root owns runner registration.

### Dedicated demo/database parity matrix

These sequential receipt scenarios use dedicated demo tests plus isolated SQL rather than the single-action shared parity harness. They need state carried from publication to retry, storage availability, removal and role transitions. Existing gallery domain/parity rules remain unchanged.

| Case | Demo proof | SQL proof |
| --- | --- | --- |
| Approved identity, one atomic publication | receipt test 1 | first two-file submit |
| Trimmed exact retry returns original count; no duplicate | receipt test 1 | normalized retry and row-count assertion |
| Changed caption, album or website under same id refused | receipt test 1 | three exact-payload mismatch assertions |
| Same id for another member isolated | receipt test 1 | member-two receipt |
| Anonymous, pending, suspended, Family, including formerly eligible same owner | receipt test 2 | eligibility and same-owner transition assertions |
| Completed receipt survives deleted album; new submission refuses it | receipt test 2 | source deletion then retry/new-id |
| Website consent required | receipt test 3 | consent refusal |
| Missing/foreign file; no partial rows or receipt; corrected failed request works | receipt test 3 | foreign/missing storage, rollback and corrected retry |
| Synchronous double taps / concurrent requests | controller double-tap test | real independent-connection script |
| Role loss during delayed operation | controller and actual SDK transport tests | queued lock suspension/Family cases |

### Review and phone recipe

Use any approved non-Family demo member (for example the existing Full member persona). Ordinary entry: Photos → Add to the gallery. Incoming JS fixture: navigate to `ShareIn` with `{text:'Morning by the water',media:[{uri:<existing demo photo URI>,kind:'photo',width:100,height:80,durationMs:null,fileSize:1000,mimeType:'image/jpeg'}],notes:[]}`. This legacy fixture path ingests into the same account-owned inbox; native reception sends a batch id only. Choose Ride album: no album tick, no caption, website off; choose Club life or a recent ride, optionally Use shared text as caption, then Add. Confirm a single Photos result. Direct historical ride-wall Add must retain its passed album.

At 390×844 and 320px, verify file labels/errors/removal, long ride title/button wrapping, caption above 120 characters, album-loading error with retry, disabled controls during upload/uncertainty, and the pending-share choice. Injected native/preparation errors and transport outcomes are covered by controller tests; no hidden production fault controls were added. Back then Continue your shared files resumes the provider session. Pending/new shares remain separate; a third asks the member to share again. Family/account loss hides private content. Root owns frozen demo/live phone screenshots and independent UI review.

Native receiving remains unverified here: installed iOS/Android builds must check Photos cold/warm start, signed-out sign-in, content URI access, backgrounding, a second share, repeated filenames and real video limits. The iOS extension may overwrite same-named files before JS; the chooser warns and cannot recover them. Android signed-out payload durability is process-only. Web proves JS behavior/layout, not Share extension delivery. No durable queue or process-death receipt recovery is claimed; the form asks the member to keep the app open until confirmation. Expo 58 references consulted: https://docs.expo.dev/versions/v58.0.0/sdk/sharing/ , https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/ , https://docs.expo.dev/versions/v58.0.0/sdk/imagemanipulator/ .

### Final integration-review corrections

- Listener authority effects now depend on primitive owner/eligibility/mode values. An unrelated replacement of the same approved member no longer runs invalidation cleanup during a copy. Unmount invalidation has its own lifetime effect; auth mismatch immediately marks authority unavailable. `src/data/shareInLifecycle.test.ts` exercises the actual listener effect declarations with a dependency/cleanup scheduler and deferred preparation: the same-owner refresh failed before the fix and now passes; real access loss/unmount still reject.
- `session.capture()` and `src/screens/galleryAsync.ts` carry generation checks into the form's final continuation. Deferred actual session confirmation followed by loss/restoration no longer navigates; album and picker results cannot populate the stale form. Both regressions failed before the final consumer check and pass afterward. Initial album reads now use the scoped token/dispatch transport as well as submission validation.
- `src/data/receiveShareBatch.ts` reserves the active/pending inbox slot before any slow copy/measurement. Raw Expo payloads supply the original URI/type/MIME (verified against installed iOS/Android source); late hook resolution is ignored. Two overlapping deferred deliveries preserve the earliest pending batch; the third reports overflow without preparing. That adapter regression failed when offer occurred after preparation and now passes. Matching reservation ids prevent discarded or replaced preparations from reopening themselves. Preparing UI shows a status until ready. Hardware content-URI behavior remains a device-validation requirement.
- Root's ordinary gallery phone walkthrough confirmed two fixture images publish once with website permission off, and found the return-stack loop. Success now uses `popTo('Photos', { added, at })`; root owns the final frozen navigation confirmation.
- There is **no visible browser-demo entry** to the incoming chooser before a native delivery. The earlier route fixture recipe is only an integration fixture description, not a user-facing test route. Root should record incoming chooser/native delivery as unverified on hardware and use Photos → Add for ordinary browser checks; no hidden-state injection is needed.

Final focused command adds `src/data/receiveShareBatch.test.ts src/data/shareInLifecycle.test.ts src/screens/galleryAsync.test.ts` to the earlier command: **56 passed, 0 failed**. Whole typecheck and scoped lint across changed integration files pass; database/migration files were unchanged in this pass, so the already-green SQL/concurrency suite was not repeated. Root's independent full review and combined/frozen checks remain the release gate.

Final re-review added one recovery regression: coalesced sign-out and same-owner sign-in must allow a new native share without reviving the old task. It failed while authority stayed unavailable after the matching auth event. The listener now restores only the matching owner/current eligibility in its auth callback (whose dependencies include both values), and immediately disables for another account. All six lifecycle/reception/UI-continuation checks pass, whole typecheck and touched-file lint pass; the focused inventory is now 57 tests. No SQL change. Product files frozen for root's final export/re-review.
