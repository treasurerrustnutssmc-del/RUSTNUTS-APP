# Release foreign-key indexes implementation plan

> **For agentic workers:** Use superpowers:executing-plans for this bounded task.

**Goal:** Clear the existing performance check by indexing six referencing columns in four unapplied release migrations.

**Architecture:** Add ordinary non-unique single-column B-tree indexes next to the table/index declarations. The hosted catalog confirms these release tables are absent, so correct their pending creation migrations before first activation. Preserve all routines, constraints, permissions and client code.

**Tech stack:** PostgreSQL 17 SQL; existing `supabase/tests/performance_test.sql`.

**Spec:** Bounded design stated in the release chat on 03/12/2026, self-approved under the repository's standing delegation. GitHub Checks run 46947343871 and the unchanged local performance assertion both name the same six missing foreign-key indexes.

## Scope

- Migration 100: guest_meetup_publications.offer_id and approved_by.
- Migration 120: guest_meetup_media.host_id and guest_meetup_recognition.approved_by.
- Migration 170: informal_plans.audience_chapter_id.
- Migration 190: lending_items.audience_chapter_id.
- Held migrations 200/220, dependencies, live data and application UI are outside this fix. Impeccable review: no visual surface or interaction changes.

## Task and checks

- [x] Reproduce the existing performance assertion without changing its SQL logic. Windows-only temporary output redirection uses NUL instead of /dev/null.
- [x] Add six non-unique, non-partial indexes with the referencing column first. Nullable values, duplicate values and account-deletion behavior remain valid.
- [x] Apply all 147 tracked migrations in a fresh local database; all four performance assertions passed. Clean-source typecheck and lint passed.
- [x] Obtain independent review of the bounded diff: approved with no findings. Push only the four migrations and this plan after local checks.
- [ ] Follow canonical Linux app/database checks and resolve any remaining failures without weakening tests.
- [ ] Refresh the activation packet hashes and catalog reference. Preserve the original packet as superseded; never execute either while gates remain open.
- [ ] Verify the client/native build inputs are identical to build 7 source 3ade3ed before deciding whether a new binary is needed.
