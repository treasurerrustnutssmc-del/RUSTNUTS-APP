# Private service reminders

Bounded addition, self-approved under Jeff's standing delegated design rule on 3 December 2026. His request to build more of the dream reopens local feature work. The prepared build7 release remains frozen at its existing sources.

## Design and approaches

Bring existing owner-only service tasks together across active bikes. A private screen groups due tasks first, missing odometer readings second, and future date/km tasks last. All future tasks remain available; do not invent a manufacturer interval, assume mileage since a reading, or label a stale/failed read as all clear. Show the recorded odometer date and remaining date/km facts. Open the existing service history to update a reading or record work. Reach the screen from Service history (including Family and existing read-only owners) and My plans for eligible members.

Approaches considered: a summary count on My plans is cheap but does not identify the job; a new scheduled push service adds permissions and delivery settings; a dedicated view of existing private tasks answers what needs doing without new infrastructure. Choose the dedicated view. This is an in-app reminder list, not automatic notifications or a maintenance safety assessment.

Use existing MaintenanceApi and session authority, and the shared due-state calculation. Fetch all pages of active books' tasks through existing owner-guarded reads, reject mismatched owners/books and repeated cursors, and recheck each book before returning. Keep all results outside ClubData, shared caches, storage, analytics and assistant context. Reset on account/session change and blur; check current authority again on navigation. A loading/error view hides old task details and offers retry. Removed bikes and completed tasks are excluded. Retain existing permitted read-only history access without adding write authority.

Impeccable Operate mode: preserve DESIGN.md/Rusty assets, use existing Screen/H2/ListRow/Small/Button components and all-line labels. Clear groups, date/reading context and useful empty/error states; avoid decorative counts or new visual motifs. Phone-width and native review remain required before release.

## Constraints

- New branch based on reviewed5fd857a in the existing clean rustnuts-replay-test worktree. No edits to the release checkout or held gallery/buddy/dependency files.
- No schema, access-rule, native dependency, schedule, store or production changes. No member messages or real-record edits.
- Existing all-green code/database baseline is reused; run the app suite, types/lint and focused reader/session tests for this change. Database payload stays byte-identical, so repeat SQL only if a later change touches it.
- Fresh independent code review is required. If desktop browser control remains unavailable, mark visual/native checks pending rather than claim them passed.

## Plan

- [x] Write failing grouping/reader tests: thresholds, completed/archived/foreign records, deterministic order, pagination, errors, account replacement, no partial results.
- [x] Implement pure task grouping and guarded read collection. Reuse existing due semantics and reader reset state.
- [x] Add the private screen and links using existing navigation/access branches. Cover display facts and stale navigation with focused tests.
- [x] Run focused and combined checks and demo phone-width journeys, then independent review and resolve important findings. Hosted/live-backed and actual phone journeys remain release gates, not completed checks.
- [x] Commit the reviewed local checkpoint with exact evidence and remaining release gates. Keep build7's release sources unchanged.

## Progress and rulings

- The managed create_worktree request did not return promptly. Reused an existing clean linked worktree, previously detached atd19b004, and created codex/dream-service-reminders-2026-12-03 at5fd857a. No existing tracked or untracked work was overwritten.
- Browser control recovered. Root exercised My plans and Service history links, empty and populated groups, task-to-book navigation and Member-to-Family isolation in the local demo; inspected390/320px phone layouts. Re-exported final sources and confirmed the Family route with no console errors. No installed native device or hosted database was used.
- Independent review identified mixed revisions if a task changes between page read and book revalidation. Reproduced RED using the actual synthetic store, then rejected changed parent revisions. Deletion, completion and insertion races now pass; scoped re-review reports no remaining Critical, Important or Minor findings.
- Final checks:17focused tests;4,942whole-app passes,0failures,1existing ffprobe skip; whole types/lint and demo web export pass. The only UI adjustment after the first visual pass removed a redundant pagination-reset effect rejected by lint; group components reset when loading unmounts them.
- Ruling: reuse final5fd database evidence because this increment has no SQL, access-rule, API endpoint or native changes. The parent revision guard relies on both already-tested backends incrementing that revision for task mutations. Task pages are bounded at101pages per book with an explicit failure directing the owner to individual histories; no silent partial summary is shown.
- Ruling: the future-date group includes all future tasks, not an arbitrary reminder window. Kilometre copy explicitly refers to the recorded odometer date. No manufacturer intervals or inferred mileage are introduced.
