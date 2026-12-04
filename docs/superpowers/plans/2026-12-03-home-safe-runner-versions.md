# Home Safe test-runner compatibility plan

> **For agentic workers:** Use superpowers:executing-plans for this bounded correction.

**Goal:** Execute the Home Safe concurrency assertions on both GitHub's PostgreSQL 16 test cluster and the local PostgreSQL 17 cluster.

**Evidence:** Checks run 46953037578 passed the database performance check and subsequent SQL tests, then stopped before the Home Safe race fixtures because its identity assertion expected `home_safe_runner:17` and received `home_safe_runner:16`. Ubuntu's existing workflow selects its installed PostgreSQL version; all prior database checks run on that same cluster.

**Design:** Accept only PostgreSQL major 16 or 17 in the test-runner identity assertion, keeping exact database-name matching. The disposable-name validation, clean/template exclusions, local TCP/socket restriction, environment sanitization, timeouts, fixture cleanup and every behavioral assertion remain unchanged. No database migration, application behavior or UI changes; Impeccable has no changed visual surface to assess. Self-approved under the project's standing delegated design rule.

## Steps

- [x] Capture the canonical failing assertion before changes.
- [x] Change only the runner's server-version assertion and explanatory comment.
- [x] Verify accepted/rejected identity cases and rerun all 18 actual Home Safe overlaps on a new disposable PostgreSQL 17 database.
- [x] Obtain independent review of this bounded diff: approved without findings. Clean-source types/lint passed; push the reviewed correction.
- [ ] Follow canonical Linux PostgreSQL 16 app/database checks to completion. Do not report its race tests passed until that run proves it.
- [ ] Preserve existing build 7 client-source trace and the a30dfd2 SQL activation packet; neither payload changes in this correction.
