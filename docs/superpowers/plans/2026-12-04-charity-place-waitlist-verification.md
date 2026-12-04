# Charity bike-place waiting list — candidate verification

4 December 2026. All seven implementation units and the whole-feature correction passed independent review. The final E04b-only candidate passes combined tests, types, lint and preview, and its paired website transport passes against the actual amended local database. Canonical Linux run `47219242255` at `e8126918aafc97aafe8628bfe7978ba7849fee31` passes both App (`144656787683`) and Database rules (`144656788007`). This is source evidence, not a public release or a statement that a hosted migration has run.

## Candidate behavior

Members and public guests may explicitly request a place for their whole party when a charity ride has insufficient capacity. A request does not reserve bikes. An authorised organiser deliberately promotes the selected party against the same capacity used by ordinary member and website signups. An existing zero-bike helper keeps their job and original booking while requesting bikes. Waiting-only passes receive no booked-only privileges.

The app and website distinguish a historical acknowledgement from the next current read. An uncertain action is checked or retried with its original identity and payload. No refreshed page automatically books a party. Current own and organiser reads remain private; an older bulk signup snapshot cannot enable declaration guidance or replace an incomplete promoted member row with blank details.

## Reviewed units

| Unit | Evidence |
| --- | --- |
| Shared contract and Edge boundary | Task1 correction review approved; exact wire projections and domain rules. |
| PostgreSQL lifecycle | Task2 correction review approved; actual independent-session contention and legacy fixtures. Original Task 2 migration 20271101320000_charity_place_waitlist.sql, SHA-256 20e4b3143c183be284ac527c9b5244b816dbffd9bc27fc3221c6c543695fdc92. |
| Guest transport, credential and recovery | Task3 round2 approved; purpose-compatible ordinary/wait credentials and immutable recoverable attempts. Task5 subsequently extends the same controller with reviewed ordinary booking recovery across remount. |
| Actual demo and app providers | Task4 round1 approved; current identity/source/focus guards, credential proof and read-only recovery after acknowledged writes. |
| App screens and ordinary compatibility | Task5 round2 approved; all original and correction findings closed. Final screen suites 33/33; preceding lower/controller/provider gate 89/89. Scoped strict types/lint pass. |
| Public website | Task6 round2 approved. Exact isolated final website run 187 passes, 0 failures, 1 existing iPhone-association skip out of 188. |
| Paired website and real database | Four local journey groups pass through actual website transport, actual site-api and role-scoped PostgreSQL RPCs; no hosted project or real person. |
| Canonical shared parity | Twenty-one journeys pass against the actual demo authority and role-scoped local PostgreSQL. The full SQL fixture passes 2,035 cases; the covering Node run passes 2,089 tests with no skips. Task 7 correction review is approved, including matching organiser roles and predecessor removed/revoked guest-pass evidence. |

The app candidate is assembled in C:/Users/trish/.codex/tmp/rustnuts-e04b-e67c3ff from feedback checkpoint e67c3ffb2627f6358ebd91ae01f9b294c228756f. Its source manifest has 53 app/root paths, with Task5's reviewed controller/test/provider overrides and the frozen Task 7 parity implementation. G03 source and migration are excluded. The candidate runner uses the captured E04b-only bytes; the working checkout's later G03 registration is retained separately. Combined tests, types, lint and preview run against this isolated candidate, not the mixed working tree.

The website candidate is C:/Users/trish/.codex/tmp/rustnuts-site-e04b-b87cc3d, based on b87cc3d81036c2f0809ad6cbacff7bc3af4d492b with 11 reviewed paths. Five unrelated dirty website files are excluded. Its initial isolated sitemap check lacked full Git history and had archive-converted line endings. The final run uses the exact base sitemap blob and the original repository's read-only history; no test expectation or website source was weakened. Recheck the sitemap against actual page commit dates before pushing. The final website log is C:/Users/trish/.codex/tmp/charity-wait-site-final-tests.log.

All exact manifests, review reports, SQL race evidence and paired journey results are in the ignored .superpowers/sdd/2026-12-04-charity-place-waitlist-plan workspace. Mounted tests are synthetic host evidence; they do not establish rendered browser or installed-device behavior.

## Initial combined app run

The exact isolated candidate produced 6,749 passes, two failures and eight skips out of 6,759 tests. The failures identify duplicate names in the one-file site-api bundle and a provider wiring assertion written for the older notification-preference projection. Both findings were open at the end of that run. The subsequent combined run verified their corrections. Full typecheck and lint pass, and the preview builds at 13.33 MB with 36 inlined assets. Logs are C:/Users/trish/.codex/tmp/e04b-combined-{tests,types,lint,preview}.log. The eight skips comprise the existing optional media tool, three explicit local-SQL aggregates and four sibling-website checks absent from the isolated app export. The new charity SQL aggregate was separately exercised in the 21-journey parity run.

## Corrected combined candidate

