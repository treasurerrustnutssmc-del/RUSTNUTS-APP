# Private Saved items

2 December 2026. Architectural feature within Jeff's approved autonomous dream build. Self-approved under AGENTS.md; root coordinates the shared-file checkpoint and independent review. No production writes, new dependencies, account changes, alerts or commits are part of this implementation.

## Outcome and approaches

Members save a route or chat message and find it in Saved under Me. Saving does not publish anything or grant access. Saved stores references, never a permanent copy of private content. The complete first slice covers routes/messages; documents, gallery/chat media and parts listings follow through the same reference model after their source-access paths are individually audited.

Considered: device-only copied previews (fails cross-device continuity and revocation), a generic new content repository (duplicates permissions/content), and private server references with current-source resolution. Choose the third. Use the existing demo/live split and a small dedicated provider rather than expanding ClubData or creating another inbox/gallery.

## Data and rules

- `public.member_saved_items`: `member_id`, `kind` (`route` or `message` initially), `target_id`, `saved_at`; composite primary key `(member_id, kind, target_id)`. No title, body, author, image path or permission snapshot is stored. Member FK cascades on account deletion; polymorphic source deletion does not delete the reference, so the member can remove an unavailable item.
- `set_member_bookmark(p_kind text, p_target uuid, p_saved boolean)` is an explicit desired-state operation, not a non-idempotent toggle. Repeated save preserves one row/original date; repeated remove succeeds. It never accepts another member ID. Authenticated owner may remove even if the source is unavailable; saving requires an approved account and current source access.
- `member_bookmarks()` returns only the caller's references plus freshly resolved display metadata. `member_bookmark_target(p_kind,p_target)` rechecks both ownership and source access when opened. Unavailable results contain no former title, snippet, author or source navigation metadata.
- Route reads match the existing approved non-Family member route policy. Archived routes remain readable, as existing route detail/GPX already allow; mark Archived rather than silently lose them.
- Message reads use existing chat access (`readProblem`/`private.can_read_chat`), current topic-parent/group/chapter rules, nonremoved message, the viewer's blocked authors and unresolved reports. Family can save only their readable Family-chat messages; this does not grant route/library access.
- Listing references is not evidence of entitlement to source content. Permission loss, group removal, role expiry, deletion, reporting and blocking are checked again on resolution. Both list and open use the same target resolver.
- RLS restricts reference rows to their owner. Direct mutation grants are withheld; RPCs perform validation. Public function execution grants are explicit; private helpers have fixed empty search paths and no public grants.

## UI and state

- A Saved entry in the existing Me page opens newest first, Routes/Messages/All filtering, source type, current title/snippet and Remove from Saved. Family Me gets the same private message list without route filters. Empty state explains the save control. Unavailable items show only a generic label and Remove.
- Route detail gets Save/Remove from saved. A selected message gets the same action beside its existing actions, after the shared-file checkpoint.
- Opening a saved message shows that exact current message, even if it is older than the chat's loaded page. Saved message detail reuses MessageText, MediaGrid and VoiceNote and provides Open chat. Its fresh lookup never inserts a lone old message into the chat's paginated history (which would otherwise skip intervening messages on loadOlder). It resolves ownership/source access before and after fetching full content, clears it on blur/failure and receives only the message ID in navigation. Polls show their question and an Open chat action. Route opens the existing Route screen.
- No persistent private preview cache. Clear state on account/mode changes. While offline or a revalidation fails, do not present old source previews as currently accessible. Show a connection/retry state; do not queue an unconfirmed save or pretend it succeeded.
- Reload on entry and returning focus; use latest-request ownership so stale responses cannot restore another member's data or override a more recent mutation. Prevent duplicate concurrent mutation for the same key; unrelated keys may proceed independently.
- Changes apply only after success (or a request-owned optimistic state with rollback if justified); errors remain visible and retryable. No notification, feed entry or message is emitted.

## Interfaces and integration boundaries

- New `src/domain/memberBookmarks.ts`: own types, source resolution, desired-state validation, immutable demo updates and display helpers. Reuse route/chat helpers.
- New `src/data/memberBookmarksApi.ts`: typed row mapping/RPC adapter with injected transport for tests; no live network in tests.
- New `src/data/memberBookmarksState.ts`: request/mutation lifecycle independently tested.
- New provider/context and `src/screens/savedItems.tsx`: isolated state and screen. Demo resolution uses current source state, not a second stale demo fixture. A narrow chat source lookup may be added after checkpoint if current context cannot resolve an old saved message.
- Root released the shared-file checkpoint after c718c993. App provider wiring, Me/Family Me/Route/message controls, RootNavigator/navigation types, a narrow chat lookup and shared parity generator/cases are integrated. Root owns test-db.sh registration. No generated database-type changes were needed: the new injected transport follows the existing chat RPC pattern.
- Create the migration through the installed Supabase CLI, then rename to root's reserved `20271101060000_member_bookmarks.sql`. No database deployment.

## Verification

Red tests first: repeated save/remove, member isolation, no body in stored rows, allowed route/archived route, pending/Family route refusal, readable Family message, inaccessible board/group/topic, removed/blocked/reported message, loss of access after saving, generic unavailable entries, exact message resolution, explicit remove after revocation, stale-list races and account switch cleanup. Synthetic SQL tests exercise equivalent cases and direct grants/RLS; use shared cases where practical without changing unrelated parity semantics.

Focused tests, typecheck/lint, local PostgreSQL checks and independent review precede integration completion. Root verifies phone-sized empty/list/save/unsave/unavailable/offline/error/back journeys. No new native API/package is expected; verify against Expo 58 and existing runtime rather than guaranteeing OTA eligibility.

## Deferred expansion, not silent permission widening

Documents must retain their board/member visibility; pictures distinguish chat media from direct gallery rows; parts listings retain their current visibility/block/removed rules. Each additional kind receives the same resolver tests, SQL parity and source save entry before being exposed. This first slice will be integrated and usable before expanding types.
