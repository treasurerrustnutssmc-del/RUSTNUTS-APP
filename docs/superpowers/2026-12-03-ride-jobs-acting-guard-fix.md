# Ride jobs catalogue guard repair

Bounded fix, self-approved under the existing autonomous scope. The CI acting catalogue check rejects `private.ride_jobs_write` because its synchronization statement names the raw positions table. Authority itself already comes from `private.manages_ride`: current held board seats, current ride-committee duties and the existing national helper. No base-table authority read needs an exemption.

Change the SHARE lock target to `private.held_positions`. That view depends only on the positions table; PostgreSQL recursively locks a view's underlying relations in the same mode. This preserves serialization against position insert/update/delete, including revocation, before the existing authority check. Keep the catalogue guard and its allow-list unchanged. Add actual ride-job write assertions for a current acting board member, an expired but unclosed stint, and an ended stint.

Verification plan: reproduce the reported catalogue failure on a fresh clone of the synthetic 153-migration baseline; apply only the changed writer definition to separate disposable clones; run the complete acting test, ride-job rules and the existing multi-process checklist race checker. Inspect the acquired underlying relation lock. Root performs fresh independent review before the release hold can be reconsidered. No production, schema grants, public behavior, UI, new dependencies or other feature changes.

Reference: [PostgreSQL 17 LOCK](https://www.postgresql.org/docs/17/sql-lock.html) documents recursive view locking and SHARE conflicting with writers.

Verification completed on local PostgreSQL 17, 127.0.0.1:54329, using only newly named clones of `dream153_base`:

- Red reproduction on `dream_ridejobs_guard_20261203_01`: the unmodified acting catalogue guard reports `private.ride_jobs_write` at its positions-reader assertion.
- Green complete `acting_test.sql` on `rustnuts_ride_jobs_guard_20261203_acting2`: `ACTING CHECKS PASSED`, including its multi-session acting/voting tests and both catalogue checks. The repository test is unchanged. Its input was adapted only in memory for Windows: `/dev/null` became `NUL`, and the dblink connection's Unix socket host became `127.0.0.1`. The initial Windows run exposed those harness assumptions; no assertion was removed or skipped.
- Green `ride_jobs_test.sql` on `rustnuts_ride_jobs_guard_20261203_rules`: existing read/write/version/assignee/grant assertions plus current acting-manager success, lapsed/ended acting-manager denial, and an actual granted `ShareLock` on the underlying positions relation. The first new ended-stint fixture correctly failed the existing mandatory end-reason constraint; it now records `stepped_down` without changing the constraint.
- Green existing `scripts/rideJobsRaceCheck.mjs` on `rustnuts_ride_jobs_guard_20261203_races`: concurrent compare-and-swap conflict, position revocation, actor suspension and assignee suspension. The revocation case waits on the changed lock and then refuses the now-unauthorized write.

Each green clone received only the exact updated `private.ride_jobs_write` definition extracted from migration 250 with `CREATE OR REPLACE FUNCTION`; all other 153-baseline objects remained intact. No allowance was added to the catalogue guard. UI/source behavior is unchanged, so the Impeccable source audit has no new surface to inspect. No app suite, hosted action, commit or push was run by this worker. Ready for root's independent review and CI rerun; the release remains held.
