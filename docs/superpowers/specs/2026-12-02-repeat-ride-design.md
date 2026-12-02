# Do this again: reuse a ride

Architectural increment E02, 02/12/2026. Routine design approval is delegated under AGENTS.md; the lead agent reviews this contract before product edits. No hosted migration, deployment, real record or message is authorised by this work.

## Intent and evidence

A current ride manager can use a past or otherwise permitted ride as the starting point for a **new** ride. The manager supplies a new date and time, reviews the descriptive details and optional route/stops, then creates it. The original ride remains a historical record, including when it came from the website calendar.

`EditRideScreen` already provides the editable ride fields, `newRide.ts` provides validation, and `save_ride_with_labels`, `set_ride_route` and `save_ride_plan` provide the authoritative writes. `nextLegDraft` is different: it creates and links another leg of the same trip. `ride_calendar()` only returns current/future rides, so a detail action alone cannot satisfy reuse of a past ride.

## Approaches and selected direction

1. **Extend EditRide and compose its authoritative writes in one RPC — selected.** Keep the familiar form, add a bounded historical source picker/read API, and create the new ride plus selected route/stops atomically. One narrowly scoped receipt table makes uncertain retries safe.
2. Create the ride, then copy route and stops with separate calls. Rejected: a refused second write leaves an incomplete ride and retry can duplicate it.
3. Add a persistent template catalogue and template editor. Rejected: adds a separate authoring system and lifecycle beyond the requested “Do this again” operation.

The lead agent approved direction 1 after the audit and subsequently approved this written spec and plan before product edits.

## User flow and design brief

Visitor mode: **Operate**. Audience: the current chapter board, ride committee or NEC, preparing another ride on a phone. Preserve DESIGN.md's ink/steel, bone text, Rustnuts Stencil labels, 48pt controls and plain Australian English; use the existing Screen, Card, Notice, Toggle, Field and Button primitives. No artwork or token changes.

- The Rides tools offer **Past rides** only to a member who can manage a ride category. The compact list contains past rides the member currently manages, newest first, in pages of 30; each row states title, Melbourne date and host, with cancellation labelled. Empty/loading/error/retry/load-more states are explicit. It does not fetch historical people or event records.
- A permitted current RideDetail offers **Do this again**. A historical picker row opens the same new-draft flow directly, with its source title/date shown; it is not a full historical RideDetail view.
- The existing EditRide form has a distinct `repeatOf` mode. A source read resolves before initialising form state. The notice says **New ride from [title]** and explains that a new date is required. The draft exists only on this screen until Create; leaving it discards it.
- Prefill title, host/category, descriptive labels, guest-welcome flag, meeting place and member notes. Notes are visible and editable with a reminder to check any old dates or instructions. Date, start time and end date/time are blank; all-day starts off and is an explicit choice. Website starts **off**, even if the old ride was public.
- **Use this route** and **Copy planned stops** are independent, initially off. The route name and planned-stop count are visible. An unavailable/archived route is labelled and cannot be selected. Selecting planned stops shows names, kinds and km, with “Old stop times are cleared. Check these stops for the new ride.” Stops are the ride plan's stops, not a second copy of GPX waypoints; route waypoints naturally stay with a chosen route.
- **Review new ride** validates the draft and opens an in-screen review with title, new date/time, host/labels, guest welcome, meeting place, notes, website choice, route and planned stops. **Edit draft** returns to the form. **Create ride** is the sole write. A successful creation opens the new RideDetail.
- The review states: “People, bookings and approvals start fresh. Check the route and prepare a new briefing before the ride.” Nothing claims to duplicate a charity event, hub, or trip.
- At 390×844, content is a single scroll column, wraps naturally, retains large touch targets and announces errors. No modal/popup or nested scroll list. Checking demo and live preview layouts is required; demo uses fictional data only.

## Copy boundary

An allowlist defines the fresh ride. Never spread an entire Ride or ClubData record into the new result.

**Copied, editable:** title, category, labels, guestsWelcome, location, notes. **Optional:** the current source route reference; current source planned stops with kind/name/km and every time set to null. **Explicit new choices:** all dates/times, all-day, end selection, website publication.

**Never copied:** source/feed identifiers, cancellation, RSVP, crew or swap assignments, briefing or hazards, briefing reads, ride calls, safety declarations, incident records, check-ins, chat/posts, ride-ins, guest details, charity settings/sign-ups/payment records, hub/accommodation registrations, Rusty Bus bookings, Big 4 designation, trip/leg links or other approvals. Existing global member sign-offs remain global; no new sign-off is fabricated.

