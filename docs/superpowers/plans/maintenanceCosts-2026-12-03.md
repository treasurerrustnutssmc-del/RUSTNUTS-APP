# Optional private service costs implementation

Execute inline under delegated bounded scope. Existing maintenance files remain root-owned. Spec: ../specs/maintenanceCosts-2026-12-03-design.md.

1. RED: domain tests for exact decimal parsing, integer cents, null versus zero and total overflow; implement maintenanceCosts domain contracts.
2. RED: adapter/controller tests for strict row/receipt validation, complete stable pages, account-change guards and unconfirmed immutable retry; implement maintenanceCostsApi, maintenanceCostsController and maintenanceCostsState.
3. RED: fresh PG17 SQL tests for owner-only RPCs, Family, amount bounds, CAS/idempotency, archive/clear, page completeness and cascades; implement migration 20271101280000_maintenance_costs.sql using existing lock order. Root-owned demo hook supplies an atomic entry/book revision mutation; implement separate cost store plus parity adapter.
4. Build maintenanceCosts screen/provider using existing journal capture authority and theme primitives. Route contract: MaintenanceCosts {bookId:string,entryId?:string}. All mutations use ConfirmButton; unknown copy never claims zero; recover unconfirmed requests before another mutation.
5. Run focused TS tests, fresh synthetic SQL replay/test and lint for owned files. Record evidence and hand root integration/review/phone checks. No hosted changes or release.

Review focus: changed account after session await, old retry after a later edit/deletion, mixed-page totals, null malformed amount, and archived/suspended clear. Each is exercised by focused domain/adapter/controller/demo/SQL tests. No parallel agents.
