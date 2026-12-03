# Private one-bike service-history export

Bounded increment of `2026-12-03-dream-expansion.md`. Self-approved under Jeff's standing design/plan authority; subject to his veto. Source-only work, no release, paid service, real member data or actual external sharing.

## Decision

Keep the existing owner-read API and add a dedicated preview followed by a deliberate export action. An immediate share from the book would hide the report contents; an editable report would create a second record of maintenance facts. The chosen preview exports exactly the reviewed snapshot and refuses changed data until refreshed.

## Product and appearance

The owner, including Family, opens Export service history from a readable book. Removed-bike books remain exportable under existing retained-history access. Existing approval loss permits own reads; this feature adds no access gate or schema. Preview opens with the bike name, dated current reading, record counts and a plain explanation that work/parts/notes and tasks will be included. The single primary action is Share PDF on native or Print / save PDF on web. Refresh preview is secondary. History and task content remain inspectable in the app. No owner contact, registration, price, receipt, other bike or invented safety certification is added.

Use current Screen/Notice/Body/Small/Label/H2/Button primitives, existing stencil labels, full-width 48pt actions and ink/bone/red palette. This extends the current Operate surface; it does not change the visual world or approved artwork. The printed report uses a legible white paper layout, real bundled logo/font through existing reportAssets, wrapping prose, A4 print margins and sensible page breaks. A record longer than a page may split rather than be clipped. Dates are DD/MM/YYYY and zero kilometres is a real reading. Missing parts, notes, dates and odometers are explicit Not recorded values. Task completion timestamp is not presented as the work date.

## Files and contracts

- `src/domain/maintenanceExport.ts`: report snapshot/type, deterministic content key, display strings and escaped HTML.
- `src/data/maintenanceExportController.ts`: page reader and cancellable private preview/export controller.
- `src/data/maintenanceExportNativeTransport.ts`: dependency-injected native PDF lifecycle, tested without Expo/native SDK effects.
- `src/data/maintenanceExportTransport.ts` and `.web.ts`: installed platform bindings, using reportAssets and no dependencies.
- `src/screens/maintenanceExportScreen.tsx`: named `MaintenanceExportScreen`, props `{ route: { params: { bookId: string } } }`; existing Club/BikeMaintenance providers.
- New corresponding maintenanceExport-prefixed test files. Root owns navigation/service-book entry and shared PRODUCT/DESIGN edits.

## Private lifecycle and consistency

Capture initiating owner and provider authority when the screen session is created. Every continuation checks that authority and operation generation. Loading or failed revalidation clears old content. Read book, paginate entries/tasks to exhaustion, then recheck the book. Reject wrong owner/book records, duplicate records or cursors, and more than 10,000 records per section rather than silently truncate. No new endpoint is assumed, so the report honestly describes a snapshot assembled from records; there is no transactional snapshot guarantee.

Export first reloads the entire snapshot and compares its deterministic content key with the preview. Changed content requires Refresh preview; it is never silently substituted. Check the book immediately before PDF preparation and again before invoking the share/print action. An identity mismatch, disappearance, cancellation or read error stops the operation. The initiating identity can never become the newly signed-in identity. Temporary native artifacts are deleted on success, cancellation, share failure, late creation after cancellation and authority loss. Browser report frames are removed on cancel, print close or bounded fallback. Already handed-off copies cannot be recalled by the app.

Focus loss/unmount clears private state. Foreground re-entry reloads. Native share sheets can cause app-state transitions, so an in-progress user-initiated system handoff must not be mistaken for a new export; ownership is rechecked immediately before handoff. No successful save/delivery claim is made because native share completion and browser printing do not prove a destination received or saved the report.

## Verification and limits

Test red then green: escaping malicious field values and asset URLs; unknown/zero values and date formatting; multi-page long content; all-page loading; foreign/wrong records; repeating cursor/oversized histories; changed preview; revoked ownership at preparation/share; identity switch during each await; cancelled/late artifacts; share failure cleanup and stale result suppression. Run focused and full tests/types/lint. Root performs integrated phone-width demo/live-layout review and independent diff review. Browser preview cannot prove native iOS/Android printing, share-sheet lifecycle, filesystem cleanup, pagination or screen-reader behaviour. No actual external share is used as a test.

## API evidence checked 3 December 2026

`package.json` uses Expo58 and already includes expo-print, expo-sharing, expo-file-system and expo-asset. Matching official docs: https://docs.expo.dev/versions/v58.0.0/sdk/print/ (printToFileAsync caches native PDF; browser print dialog, page margins), https://docs.expo.dev/versions/v58.0.0/sdk/sharing/ (isAvailableAsync and shareAsync; local file URI sharing unavailable on web), https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/ (File deletion/move). Existing reportPdf helpers were inspected; asset loading is reused, but their combined unguarded export lifecycle is unsuitable for owner-private cancellation and is not changed.
