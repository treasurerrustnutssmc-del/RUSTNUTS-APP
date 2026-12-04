# V13 album export verification

4 December 2026. Reviewed source checkpoint `e7f8f49b39825965a42181aa58aae36fa91cea0d` on `codex/dream-three-features-2026-12-03`, committed and pushed to draft PR240. All six implementation units, the whole-feature correction review, combined local checks and both source-matched GitHub checks pass. No member release, hosted change or store submission is part of this checkpoint. Platform and hosted qualification remain release gates.

## Delivered scope

One deliberate foreground ZIP of the photos and videos currently readable in one ride album, with recorded standalone captions and approved display credits. Full captured album and Selected files are distinct choices. The copy can be kept outside the app. It excludes chat bodies, voice, GIFs, video posters, other conversations and moderation material. Existing slideshow, V15 backup/restoration, yearbook and annual film remain separate increments.

The source contract limits the current page and retained selection; older pages remain reachable. Limits are 120 files, 50 MiB per file and 128 MiB of original media, plus bounded ZIP overhead and two sidecars. Byte size is measured during preparation. No original bytes or thumbnails are transferred merely to preview the selection.

## Source evidence so far

| Unit | Evidence | State |
| --- | --- | --- |
| Domain capture, paging, grouping, exact evidence and selection | 14 focused tests, scoped lint/types and independent correction review | Reviewed |
| Pinned live/demo media source and accepted-publication observation | 44 source/publication and 59 neighboring checks; all eight actual-provider before-render regressions failed before correction; scoped lint/types | Independent round-two review passed |
| ZIP writer | 20 focused tests, Python entry/CRC/method/content validation, decoded padded MOV, 120 originals plus two sidecars, 128 MiB counting-sink run; scoped lint/types | Independent correction review passed |
| Web/native resource adapters | 40 paired host cases, including held Android resource-copy settlement, no overlapping replacement GET, usable replacement readers, safe error classes; scoped lint/types | Independent round-two review passed |
| Controller and cross-unit recovery/handoff correction | 138 passing source/controller/native/web tests, zero failures/skips/cancellations; ten-file scoped lint/types; real adapter expiry, late abort and observed denial regressions | Independent round-two review passed; all four Important findings closed |
| Retained preview credit integration | 108 controller/source/accepted-publication tests and seven-file scoped lint/types; 240-author recovery and 420-author bounded paging | Independent round-three correction review passed |
| Member entry and actual export screen | Initial 29 mounted tests and 85 adjacent checks; final correction passes 94 focused tests and ten-file scoped lint/types | Independent round-one correction review passed; both Important findings closed |
| First combined candidate and whole-feature review | 6,514 passing, two failing, seven skipped of 6,523 tests; full lint/types and 13.25 MB preview with 36 assets pass | Historical failed candidate, superseded by the correction below |
| Single whole-feature correction and final combined candidate | 328 scoped cases pass; final combined run: 6,533 passed, zero failures, seven explained skips of 6,540 cases; full lint, typecheck and 13.25 MB/36-asset preview pass | Independent SPEC Pass / QUALITY Approved; all five Important findings and the documentation Minor closed |

Task reports and exact SHA-256 maps are retained in the ignored `.superpowers/sdd/2026-12-04-album-export-plan/` workspace. No focused host test is described as an installed-device test.

The isolated combined copy is `C:/Users/trish/.codex/tmp/rustnuts-v13-dfadc2b`; concurrent charity and reservation files and migrations were excluded. The first two failures came from a lending test fixture that predated the new accepted-club and album contexts. Its actual mounted provider fixture now passes while preserving the existing lending assertions. The seven final skips are the existing optional ffprobe check, two opt-in SQL aggregates and four website-sibling checks. The unchanged SQL aggregates and website contracts have the prior E04a/G01 evidence; this run does not claim to execute them. Final logs are `C:/Users/trish/.codex/tmp/album-export-final-{tests,lint,types,preview}.log`. The initial failed logs remain under `album-export-combined-*`.

