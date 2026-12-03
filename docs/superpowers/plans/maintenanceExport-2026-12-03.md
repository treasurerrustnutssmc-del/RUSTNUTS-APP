# Private service-history export implementation plan

> **For agentic workers:** Use superpowers:executing-plans task by task. Root coordinates a fresh independent review; this worker must not spawn subagents or commit/push.

**Goal:** Preview and deliberately export one owner's bike history using existing facts and access rules.

**Architecture:** Pure report rendering, owner-bound async controller, small platform transport adapters and a screen using existing providers. No database changes or new dependencies.

**Tech Stack:** Existing Expo58, React Native0.88, React Navigation, TypeScript, node:test.

**Spec:** ../specs/maintenanceExport-2026-12-03-design.md

## Global constraints

Only new maintenanceExport-prefixed files; root owns shared integration. No real data, external shares, production writes, commits or push. Stop new implementation below 15% weekly remaining and notify root. Keep approved artwork and existing design primitives. Whole report or explicit refusal, never truncated export. Every async step retains initiating owner identity.

## Review focus

- Identity change while page/PDF/share preparation is pending: no stale publication or system share.
- Removed bike, Family owner, approval loss: preserve the existing owner-readable rules.
- Large histories and long strings: every page included, printable wrapping, no silent cap.
- HTML-like notes/asset strings: escaped content, no markup or network injection.
- Cancelled share or failed cleanup: no delivery claim and explicit cleanup failure.

## Task 1: Snapshot and report

Files: `src/domain/maintenanceExport.ts`, `src/domain/maintenanceExport.test.ts`.
Interfaces: `MaintenanceExportSnapshot {book,entries,tasks,preparedOn}`, `maintenanceExportHtml(snapshot,assets)`, `maintenanceExportKey(snapshot)`, printable formatting helpers reused by UI.

- [x] Add failing output tests for field/asset escaping, zero/unknown values, DD/MM/YYYY dates, completed/paused task facts and long content preservation.
- [x] Run the focused test and observe missing implementation failure.
- [x] Implement pure escaped A4 HTML, stable snapshot key and truthful display values.
- [x] Run focused test green.

## Task 2: Private controller and native transport

Files: `src/data/maintenanceExportController.ts`, `.test.ts`, `src/data/maintenanceExportNativeTransport.ts`, `.test.ts`.
Interfaces: `readMaintenanceExport(api,bookId,ownerId,current,preparedOn)`; `createMaintenanceExportController({api,capture,ownerId,bookId,today,transport})` exposes snapshot/subscribe/load/export/cancel. Transport supplies assets and `prepare(html,fileName,current)` returning `{share(current),dispose}`.

- [x] Add failing tests for pagination, foreign/malformed pages, identity loss, stale/cancelled reads, changed-preview refusal, access recheck before preparation and share, cleanup after share/error/cancel/late creation.
- [x] Run focused tests red; implement controller guards and injected native lifecycle.
- [x] Run focused tests green, including ownership loss while awaiting SDK results.

## Task 3: Platform binding and preview

Files: `src/data/maintenanceExportTransport.ts`, `.web.ts`, `src/screens/maintenanceExportScreen.tsx`.
Interface: named `MaintenanceExportScreen({route:{params:{bookId:string}}})` under existing providers. Root registers BikeMaintenanceExport route and secondary book action.

- [x] Bind verified Expo58 APIs, reuse reportAssets; implement guarded hidden browser frame with cleanup and timeout.
- [x] Add focused browser lifecycle tests using injected frame environment if browser plumbing owns state/cleanup.
- [x] Build preview with loading/error/empty/content states; focus/unmount clears and foreground revalidates; explicit share/print action.
- [x] Run focused suite, full npm test, npm run typecheck and npm run lint. Full lint found parallel-worker errors; export files passed focused lint after their render-ref fix. Root owns final combined checks/database and integrated visual evidence.
- [x] Record test outcomes, exact interfaces and remaining native/browser proof gaps for root's fresh review.

Implementation handover: ../specs/maintenanceExport-2026-12-03-validation.md. Fresh review and integrated visual/native release gates remain outstanding.

Plan self-review: spec is covered by the three tasks; shared navigation and on-device proof remain named root/release gates, not worker deliverables.
