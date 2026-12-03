# Dream build: current completion checklist

Latest user direction, recorded 4 December 2026: get the agreed dream as far as possible using the available allowance, and do the actual release at the end. Stop at 10% weekly usage remaining; no resets or purchases. Latest account check: 29% used / 71% remaining. New suggestions do not silently become requirements. Every new work unit must point to an existing catalogue ID below or a direct user request.

The original ledger is a historical audit. Its broad headings stayed unchanged after several implementations, which made the remaining work look unchanged. This checklist records concrete deliverables rather than repeatedly calling an entire feature family unfinished. Built means source exists with recorded checks; it does not mean installed or live.

## Built increments already in the candidate ancestry

| Original item | Built increment | Actual remaining extension |
| --- | --- | --- |
| V01, V07 | Past and empty ride albums; reliable paging; ride/year/contributor/caption search | Richer event stories, place/capture metadata and semantic search |
| V02 | Phone-share destination to one chosen album with individual errors and exact retries | Installed share-extension checks; pending batch recovery is now implemented under V04 |
| V04 | Saved native live album batch, exact restart/resume/check, per-file progress, owned cleanup and deletion recovery | Installed force-close/media tests; optional network restrictions and background transfers remain separate runtime extensions |
| V05 | Local selection duplicate hints without discarding originals | Burst/near-duplicate grouping |
| V13, H06 | Opt-in photo slideshow with explicit older pages and current access checks; reviewed private album ZIP export with original media, captions and credits | Platform qualification for export; illustrated yearbook and photo book |
| D04, D05 | Catch-ups and expiring voluntary availability | Additional reminder/digest delivery |
| D06 | Help requests, offers and answered/reopen lifecycle | Wider network assistance is a separate Clubhalla extension |
| D08 | Saved routes, messages, documents, pictures and listings | Personal collections |
| D09 | My plans, service reminders, loan-return reminders and My ride jobs | Chosen automatic reminders and private calendar export |
| D10, E06 | Public charity discovery/booking, own event pass, approved meet-ups, host/bike recognition, first-event guide and optional personal Ride Buddy | Cross-device pass recovery and guest contributions; hosted/native verification at release |
| E02 | Do this again creates a fresh ride draft | Rehearse complete multi-day use and current device behavior |
| E09, O04 | Ride preparation and organiser/assignee ride jobs | Waitlists and more complete event close-out |
| E11 | Explicit static ride-day PDF/text sheet with source time | Full offline pack and independently verified offline maps |
| E14, E15 | After the ride connects the album, route review and own jobs; equipment returns use Borrow gear | Cross-linked equipment/event close-out and further optional contributions |
| E17 | Explicit private Home Safe message with exact-request recovery | Installed-device and hosted verification |
| E18 | Separate host chapter, multiple ride labels and separate guest/support categories | Approved live calendar/event reconciliation at release |
| G01 | Private service journal, date/km tasks, reminders, recorded costs, optional PDF export and private JPEG/PDF receipts | Installed picker/share and hosted receipt verification; automatic reminder delivery |
| G03 | Catalogue, request/accept/handover/return lifecycle and in-app return reminders | Future-date reservations and club-owned custody workflows |
| H04 | Text-only Club year report | Illustrated media archive/yearbook and edited annual film |
| O05 | Officer handover shortcut to current board files, meetings and open work | Complete continuity pack and guided role rehearsal |
| U05, D03 | Per-chat mute, quiet hours and daily patch-vote reminder after Later | Combined photo/activity digests and native delivery verification |
| U08 | Virtualised large gallery with complete loaded collections | Durable media transfers and older-phone measurement |
| Direct user requests / R16 | Approved Rusty avatar treatment, consistent identity, cancelled shop-order archive and Home reminder correction | Combined native/live release verification |

Evidence: original ledger checkpoint paragraphs; expansion checkpoints one through four; PRODUCT.md; current source on this branch. Earlier suites are historical evidence for unchanged units, not substitutes for checking the combined new candidate.

## Newly completed source checkpoint

| Item | State | What closes it |
| --- | --- | --- |
| V12 gallery removal requests | Built; independent client and shared moderation reviews pass | Remaining phone journeys, hosted and native verification at release |
| D10/E06 personal Ride Buddy | Built in app and website; independent SQL lifecycle, provider, app UI and website reviews pass | Remaining app phone journeys, hosted and native verification at release |
| G07 Lost & Found | Built; independent notice, app and shared report resolver reviews pass; demo post/resolve phone journey checked | Hosted/native verification and remaining role/device journeys at release |
| V04 pending upload recovery | Built; independent contract, controller, native adapter, staging/deletion and provider/UI reviews pass; local phone layouts checked | Installed iPhone/Android force-close, quota, media and handoff verification at release |
| G01 private service receipts | Built; independent reviews, real demo picker/save/details journey and both canonical GitHub checks pass | Browser return from share, installed picker/camera/share and hosted verification |
| E04a group-bed waiting list | Committed and pushed at dfadc2b; independent reviews, actual SQL races/parity, combined app checks and both canonical GitHub checks pass | One P3 refusal-message correction, hosted/native and visual release checks |
| V13 private ride-album export | All six units and final correction independently approved; combined candidate has 6,533 passes, zero failures and seven explained skips; full lint/types/preview pass | Source-matched CI, actual browser/native, accessibility and hosted-storage qualification |

