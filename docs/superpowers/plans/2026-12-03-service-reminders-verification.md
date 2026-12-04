# Service reminder checkpoint

3 December 2026. Local feature branch `codex/dream-service-reminders-2026-12-03`, based on reviewed `5fd857a43bc11980a1503a5c53cd78dd2c2e115b`. This is the next dream-build increment, separate from build7 and PR237.

## What works in the reviewed source

Owners can open Service reminders from Service history; approved members can also reach it from My plans. The screen combines existing private tasks across active bikes, showing Due now, Reading needed and Coming up. It preserves the original date-or-kilometre due rule, includes distant future tasks, and never infers mileage from an old reading. Each row names the bike, due facts and recorded odometer/date where applicable, then links to that bike's existing history. Family and existing read-only owner access use the same navigation branches as Service history.

Tasks remain outside ClubData, persisted caches, shared feeds, assistant context and analytics payloads. The screen uses existing owner-guarded APIs. It rejects foreign/mismatched sources, repeated page cursors/IDs, changed sessions and mixed book revisions, and clears prior rows on failure. Completed/archived tasks are excluded. Opening a stale row cannot navigate under the old account authority. Large result groups reveal25rows at a time; excessive pagination fails explicitly rather than returning a partial all-clear.

## Verification

- Initial13grouping/reader regressions and3display/navigation tests observed failing before implementation, then passed.
- Independent review found a task-deletion/completion/insertion race during collection. Actual synthetic-store regression observed missing rejection before the fix, then passed after parent-revision comparison. Scoped re-review: no remaining Critical, Important or Minor findings.
- Final focused run:17passed,0failed.
- Final whole app run:4,942passed,0failed,1existing ffprobe-dependent skip (4,943total).
- Whole typecheck, Expo lint and final demo web export passed.
- Browser demo journeys: Member->Me->My plans->Service reminders; empty state->Service history->new task; due-date+missing-reading task; separate reading-needed task; future-date task; group-to-bike navigation; switching to Family and verifying none of the member's task titles appeared in Family's empty reminder view. All records were fictional and reset on reload.
- Populated and empty layouts inspected at390x844 and320x844. Existing club typography/components and long-line wrapping retained. Final re-export checked through the Family entry route, with no browser console errors.
- No database payload changes. Final5fd canonical database evidence remains the baseline; no SQL suite was rerun for this client-only addition.

Raw local logs: `C:/Users/trish/.codex/tmp/rustnuts-service-reminders-*.log`. The reviewer's relevant reproduction and disposition are recorded in the plan. The local preview server was used only for this review.

## Still required before release

Hosted/live-backed owner journeys, real iPhone/Android behavior (including accessibility, background/refocus and account replacement), and release integration review are pending. Existing maintenance migrations must be activated through the prepared release process first. No new native dependency or configuration was added; this alone does not require a new native capability, but inclusion in a binary or a later compatible update must follow the release gates.

No automatic push reminder, schedule, hosted write, member message, main merge, store submission, OTA or public deployment occurred. The prepared build7 artifacts and release branch remain unchanged. Gallery200, buddy220 and the dependency candidate were not touched.
