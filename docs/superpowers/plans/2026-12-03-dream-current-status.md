# Dream build: current completion checklist

Latest user direction, 3 December 2026: get the agreed dream as far as possible using the available allowance, and do the actual release at the end. Stop at 10% weekly usage remaining; no resets or purchases. Latest account check: 7% used / 93% remaining. New suggestions do not silently become requirements. Every new work unit must point to an existing catalogue ID below or a direct user request.

The original ledger is a historical audit. Its broad headings stayed unchanged after several implementations, which made the remaining work look unchanged. This checklist records concrete deliverables rather than repeatedly calling an entire feature family unfinished. Built means source exists with recorded checks; it does not mean installed or live.

## Built increments already in the candidate ancestry

| Original item | Built increment | Actual remaining extension |
| --- | --- | --- |
| V01, V07 | Past and empty ride albums; reliable paging; ride/year/contributor/caption search | Richer event stories, place/capture metadata and semantic search |
| V02 | Phone-share destination to one chosen album with individual errors and exact retries | Durable drafts and restart/resume; installed share-extension checks |
| V05 | Local selection duplicate hints without discarding originals | Burst/near-duplicate grouping |
| V13, H06 | Opt-in photo slideshow with explicit older pages and current access checks | Complete album export, illustrated yearbook and photo book |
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
| G01 | Private service journal, date/km tasks, reminders, recorded costs and optional PDF export | Receipt attachments and automatic reminder delivery |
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

Latest combined source check after review repairs: 5,764 app tests passed, one existing skip; 143 website tests passed, one existing skip; typecheck, full lint and fresh preview build passed. The 156-migration replay, 111 grouped SQL files and 1,978 shared demo/SQL cases passed before the final isolated resolver lock-order change; its maintained five concurrency cases, Lost SQL fixtures and independent authority/deletion/delegation probes now pass on the repaired function. Canonical Linux database CI and remaining device/hosted journeys are release gates. Actual release has not occurred.

## Next build work, drawn from the existing list

Close the current corrections and save a coherent source checkpoint first. Then audit and implement these concrete gaps in dependency order, with separate file ownership and independent review:

1. V04: durable pending album uploads that recover after closing/reopening the app. Keep background/Wi-Fi transfer claims limited to verified runtime support.
2. G01: private service receipt attachments using existing owner-only history and explicit deletion/export choices.
3. E04: capacity waitlists and explicit atomic promotion using the existing booking rules.
4. V13/V15: deliberate complete album export with captions/credits and a clear size/progress result.
5. G03/G04: future-date gear reservations and club-owned asset/custodian extensions.
6. H02/H04/V06/V09: dated/credited archive material, timeline and illustrated yearbook using those completed media foundations.
7. D08/D09/U05/G06: saved collections, chosen reminders/digests and knowledge-shelf gaps confirmed against existing features.
8. O05/O06/O08: officer rehearsal and continuity/export pack; revise the existing Clubhalla handover with proven behavior.

These priorities do not erase the rest of the original catalogue. More expensive media editing, semantic search, offline maps, hardware integrations, card payments and a Clubhalla network retain their existing feasibility/account/device dependencies. Record exactly which increment is complete; do not expand a completed increment to keep its status perpetually open.

## Final release phase

After the build allowance/checkpoint: reconcile Chris's current source and the hosted definitions, establish and verify recovery, apply only the approved missing backend changes, verify source-matched native builds and phone journeys, update factual store metadata, and submit both platforms as already authorised. A successful build, tester sync or merged PR remains distinct from member delivery.