The three-feature checkpoint is committed and pushed at 8247f703f2dda1b2e03c7d0473455eec1c976f35 in draft PR240. Both canonical Linux checks passed in run 47092185565, including the full database runner after the resolver lock repair. Its app suite had 5,764 passes and one existing skip; website had 143 passes and one existing skip. Actual release has not occurred.

V04 now adds independent restart, real-directory fault, pinned SDK, account deletion and mounted provider/UI proof. Its combined working-tree app suite passed 5,965 tests with one existing skip (also included early receipt contract/binary tests); full lint, typecheck and preview passed. Final caption/confirmation layout repairs have additional focused tests and independent review. See `2026-12-03-gallery-recovery-verification.md` for exact evidence and limits.

The completed G01 source increment passes 6,164 app tests with two skips, full lint, typecheck and preview. Its actual local SQL parity run passes 20/20, including the SQL aggregate skipped by the default app suite. Contract, binary, SQL/shared integration, endpoint, live transport/UI, canonical demo/provider and both platform adapters have independent reviews. The full demo journey reached the real PDF picker, save, private details and handoff state; automatic browser URL verification stopped further control, leaving the actual return from sharing open. See `2026-12-04-maintenance-receipts-verification.md` for exact evidence and remaining release gates. No hosted changes or release have occurred.

G01's canonical GitHub run `47127923396` at `954e579dc745b5d37c769a0bbd2f57f14ec173d1` passes both App and Database rules. The corrected isolated E04a checkpoint passes 6,288 app tests with seven explained skips, full lint, preview and types. Its four missing-sibling website checks separately pass (20 covering tests, no skips). Actual local database evidence includes 34 real overlap/deployment cases and 2,014 canonical parity cases. Both App and Database rules now pass in source-matched run `47154008773` for committed checkpoint `dfadc2bfd8eb201f6dd9a8c84ad10fbaaad5ab79`. All five whole-feature findings are addressed; one new P3 refusal-message ordering detail remains for the final release correction. See `2026-12-04-hub-bed-waitlist-verification.md`.

V13 is at its independently approved source checkpoint: all five whole-feature integration findings and the documentation Minor are closed. Its final combined candidate passes 6,533 tests with zero failures and seven explained skips, plus full lint, typecheck and preview. E04b's contract/Edge unit is reviewed (28 focused and 14 neighboring tests). Its database unit has passed correction review with 227 SQL assertions, 24 PostgreSQL scenarios and five affected historical fixtures; its guest recovery unit has passed correction review with 34 focused tests. The website journey is implemented and being verified; app provider/screen integration and combined qualification remain. G03 future-date reservations passed design and builder preflight; its domain/wire/session contract passes 62 focused tests, lint and strict types and is under independent review. These are source progress states, not release claims.

## Next build work, drawn from the existing list

V04 recovery and G01 receipts are completed source increments with explicit remaining release checks. Continue these concrete gaps in dependency order, with separate file ownership and independent review:

V04 is committed and pushed at `44a2f0f7cec1c4fbacf8be6bbd5ba0569c80c7cc`. GitHub Checks run `47105685838` passed both Database rules (including full canonical replay/parity) and App (types, lint, rule tests). The branch remains a draft candidate; installed phone tests and the release are still later gates.

1. E04a is at its reviewed source checkpoint with the limits above. Continue E04b: shared member/public charity-place waiting list, including the website and honest guest-pass lifecycle. E04 remains open until both parts are built.
2. V13 export has reached its reviewed source checkpoint. Its remaining platform and hosted checks move to the final release phase. V15 backup, retention and tested restoration remain a separate increment.
3. G03/G04: future-date gear reservations and club-owned asset/custodian extensions.
4. H02/H04/V06/V09: dated/credited archive material, timeline and illustrated yearbook using those completed media foundations.
5. D08/D09/U05/G06: saved collections, chosen reminders/digests and knowledge-shelf gaps confirmed against existing features.
6. O05/O06/O08: officer rehearsal and continuity/export pack; revise the existing Clubhalla handover with proven behavior.

These priorities do not erase the rest of the original catalogue. More expensive media editing, semantic search, offline maps, hardware integrations, card payments and a Clubhalla network retain their existing feasibility/account/device dependencies. Record exactly which increment is complete; do not expand a completed increment to keep its status perpetually open.

## Final release phase

After the build allowance/checkpoint: reconcile Chris's current source and the hosted definitions, establish and verify recovery, apply only the approved missing backend changes, verify source-matched native builds and phone journeys, update factual store metadata, and submit both platforms as already authorised. A successful build, tester sync or merged PR remains distinct from member delivery.