The corrected isolated app run passes 6,752 tests with zero failures and eight explained skips out of 6,760. Full lint and the 13.33 MB/36-asset preview pass. The first concurrent typecheck encountered two generated dist files while the preview exporter replaced them; the standalone typecheck then passed after export. This is a check-order correction, with no application or compiler configuration change. Future checks against a reused export run typecheck before preview. Logs use the prefix C:/Users/trish/.codex/tmp/e04b-corrected-.

Task 7 correction review closed its three Important findings, both combined failures and the intake-cleanup Minor. The actual registered local sequence passed rollback-only feature SQL, four paired website groups and 24 PostgreSQL concurrency scenarios. A separate predecessor upgrade preserved already-removed and revoked pass history and both helper records. Its four source-level proof categories remain distinct from canonical Linux CI.

## Remaining source and release checks

Whole-feature review requested corrections to ordinary member capacity refresh, provisional guest credentials and guest-helper confirmation during polling. It also confirmed the three carried findings on SQL cursor refusal, same-session evidence after a late write failure, and the precedence of guest field validation over duplicate and throttle checks. The correction wave and its local evidence are recorded in `final-fix-report.md` in the ignored review workspace. Scoped independent re-review approved all seven correction items with no remaining material regression.

One bounded parity difference is explicitly recorded: after the frozen wait horizon, demo eagerly removes an expired request while SQL can retain a denied row until the sweep. Before cleanup, their definite refusal wording differs; both immediately hide the request, refuse the old command and create no booking. After the actual sweep, the refusal wording also agrees. Raw messages and before/after state assertions are retained for whole-feature review. SQL temporal fixtures position synthetic rows relative to the real server clock; they do not establish a live clock crossing midnight.

The corrected app has been reassembled and checked with the reviewed website source. Canonical Linux run `47219242255` at `e8126918aafc97aafe8628bfe7978ba7849fee31` passes both App (`144656787683`) and Database rules (`144656788007`). The paired local website/database check is distinct from CI when the optional website checkout is absent.

Release remains the final phase. Reconcile Chris's current source and hosted definitions, verify database/object backup and recovery, apply approved migrations and Edge changes in order, and verify sweep health and operational retention. Inspect actual app and website journeys on iPhone/Android, guest and member accounts, small screens, large type and assistive controls. Automatic browser URL verification previously rejected computer control; no alternate control route has bypassed it. No legal declaration, payment, marketing, guest media/Buddy authority, release notification or store submission follows from the local tests.

## Final source checkpoint

The independently approved correction closes all three Important findings, the three concrete Minors and the verification-note correction. The final migration SHA-256 is `53304f50345bd9724b82be903edefabb6eaaa2c7101bd88cf1529e7c99dd358d`. Its focused evidence includes 148 app passes, 21 canonical demo journeys, authenticated SQL cursor/intake checks and all 24 independent PostgreSQL scenarios with same-session late-failure assertions.

The final E04b-only export passes 6,770 tests, zero failures and eight explained skips out of 6,778. Full types, lint and the 13.33 MB/36-asset preview pass, with types completed before preview. The eight skips cover unavailable ffprobe, three opt-in SQL aggregates and four missing sibling-website tests; the separate real PostgreSQL and website checks provide the corresponding scoped evidence. Logs use `C:/Users/trish/.codex/tmp/e04b-final-`.

Root cloned the protected 158-migration predecessor into `charity_place_wait_checkpoint_1204`, applied the exact amended migration and passed all four actual website-to-site-api-to-role-scoped-RPC journey groups. The source export requires its explicit base revision variables; an initial metadata lookup failed before a journey, then the supported source-export inputs passed without application edits. The website's unchanged reviewed source retains 187 passing tests and one existing skip. The combined later G03 parent replay also passed all 2,077 canonical SQL cases. Local gate log: `C:/Users/trish/.codex/tmp/e04b-g03-final-db.log`.

## Canonical CI catalogue reconciliation

E04b source checkpoint `96f68451bbe290710ba0883dc50a722070c2d071` passed the App job in run `47213948265`. The Database job found two unregistered direct-position readers in the existing acting catalogue. The production functions were reviewed: one pins stored seat/cover rows against concurrent change; the other retains the established held/duty rules across transaction and current wall-clock dates. Exactly those two functions now have explicit catalogue reasons. Both forward and reverse guard directions, policy checks and pending-reason checks remain unchanged. Independent SPEC and QUALITY review pass.

The full acting fixture passes locally after two Windows-only changes in an ignored copy: the psql output sink and dblink test connection host. All committed Linux assertions and connection code remain intact. The diagnostic authority matrix passes 72 cases, the actual seat/cover lock probes pass, and the feature SQL plus all 24 independent-session cases pass. Shifted-calendar diagnostics do not establish a real elapsed Melbourne midnight. The original CI failure remains recorded; the combined E04b/G03 source subsequently passed the canonical Linux run. Canonical Linux run `47219242255` at `e8126918aafc97aafe8628bfe7978ba7849fee31` passes both App (`144656787683`) and Database rules (`144656788007`).
