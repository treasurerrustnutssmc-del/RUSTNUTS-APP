# Sixth batch verification — private service history

G01 service history and the bounded root refinements below are locally implemented and independently reviewed over cdaf90e. This is not a production release approval. G03 Borrow gear, V12 gallery-removal requests, scratch and the unreviewed cross-spawn lockfile candidate are excluded. Earlier sections retain investigation chronology; the final checkpoint at the end supersedes their pending items and obsolete SQL hash. The release manifest records the resulting commit after exact staging.

## G01 database and parity evidence

Migration 180 snapshot SHA256 `5E789EE5B92768C6DC0891DB7CA92CC1FCE3A3770F703CD7CFB31FD4F86E3DB0` applies on a freshly built local PostgreSQL 17.12 schema containing all 145 migrations (`integrated145sixth_clean`). This is a synthetic local database; no hosted schema or actual account was changed.

- Root added 28 shared Maintenance cases, observed the missing adapter failures, then ran the actual async demo store through a test-only adapter. The existing synchronous fixture API remains unchanged; `demoAnswerAsync` is used by the shared case loop and SQL generator.
- All 1,737 demo parity tests passed (1,727 shared cases plus 10 fixture checks). All 1,727 SQL cases agree, including exact refusal text. New cases exercise Family/pending/board ownership, date/km bounds, due/unknown summaries, explicit corrections, historical odometer independence, exact retry/erased result, final removed-bike labels and stale revisions/account erasure.
- Fifteen compatibility groups passed on isolated clones of the full 145-migration schema: access, account deletion, agenda requests, feedback, acting roles, guest event passes, Family view, Help requests, founder seed, host recognition, maintenance, chat polls, member money, shop and storage purge. The host-recognition group includes its existing concurrency test.
- Root reran the five new maintenance concurrency checks with independently observed PostgreSQL lock waits: one identical receipt/entry, one competing task completion, no work after legacy bike removal, no work after account deletion, and overlapping bike/account deletion without deadlock or retained receipts.
- The canonical test-db.sh feature loop now includes bike_maintenance plus its concurrency runner. The runner accepts the named canonical disposable database and PGHOST/PGPORT/PSQL; local loopback and Unix socket paths are supported. Canonical Linux CI has not run here.

Windows adapters change only output redirection, local dblink socket addressing and the founder fixture's relative seed include to the same source's absolute path. No assertions or product SQL are weakened. The first compatibility run stopped at that copied fixture's unresolved relative include; the corrected founder check ran on a fresh clone, then parity completed. Its expected negative test prints the refused founder-seed error deliberately. A prior parity fixture attempt incorrectly restored approval after account erasure; correcting fixture setup order resolved that harness error without a product change.

Evidence: `C:/Users/trish/.codex/tmp/rustnuts-pg-checks/verify-sixth-batch-sql.ps1`, `integrated-145-sixth.log`, `integrated-145-sixth-resumed.log`; `C:/Users/trish/.codex/tmp/rustnuts-maintenance-parity-{red,demo,db}.log`. TypeScript fixture lint has no errors; the Expo lint configuration ignores `.mts` scripts, so those are verified by generation/execution rather than an ESLint claim.

## U06 room for live controls

Existing 15 comms/layout tests, typecheck, scoped lint and demo export passed. Independent review is clear. Frozen `index-5e0ec04c78c41b822b5a4185fdb429c6.js`, loopback port 8102: gallery caption/website switch/final buttons, Catch-ups list/create/detail and comms-panel open/close were checked at 390x844 and 320x844 with two synthetic live rides. Native keyboard/drag and a live-backed phone are separate gates. See the companion comms-form-room spec.

MyPlans was subsequently added to the same reservation rule after its lower job/meeting/calendar controls showed overlap. Final geometry for that extension and the future maintenance forms remains pending in the combined preview.

## My plans shortcut

Added Catch-ups immediately below the introduction, linking the existing list and Mine filter. Existing 12 My plans/Catch-ups tests, typecheck, scoped lint and export pass; the independent combined source review ran all 27 related rules/layout tests successfully. Frozen `index-9b589e7ebc3794ab21b4e7a056f7ef4b.js`, loopback port 8103: Me → My plans → Catch-ups → Mine shows the synthetic member's Shed afternoon, and Back returns directly to My plans at 390/320px. This export precedes the MyPlans control-reservation change.

