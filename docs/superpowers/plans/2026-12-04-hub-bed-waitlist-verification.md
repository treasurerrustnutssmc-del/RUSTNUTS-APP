# E04a bed waitlist verification

Source checkpoint committed and pushed at `dfadc2bfd8eb201f6dd9a8c84ad10fbaaad5ab79` on `codex/dream-three-features-2026-12-03`, based on `954e579dc745b5d37c769a0bbd2f57f14ec173d1`. No hosted migration, member update or store submission has occurred. This is the group-bed portion E04a; member/public charity places remain E04b.

## Member behavior

An eligible member whose whole party cannot fit may explicitly consent to an organiser booking those exact details later. Their existing registration remains intact while waiting. Joining reserves no beds and gives no priority guarantee. A manager deliberately promotes the whole party against current capacity and authority. Existing booking and withdrawal remain available.

Uncertain requests retain their exact operation within the same account/session lifetime, including navigation away and back. A same-session refresh preserves that lifetime; a replacement login, account switch or confirmed erasure retires it. A vanished directory row alone is not confirmed erasure. Historical receipts cannot recreate a withdrawn booking or expose cleared notes.

## Recorded evidence

| Boundary | Evidence | State |
| --- | --- | --- |
| Pure rules, strict RPC DTOs and immutable retry projections | 16 focused tests, scoped types and lint; independent review after two corrections | Passed |
| Shared live-session observation | 144 initial focused tests; 52 covering the malformed-token correction; independent review | Passed |
| Actual demo store, canonical publication and pinned live provider | Seven correction regressions failed first; final 31 focused and 89 shared lifetime/account tests; scoped lint and independent re-review | Passed |
| PostgreSQL lifecycle, capacity and erasure | Seven SQL assertion blocks; 34 real deployment/overlap scenarios; fresh historical ride-planning fixture and performance catalogue | Passed |
| Independent SQL re-review | Final migration `78becc0912cdd018a739875a0d9438d6ea2194036b739c62219ebb61ba4ce0c4`; two review rounds closed | Passed |
| Shared feature parity | 18 scenarios through the actual demo store and real local RPCs; focused suite 20/20 with no skips; independent parity/runner review | Passed |
| Full canonical parity generator | 2,014 cases agree with matching refusals on a fresh local PostgreSQL clone | Passed locally |
| Actual mounted Hub/editor | 20 initial mounted tests and three correction rounds, followed by the full-feature correction tests for ordinary editing/withdrawal and the actual live provider | Passed at source boundary |
| Existing integration checks | 67 covering tests; before-render canonical acting-state and generation-time Home Safe mutation probes; independent re-review | Passed |
| Combined app tests | Isolated E04 checkpoint: 6,288 passed, zero failed, seven skipped | Passed with explicit limits below |
| Full lint, preview and typecheck | Same isolated checkpoint; preview 13.13 MB with 36 assets; full typecheck after preview completion | Passed |
| Adjacent website checks | Original checkout: brand, icon, links and site-page suites, 20 passed with zero skips | Passed |
| Whole-feature review | All five original findings addressed in one combined wave; 15 amended files independently re-reviewed; 79 covering app tests | No Critical/Important findings; P3 below remains |
| Canonical Linux database runner and GitHub App job | Source-matched run `47154008773` for `dfadc2b`: App job `144422937867` and Database job `144422938520` both completed successfully | Passed |

The full local parity run used the canonical `scripts/parity-sql.mts` output against a fresh clone of the final migrated local schema and `test_defaults.sql`. Only psql's `/dev/null` output sink was mapped to Windows `NUL`. The output is recorded at `C:/Users/trish/.codex/tmp/hub-waitlist-corrected-canonical-parity.log`. The separate source-matched GitHub Database job subsequently passed the canonical Linux runner. [GitHub run](https://github.com/treasurerrustnutssmc-del/RUSTNUTS-APP/actions/runs/47154008773).

The app checkpoint is an export of base `954e579` with the 47 explicitly assigned E04 files overlaid, at `C:/Users/trish/.codex/tmp/rustnuts-e04-954e579`. Concurrent V13 source work is excluded. Logs are `hub-waitlist-corrected-{tests,lint,preview,types}.log` under the same private tmp parent. Four skips require the adjacent website clone, which is absent beside the isolated export; their unchanged original-checkout suites passed 20/20 with no skips. Two skips are opt-in actual SQL parity checks, covered by the separate database evidence. The existing voice-duration check lacks ffprobe in this environment. These are not phone or hosted validation.

## Integration decisions and limits

- Private waiting rows and operations stay outside bulk ClubData, ordinary exports and cached directory data. Booked counts and the venue list remain based on canonical registrations. Ride copies do not clone waiting consent. Promotion uses the existing ride-change preference, master switch and deduplicated outbox; enqueue is not delivery.
- Event and registration generations prevent stale consent from targeting changed plans or a register/delete cycle. Ordinary physical booking writes rotate the generation, including same-value writes.
- The migration installs backfill and triggers atomically while holding source locks. Physical membership deletion clears remaining sensitive request payload at statement end, after foreign-key actions. Existing terminal reasons are preserved. Actual auth erasure removes receipts and does not recreate generations.
- Eligibility source updates serialize on affected waiting children before a fresh read. Fresh manager operations keep the existing documented auth/position/ride/member/booking/child lock order and fail promptly on the specified position-lock contention.
- One authoritative own-state read drives the integrated Hub's current saved booking, including absence, without overwriting dirty edits. Inactive ordinary controls remain mounted behind view/accessibility masking; private waitlist reads and confirmations are retired.

## Deferred source compatibility detail

The scoped correction review retains one P3 refusal-message difference: an approved live caller without a booking after the ride cutoff can receive “Registrations have closed.” before the canonical RPC, where the old existence-first path says “You’re not registered.” Both refuse without changing data. The SQL wrapper retains its original order. Root records this for the final release integration correction; the reviewer approved quality with this minor and did not mark the strict compatibility requirement fully compliant. No release clearance is claimed.

## Existing administrative collision

Concurrent physical deletion of a booked ride author and their ride can deadlock in the pre-existing member/ride/booking foreign-key cascade. This was reproduced on all 157 preceding migrations with the waitlist schema absent. The feature regression permits only that specific native cascade diagnostic and requires a successful fresh retry and the correct stripped terminal acknowledgement. The introduced unbooked-author deadlocks are fixed; ordinary deadline and schedule updates pass with and without retained bookings. Final review must retain this existing operational limitation.

## Release gates

Actual 320px and 390×844 demo/live inspection and installed iPhone/Android journeys remain outstanding. Automatic browser URL verification stopped computer use earlier in this turn; no alternative UI-control route was used. Mounted tests are not native-device evidence.

At the final release phase, reconcile Chris's latest source and hosted definitions, verify backup/recovery, apply only the approved missing backend changes, and validate source-matched native builds and phone journeys before the already-authorised submissions. E04a does not close E04b or the wider dream catalogue.
