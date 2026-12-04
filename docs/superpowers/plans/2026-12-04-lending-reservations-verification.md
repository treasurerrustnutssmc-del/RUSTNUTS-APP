# Dated gear reservations — candidate verification

4 December 2026. All five implementation units and the final whole-feature correction passed independent review. The final source has been reconciled with the amended E04b parent. Combined app tests, types, lint, preview and actual local SQL lifecycle/concurrency/parity pass. Canonical Linux run `47219242255` at `e8126918aafc97aafe8628bfe7978ba7849fee31` passes both App (`144656787683`) and Database rules (`144656788007`).

## Candidate behavior

An eligible member can request one existing member-owned item or kit for exact future pickup and return dates. The owner accepts the request, records any condition and waits for the borrower's agreement. Acceptance and agreement can occur through the return-by day. Actual handover must occur inside the inclusive date window, with agreement and clear physical custody. A calendar hold never records collection or return automatically.

Another borrower's dates, identity and reservation count remain private. Existing physical custody takes precedence over a promise: an overdue loan blocks new holds, and any unresolved custody blocks handover. Owner-confirmed return pauses the listing. An existing accepted reservation can proceed after custody clears; new requests require relisting. Older clients cannot act on an uncollected dated row, including a terminal one. Once collected, the ordinary loan flow applies.

New decisions use the current Melbourne day while an uncertain command retains its original identity, payload and decision day. A confirmed historical replay stays distinct from a first delivery after the day changed. An unconfirmed draft condition crossing midnight needs an explicit current-day choice; previously recorded agreement is separate.

## Reviewed units

| Unit | Evidence |
| --- | --- |
| Domain, wire and session contract | Task 1 approved; 62 focused tests. The parser-order Minor was explicitly deferred at whole-feature review as described below. |
| PostgreSQL lifecycle and older-client compatibility | Task 2 correction approved. Actual independent-session overlaps, membership-change paging and receipt/erasure behavior were exercised. Empty-schema and in-place upgrade checks passed. |
| Actual store, live SDK and provider | Task 3 correction approved. Private projections and caller-owned commands are copied before crossing the asynchronous boundary. Final covering run: 45 passes. |
| Dates, request and handover screens | Task 4 correction approved; 46 focused actual-TSX cases, strict types and lint pass. Dated custody failures retain neutral copy across ordinary screens; unsent conditions retain their original day until explicitly renewed. |
| Shared demo/database parity | All 42 new cases pass: 2,088 canonical demo tests and 2,077 SQL cases, with raw response diagnostics. Task 5 correction review closed all three findings. Six negative controls prove that matching SQL exceptions and malformed search envelopes can no longer false-pass. |

The corrected candidate migration is `20271101330000_lending_reservations.sql`, SHA-256 `e4d0a031c67c948a8daaf8f33137de46b7787c35a41b3a1d1e9f0a8f85c903f5`. Its local replay used a separate clone of the 159-migration E04b integration fixture. The earlier combined run below used the preceding G03 migration hash, `4e12610f0d8166fb25e738e6bf3296644c3bf9be1eecd86fc1ac0e5286643bab`.

The exact approved unit manifests and their reports are in `.superpowers/sdd/2026-12-04-lending-reservations-plan`. The initial shared parity run exposed a Windows-1252 apostrophe in one demo custody message. The original provider author corrected only that character to the exact UTF-8 SQL wording, and the focused custody test passed. Its captured before/after bytes were included in the approved Task 5 review; no expectation was loosened.

## Remaining qualification

The correction wave passed 113 focused app tests and changed-file lint. Seven mounted cases cover both late ordinary collection roles, a successful late handover without a competing hold, and a phone one minute ahead of or behind the service at pickup and return cutoffs. A borrower withdrew during the discrepancy using the original revision and no decision day. A coherent read restored the pickup impediment and the owner could record handover after the earlier collection closed. Authenticated local SQL checks matched the exact editor refusal for a date-only hold, a physical loan and both together. The correction commands, regression evidence and hashes are in the [final fix report](../../../.superpowers/sdd/2026-12-04-lending-reservations-plan/final-fix-report.md).

