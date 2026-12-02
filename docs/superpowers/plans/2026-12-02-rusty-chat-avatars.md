# Rusty Chat Avatars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** solid Rusty heads with inside initials consistently derived from chat names.

**Architecture:** a chat identity helper supplies both name and initials. Native Image tint renders the approved PNG. Optional presentation props leave other screens unchanged.

**Tech Stack:** Expo 58, React Native 0.88, React 19.3, TypeScript, node:test/tsx.

**Spec:** `docs/superpowers/specs/2026-12-02-rusty-chat-avatars-design.md`

## Global Constraints

- No asset, shared Avatar, global profile-name, dependency or configuration edits. The scoped mention migration in Task 3 is authorized.
- Letters stay inside. Compact receipts may grow to 36px with 9px lettering floor if visually readable; regular lettering is at least 11px.
- Existing colours, full accessible names, receipt wrapping, `+N` and touch targets remain.
- Optional shared names/avatar slots and accessibility-name parameters default to current behaviour; only chat opts in.
- No commit/deploy; root coordinates browser and whole-suite checks.

## Review Focus

- Blank road names fall back to full real names.
- Names and initials cannot independently pick different sources.
- Wide initials stay inside the actual face area.
- Receipt rows fit/wrap at 320px.
- Non-chat presentation and accessibility defaults remain unchanged.

## Task 1: Identity

**Files:** new `src/domain/chatMemberIdentity.ts` and `.test.ts`; optional names in `src/domain/home.ts`.

**Interfaces:** `chatMemberIdentity(member?) -> {name, initials}`, `chatMemberName(member?) -> string`, `chatMemberTagNames(member?) -> string[]` including legacy aliases; `authorSpoken(member,data,name?)`, `authorPageLabel(member,data,name?)`.

- [x] Write tests for road/full names, whitespace/empty road names, one/three-part names, mixed case, Unicode and unknowns. Test old accessibility defaults, explicit names and historical/new mention aliases.
- [x] Observe missing-implementation failure, implement and confirm green.

## Task 2: Solid head and integration

**Files:** `src/ui/MemberAvatar.tsx`, `src/screens/chat.tsx`, `src/screens/chatSeen.tsx`; optional `name`/`myNames` in `src/ui/ChatBits.tsx`, `name/avatar` in `src/ui/MemberBits.tsx`; remove obsolete `src/ui/memberAvatarColour.ts` and test. Update the existing chat-reader source regression's author-name argument check.

**Interface:** `MemberAvatar({member?,size=44,color?})` derives initials and accessible name itself.

- [x] Replace filtering/badges with Image tint and inside lettering. Measure actual face and wide glyphs; prototype compact sizes.
- [x] Use chat identity across titles/authors/mentions/selectors/receipts and author accessibility. Keep shared defaults elsewhere and historical mention aliases.
- [x] Rebuild outside-repository actual-component preview with role colours, `WW`, name examples and receipt rows at 320/390px. Root confirms final sizing.
- [x] Run identity/colour/author/chat/read-receipt regressions, typecheck, uncached lint and diff check.
- [ ] Root completes visual review and actual-demo check; native checks remain explicitly unverified.

## Execution evidence

- Dedicated identity test first failed because the new helper did not exist; historical-alias test then failed before that function was implemented.
- `node --import tsx --test src/domain/chatMemberIdentity.test.ts src/domain/home.test.ts src/domain/personColour.test.ts src/screens/chatReader.test.ts src/screens/chatHeaderLabels.test.ts src/domain/chatSeen.test.ts src/domain/chatTags.test.ts`: 69 passed, 0 failed.
- `npm run typecheck`, `npm run lint -- --no-cache` and `git diff --check` passed.
- No changed assets, dependencies, `personColour`, global profile helpers or shared `Avatar`. Native rendering and screen-reader behaviour are not device-verified.
- Actual-component preview is outside the repository under the current Codex visualization directory's `rusty-chat-preview`. `build.cjs` refreshes it; foreground `serve.cjs` prints a local URL. Root owns browser control.

## Task 3: Mention recipient correction

**Files:** `src/domain/chatMentions.ts` and tests; optional member-ID resolution in `ChatBits.tsx` and `chat.tsx`; `supabase/migrations/20271101040000_chat_identity_mentions.sql`; `supabase/tests/chat_identity_mentions_test.sql`.

- [x] Write failing JS and real push-outbox tests for full-name prefix collisions and current-name priority over legacy aliases.
- [x] Add longest-match member-ID resolution with normalized current names and historical aliases in JS and SQL. SQL candidates include every eligible reader, even without a device; preserve all delivery filters and global short-name behavior.
- [x] Confirm legacy ambiguous names, multiple occurrences, whitespace, multiword names, punctuation/email boundaries, offline readers, blocks, nonreaders, preferences and `@everyone`.
- [x] Run focused app tests, typecheck/lint, new and existing SQL tag tests.
- [ ] Root registers the DB test and runs the full database suite; independent reviewer checks the fix.

**Correction evidence:** the new SQL test first failed with `John Brown must not receive a tag for John Smith`. After the migration it passes on local PostgreSQL 17.12, as does the unchanged original `chat_tags_test.sql` on a fresh schema clone. The focused app command above plus `src/domain/chatMentions.test.ts` passes 74 tests; typecheck, uncached lint and diff check pass. No hosted data changed.
