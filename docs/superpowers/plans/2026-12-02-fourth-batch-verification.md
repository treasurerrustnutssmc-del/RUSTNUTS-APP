# Repeat rides, Saved sources and guest host recognition

Reviewed implementation checkpoint. This document separates the pre-review integrated baseline from final verification. A feature-branch push is not a production release.

## Scope

- Do this again: new schedule, independently chosen route/stops, publication off by default, no copied people/bookings/approvals and idempotent creation receipts.
- Saved source extensions: exact current document, listing, gallery media and readable chat attachment references; no permanent copied-content entitlement.
- Recognise your host: explicitly consented portrait/bike pair, exact organiser approval, private short-lived image access and lifecycle cleanup. This is not assigned buddy matching.
- Shared website labels: additive public ride projection, whole-club chapter placement, explicit host/guest labels and Melbourne calendar times.
- Ride preparation: private summary of existing crew, route, stops and current briefing reads, under a separate bounded spec. No new checklist database or approval state.

## Pre-review integrated baseline

All 142 migrations applied to fresh synthetic PostgreSQL 17.12. Affected SQL suites and 1,676 shared demo/SQL cases passed; TypeScript parity runner passed 1,686 tests including its harness checks. All 14 Edge bundle guards passed. These results precede the independent-review fixes below and must not substitute for final verification.

## Independent review and fixes

Repeat-ride review found draft receipt loss during permission loss and stale historical rows after a chapter-authority change. Both were fixed with red-to-green regressions; 16 focused tests, SQL, typecheck and targeted lint passed. Focused independent re-review found no remaining important issues. P3 full-route source projection remains deferred: it returns more already-readable route metadata than the summary needs; no expanded source entitlement is claimed.

Saved review found mismatched fresh document controls, past-ride demo album labels, sold/edited listing races and a redundant Remove action after removal. All four are fixed and re-reviewed. Related current-library action preflights now permit genuinely current v2 sign/review actions; a second review caught account-switch intent transfer across that await. Both writes now verify initiating member and auth generation immediately before dispatch. Deferred A-to-B and A-to-B-to-A regressions pass. Final narrow independent re-review: five tests passed, no remaining important finding.

Host-photo review found permanent-revocation, signing, upload retry, orphan cleanup and request-path reuse races, plus optional-photo failure coupling and offscreen fetching. Those SQL/Edge/client fixes passed independent re-review (19 focused tests). The final demo approver-deletion parity fix also passed independent three-person regression and re-review. No important finding remains.

Website review found visitor-local calendar dates despite Melbourne chapter dates. The Intl/FullCalendar6 fix passed seven calendar tests within the full website suite: 82 passed, one skipped. Independent re-review is clean. Root inspected desktop/390px/320px synthetic lists and verified a 4 December 13:30 UTC event renders 5 December 12:30 am with a temporary Los Angeles browser timezone, then cleared the override. Missing/unsafe external event links are omitted. Website checkpoint pushed: `9bb7c301006ade13239409870784f74e81463199`.

## Final combined verification

Final database pass: all 142 migrations applied fresh to `integrated142final_clean`, then isolated affected suites and all 1,676 shared SQL cases passed. Migration 120 SHA256: `0A8831D62D7E95165C0BFDFC255946C2232466C715596E41628B80A24E6C2298`. New durable `guest_host_recognition_concurrency_test.sql` passes with two actual connections and is registered in the normal database runner. A further test-only improvement independently deletes the photo approver while a distinct text approver survives; the full recognition suite passed again on a fresh clone. No assertion was weakened.

Final combined app checks: **4,426 tests, 4,425 passed, one skipped (ffprobe unavailable), zero failed**. Whole typecheck and full Expo lint passed; final narrow selector rename also passed scoped lint and whole typecheck. Demo web export passed to an isolated temporary directory. After the observed two-line preparation navigation fix, whole typecheck/scoped lint/export passed again; the current main bundle is `index-b35d4bf79e45468a027b6214fc60d84d.js`.

The full run caught two integration omissions before checkpoint: the new signed-in `guest-meetup-photo` service lacked a config.toml entry, now explicitly `verify_jwt = true` in addition to its handler authentication/authority checks; the repeat service's `demoPastRides` name collided with the existing date-bound seed reader, now unambiguously `listDemoPastRides`. The original guard tests were preserved and the complete suite rerun green.

Ride preparation's final independent review is clear after fixing refresh certification: it compares the actual rides array reconstructed by a full load, so an unrelated document-body or notification-preference update cannot unlock stale facts. Its 18 focused tests, typecheck and scoped lint pass.

Root frozen phone journeys:

- Preparation at 390/320px: populated crew/route/stops/current briefing counts, reading the briefing updates 1/5 to 2/5 on return, explicit refresh, cancelled empty reference state without edit actions, and ordinary Spanner member has no preparation entry. The observed Back to ride stack loop is repaired with `popTo`; repeating preparation → Back to ride → header Back now returns to Rides.
- Repeat at 390/320px: historical picker and blank schedule, missing-date refusal, independent route/stop switches initially off, website off, edit-after-review, then synthetic creation on 20 December with West + Whole club labels. New Ride preparation confirms copied route/stops with cleared times, unassigned RC/TG and no briefing. Back reaches the intact original West breakfast run. No real ride was created.

- Saved at 390/320px: current West bylaws v2 signed in demo, count updated, historical v1 clearly superseded with no old-version signing control. Removal shows one confirmation without a redundant second Remove action. A saved Whole club attachment opens the exact one image with separate Save to phone control. Run to Lorne keeps its album name/caption and opens the exact selected photo. A saved Box of old manuals listing marked sold retains the current Sold/Free state and remains readable; removal clears the reader.
- Guest host photos at 390/320px: synthetic host offers a new public-place meet-up, chooses two labelled fixture JPEGs and explicitly consents. Approval stays disabled until both photos load. A new synthetic outsider books without membership, opens the pass, explicitly loads the approved host portrait/bike, and joins the group. Removing the photos leaves the approved text and guest RSVP intact while the guest pass loses the image controls. A new replacement version remains hidden from the guest pending fresh approval. Synthetic fixtures contain no actual member photographs. Real-device background/expiry/orientation behavior remains a release check; unit tests cover expiry and late results.

App checkpoint is the commit containing this record; the handover records its exact hash after commit. The full unit suite was not repeated for the final two-line navigation-only fix: whole typecheck, scoped lint, export and the actual return-navigation phone flow were rerun and passed. Staging removed redundant blank lines at the end of new files; migration 120's final SHA256 is `3F3F6FE50CF5BD5E272E51864D2BA90B9914B3486DC7797ED90BE5A44EC29EEA`, differing from the tested hash above only by its trailing empty line. SQL statements and assertions are unchanged.

## Release limits

No hosted SQL, actual booking/order/member mutation, message, deployment, main merge, store submission or native device verification occurred in this batch. Existing dependency findings and native-binary requirements remain in the third-batch and dependency-readiness records. Public activation must apply the database migrations before affected Edge adapters. Real-device image selection/orientation/cache behavior and canonical Linux CI remain outstanding.
