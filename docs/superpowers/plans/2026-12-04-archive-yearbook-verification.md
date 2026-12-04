# Archive and yearbook verification

4 December 2026. This checkpoint contains the independently reviewed domain, database and parity foundation only. It follows officer checkpoint `2937bef5f0ba349edb37244ad0f7934b7c49859c`. Photo/provider integration, member and keeper screens, and illustrated output remain later tasks in the [approved plan](2026-12-04-archive-yearbook-plan.md). No hosted migration or member release is established by this record.

## Foundation evidence

| Check | Observed result |
| --- | --- |
| Domain and database parity cases | 28 TypeScript tests passed, zero failures or skips. Strict scoped TypeScript, lint and Bash syntax checks passed. |
| Fresh schema | All 161 migrations applied on an empty local PostgreSQL 17.12 database; the archive fixture, 11-role matrix, nine consent scenarios and nine independently observed two-session lock waits passed. |
| Populated upgrade | A populated 160-migration predecessor upgraded to 161; the original member/photo survived, with no inferred archive grant. The same archive, role, consent and nine lock-wait checks passed. |
| Canonical acting fixture | Passed against the clean archive schema without changing the existing authority/helper catalogue. The correction changed RPC bodies, not helpers, grants or policies. |
| Independent review | SPEC and QUALITY pass after one correction round. All four Important findings addressed; no open Critical, Important or Minor finding in this unit. |
| Combined officer and archive-foundation app | 7,061 passed, zero failed or cancelled, four explained optional checks skipped out of 7,065. Full typecheck and lint passed before the provider task began. |

The reserved migration is `20271101340000_archive_yearbook.sql`. The eight reviewed files were copied byte-for-byte from the isolated `e812691` source export onto the reviewed officer checkpoint. The only existing file among those eight is the canonical database runner; its predecessor matched exactly and its Git executable mode remains `100755`. No older migration changed. Exact integration hashes and logs are retained in the local `task-1-integration-verification.json` artifact.

The correction tests prove that keeper unlink/retry retains current offer authority, recreating a cleared note requires freshly entered text, accepted UUID spellings correlate with their exact receipt, and a Storage-only revision can differ while the gallery row remains unchanged. Owner reductions and clear remain available without the original file.

The server cannot measure original photo bytes. A direct authorised RPC can still return the reviewed text and old key after a Storage-only change while its grant remains active. The receiver must measure the current original and withhold both image and annotation on mismatch. That receiver behavior belongs to the next provider and screen tasks; the database fixture does not prove it.

## Remaining gates

The preceding officer revision has no canonical workflow run visible yet, despite an active Checks workflow and the correct pushed PR head. The combined archive-foundation revision must obtain source-matched canonical Linux App and Database checks. Historical predecessor CI does not close this gate.

Actual original-photo access, cross-session provider retirement, ordinary History traversal, contributor and keeper journeys, illustrated preparation and both platform handoffs remain implementation tasks. Rendered phone/accessibility behavior, actual PDFs and recipient copies, deployed storage/database policy, backup/restore and native/store qualification remain release evidence. New archive permissions default off; the existing website choice and ride ZIP retain their own authority.
