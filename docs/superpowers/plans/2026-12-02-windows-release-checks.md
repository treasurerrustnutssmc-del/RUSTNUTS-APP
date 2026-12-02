# Windows release checks implementation plan

> For agentic workers: use superpowers:executing-plans for this bounded task.

**Goal:** Run the existing Python-based release checks on Jeff's Windows checkout.

**Architecture and bounded design:** Select `python` on Windows and retain `python3` elsewhere in `src/appConfig.test.ts`. Keep subprocess arguments, environments and assertions unchanged. This fixes interpreter selection without changing shipped app behaviour or CI workflows.

**Tech stack:** TypeScript, Node test runner, Python 3.

**Spec:** The bounded design above, shown in chat on 2 December 2026 under the repository's standing self-approval process.

## Evidence and approach

The unmodified suite produced 4,132 passes, two failures and five skips. Both failures returned exit 9009 from `python3`. On this PC, `python --version` reports Python 3.14.7; `python3 --version` hits a Windows Store alias and fails.

Changing system aliases would fix only this machine. Choosing the platform's command in the test file is the smaller portable repair. Do not skip either release check or weaken its assertions.

## Task: repair interpreter selection

- [x] Observe both existing tests fail on the unchanged checkout.
- [x] Confirm the working and failing Python commands directly.
- [x] Select the interpreter once and use it for all three subprocess calls.
- [x] Run `node --import tsx --test src/appConfig.test.ts`: 35 passed.
- [x] Run `npm test`: 4,134 passed, five skipped, zero failed. Typecheck and lint passed.
- [x] Review the diff: fresh independent review found no issues; `git diff --check` passed.

The full PostgreSQL harness requires Linux/PostgreSQL, which this PC does not have. No database or runtime code changed. The pull request's Linux database job provides that remaining check; no live release is part of this repair.

## Review focus

Preserve malformed-key rejection, non-disclosure of synthetic key inputs, missing privacy-manifest rejection, subprocess argument boundaries and the existing non-Windows command. No production keys, real IPA files or live database writes are needed.
