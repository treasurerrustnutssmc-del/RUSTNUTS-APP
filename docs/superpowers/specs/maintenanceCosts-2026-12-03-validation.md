# Optional private service costs: implementation evidence

Owned lane is ready for root integration review, not release. No commit, push, hosted operation, member data, payment, receipt upload, notification or export change was made by this lane.

## Focused application checks

RED observed before implementations: domain/API/controller imports unavailable; demo adapter unavailable. GREEN: 33 focused tests passed on 3 Dec 2026: exact parsing and amount bounds; zero/unknown; strict responses; complete source paging with final revision check; later-page failure and duplicate/cyclic page rejection; immutable retry tuples; known refusals; demo owner/Family/retained archive access; clear/no-op; shared entry CAS; erased receipts; guard failure; pinned-token transport preflight and post-response account switches; owner/source lifetime isolation, A-to-B-to-A, approval changes and sign-out/disposal with late completion; 17 shared parity cases against the real demo store.

Command: `node --import tsx --test src/domain/maintenanceCosts.test.ts src/data/maintenanceCostsApi.test.ts src/data/maintenanceCostsController.test.ts src/data/maintenanceCostsDemo.test.ts src/data/maintenanceCostsLive.test.ts src/data/maintenanceCostsLifetime.test.ts src/data/maintenanceCostsParity.test.ts`.

ESLint passed for every maintenanceCosts TS/TSX file and the narrow existing bikeMaintenanceDemo hook. Root owns whole-app typecheck/tests and the integrated generated SQL parity run. Testkit files stay excluded from the app compilation by the existing tsconfig.

## Fresh PostgreSQL 17 checks

Only `127.0.0.1:54329`, postgres, synthetic disposable databases. Initial baseline replay established RED (cost RPC absent); migration then made the dedicated SQL fixture pass.

Final fresh replay: database `rustnuts_costs_20261203054435`, 153 frozen migration files copied into `C:/Users/trish/AppData/Local/Temp/rustnuts_costs_20261203054435` before replay. `manifest.json` records all input hashes. No migration was read while being rewritten.

- Migration 260 SHA256: `1D2E8446D5DA9555DC823D72F3BE9C82648601FB43033AE1D35816EDFD8E7CA1`.
- Migration 280 SHA256: `F4B251DCA29345EACB27C7A458EC6E6BA0843A5EEA9D65BE930B61520895CB49`.
- `maintenance_costs_test.sql`: PASS. Owner isolation, Family, unknown/zero/max and malformed cents, stale entry edits, old retry receipt, complete tied-date pages, mixed revision refusal, suspended/archive read-clear, table and anon denial, tombstones and account cascades.
- `performance_test.sql`: PASS. Exact SQL body, with only psql output redirection `/dev/null` changed to `NUL` in an external temporary copy for Windows. Foreign keys covered, policies and primary keys clean.
- `maintenanceCostsConcurrency.testkit.ts`: five observed-lock overlap cases PASS: competing amounts (one CAS winner), identical request (one mutation), bike removal racing set, approval revocation during lock wait, and account erasure racing set. Each observes a real pg_stat_activity lock wait before releasing the first transaction. Synthetic records cleaned up.

The concurrency probe now permits only the timestamp database names above or canonical CI name `rustnuts_maintenance_costs`; PSQL/PGHOST/PGPORT are configurable for canonical local CI and remote hosts are rejected. Root wires that probe into test-db.

## Craft review and remaining gates

Source critique/audit/polish: existing theme primitives, one bike identity, explicit owner-only scope, 48px inherited controls, inline exact-amount confirmation, labelled decimal input, empty/loading/error states, stale totals hidden, retained-history copy, full-list count and no-total fallback when nothing is recorded. No new imagery or brand assets. Clearing does not remove work; removing work or account does remove costs. Source cap 10,000 rows fails explicitly without a partial total.

Root owns 390x844 demo/live inspection, independent review, final PRODUCT/DESIGN updates and full verification. Physical phone and any release remain held. Requests live only in memory: account/access remounts and profile loading/errors retain isolated tuples; actual auth sign-out clears all, confirmed erasure clears only that owner, and app lifetime disposal clears all. App restart requires refreshing current history. Existing PDF still truthfully excludes costs.

## Independent review correction: profile loading is not sign-out

Review reproduced the actual outer provider erasing an uncertain request when LiveClubProvider temporarily rendered no member during A-to-B-to-A loading or a profile error. Added five actual-provider tests, watched the original lifecycle tests fail, then changed the provider to subscribe to authoritative auth and source-lifetime events. It now uses an epoch-guarded getSession bootstrap, ignores stale initial-session callbacks and failed reads, subscribes to confirmed per-owner erasure, and uses explicit demo persona signals. Root moves the provider above all keyed account wrappers and connects LiveClubProvider's confirmed erasure callback to its existing homeSafe.erase signal. The actual TSX providers run in a deterministic hook host with real submission stores and authority guards, asserting the original request key is retried after both profile transitions and a load failure. No database or migration changed for this correction.

## Independent review correction: confirmed changes invalidate totals immediately

An actual TSX screen probe reproduced a saved/cleared confirmation beside the previous total while an unrelated maintenance-book-list refresh was deferred. Four actual-component regression tests were RED with the old sequence, then GREEN after immediate report invalidation and an independent complete cost reload. The book-list refresh runs with its own error handling. Tests cover save, clear, book-list refresh rejection, and cost-page reload failure. A total returns only after complete stable cost paging; failed cost reload retains the confirmation and displays its read error without a total. Root also added the confirmed live erasure signal and ran eight extracted-production-callback tests in lendingProvider.test.ts. This lane's final focused suite now comprises 42 tests; whole-app and fresh independent review remain root-owned.

Supabase changelog/RLS docs and Expo SDK 58/Crypto docs were checked before implementation. Changelog breaking entries did not require a package or hosted change. Memory was consulted only for the locked Rusty/no-robot constraint; no artwork was touched.
