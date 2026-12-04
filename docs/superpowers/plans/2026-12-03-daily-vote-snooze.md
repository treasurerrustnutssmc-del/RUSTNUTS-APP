# Daily Vote Snooze Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** After Later, remind an eligible non-voter on the next Melbourne day, preserving the snooze across ordinary same-account restarts.

**Architecture:** Extend the existing patch-vote popup and eligibility selector. A small account-scoped local journal stores today's dismissed vote IDs; it never contains ballot choices or alters voting rules. Keep demo/review ephemeral and isolated from live storage.

**Tech Stack:** Existing TypeScript, React Native/Expo58, installed AsyncStorage, Node test runner.

**Spec:** docs/superpowers/specs/2026-12-03-daily-vote-snooze-design.md

## Global Constraints

- Only currently eligible, uncast, open patch votes may produce this popup.
- Later snoozes the shown vote IDs until the next Melbourne calendar date; a new vote ID may appear that day.
- Vote now opens the existing Vote route without creating a daily snooze or casting a vote.
- Preserve Vote, LiveRide, RunCheckin and MediaViewer overlay exclusions.
- No backend, push-schedule, voting authority, ballot, native dependency or permission changes.
- No names or ballot choices in local persistence; no cross-account or demo/live contamination.
- No product edits outside the task's owned files without root coordination.

## Review Focus

Delayed persisted reads/writes after account replacement; popup flash before hydration; Melbourne midnight while already foreground and DST; newly opened vote hidden by an earlier dismissal; old callbacks after sign-out. Each belongs to Task1's mounted/storage test cases.

### Task1: Daily snooze lifecycle in the existing popup

**Owned files:** Modify src/domain/voteNudge.ts, src/domain/voteNudge.test.ts, src/ui/VoteNeededPopup.tsx. Create src/data/voteSnooze.ts, src/data/voteSnooze.test.ts and src/ui/VoteNeededPopup.test.ts. One small separate React binding file may be proposed to root if needed to keep the store independently testable; no provider/navigation/shared primitive changes.

**Interfaces:** Consume current useClub member/data/level/loading state, existing patchVotesWaiting/popupShows/cameBack, installed AsyncStorage and existing mode signal. Keep patchVotesWaiting as the authority for what still needs the member. The local helper exposes hydration/current day snoozes and guarded Later persistence; it must not read or decide ballots itself.

- [ ] Read the spec and applicable AGENTS/Superpowers/Impeccable guidance. Inspect current source and isolated provider test patterns; verify current Expo/RN docs before touched native APIs.
- [ ] Preserve exact initial owned files in C:/Users/trish/.codex/tmp/daily-vote-snooze-before. Write meaningful failing actual-popup/store tests for the requested lifecycle; record RED.
- [ ] Implement the narrow local store and daily popup integration, retaining current refresh/expiry/access logic and source-owned IDs.
- [ ] Cover malformed/failed storage, out-of-order account completions, new vote, protected routes and Vote now versus Later. No test may store or inspect secret ballot choices unnecessarily.
- [ ] Run focused voting/popup/storage tests, whole typecheck, explicit test typecheck, scoped lint and whitespace. Record exact commands/results and before/final hashes in task-1-report.md.
- [ ] Root packages frozen diff for independent review; fix Important findings through original author. Root owns390/320 preview, combined candidate and final review.

No subagents from the implementer; no commit/stage/push, real account changes/messages, hosted access, dependency or held-feature edits.
