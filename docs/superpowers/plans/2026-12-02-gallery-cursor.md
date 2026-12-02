# Gallery cursor implementation plan

Spec: `docs/superpowers/specs/2026-12-02-gallery-cursor.md`. Execute inline using the already-loaded Superpowers TDD and verification skills. Root coordinates independent review; no nested agents or commits.

- [x] Add failing demo/live cursor regressions for timestamp batches, mixed chat/gallery groups, source collisions and exact precision.
- [x] Add a small cursor/key helper, update context and demo/live feed pagination, and change only the Photos cursor/dedup/key lines.
- [x] Create migration via Supabase CLI and rename to reserved `20271101050000_gallery_cursor.sql`; add the compatible new RPC and scoped SQL tests.
- [x] Run focused app tests, local SQL RED/GREEN and existing gallery/chat checks, typecheck/lint/diff checks. Ask root to add the new SQL test invocation to the shared runner.
- [x] Record verification, deployment order and any outstanding independent/device check.

Preserve existing gallery refresh controller, popTo navigation, wrapped RideSwatch and ride-label fields. Do not change album access, implement search, or touch live data.

## Execution record

The root approved composite cursor repair and reserved the migration. The detailed ordering/precision design was sent to root before implementation.

Four initial client regressions failed for the batch boundary, mixed-source order, removed boundary/new insert and discarded server precision. They now pass. Final focused command: `node --import tsx --test src/data/chat/photoCursor.test.ts src/data/chat/chatList.test.ts src/data/chat/liveChat.test.ts src/data/galleryRefresh.test.ts src/domain/gallery.test.ts` — **42 passed**. `npm run typecheck`, `npx expo lint` and `git diff --check` passed.

SQL RED failed because `club_photos_page` did not exist. SQL GREEN passed after applying the new migration locally. All **132 current migrations** then applied from scratch to the clean synthetic `rustnuts_gallery_cursor_clean` database on PostgreSQL 17.12 at `127.0.0.1:54329`. Fresh copies passed existing `gallery_test.sql` followed by `gallery_cursor_test.sql`, existing `chat_test.sql`, `performance_test.sql`, and **1,614 generated SQL parity cases**. The new test covers the missing five photos, whole messages, source/UUID collisions, microseconds, removed boundaries/newer inserts, page limit bounds, private/unread/removed/blocked/GIF/voice exclusions, pending/Family denial and old-RPC shape. Test fixtures roll back.

Root owns registering the new SQL test after `gallery_test.sql`, the complete suite, independent review and phone-size verification. Those gates are not claimed here. Reviewers received the clean template name and may clone it; logs and temporary Windows-compatible SQL copies are under `C:\Users\trish\.codex\tmp\rustnuts-pg-checks\gallery-cursor`. Only temporary copies replace `/dev/null` with `NUL`.

Apply the migration before the client update. Installed old clients retain the old RPC and need the client update to gain the pagination repair. This scope changes no native API, dependency, permission, album access, live data or hosted state. The root's earlier popTo navigation, swatch wrapping, ride labels and latest-request refresh controller remain intact.
