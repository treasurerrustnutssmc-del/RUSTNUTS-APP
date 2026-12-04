# G01 private service receipts: source checkpoint

4 December 2026. Existing dream catalogue G01. This checkpoint builds private JPEG/PDF attachments for saved service entries. It does not apply hosted changes or release either phone app.

## Implemented increment

The owner, including an approved Family member, can prepare and explicitly add up to three receipts per saved entry, each at most 10 MiB. Pending reservations occupy capacity. JPEGs are normalized once to a bounded 4096-pixel longest side at 0.85 quality; original PDF bytes are preserved. Format validation is not a PDF sanitizer. Uncertain results use the same immutable request, body and paired parent revisions. There is no automatic retry or durable/background receipt transfer.

Private receipt metadata stays outside ClubData and shared caches. A JPEG previews privately; a PDF first shows its filename and size, with a separate Open or save copy action. That action never claims the receiving app saved the copy. Both platform adapters preserve exact artifact identity through the canonical demo/provider and retire the file on close, handoff, account change and observed parent removal. Successful-disposal callbacks release demo tracking; failed known or late cleanup remains available for retry.

Retained owners can read/remove existing receipts after bike removal or loss of approval. Adding requires a current approved owner and active bike. Removal leaves the service work and recorded cost. Parent/account erasure queues the exact private objects for the existing purge worker. Service-history exports exclude receipt files, names and links whether costs are included or excluded.

## Combined checks

- `npm test`: **6,164 passed, 0 failed, 2 skipped**. The new attachment SQL aggregate is explicitly executed below; the other skip predates G01.
- `npm run typecheck` and `npm run lint`: passed on the final artifact-identity repair.
- `npm run build:preview`: passed; 13.09 MB, 36 assets inlined. Preview remains local and uncommitted.
- Actual emitted dashboard endpoint: executed with synthetic boundaries and installed SDK; actual PDF and JPEG upload plus exact retry succeeded. The bundle resolves sibling imports from their containing file; endpoint constants use their exported names instead of an inlined alias.

## Database evidence

The new migration `20271101300000_maintenance_attachments.sql` was applied transactionally to isolated local PostgreSQL databases over the previously validated baseline. The author and independent reviewer ran 33 SQL assertions, 40 expected refusals, 16 observed multi-process overlaps and 15 additional independent cases. These cover paired revisions, whole reservation capacity, ownership/approval after actual waits, parent/account deletion, exact retry, Storage metadata integrity and cleanup reconciliation.

Eighteen registered shared scenarios execute the real canonical demo store and the real SQL reserve/finalize/read/remove RPCs. The final dedicated run passed **20/20**, including those scenarios and the actual local SQL aggregate. The actual canonical SQL generator also executed the eighteen cases successfully. `scripts/test-db.sh` registers the feature migration/tests and concurrency runner; full-from-empty Linux replay remains the draft checkpoint CI gate.

The initial checkpoint `fe72152` passed GitHub's app job, but canonical database run `47119375800` exposed a missing leading-column index for the receipt table's `entry_id` foreign key. The existing book-first compound index did not cover entry-parent cascades. The unchanged performance fixture reproduced that failure locally; adding the single `maintenance_attachments_entry_parent(entry_id)` index made all four performance assertions pass. Actual receipt SQL parity remained 20/20. The index repair and full CI rerun are tracked separately from the earlier source review; no hosted schema has changed.

The repaired checkpoint `04d5f57` passed the app job and the canonical database performance fixture in run `47121781144`. The later existing ride-jobs fixture then failed because it ended a Melbourne-dated officer term using the UTC runner's `current_date`, which was still the previous day. This was reproduced locally with the session timezone set to UTC. Changing only that synthetic end date to `private.club_date()` preserves the original role-removal assertion; the complete ride-jobs fixture then passed in both UTC and Australia/Melbourne sessions. No product role/date rule was changed. Canonical CI must finish after that fixture repair before this checkpoint is called fully checked.

