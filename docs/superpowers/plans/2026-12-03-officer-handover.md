# Officer handover signposts implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Root opens implementation and coordinates independent review. Steps use checkbox syntax.

**Goal:** Help an incoming or outgoing officer find existing seat paperwork and the existing view of open action items.

**Architecture:** Add a clearer Board files subtitle and one parameter-free link in the existing Board files screen. Existing folder and business sources keep all permission and ownership decisions; no new data aggregation or state.

**Tech Stack:** Existing Expo58, React Native and React Navigation components; no dependencies or schema changes.

**Spec:** docs/superpowers/specs/2026-12-03-officer-handover-design.md, including root's current-authority ruling.

## Global constraints

- Preserve the Board layout and folder order. The link carries no totals, paperwork or member details.
- Use title "Meetings and votes" and subtitle "Review open action items and who they’re assigned to." Navigate to Business with zero parameters.
- Board files subtitle becomes "Seat handover, club paperwork and folders"; retain its established row title and route.
- Current Board reachability and board-file reading determine the link's visibility. The destination independently applies all existing source permissions. Opening never transfers a job or appointment.
- No data requests, mutation, async task, persistent snapshot, new route, provider epoch, export, real record access, messaging, dependency, hosted action or new artwork.
- Root owns PRODUCT/DESIGN/ledger and final combined export/phone verification. Home Safe owns its current shared providers and Me/Ride/navigation work. Do not touch those paths or held gallery/buddy work.

## Review focus

1. Direct/restored Board files navigation must not grant the shortcut to a caller outside its current eligibility.
2. The link must not reveal hidden totals or infer an office's complete state from optional/failed source loads.
3. A retained press must recheck current eligible caller, focus and mounting without retaining source data; ordinary same-caller regained access needs no new source-generation system.
4. Existing folder opening, Board disclosures, source filtering and named action ownership must remain unchanged.
5. Long copy must wrap at 320/390px and the row must remain reachable above the folder list.

### Task 1: Improve the two existing signposts

**Files:** Modify src/screens/boardFiles.tsx only: its BoardFilesRow renders the subtitle even though BoardScreen mounts it. Read src/screens/board.tsx to verify the existing placement; no edit is required there. Root updates product docs afterward. No new helper/module unless a concrete need is coordinated first.

**Consumes:** Existing Board row, ListRow, club context, readsBoardFiles/current settled access and React Navigation Business route. Read their actual signatures before editing.

**Produces:** The two exact copy changes and deliberate parameter-free navigation, with existing source authority unchanged.

- [ ] Read AGENTS, PRODUCT/DESIGN and Impeccable craft floor. Check installed Expo58/navigation documentation for any APIs touched. Inspect the existing Board and Board files access decisions and retain them.
- [ ] Record before hashes and implement the two small UI changes. Use the existing static row conventions, current caller/focus/mount guards and source permission helpers. Do not introduce a new account/role lifetime system for a zero-parameter synchronous link.
- [ ] Verify the existing board-file/business/acting permission tests relevant to the unchanged helpers and run whole typecheck plus scoped lint. This is a reversible signpost change: do not add tests that only mirror its label or JSX structure. Root's rendered journey will verify the actual new navigation.
- [ ] Review the diff for exact copy, eligibility, no private payload/request/mutation and preserved existing source links. Apply Impeccable critique/audit/polish to the two rows. Record any native keyboard/assistive limits honestly.
- [ ] Save report to .superpowers/sdd/2026-12-03-officer-handover/task-1-report.md with changed paths/hashes, actual commands/results, source guards used and phone scenarios for root. Freeze for independent task review. No staging/commit/push/subagents or hosted activity.

Root then independently reviews the exact diff, adds it to the next approved snapshot and checks Board → Board files → Business plus a seat folder at 390/320px. Full current app checks and final whole-increment review apply to that snapshot. The wider O05 inventory and O08 continuity/export remain separate work.
