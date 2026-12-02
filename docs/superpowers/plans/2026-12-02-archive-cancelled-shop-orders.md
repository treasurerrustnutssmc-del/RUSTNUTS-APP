# Cancelled Shop Order Archive Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans. This task is already delegated; no nested workers or commits.

**Goal:** Hide cancelled test orders from routine shop lists while preserving and restoring history.

**Architecture:** Nullable order archive metadata and one guarded RPC, mirrored by demo action/domain rules. Existing reads retain the records; routine lists filter and an archive section exposes restoration.

**Tech Stack:** Expo/React Native, node:test, Supabase Postgres.

**Spec:** `docs/superpowers/specs/2026-12-02-archive-cancelled-shop-orders.md`

## Global Constraints

Cancelled orders only, existing shop runners only; preserve all financial/order data. No Home count change, hard deletion, live mutation, dependencies or native configuration edits. Shared provider/type edits only in shop entries. Migration `20271101030000_archive_cancelled_shop_orders.sql` follows the root's reserved ride migration.

## Review Focus

Unknown/hidden orders do not reveal existence; non-shop buyers cannot archive their own order; stale status is checked under a row lock; repeat archive preserves original actor/time; old payloads stay visible and failed saves do not hide rows.

## Task 1: Archive cancelled orders

- [x] Add failing focused domain/demo/live/list tests and shared parity cases.
- [x] Add optional archivedAt/by, setShopOrderArchivedProblem/action/context/providers, and map optional SQL fields to null. Add exact server checks, constraint, JSON fields and restricted function grants in the new migration.
- [x] Add dedicated SQL assertions and shop-only parity generator mapping; wire SQL test into test-db.sh.
- [x] Add archive/restore control to order detail, collapsed archive list and pull-refresh to admin, routine personal-list filtering. Use existing components and truthful pending/failure text.
- [ ] Run focused tests, typecheck/lint and broader suite once parallel edits settle; coordinate local database run with root. Review UI at phone size when root's preview is available. Record any blocked check explicitly.

## Execution ledger

Root approved this design before implementation. Supabase CLI generated the empty local migration; it was renamed to the agreed future prefix to respect the repository's existing migration order. No hosted command was used.

RED: five archive tests failed because the API/fields were absent; the existing Home cancelled-order exclusion regression already passed. GREEN: `node --import tsx --test src/data/shopArchive.test.ts src/data/shopLive.test.ts src/domain/shopAdmin.test.ts src/data/parity.test.ts` passed 1,631 tests, including ten new shared permission/status cases. `npm run typecheck`, `npx expo lint` and `git diff --check` passed after the client changes. The dedicated SQL test also snapshots a linked financial record, uses an earlier timestamp to detect repeat writes, and rolls back its fixtures.

Root owns the combined full suite, independent review, phone-size visual check and isolated local PostgreSQL execution. Those results are pending; JavaScript parity success alone is not database execution. The new migration needs no additional extensions. The live Dysco/Chris order has not been archived or changed.