Run `47124968597` at `e1f7f4a` passed the app job and the complete ride-jobs SQL fixture, then exposed the same date mismatch in its companion `rideJobsRaceCheck.mjs`: the lock holder failed before its barrier, causing the observed timeout. The unmodified race check reproduced that timeout locally in UTC. Aligning its synthetic term end with `private.club_date()` made all four observed races pass in UTC and Australia/Melbourne. A bounded search checked the other term-ending SQL and scripts: those set an explicit historic or matching start date, or test a permission denial, so they do not need this correction. This changes test setup only and leaves every concurrency assertion intact.

Canonical GitHub run `47127923396` at `954e579dc745b5d37c769a0bbd2f57f14ec173d1` now passes **both** App (types, lint, rule tests) and Database rules, including full replay, parity and feature concurrency runners. The receipt checkpoint's canonical CI gate is therefore closed. This run does not contain the later uncommitted E04a waitlist work and does not establish hosted or installed-device readiness.

## Independent review

Contract, binary, SQL/shared integration, endpoint, live transport/UI, demo/state/provider and platform files each have independent SPEC/QUALITY PASS reports. Important findings were repaired with maintained failing-then-passing tests. The final artifact bridge review passed 83 focused client/platform tests and eight extra probes using real adapters, mounted providers and account replacement. It supplements the earlier client/platform reviews rather than relying on their superseded hashes.

Reports with exact hashes are under ignored `.superpowers/sdd/2026-12-03-three-feature-integration/`, named `g01-maintenance-attachments-contract-review.md`, `g01-binary-independent-review.md`, `g01-maintenance-attachments-independent-review.md`, `g01-maintenance-attachment-endpoint-independent-review.md`, `g01-live-ui-independent-review.md`, `g01-attachment-client-independent-review.md`, `g01-platform-files-independent-review.md` and `g01-attachment-artifact-bridge-independent-review.md`.

## Screen and journey checks

Actual receipt screen/theme/primitives were checked at 390 and 320 pixels, including enlarged text, long filenames, empty/prepared/uncertain/retained states, PDF metadata, JPEG preview and inline removal confirmation. The unsupported web AppState event registration was repaired and checked. The full built demo was then traversed through Me, Garage, service history, a newly saved synthetic work entry, the real PDF picker, explicit Add and View. This exposed the demo/platform artifact-wrapper fault, which is now covered by maintained mounted browser/native tests and independent review.

The rebuilt full demo repeated that journey with the generated `receipt-table.pdf`, saved the receipt, showed private PDF metadata, and reached the Open or save copy handoff state without the previous unavailable error. Further Windows browser control was stopped by its automatic URL-verification policy. Return from the actual browser/OS sharing surface therefore remains unverified; this source checkpoint does not claim it passed. The maintained mounted tests exercise the real adapters and pass, but are not substituted for that remaining manual journey.

## Final release gates

Deploy the reviewed private bucket/manifest migration, authenticated `maintenance-attachment` endpoint and updated shared purge sweep together only in the final release phase, after the already required source reconciliation and recovery verification. No hosted database, bucket or endpoint has changed for this checkpoint. Native iPhone/Android picker, camera, share, readable receipt text, temporary-file cleanup and background/account journeys remain final release proof. Expo can create temporary picker files before returning their path; interruption in that window is a platform limitation, not a claimed cleanup guarantee. There is no new dependency or scheduler.

## 4 December test-clock maintenance

The actual Edge/installed-SDK fixture used a fixed pending-row clock with the real Edge wall clock. At12:00UTC on4December its row expired, causing the same seven nested failures on the unchanged saved source and an unrelated equipment candidate. A one-file harness correction now gives both sides one isolated, restored synthetic clock. Independent SPEC/QUALITY review7f34c549 has no findings;13SDKcases, the normal wrapper, types and lint pass. Boundary evidence verifies a save1ms before expiry and409at expiry with no upload/finalization. Production receipt code and schema are unchanged. The combined corrected equipment/fixture checkpoint passes7,987of7,991 app tests,0fail,4explained skips.

Saved293ae47 also passes canonical run47334356831: App7,983/7,991,0fail,8explained skips and the complete Database job. This includes the repaired isolated fixture clock; no production receipt behavior changed.
