# After the ride — bounded design

Approved by the implementation agent under AGENTS.md; root confirmed this scope on 03/12/2026. Jeff may veto. This is an Operate surface in the existing Rustnuts visual system.

Primary entry is Photos → Ride albums → a past ride → After the ride. The main calendar intentionally excludes past rides, so this screen must read the chosen historical ride by ID using the existing selected RLS reader. No new past-rides list or database feature is needed.

Only current approved non-Family members can open it, after the whole Melbourne ride day has ended. Cancelled, called-off and postponed rides are unavailable here; their existing administrative checklist remains separate. A past date is not proof of attendance, completed travel or safety.

The hub shows the verified title/date, Open ride album, the actual linked route with its existing rating destination (archived routes are labelled view-only), and only the viewer's open assigned ride jobs. No route is distinguished from an unavailable linked route. Failed job reads hide the entire snapshot as unavailable, never no jobs: the failure could represent permission loss after the ride read. Existing destinations retain their permissions and write controls. Lending has no ride linkage, so equipment return is omitted.

Refresh club authority first, then read the selected ride and its explicit ride_routes/ride_calls records with a token pinned to the initiating owner. Current-account checks precede and follow asynchronous reads. Blur, background, Android notification shade, sign-out, mode/account/approval changes and failed/offline refreshes mask facts and require a new read. There are no writes, notifications, payment actions or new SQL.

Use existing Screen, stencil headings, body copy, full-width ListRow targets, unclamped text and ordinary Back. Root reserves floating-comms room in shared integration. Root owns navigation and the RideWall entry. No artwork is created.

Verification: rule boundaries including multiday/all-day dates; historical reads with an empty calendar; exact route/call selection; failed reads; delayed responses after invalidation; current owner token checks; typecheck and scoped lint/tests. Root supplies independent review and phone-size screenshots after navigation integration; native/live journey gates remain explicit.
