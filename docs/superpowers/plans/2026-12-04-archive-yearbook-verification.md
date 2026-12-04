# Archive and yearbook verification

4 December 2026. The committed foundation contains the independently reviewed domain, database and parity implementation after officer checkpoint `2937bef5f0ba349edb37244ad0f7934b7c49859c`. Photo/provider integration now also passes independent review and a separate combined source qualification. Member and keeper screens are in progress; illustrated output follows in the [approved plan](2026-12-04-archive-yearbook-plan.md). No hosted migration or member release is established by this record.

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

The server cannot measure original photo bytes. A direct authorised RPC can still return the reviewed text and old key after a Storage-only change while its grant remains active. The receiver must measure the current original and withhold both image and annotation on mismatch. The provider unit now implements and locally tests that boundary; the database fixture alone does not prove it.

## Provider and photo-reader candidate

Task 2 passes independent SPEC and QUALITY review after two correction rounds, with no open material findings. Root verified all 25 final source hashes against the frozen round-two manifest. The first correction ran 374 scoped tests; the final correction ran 74 covering cases with zero failures or skips, plus strict scoped TypeScript and lint. These are separate overlapping runs, not a combined unique-test count.

The actual provider and web photo adapter are exercised with synthetic transport: reactive session retirement, current physical-source checks, uncertain-write recovery, full-selection validation and ordinary History reads beyond 10,000 entries. Final regressions hold the real cached demo seed and published role rows across Melbourne midnight, bound both page-inspection passes to two concurrent candidates, and reject malformed selections before starting any physical reads. The shared photo ports preserve ordinary ZIP behavior.

The eight-photo synthetic web trace has 19 shared preparation requests, then 488 metadata/sign requests and eight original-byte requests. It establishes dispatch behavior, not hosted latency or acceptable handset performance. Those measurements, the uploader-lifetime cap and strict History parsing notes remain visible to the whole-feature review. The final report is `task-2-report.md`; acceptance is `task-2-round2-review.md` in the archive SDD workspace.

A new immutable export of `75d97e6` plus exactly these 25 reviewed files passed 7,117 of 7,125 app tests, with zero failures and eight explained skips (three opt-in SQL aggregates, four absent sibling-website checks and ffprobe). Full typecheck, Expo lint and the ordinary local demo export passed. The preview is 14,123,411 bytes with 36 inlined assets; its existing on-demand chunk remains in the exported dist directory. Root independently rehashed all 25 reviewed files and 2,177 preserved Git blobs, and verified each command's exit/log record and the preview digest. The evidence is `provider-checkpoint-report.md` and its logs. This is a separate source qualification; the earlier foundation CI does not cover the added provider code. Canonical CI for this source checkpoint is still pending.

## Remaining gates

A wider native verification subsequently ran on an immutable export of committed foundation `75d97e6d8a9fd524a413fe94fc50ee20cdf0296b`. One fresh 161-migration template, 107 independent full-schema clones and five fresh template0 builds covered all 117 canonical SQL fixture files, 2,077 shared parity cases, three earlier-migration/refusal probes, the twice-run roster loader, 11 feasible feature Node race harnesses and both archive fresh/upgrade branches. All passed. Each archive branch observed nine blocking interleavings. Root rehashed all 311 frozen inputs, checked the complete result ledger and inspected the bounded psql database-name adapter. The exact report and fingerprints are recorded in the local `full-native-db-receipt.json` artifact.

This native run used Windows PostgreSQL 17.12 and Node 24.21.0. Fixture copies changed only the psql null-output path and three local dblink socket addresses. It did not execute the Ubuntu runner. The unchanged Home Safe JavaScript harness requires a different database-name prefix, and the hub-bed harness creates a separate random deployment database; both remain excluded under the local isolation boundary, while their complete SQL fixtures passed. The optional paired website gate was unset, matching canonical Checks. These are recorded coverage gaps, not passing results.

The combined source checkpoint `75d97e6d8a9fd524a413fe94fc50ee20cdf0296b` now passes both canonical Linux jobs in [Checks run 47241880528](https://github.com/treasurerrustnutssmc-del/RUSTNUTS-APP/actions/runs/47241880528). App passed 7,057 of 7,065 tests, with zero failures and eight explained skips: the four local optional skips plus four sibling-website checks that passed locally. Database finished ALL DATABASE CHECKS PASSED, including both archive fresh/upgrade branches and the harnesses omitted from native validation. This closes the earlier CI-start gate for officer2937bef and the archive foundation. It does not cover the later uncommitted provider task.

Contributor and keeper screens, bounded ordinary History presentation, illustrated preparation and both platform handoffs remain implementation tasks. Hosted original-photo access, real cross-session journeys, rendered phone/accessibility behavior, actual PDFs and recipient copies, deployed storage/database policy, backup/restore and native/store qualification remain release evidence. New archive permissions default off; the existing website choice and ride ZIP retain their own authority.
