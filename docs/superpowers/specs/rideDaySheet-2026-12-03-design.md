# Ride day sheet — bounded design

Approved under the repository's bounded-work standing authority; root reviews integration and release remains held.

## Purpose and boundary

A currently approved non-Family member can open a ride's day-sheet preview, then deliberately print/save a PDF or reveal selectable text to copy into a destination they choose for offline use. This is a static instruction sheet, not offline navigation. No new dependencies, database changes, background downloads, GPS, attendance, roster, private contacts, guest details, finances or new sharing destination.

Audit: ShareRideButton shares only a calendar summary. Briefing already reads route, briefing and planned stops for approved members; ride preparation is writer-only and stays so. Existing RLS on ride_briefings, ride_routes, routes, ride_plans and ride_calls uses private.is_approved_member (approved, non-Family), matching isApprovedMember. There is no existing day-sheet export. Route contract: RideDaySheet { rideId: string }; root owns RideDetail/Briefing buttons and navigation.

## Truthful content

Whitelist the ride title, date/time and meeting place; calendar cancellation; recorded call state/reason/postponed day; briefing hazards, changes and notes; selected route name, recorded distance and notes; planned stops, or route waypoint names when no planned stops exist. Show missing sections explicitly. No call record must never be labelled confirmed/on. Route waypoints have no implied arrival time. Do not export source IDs, author identities, coordinates, GPX, receipts, contacts or whole provider objects. Free-text instructions can contain personal information supplied by their author: ask members to review the preview before copying it.

Generated time uses Australia/Melbourne; source updated times are listed individually. Calendar sync time is labelled sync, never edit time. Missing source timestamps say unavailable. Preview and artifact use the same bounded, escaped projection. The sheet says it will not update, can become stale, is not a map or proof of attendance, and should be checked before leaving. No claim that a share/print destination saved the file.

## Freshness, access and lifecycle

Live data is read directly through a pinned session token with the existing guarded transport; cached ClubData is never the live export source. Check the current owner's membership before and after two complete minimal snapshots of the single ride and optional singleton records; exact counts, identity, shape, bounded text/arrays and timestamps must validate. A dangling route reference fails, rather than pretending no route exists. Any read failure or difference clears the report. Demo projects the same fields and rejects loading/failure states.

The screen captures an auth epoch. Any account change, including A→B→A, invalidates pending reads and exports. Blur, unmount and background before handoff invalidate, hide text and clean temporary artifacts. Once the platform handoff actually starts, normal share-sheet backgrounding does not destroy its artifact. Recheck source content and authority after awaited assets, preparation and immediately before handoff; generated time is not part of the content comparison. The explicit selectable-text fallback receives the same fresh checks and disappears on cancellation. No disk cache of previews.

Reuse maintenanceExport native/browser factories and the clubYearReport controller pattern; new wrappers supply only the Ride day sheet title. Native cache and browser iframe disposal follows the existing guarded lifecycle on failure, account change and completion. Export failure requires a fresh preview before retry or text fallback. Copies saved outside the app cannot be updated or removed by the app.

## Validation

Test first: missing/cancelled/postponed content, Melbourne timestamps, safe escaping, whitelist exclusion, bounds; exact query counts and cross-owner identities; permission loss and source changes; delayed session/asset/preparation, A→B→A, cancellation/disposal and explicit fallback. Scoped tests, lint and TypeScript diagnostics. Root independently reviews changed files and phone demo/live layout; no release, whole-app checks or production access in this workstream.