## Still required for this batch

Finish G01 live adapter/provider/navigation/forms; complete independent feature review; resolve findings; run combined unit/typecheck/lint/export and final phone journeys; record the exact immutable migration and commit hashes. Native device, hosted activation, current production/store mapping and publication remain separate release work. No source-only result is evidence that members received an update.

## Review findings being resolved

The independent early core review reproduced an Important permission race in the above 180 snapshot: open_bike_maintenance checked approval before waiting for its bike row, then created a book after the account was suspended during that wait. The reviewer observed a real PostgreSQL Lock wait in maintenance_review_g01_20261203 and the resulting suspended owner/book. Builder is adding a post-wait permission check and actual concurrent-session regression. The earlier snapshot's successful suites do not prove this case; final SQL hash and relevant checks must be refreshed after the fix.

Root also found a Melbourne completion-date display error (UTC date slicing) and automatic foreground revalidation unmounting editors and losing unfinished notes. Builder is fixing these with a date boundary case and an actual hook/loader/editor lifecycle regression. Provider/screens remain outside the early core signoff until frozen.

The five registered service-history routes now reserve room for floating live controls. Root reran 22 existing comms/layout/My plans/Catch-ups model tests successfully and scoped lint on CommsBubbles, My plans and Chat passed. Final phone geometry remains pending. The Ride album subtitle now accurately includes photos and videos shared directly for the ride; its bounded copy spec records why no duplicated string test is added.

## Corrected SQL checkpoint

Migration 180 SHA256 `583CC81EDD0661D435AFC7CA5E5C6E3D947E79D1CFBF629C1B8064F2377C42DE` adds the missing current-write-authority recheck after the bike row lock. The new actual overlap regression suspends the owner while that lock is held, observes the waiting request, then verifies refusal and no created journal. Builder and independent reviewer reproduced the original failure and verified the fix.

Root rebuilt all 145 migrations from scratch into integrated145sixth_fixed_clean, ran all 15 compatibility groups on isolated clones, all six maintenance concurrency cases, and all 1,727 shared demo/SQL cases successfully. No production database was used. Exact copied SQL hash matches the source above. Evidence: C:/Users/trish/.codex/tmp/rustnuts-pg-checks/verify-sixth-fixed-sql.ps1 and integrated-145-sixth-fixed.log. This supersedes the old 180 snapshot for database evidence.

The early core review found one further Important client-state issue: definite task-completed/archive SQL refusals were classified as uncertain and left a permanently locked pending attempt. Builder is correcting the classification while retaining true transport/malformed-response uncertainty. Provider/screens, foreground draft preservation and final combined checks remain pending.

## First frozen candidate and remaining recovery repair

Root prepared an explicit 48-file source snapshot over cdaf90e at C:/Users/trish/.codex/tmp/rustnuts-sixth-checkpoint/rustnuts-app, excluding G03/V12, scratch and the dependency candidate. npm ci installed the committed lock (SHA C47B6F680079708FAF55497A93D899BAFB63E4A3918A9F4EBA891FADC1A146FA), and installed cross-spawn is 7.0.6. The reviewed website 139d3d8 was exported beside it. The snapshot has no hosted credentials or app .env file.

Whole typecheck and Expo lint passed. The initial full suite ran 4,565 tests: 4,559 passed, five failed, one ffprobe skip. Two failures exposed the bike-removal confirmation missing its irreversible-action warning and an existing source-wiring assertion using the previous local flag name. Root restored the warning while retaining the private-history explanation, and updated the existing assertion for reserveControls without removing its layout checks; all six related tests pass. Three failures came from CRLF in the archived website text versus the existing LF working copies. Root proved the seven affected files identical after removing carriage returns, copied only those existing working bytes into the test snapshot, and reran all 14 relevant generation/comparison tests successfully. The website checkout was untouched; no content assertion was relaxed. Exact line-ending proof is website-line-endings.json beside the candidate manifest.

