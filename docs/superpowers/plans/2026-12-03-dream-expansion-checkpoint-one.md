# First expansion checkpoint: reviewed source, release held

3 December 2026, Australia/Sydney. Base 50aaf8bb226268a0cebe68949c951209817cca11 on codex/dream-expansion-2026-12-03. Jeff's current instruction is to build across the eight dream areas before the next member release and stop at 10% weekly usage remaining. Latest reading during this checkpoint: 38% remaining, no reset used.

## Included

- Optional Who's free? availability under My plans, explicit audience and 1/4/24-hour lifetime, early end, current member/block checks, foreground refresh and private-state clearing on blur/background.
- Private official-ride jobs with optional assignee/date, manager controls and assigned-member completion. Concurrent edits and authority changes are checked. Cancellation can retain an unchanged historical assignee; reopening requires a currently eligible choice or Unassigned.
- Private one-bike service report preview and deliberate print/PDF sharing, including existing Family/archived-owner access, complete paginated records, escaped content, identity/current-ownership checks and explicit temporary-copy cleanup errors.
- A read-only first-event checklist inside an active guest pass. Booking, declaration, payment, optional meet-up and arrival remain separate; no invented completed status.

Two new migrations only: 20271101240000_member_availability.sql and 20271101250000_ride_jobs.sql. Gallery200 and guest-buddy220 remain excluded. Prepared release PR237/build7 and draft chat-mute PR238 are unchanged.

## Review and verification observed

Fresh independent reviewers inspected each increment without the implementer's session history. All Important findings were reproduced, repaired and re-reviewed: availability background/resume freshness; native export final asynchronous ownership and preparation cleanup paths; ride-job cancellation/reopening after an assignee becomes ineligible. Re-review found no remaining Critical/Important issue in those scopes. Guest checklist had no Important/Critical finding.

- Full shared workspace app run: 5,193 passed, one ffprobe-related skip, zero failed; typecheck and Expo lint passed. This run also included 17 green tests for an unintegrated annual-report increment, which is excluded from this checkpoint's commit. The forthcoming exact-commit CI run is authoritative for committed counts.
- A clean local PostgreSQL17 replay applied all 150 included migrations. Availability, ride jobs, chat mute, maintenance, guest-pass and access-rule suites passed. The final combined demo/database parity run passed **1,863 cases**, including the nine post-review historical-assignee cases.
- Four real simultaneous database races passed for competing job edits, manager revocation, actor suspension and assignee suspension. The race harness is registered in the canonical database runner and uses its isolated host/port.
- Demo web export passed. Rendered 390×844 and 320×740 checks covered guest booking/pass/checklist, member availability choices/save/end, ordinary-member ride-job read without manager controls, manager create/assign/complete, and private service-report preview/empty records. No clipping or floating-control obstruction observed after viewport layout settled.
- Source review and lifecycle tests cover background invalidation and resumed authoritative reads. Real native event delivery remains to be checked. Browser print was invoked in the temporary demo, but its native preview could not be observed while Chrome's window was minimized; the temporary test tab was closed. This is not proof of printing, saving or recipient delivery.

Logs: task-local C:/Users/trish/.codex/tmp/dream-expansion-{tests,types,lint,export}.log; database evidence under C:/Users/trish/.codex/tmp/rustnuts-pg-checks/dream150r-integration. These contain synthetic fixtures and are not production evidence.

## Release boundaries

No hosted SQL/function deployment, main merge, OTA/member release, store submission, real push/message, paid service or account changes. Full canonical CI, installed iOS/Android journeys, live-backed UI on the approved schema, PDF/share device checks and existing release gates remain explicit. A merged PR, preview export or tester synchronisation is not member delivery.

Further work continues separately: annual club-history report, quiet chat hours and selection-local duplicate hints. Clubhalla's private repository returned not-found through both connected GitHub accounts; its source is not verified. Preserve the existing separate Clubhalla architecture and implementation brief.

## Canonical CI correction

Draft PR239 records commit56e678e. Canonical run47042036227 passed the App job but failed Database rules: the performance-advisor suite found missing covering indexes for ride_jobs.created_by, updated_by and completed_by. Three non-null partial Btree indexes now cover those nullable foreign keys. A fresh independent review found no issues. A disposable clone reproduced the failure, then passed the full performance-advisor suite after exactly those indexes were applied. Exact corrected-commit CI remains required. This correction does not deploy SQL or change permissions.