# Service-history export validation handover

3 December 2026. Worker implementation on `codex/dream-expansion-2026-12-03`; no worker commit, push, hosted change or real external sharing.

## Integration contract

Named `MaintenanceExportScreen` from `src/screens/maintenanceExportScreen.tsx`. Props are `{route:{params:{bookId:string}}}`. Root registers `BikeMaintenanceExport: {bookId:string}` with title Export service history, under existing Club and BikeMaintenance providers; book entry is a secondary Export service history action for any readable book. Existing reads include Family, retained removed-bike history and own read access during approval loss. The feature has no independent role/rank gate or database migration.

## Files

- Domain: `src/domain/maintenanceExport.ts`, `.test.ts`, `.testkit.ts`.
- Controller: `src/data/maintenanceExportController.ts`, `.test.ts`.
- Native effect boundary: `src/data/maintenanceExportNativeTransport.ts`, `.test.ts`.
- Browser effect boundary: `src/data/maintenanceExportBrowserTransport.ts`, `.test.ts`.
- Platform bindings: `src/data/maintenanceExportTransport.ts`, `.web.ts`.
- Preview: `src/screens/maintenanceExportScreen.tsx`.
- Design, plan and this handover use the maintenanceExport prefix under docs/superpowers.

## Checks observed

- Red: missing renderer/controller modules made the initial two suites fail. Green: their 18 functional cases passed.
- Red: missing native/browser transport modules made their suites fail. Green: 28 combined cases passed.
- Red: system handoff lifecycle test expected sharing but observed exporting. Green: distinct sharing state brought the focused suite to 31 passing cases. Two additional boundary cases exercise the existing size refusal and browser cancellation signal.
- Full `npm test`: 5,042 tests, 5,041 pass, 1 skip, 0 fail (14.9 seconds). This is a shared-workspace snapshot before all parallel-worker final changes.
- `npm run typecheck`: initial shared-workspace Supabase inference failures and unfinished rideJobs import; subsequent run exited 0 after the parallel-worker type fix.
- Full `npm run lint`: initially 6 errors/1 warning across availability, rideJobs and export render refs. Export ref handling corrected by keying the session on the club day; explicit eslint command over all 12 export source/test files exited 0. Root reruns combined lint after parallel work settles.
- No schema/RLS/access rule change, so no new database suite. Root owns combined database checks.
- Latest observed weekly usage: 59% used / 41% remaining.

## Impeccable critique, audit and polish handover

This extends the private service-history Operate surface and uses existing Screen/Card/Notice/type/action primitives; no new palette, token, artwork or visual world. All facts wrap; preview initially renders 20 work rows/20 task rows with explicit Show more actions, while the PDF contains the entire read. The header identifies one bike, record counts, snapshot date and what gets shared. Main action is deliberate and platform-specific. The empty report tells the truth, and refresh errors hide old private content. The native HTML document reuses existing real logo/font loading and uses A4 margins, wrapping prose and page-break rules.

Root still needs rendered integrated review at 390×844 and 320px in demo/live-layout builds (synthetic fixtures only), including long names/notes, zero/missing readings, removed bike, Family owner, empty history and busy/error states. This worker does not claim screenshots or on-device proof. Native detector not applicable to React Native; existing primitives provide the 48pt targets and established contrast.

## Known proof boundaries

Expo58 API documentation and installed types were checked. Node transport tests exercise the real orchestration using injected device/browser effects, not the actual OS share sheet or browser print dialog. Actual iOS/Android PDF pagination, share cancellation, app-state transitions and cache deletion still need a development-device test. Browser layout/print previews cannot establish native behaviour or guarantee that a PDF was saved or received. Copies already sent to another app cannot be recalled. If filesystem deletion itself fails, the UI explicitly states that a temporary copy may remain in the app cache. Process termination during native printing is outside the tested cleanup lifecycle.

Browser private frames have a 15-second readiness bound and 60-second afterprint fallback because browser print APIs vary. Cancellation removes a loading frame immediately. Multi-page data is accumulated without truncation; repeated cursors/items, foreign rows and histories exceeding 10,000 records per section fail explicitly. Existing independent paginated reads are not a transactional snapshot; the report labels the assembled snapshot and export refuses a changed preview.

## Fresh-review corrections

The fresh reviewer found two Important issues. Both were reproduced as failing tests before correction:

- Native sharing awaited its final availability check after the controller's last owner read. Revoking the book during that await initially still invoked sharing once. The transport contract now requires an async ownership authorization callback; native and browser adapters await it as their final async step before share/print, then check the initiating identity again. The analogous first availability await before native PDF creation is now guarded by the same callback; browser ownership is checked before creating private report DOM. Regression tests initially observed one unwanted PDF/frame, and now observe zero.
- A preparation error followed by failed file deletion initially exposed only the raw deletion error. Preparation cleanup now uses the controller's explicit warning, “Temporary report cleanup failed. A copy may remain in the app cache.” The named-file cleanup within the Expo move binding uses the same warning. Transport and controller regressions confirm no share/success message and truthful cache status.

Updated internal contracts: `prepare(html,fileName,guard,authorize,signal?)`; returned artifact `share(guard,authorize)`. Both callbacks are bound to the original controller API, owner and operation generation. Screen/navigation contracts are unchanged.

After corrections: 39 focused tests pass; eslint over all 12 export source/test files exits 0. Full suite not rerun at root's instruction. Root must re-review the fixes and perform final integrated checks. No native/device proof is added by these regressions.