The earlier isolated combined candidate passed 6,858 tests with zero failures and eight explained skips out of 6,866. Its types and lint passed. Preview passed after typecheck at 13.37 MB with 36 inlined assets. Logs use C:/Users/trish/.codex/tmp/g03-combined-. The final combined evidence below supersedes this earlier candidate run. Root deferred strict parser ordering because both current producers enforce full-precision timestamp and ID order and their adjacent-page tests cover it. A malformed page from a future producer could still be accepted. Actual SQL calls and documented synthetic historical rows cover the decision boundaries. A real elapsed-time PostgreSQL midnight crossing remains pending.

The final release phase still requires reconciliation with Chris and hosted definitions, verified backup/recovery and migration order, current account checks and actual phone journeys. Synthetic mounted tests do not establish rendered keyboard, small-screen or assistive behavior. The existing automatic browser-control rejection has not been bypassed. This increment introduces no club-owned inventory, payments, additional authority or member messages.

## Final source checkpoint

The scoped independent review approved both Important corrections and the date-only editor-copy Minor. No new Critical or Important finding remains in that correction. The existing parser-order ruling remains explicit.

The exact final source, including the amended E04b parent, passes 6,883 tests, zero failures and eight explained skips out of 6,891. Full types, lint and the 13.37 MB/36-asset preview pass. Types completed before preview. Logs use `C:/Users/trish/.codex/tmp/g03-final-`; skip boundaries match the separately qualified E04b parent.

Root applied this exact migration to `g03_checkpoint_1204`, freshly cloned from the final E04b 159-migration schema. The authenticated lifecycle SQL and independent-session lending concurrency runner pass. A clean final-schema clone, `g03_final_parity_1204`, passes all 2,077 canonical SQL cases, including the prior 2,035 cases. Only the generated psql output sink changed from `/dev/null` to Windows `NUL`; SQL and assertions were unchanged. An initial platform-output failure occurred before the fixture ran. The canonical Linux runner subsequently passed on the combined committed checkpoint below. Local log: `C:/Users/trish/.codex/tmp/e04b-g03-final-db.log`.

## Canonical CI catalogue reconciliation

E04b source checkpoint `96f68451bbe290710ba0883dc50a722070c2d071` passed the App job in run `47213948265`. The Database job found two unregistered direct-position readers in the existing acting catalogue. The production functions were reviewed: one pins stored seat/cover rows against concurrent change; the other retains the established held/duty rules across transaction and current wall-clock dates. Exactly those two functions now have explicit catalogue reasons. Both forward and reverse guard directions, policy checks and pending-reason checks remain unchanged. Independent SPEC and QUALITY review pass.

The full acting fixture passes locally after two Windows-only changes in an ignored copy: the psql output sink and dblink test connection host. All committed Linux assertions and connection code remain intact. The diagnostic authority matrix passes 72 cases, the actual seat/cover lock probes pass, and the feature SQL plus all 24 independent-session cases pass. Shifted-calendar diagnostics do not establish a real elapsed Melbourne midnight. The original CI failure remains recorded; the combined E04b/G03 source subsequently passed the canonical Linux run. Canonical Linux run `47219242255` at `e8126918aafc97aafe8628bfe7978ba7849fee31` passes both App (`144656787683`) and Database rules (`144656788007`).

Committed-byte note: Git normalizes the reviewed working artifact's CRLF line endings. At `e812691`, the migration blob SHA-256 is `e9794b0ef9e3826fff1a1d061d13bca72861fc122adb0753f2d78bb080574fcc`; the earlier `e4d0a031c67c948a8daaf8f33137de46b7787c35a41b3a1d1e9f0a8f85c903f5` identifies the local reviewed artifact. Normalizing CRLF to LF makes the bytes identical. Canonical CI and the new source export use the committed blob.
