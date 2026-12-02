# Album sharing and informal Catch-ups — reviewed checkpoint

Base reviewed app checkpoint: `e5851ebaceea0623b7dc60ca5b3b107d8dd172e2`. This reviewed checkpoint is the commit containing this record; the external handover records its exact hash. This is branch implementation, not a deployed release.

## Scope

- V02: phone sharing into one chosen ride album; provider-owned staged files and immutable submission receipts (migration 160).
- D04: member-owned informal Catch-ups, Help audiences, simple answers, cancellation and expiry without official ride obligations or notifications (migration 170).
- Quick tour: three copy lines now point members to ride albums, member help, Saved and My plans. Existing four/five-step structure, seen flags and replay behavior are unchanged. This bounded refinement was self-approved under the overnight instruction; existing seven tour tests and scoped lint passed. Final phone replay was checked in the combined build.

Root registered both dedicated SQL suites and their concurrency checks in the normal separate-fixture database runner. Combined 144-migration verification, parity, independent reviews, full app checks and the available frozen phone-preview journeys passed as detailed below. Native share reception and installed-device checks remain explicit release gates.

## Local verification — 03/12/2026

All 144 migrations applied fresh to `integrated144final_clean` on local PostgreSQL 17.12. Separate disposable clones passed the affected gallery, Help/moderation, informal plan, ride/calendar/route/planning, Saved, repeat ride, guest pass and host recognition suites. All 1,699 shared demo/database cases agree, including 23 new Catch-ups cases first observed failing before the adapters were added. Windows execution changes only test output redirection and the local dblink socket address; product SQL and assertions are unchanged. Log: `C:/Users/trish/.codex/tmp/rustnuts-pg-checks/integrated-144-final.log`.

The normal runner now includes both dedicated SQL suites and durable actual concurrent-session checks. Gallery: simultaneous identical submissions create one row/receipt; suspension and Family changes during the receipt lock wait refuse replay. Catch-ups: answer before place edit locks the schedule; edit before an old-revision answer refuses it; cancellation before an answer refuses it; identical concurrent creates return one plan; an answer waiting across expiry refuses using current server time. Both scripts require an observed lock wait before releasing the first connection. Five Catch-ups checks also passed independently in the reviewer's original temporary harness.

Tested migration SHA256: 160 `BB86323E0000E90E8950B736419AC023409CF82AABB3B2E9C903BEC8B2B74374`; 170 `FE32818EA9AF7049D5ABDBE0B8C7BC413CC40EE279A0E054119156E34C8D8BA7`.

Staging removed only the redundant final empty line from migration 170. Its final working-file SHA256 is `0D2288E493A9DC88F1CBB7E88009F41E0A63A0A43D77692445E75DEF3CB3ED65`; SQL statements and test assertions are unchanged.

Initial frozen demo export (`index-9d60bcc6a14115317b58b06df0e4dcd0.js`) passed. Root checked Catch-ups at 390/320px: list/detail, answer and clear counts, edit before another answer, a second member answering then clearing with the schedule still locked, confirmed cancellation with Mine history, missing-title guidance, new fictional whole-club plan with Melbourne dates/times, and Family switch clearing the private view. Final export must include reviewed live auth/report fixes, edit Refresh and the `popTo` navigation repair; these are not claimed exercised by that older export. Existing multiple live-ride floating controls can overlap lower buttons on a narrow screen; this is a separate usability refinement, not a Catch-ups data failure.

Review caught and repaired the gallery receipt-lock eligibility race and a stale identity-check continuation. Actual Supabase SDK tests then exposed asynchronous token resolution as a further boundary: scoped captured-token transports now guard the final network dispatch. D04 review also repaired live reporting, which previously failed before its RPC, and explicit refresh for a stale edit. Final independent reviews found no remaining Critical/Important findings in either feature scope.

The full V02 review additionally reproduced and repaired unrelated member-object refresh cancelling preparation, second deliveries disappearing during slow preparation, late form callbacks/navigation crossing an authority change, and same-account auth restoration after coalesced events. Immediate bounded reservations preserve the earliest active and waiting share; a third is explicitly reported as overflow. Installed SDK and actual-listener regression tests cover these boundaries. Normal gallery completion and saved Catch-ups edits now return to their existing screens without adding a repeated back-stack destination.

Final combined app checks: **4,502 tests, 4,501 passed, one skipped (ffprobe unavailable), zero failed**. Whole typecheck, full Expo lint and demo web export passed after the final native-listener auth recovery change. Final web bundle: `index-f003675fa9f7419ea844594ff62efaac.js`. The native-only listener change does not alter that web bundle. A fresh upstream fetch still returns `a9bea3af9b08cc161763698fa48a6527582748d2`, which is an ancestor of this branch; Chris's changes remain included.

Final root phone-preview checks at 390/320px:

- Gallery: select two labelled synthetic JPEGs, choose Run to Lorne, refuse a 121-character caption without publication, remove one file, submit the remaining file with website permission off, and verify exactly one new gallery item. Header Back returns to Chat rather than another completed upload form. An earlier two-file run also confirmed both items appeared once.
- Catch-ups: create a fictional future chapter plan, edit its meeting place, save and return directly to the list; report another synthetic plan and verify both its detail and list entry disappear for that reporter. Earlier full lifecycle checks above cover clear/lock/cancel and Family separation. Native/live stale responses and failure recovery are supported by regression tests, not claimed as live phone tests.
- Quick tour: replay from Me, inspect the five-step officer guide at phone width, and verify the new Photos/ride albums, Help/Catch-ups, Saved and My plans directions are visible.

No visible demo entry opens the native incoming-share chooser. Its source and state transitions were independently reviewed and tested, while ordinary gallery UI was checked through the real browser file chooser. Do not describe this as an iOS/Android share-extension or cold-start test. The existing draggable ride-control overlay can cover lower form labels on narrow screens; its broader layout refinement remains separate.

After the combined SQL run, the Catch-ups concurrency harness was strengthened to assert the waiting transaction actually began before its end time, then held until after expiry. All five checks passed again on `integrated144final_informal`; no product SQL changed.

## Website companion checkpoint

Website branch is reviewed and pushed through `139d3d8a5dafa2607b40c9a239b56510be623e56`. Atomic session-only event passes use the existing app service contract. Three P2 review findings were fixed and re-reviewed. Full website suite: 92 passed, one existing iPhone-association skip, zero failures. Root checked 390/320px booking and lost-reply recovery, approved host photos, join/leave including withdrawn groups, cancellation and failed refresh clearing old private content, image failure/expiry, and explicit forgetting without reopening the booking form. No hosted data or deployment was used.

## Separate dependency candidate

The three-field cross-spawn lockfile refresh is not part of this feature checkpoint until its independent review is resolved. It is installed locally and tests run in this workspace therefore use 7.1.2. The candidate passed isolated app/type/lint/export and focused Windows checks; the automated security check interrupted the fresh review agent before its final result. Keep package-lock.json out of broad staging. The handover links the retained report and exact old/new lock hashes. Do not describe the overall dependency audit as clean.

## Release limits

No hosted SQL, live member/guest/order changes, messages, scheduled jobs, main merge, production publication, store submission or native-device verification is authorised by this checkpoint. Native share delivery/cold start, actual device storage and the earlier native module changes still need installed-build checks. Website reload closes a session-only guest pass; existing-booking recovery is a separately audited future increment requiring a verified delivery mechanism.
