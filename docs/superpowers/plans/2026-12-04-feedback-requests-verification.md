# Easier app feedback — candidate verification

Status: independently reviewed source checkpoint e67c3ffb2627f6358ebd91ae01f9b294c228756f is committed and pushed to draft PR240. Combined local checks and both source-matched GitHub checks pass. This document is not a member release claim.

Jeff directly requested easier ways to request a feature or improve an existing one, reaching him for review. The approved bounded design adds those choices to the existing feedback screen and keeps personal replies/status in Your feedback. Both suggestions retain the supported idea kind and have a readable first line. Problem and Other remain available. One optional screenshot and the existing limits continue.

Jeff confirmed the shared keeper inbox on 4 December: retain eligible Treasurer, National Chairman and National Secretary access and existing notification preferences. He reports currently holding two of these seats and wants responsibility shared. Source inspection confirms one new-feedback outbox row per eligible member/report through DISTINCT plus the member/dedupe conflict guard, regardless of multiple seats. This work has not verified Jeff's hosted seats or actual push delivery. No email delivery is added. A read-only connected-project check on 4 December did not expose the Rustnuts Supabase project, so current hosted seat, preference and delivery verification remains a release gate. Source reinspection confirmed the latest keeper and new-feedback push definitions are in the acting-roles migration; no production query or test notification was sent.

## Implementation gates

| Gate | Current evidence |
| --- | --- |
| Design and conflict preflight | Spec, two-task plan and source audit recorded; root preflight table and approval in the SDD progress ledger. |
| Task 1 submission and account ownership | Independently approved after one correction round. Final mounted transport/lifetime suite: 30 passes; scoped strict types and lint pass. Two final source hashes are frozen in task-1-round1-review-hashes.json. |
| Task 2 member form and history | Independently approved after one correction round. Final focused domain/mounted suite: 28 passes; scoped strict types and lint pass. Six final source hashes are frozen in task-2-round1-review-hashes.json. |
| First combined source qualification | Historical candidate: 6,585 passes, one failure and seven explained skips out of 6,593 tests. The existing Me/Home quick-action test still expected the former Feedback label. This result is superseded by the corrected candidate below. |
| Single whole-feature correction | All four Important findings addressed; 80 focused cases pass with strict types/lint. Actual member/keeper screens run with the real hook and pinned SDK in the acceptance/history integration cases. |
| Corrected combined source qualification | 6,592 passes, zero failures and seven explained skips out of 6,599 tests. Full typecheck, Expo lint and the 13.26 MB/36-asset preview pass. Database access/schema remains unchanged by this feature. |
| Independent final correction review | SPEC passed and QUALITY approved; zero Critical/Important findings. One non-blocking notice-copy observation is recorded below. |
| Canonical GitHub checks | [Checks run 47199279737](https://github.com/treasurerrustnutssmc-del/RUSTNUTS-APP/actions/runs/47199279737): App job 144586067317 and Database rules job 144586067003 both completed successfully for e67c3ff. This includes the full canonical Linux database runner. |
| Actual phone/browser/live qualification | Release phase; the existing automatic browser URL-review denial remains in force. |

The isolated test copy is C:/Users/trish/.codex/tmp/rustnuts-feedback-e7f8f49, exported from e7f8f49b39825965a42181aa58aae36fa91cea0d. All nine final source/test files have been overlaid and hash-verified in checkpoint-source-hashes.json. Concurrent E04b/G03 changes are excluded. The seven local skips are the existing optional ffprobe check, two opt-in SQL aggregates and four website-sibling checks. Two Node experimental warnings belong to the existing V13 object-release tests. The subsequent source-matched GitHub run supplies canonical Linux database evidence separately from this Windows run. Final logs are C:/Users/trish/.codex/tmp/feedback-final-{tests,types,lint,preview}.log; the earlier failed candidate remains under feedback-combined-*. No members have received this addition.

Task2's correction distinguishes a no-op choice tap from a genuine edit so confirmed sends clear their original draft. A failed screenshot pick now displays its own error while retaining an uncertain send's warning and read-only history refresh. Task1's correction retires history readers on unmount and loss of eligibility and prevents an abandoned send's refresh from superseding a valid reader. Both changes have independently reviewed mounted regressions.

The final correction keeps uncertainty with the originating form's history across newer edits, exposes refresh on both healthy live lists, and resolves Send on its accepted UUID while the separately guarded history read continues. The Me placement test now checks the approved label, subtitle and existing route while preserving its off-Home assertion. No new create is made by any history refresh.

Recorded Minor: when a later report succeeds on the same mounted form, the earlier uncertainty warning may appear alongside that confirmation without naming the earlier report. The protective warning remains because history cannot conclusively identify that ambiguous send. Clarifying that copy is deferred to release polish; it does not trigger another send or claim delivery.

4 December shared-inbox confirmation: Jeff explicitly chose shared review by Treasurer, National Chairman and National Secretary. Root verified e67c3ff is an ancestor of6aa0403. The effective acting-role keeper and push functions at20270870000000_acting_roles.sql:772/782 use current clubwide seats, distinct member IDs and the member/report dedupe key; approvals preferences still apply. Holding multiple keeper seats does not queue multiple report notices. This is a source verification, not a hosted delivery test.