The new ride uses source `app` and normal current ride requirements. Existing normal creation triggers may create its empty chat and queued new-ride notifications; this work does not send messages or enable a notification/release pipeline.

## Domain and API contract

Create `src/domain/repeatRide.ts` for source/choice types, an allowlisted draft, permission/selection checks and reset-time stop construction. Reuse `managerProblem`, `saveRideProblem`, `rideRouteProblem` and stop/plan validation instead of duplicating them.

`RepeatRideSource` contains the source Ride's descriptive fields, source route id plus safe name/archive metadata, planned stops, and the plan's `updatedAt` revision. It contains no related member/event records. A missing source returns a clear refusal. Current approved-member and manager authority is checked on list/read/create for the source category; create also validates the destination category. Family, unapproved, wrong-chapter and former managers cannot use the flow.

Migration `20271101130000_repeat_ride.sql` adds:

- `repeatable_rides(p_before, p_before_id)`: a keyset page of at most 30 historical ride summaries managed by the caller. Null cursor starts newest; both cursor fields travel together. No arbitrary offset or unbounded historical fetch.
- `repeat_ride_source(p_source)`: permission-checked, bounded descriptive source, route summary and plan read, for historical and current sources alike.
- `repeat_ride(p_request, p_source, ride fields, p_route, p_plan_seen, p_copy_stops)`: one transaction; validates current source authority, new ride fields and destination authority, selected source route association and live route availability, and selected plan revision. Calls the existing three write functions and records a private per-member request receipt. A source cancellation does not prohibit reuse; it is not copied.

The selected route must still be the source's selected route. A changed route, missing route or archived route refuses the entire operation; the user may reopen the source or choose no route. If selected stops changed or disappeared after the source read, refuse rather than silently using different stops. Protect source/route-link/plan reads with transaction locks as appropriate. Calling the existing route/plan functions rechecks destination route/plan authority; failures roll back the new ride and its normal transaction effects.

The receipt has a unique `(member_id, request_id)`, source id, saved ride id and canonical request payload. Serialize identical keys with a transaction advisory lock. Same member/key/payload returns the original new ride; key reuse with different payload refuses. Current approved-member/source/destination authority is checked before receipt return. The receipt table is private, RLS enabled, and has no client table privileges. Public functions have empty search paths, explicit authentication checks and grants only to authenticated; no anon write surface.

## Retry and lifecycle behaviour

Use the existing `newClientRef()` utility. Capture one immutable reviewed attempt (key, source/selection revisions and cleaned ride input) at first Create; retries use that exact attempt. The screen blocks double taps synchronously.

A confirmed business refusal returns to an editable draft after showing the reason; a new reviewed attempt gets a new key because the failed transaction made no receipt. An uncertain transport/refresh result keeps the reviewed attempt and offers **Retry creation** to resolve that same key; it does not permit changing payload or starting another create from the same screen. Once the RPC returns a saved id, a subsequent refresh failure is not a failed creation: retain the id, retry loading and open that same ride when loaded. Explain the state in plain language. Unmounting loses the local draft; this increment does not promise persistent recovery after app restart.

Demo uses the same domain validation and allowlist; its provider applies ride/route/stops as one ClubData update and holds per-session request receipts. Never return a saved response under a different demo persona, and never leak data across reset demo sessions. Once a result is uncertain, a later permission or business refusal cannot prove that the first attempt rolled back; the same attempt remains locked until its saved id is confirmed.

## Verification and handoff

Test first: copy allowlist, blank dates/publication default, source and destination permissions, cancelled/past/feed sources, archived/missing/changed route, independent route/stops choices, stop-time reset, stale plan refusal, atomic rollback and identical/mismatched retry. Assert source and all unrelated collections unchanged. Add local SQL tests for direct authenticated RPCs, anonymous denial, hostile extra payloads, receipt isolation and rollback; shared domain/SQL parity cases where the existing harness supports this feature.

Run targeted tests then the required combined unit/SQL/typecheck/lint gates through the lead. Inspect phone-sized demo and live preview states with a fictional source and no hosted writes. An independent reviewer gets the diff and this contract. Lead owns test-db registration, combined suite, commits and push. No website publication or hosted application is part of completion.
