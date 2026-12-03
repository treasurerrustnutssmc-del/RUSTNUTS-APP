# Explicit iOS submission build Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline. Root coordinates fresh review; no subagents, commits, pushes or EAS operations in this bounded assignment.

**Goal:** Refuse iOS submission unless an explicit finished store build matches the workflow checkout.

**Architecture:** A pure metadata selector plus a thin file-based CLI. Workflow validates selection before Apple credentials, then retains download, privacy verification and ID-based submission.

**Tech Stack:** Node built-ins, node:test, GitHub Actions Bash.

**Spec:** `docs/superpowers/specs/2026-12-03-selected-ios-submission-design.md`

## Global constraints

- No EAS commands, secret reads, upload, submission, credentials changes, commits or pushes during implementation.
- Own only this workflow, specific helper/tests and this spec/plan. Root owns shared workflow contract tests.
- Preserve every non-submit build path and privacy-manifest verification.

## Review focus

- Blank or shell-like dispatch input must fail before EAS lookup.
- An authorised cross-project build must still be refused.
- Missing source metadata must never fall back to latest or a prefix match.
- Signed URL and malformed metadata must not leak into refusal logs.
- Helper failure must propagate before artifact download or submission.

## Task 1: Guard the selected build

Files: `.github/scripts/select-ios-submission-build.mjs`, adjacent `.test.mjs`, `.github/workflows/store-build.yml`.

Interfaces: `validateIosBuildId(value)` returns UUID; `selectIosSubmissionBuild(build, {buildId, commit, projectId})` returns `{id, artifactUrl}` or throws a safe actionable error. CLI `--check-id ID` checks only selection; CLI `FILE ID COMMIT PROJECT_ID` writes validated ID and URL for a quoted shell read.

- [x] Write synthetic pure/CLI tests and observe red before implementing.
- [x] Implement strict metadata checks and safe CLI failure output; pass all focused tests.
- [x] Add quoted dispatch input/guard steps and replace newest selection; retain privacy-before-submit and all other paths.
- [x] Run helper tests, existing affected workflow/privacy tests, typecheck/lint and diff whitespace checks. Root owns broader integration checks.
- [ ] Freeze scope for fresh review; record results below without committing.

## Execution record

Design audited against cached EAS CLI 28.0.0 and current official Expo documentation. Existing selected-build contract test requires replacement of newest-build assumptions; root owns that change. This plan doubles as the bounded execution ledger because the assignment restricts writes to the named files.

Observed RED: the new helper test could not load the not-yet-created helper; root separately observed its workflow contract fail on missing `ios_build_id`. Initial GREEN: 24 standalone synthetic helper/CLI tests and 36 outer `src/appConfig.test.ts` test nodes passed. Whole application typecheck and lint pass. Workflow YAML and every run block parse (`js-yaml`, Bash `-n`) without executing commands; the initial parser probe found no `yaml` package, so the installed `js-yaml` was used. Owned workflow diff whitespace check passes. No EAS command, network credential read, build, submission or upload ran.

Fresh independent review found two Important issues. First, the parent test wrapper inherited `NODE_TEST_CONTEXT` and skipped its nested run; root owns clearing that environment variable and requiring a real fixture count. Second, curl glob parsing could disclose a signed URL. The author added a regression against the actual workflow download command using a failing local shell function (no network), observed the synthetic signed URL leak, then added `--globoff` and suppressed curl diagnostics in favor of the existing generic error. Final standalone suite: 25/25 pass; final YAML/Bash syntax passes. Root's corrected nested runner executes all 25; its count assertion is being changed from 24 to 25 before final integration verification. Implementation is frozen; no deferred code findings are known.

Root integration follow-up: the regular app-suite wrapper now removes inherited NODE_TEST_CONTEXT and requires an actual fixture count of at least24, allowing the added25th curl regression. Red reproduced an empty successful nested run; green executes all25. Fresh independent review closed both Important findings (nested runner and signed URL diagnostics) with no remaining findings. No submission was performed.