Whole-feature review additionally found accepted live chat removal could precede React commit while a retained final tap still ran, shared foreground refresh interfered with native share settlement, web Blob finalization copied a second archive-sized buffer, and demo export handles outlived eligible sources. The single correction wave closed all four boundaries and the lending fixture failure. Actual provider tests now require zero external calls after accepted removal before React commit, and one correct share-sheet settlement on unchanged return. Web finalization uses already sealed Blob parts; real V8 reference tests verify excluded and erased demo Files are released while surviving anonymous ride originals remain usable. The documentation records both direct pure-JS dependencies. Real platform and hosted qualification below remain separate release gates.

The controller review also amended the source and platform units. A cancelled operation no longer retires a valid source, while an actually observed identity/content denial still does, including a simultaneous abort. A stale preview callback cannot silently acquire a new source. An uninvoked handoff whose admission expires retains its artifact for explicit recheck and a separate final tap. The final clock sample follows capability/owner work and immediately precedes the bound external call. Real native/web adapter tests verify no late invocation, reuse of the same ZIP, synchronous retirement and correct failure classification after a native sheet was invoked.

The screen correction retains observed Android window focus across account, provider and route replacement without retaining private facts. Navigation focus or an active AppState event cannot override a known window blur. The live provider shares its complete removal projection with the screen-visible revision, so a newly known chat removal masks private content during the first descendant render, before layout cleanup. Actual mounted provider/screen tests exercise both boundaries; these remain synthetic host tests rather than observed device frames.

## Reused database access contracts

V13 adds no migration and no broader read grant. The current canonical runner explicitly executes `gallery_cursor_test.sql` and `gallery_search_test.sql`, and runs `saved_source_extensions_test.sql` and `gallery_removal_requests_test.sql` on the full current schema. Those unchanged SQL contracts passed in GitHub run `47154008773` at the base checkpoint `dfadc2b`.

The committed V13 checkpoint now also passes source-matched [GitHub Checks run 47180087303](https://github.com/treasurerrustnutssmc-del/RUSTNUTS-APP/actions/runs/47180087303): App job144516628479 and Database rules job144516628769 both completed successfully. This includes the canonical Linux database runner. Later uncommitted charity and reservation work is outside that checked commit.

Root inspected their relevant cases: private and board conversations stay outside album search, Family/pending access remains restricted, blocked and removed material stays hidden, grouped photo/video paging preserves raw cursor order, and exact saved-source/removal views use current access. Source tests separately exercise the export adapter's exact ride binding, exclusion of non-album content, null authors, token/session retirement, current storage identity and current approved credits. This reuse evidence does not prove hosted storage revision signing or native acquisition.

## Recorded implementation limits

- Positive MIME evidence permits a valid QuickTime container with arbitrary leading padding. For absent/generic MIME, forward-only ZIP entry naming still needs an identifying brand within the first 4 KiB; unsupported files fail rather than changing their original bytes.
- The web filename is `ride-album-YYYY-MM-DD.zip`. Native sharing retains the private opaque `album-<uuid>.zip` cache basename; the safe date filename is a dialog title where supported. The installed SDK has no independent attachment-filename option.
- Native cache exclusivity covers one foreground app runtime. The installed iOS primitive does not promise cross-process atomic create-if-absent. A second exporter process would need a different design.
- The source-transfer owner survives cancellation until actual underlying acquisition/cleanup settles. JavaScript bounds and host network shims do not establish OS backpressure or installed-device peak memory.
- A browser action can report Download requested; a native return can report Share sheet closed. Neither establishes downstream delivery or that a receiving application retained a readable copy.
- A web runtime without `WeakRef` can upload and display staged demo gallery files, but cannot supply that staged browser File as a verified export original. Direct picks and native file evidence retain their existing rules.

## Remaining release qualification

Independent source review, combined local checks and source-matched CI are complete. Verify real browser activation in standalone and embedded contexts, 320px/390×844 presentation, large text and assistive use. Installed iPhone/Android testing must cover large MOV, near-limit archives, low disk, background/cancel behavior, share-sheet transitions, receiving-app access and cleanup after return/restart. Hosted signing, object versions, response validators and CORS need actual deployment fixtures.

Automatic browser URL verification previously rejected computer control. No alternate control route has been used to bypass that stop. Mounted/component tests remain available; actual browser and phone proof is still open. Final release work also retains the cross-project source reconciliation, recovery and backend/store gates recorded in the current dream checklist.
