# iOS Analytics Purpose Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for this single bounded task. Already delegated to the release-readiness worker; no further delegation or commits.

**Goal:** Make the native iOS manifest describe the existing usage analytics.

**Architecture:** Change two existing purpose arrays in `app.json`. Add an independent regression test for the required purpose and reconcile only two entries of the existing manifest expectation map.

**Tech Stack:** Expo SDK 58 app config, TypeScript, node:test.

**Spec:** `docs/superpowers/specs/2026-12-02-privacy-analytics-purpose.md`

## Global Constraints

Preserve App Functionality, all data types, linkage/tracking flags, required-reason APIs, permission copy and other configuration. Do not change telemetry behaviour. No builds, deployments, submissions, production writes or commits. Use the shared release-polish branch and preserve concurrent edits.

## Review Focus

The new test catches omission on either analytics data type. Existing whole-manifest assertions retain coverage of linkage/tracking, other data types and other purposes. Diff review must show exactly two native purpose additions. Actual IPA contents and App Store answers remain later release checks.

## Task 1: Correct the two existing declarations

Files: create `src/privacyPurposes.test.ts`; modify `app.json` and only the purposes expectation map in `src/appConfig.test.ts`.

- [x] Add a two-case regression asserting the real config's Product Interaction and Other Diagnostic Data each contain the official Analytics purpose.
- [x] Run `node --import tsx --test src/privacyPurposes.test.ts`; expect two failures for missing Analytics.
- [x] Add Analytics after App Functionality in the two existing config entries. Add their exact two-purpose expectations to the existing manifest test.
- [x] Run `node --import tsx --test src/privacyPurposes.test.ts src/appConfig.test.ts`; expect all pass.
- [x] Run `npm run typecheck`, `npx expo lint` and `npm test`; record results and any concurrent failures without editing another worker's files.
- [x] Review scoped diff and report native-build consequence, leaving store metadata/artifact checks to the root. No commit.

Self-review: one declaration correction, two types, no new data collected; root-approved scope covers the exact discrepancy. Existing complete-manifest assertions cover preservation requirements.

## Execution record

- Baseline: `529aa97`; branch `codex/rustnuts-release-polish-2026-12-02`.
- RED: both new regression cases fail for missing Analytics purpose.
- GREEN: focused config/privacy tests 37 passed, none failed.
- Typecheck passed. Initial lint/full app checks intersected the concurrent avatar test-first step: missing `./memberAvatarColour` in `src/ui/memberAvatarColour.test.ts`; full run 4,136 passed, five skipped, one failed. Its owner was notified; no cross-worker edit.
- Ruling: use this short plan as the execution ledger and leave combined review to the root, as expressly assigned. No extra worktree, ledger scripts, reviewer agents or commit; avoids disturbing the shared release branch and native fingerprint inputs.
- Preservation verification: parsed current `app.json`, removed only Analytics from the two target rows, and deep-compared the entire result with `HEAD:app.json`; equal. This confirms no other configuration changed. `git diff --check` passed.
- Avatar worker subsequently reported its helper implemented and focused tests passing. Root owns the final combined suite after all parallel changes settle; the initial full-suite failure remains recorded rather than represented as a completed green run.
- Lint rerun after the avatar helper was implemented: exit 0, no reported errors or warnings. Focused tests, typecheck, lint and scoped diff verification are complete; final combined review remains with root.