The exact candidate's expanded maintenance SQL fixture and all six actual concurrency cases passed on a fresh clone of the corrected 145 schema (maintenance_sixth_final_fixture). This includes missing-task/book no-write/no-receipt assertions. Logs are maintenance-final-sql.log, app-tests.log, typecheck.log and lint.log under the snapshot parent.

Final independent provider/screens review passed 112 scoped tests and cleared the prior refusal, draft and date issues. It found one remaining Important recovery gap: pending retry links disappeared on archived books, and loading a deleted completion task prevented receipt replay. Builder is adding an explicit retry of only the stored request ID/key/payload, reachable from the history list/detail even when the source is gone. It must never allocate a new write or enable editing an archive. Re-review, refreshed snapshot/full checks and phone preview remain pending.

## Final reviewed local checkpoint

The recovery repair above is complete and independently re-reviewed: no remaining Critical or Important findings, with 50 maintenance tests passing. List/detail recovery and source-less editor recovery use only the stored request ID/key/exact payload. Saved/removed/refused outcomes remain visible, without allocating a new write or enabling archived editing. Actual provider/UI/loader tests cover those outcomes and missing sources.

The refreshed explicit snapshot selects 50 files over cdaf90e and excludes G03/V12/dependency work. Its full suite passed 4,579 of 4,580 tests, with one existing ffprobe skip and zero failures. Whole typecheck, full Expo lint and demo web export pass. Logs: app-tests-final.log, typecheck-final.log, lint-final.log and export.log under C:/Users/trish/.codex/tmp/rustnuts-sixth-checkpoint. The committed lock and cross-spawn 7.0.6 were used, resolving the fifth checkpoint's test-environment limitation. No app .env or hosted credentials are present.

Final migration180 remains SHA256 583CC81EDD0661D435AFC7CA5E5C6E3D947E79D1CFBF629C1B8064F2377C42DE. The corrected fresh145 schema, all15 compatibility groups, all1,727 SQL cases and six actual concurrent-session checks passed as recorded above; the expanded final fixture and six races also passed on maintenance_sixth_final_fixture. The old hash beginning5E789 is superseded.

### Combined phone critique, audit and polish

Frozen demo bundle index-8db5ab741eb3b3144119a6ffff8f39f7.js on loopback8104 was checked with synthetic accounts at390x844 and320x844:

- Member Garage → Service history shows ownership/empty state. A km-only task changes from Reading needed to Due/100km overdue after entering42,100 against42,000. Recording historical work at42,050 closes the task once while current odometer remains42,100; editing retains the entry and updated notes.
- Removing the disposable bike shows the irreversible warning, preserves its notebook under Removed bikes and removes edit controls. Explicitly deleting that history removes it from the list.
- Family can add an own bike, create a date-only task due today and record completed inspection. Switching back to Member clears the Family route; the member's garage/notebook list contains no Family bike or history.
- At320px work categories wrap, fields remain readable, and Save work/Refresh record sit above two live-ride comms controls. My plans' lower job/meeting/calendar/Browse rides controls remain clear at both widths.
- My plans → Catch-ups → Mine shows the member's Shed afternoon; Back returns to My plans. Ride album copy includes photos and videos, opens the selected ride album and returns to that ride.

One bounded copy polish replaces the archived notebook deletion prompt's inaccurate “Your bike profile stays in Garage” with “This does not change your Garage.” This is true for active and removed bikes, retains the permanent-deletion warning and changes no action. No duplicate string test was added. After that copy,24 actual screen/model/recovery tests, whole typecheck, full lint and demo export passed. Logs: phone-copy-tests.log, typecheck-phone-copy.log, lint-phone-copy.log and export-confirm.log. Final bundle: index-4abbff8b74adb1656ab451925effb88e.js.

The final copy was confirmed through the actual 320px UI on loopback8105: permanent-deletion warning and both confirmation/cancel controls are readable above the live comms area; Cancel restores the original control. Viewport overrides were reset after each pass.

All mutations above are local/synthetic. Pending/suspended read/delete and fault/retry paths are covered by actual-source tests and SQL, not a claimed live-backed browser journey. Native keyboard, text scaling, process restart and installed-device checks remain release gates. Canonical Linux CI, hosted schema/store/runtime mapping and publication remain separate. No actual member, booking, order or hosted database was changed.
