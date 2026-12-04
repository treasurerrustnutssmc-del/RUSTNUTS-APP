# Release polish checkpoint verification

This checkpoint contains multi-select ride labels, reversible cancelled-order archiving, solid Rusty heads with white inside initials and consistent chat identities, exact mention recipients, gallery refresh and complete pagination, and corrected iOS privacy-manifest purposes. It preserves Chris's merged work. It is not a release or confirmation of deployment.

## Verified locally

- Combined app suite: 4,209 tests, 4,204 passed, five skipped, zero failed. This workspace run also included the new standalone Saved-domain tests under development; Saved integration is outside this checkpoint.
- Typecheck, Expo lint and git diff whitespace check passed.
- A prior web export passed; final updated export remains to run.
- All 132 migrations through gallery cursor applied cleanly to an isolated local PostgreSQL 17.12 database. Changed-feature SQL tests, existing chat/gallery/shop/ride tests and 1,614 SQL parity cases passed.
- Independent reviews: shop archive, ride labels, privacy purposes, mention resolution and gallery pagination have no remaining Critical or Important findings. Reviewers independently executed the new mention and gallery SQL regressions on their own clean clones.
- Standard database runner now registers both new mention and gallery cursor tests.
- Browser checks verified the actual Rusty component and white initials, combined ride-label persistence, West visibility of a North-hosted whole-club demo ride, and demo cancelled-order archiving. Final 320px wrapping, restore interaction and photo-to-chat back-stack checks remain.

## Full database suite discrepancy resolved locally

The Linux-oriented runner was adapted in temporary files only for Windows PostgreSQL (loopback connection, Windows null output and fixture path copies). It passed the initial access/parity/seed/roster/ride/crew sections, then stopped at the existing route test asserting that two leading byte-order marks are refused. The unchanged save_route function removes one BOM; this Windows XML parser accepts the remaining BOM. A direct query confirmed that parser behaviour. This is not yet proof of the full suite passing, nor proof of behaviour in the canonical Linux runner. Run the unchanged project suite in CI and investigate any actual failure; do not weaken the assertion to claim success.

Follow-up: additive migration `20271101090000_route_gpx_bom.sql` now explicitly rejects a remaining BOM after dropping the single permitted leading BOM. The existing failing assertion was retained. Four positional `rides` fixtures in `live_ride_test.sql` were changed to named fields to tolerate the new ride metadata; their assertions were retained. Independent review passed. The frozen first-batch schema plus this fix completed the full runner on local PostgreSQL 17.12: **ALL DATABASE CHECKS PASSED**, exit 0. Temporary runner adaptations and the resumed segments are recorded under `.codex/tmp/rustnuts-pg-checks/full-run-02`; canonical Linux CI is still pending a pull request.

Root also verified the actual photo-to-chat-to-Back interaction: it returns to Photos without reopening the photo viewer. Follow-up checks in the frozen second-batch demo completed the archive Restore interaction and 320px combined North / Whole club / Supported badge wrapping. Restoring the cancelled order keeps it out of Open orders and Home Needs you. These checks used synthetic data only.

## Release boundaries

No hosted migration, member data change, store submission or production update has occurred for this batch. The iOS privacy-manifest correction needs a new binary. Native device rendering and end-to-end notification delivery remain unverified. The live cancelled-order Home alert's cause remains unconfirmed; the archive feature alone is not evidence that the original alert is fixed. The live 5 December event still requires its intended labels to be saved after the supported schema is deployed.
