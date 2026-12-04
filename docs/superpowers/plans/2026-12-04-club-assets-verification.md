# Club equipment: build evidence

4 December 2026. **Partial feature: backend and providers independently accepted; member/operator screens are under independent review.** This is not a hosted migration or member release. The accepted implementation is being composed on source checkpoint `628da104cc756382e87f04b01cfc1b2eeca026b3` in the existing isolated combined export. The accepted backend and provider units span 33 source paths or changes, including migration `20271101380000_club_assets.sql`. The original foundation contains165migrations; the accepted additive index brings the current source chain to166. This does not describe the hosted database.

## Accepted behavior and independent review

Tasks 1–3 cover the scoped register contract, explicit custody and receipt lifecycle, transactional erasure, service schedules and due cues, work records and private costs, and the Rusty Bus adapter. The Bus retains its original booking, key, reading and cost behavior. No real Honda Grom or other club asset has been registered. The fixtures are fictional.

Task2's two correction rounds closed deletion-marker, failed-cleanup and receipt-priority issues. Task3's original review found numeric request identity and decision-clock policy issues; both were fixed. A correction review caught the missing final read-publication guard. Round2 restored checks after the original projection and any erasure recovery projection; the reviewer verified a second change withholds the result and a later fresh read can succeed. SPEC and QUALITY pass for that correction. Final review digest: `f9ad18fe1f613f206a461440f8d092bb78c6ece46a9ce30318e70de02fe83051`. Final author report digest: `467187fcaaab04f801638a95f041c8dce2f3fafdced1d36771f7ce9abc306410`.

The accepted migration165 digest is `9c06ce0d1362a5466ea5bfaf7e39ac0d9371b94010f982f11da5350169d0b89b`. After review, root refreshed the runtime base to the complete D09 settings and final Archive164 (`c76eeac589decd89e0a9a1f8e71ef789ea52f4cc7e880ad3206ec7e1dfe3a076`). All four shared G04 parent files matched the current committed source; the 22 accepted paths copied without a source merge. Earlier 164 migrations were not edited.

## Combined backend qualification

On that refreshed source, root ran:

| Check | Observed result |
| --- | --- |
| `npm test` | 7,880 pass, 0 fail, 8 existing skips; 7,888 total |
| `npm run typecheck` | Pass |
| `expo lint --no-cache`, CI mode | Pass |
| Fresh native PostgreSQL17.12, all165 migrations and feature SQL | Pass |
| Actual two-connection custody/service/erasure cases | 46 observed `pg_blocking_pids` waits; cold role, private cost and legacy Bus projections pass |
| Populated predecessor164 →165 | Three existing Bus booking states, keys/readings/protected costs and four G03 loans preserved; post-upgrade legacy and erasure checks pass |
| Canonical generated SQL/demo cases | 2,165 agree, including refusal messages |

The disposable successful databases are `club_assets_1204_integrated_fresh_593087086200`, `club_assets_1204_integrated_upgrade_593087086200` and `club_assets_1204_integrated_parity_593087086200`. Evidence and exact commands are recorded in the isolated plan workspace's `backend-integration-database.json` and `backend-integration-evidence-v2/commands.json`. The first invocation used a name outside the concurrency harness's existing admitted prefix. It stopped before the race fixture; root corrected the invocation and preserved that attempt's logs. No production source change followed from that harness admission failure.

## Accepted provider integration

Task4 is independently accepted after two correction rounds. Its47mounted cases and140covering cases (including those47), types and lint pass. The shared contract now rejects U+0000 while preserving supplementary Unicode, and existing whitespace-only cleanup is complete. Final author report SHA010fc9561ec5fa758399b8ddca55e16d24fe23a65d85d25dcba87543e6075db6; final independent review SHAeb76da16c43c25204422ea422e10561f18cd4a4a60cea9a2fb085f07cb3d0c7d, SPEC/QUALITY PASS. The provider retires observed-erasure evidence, keeps results in the initiating account, gates private outcomes on current operator proof, preserves known refusals during failed rereads and requires actual register publication for fresh registrations. The47case source has not inherited the earlier full-suite count; root is separately checking the combined candidate.

## Remaining work

Task5 adds the member/operator equipment routes, explicit handover and service journeys, and the Bus service shortcut. Task6 runs the final integrated checks, broad independent feature review and Clubhalla handover. The foundation canonical App job passed, but Database failed its unchanged foreign-key index check; the bounded additive correction is underway. Existing Archive/D09 CI proves their own prior source, not this extension.

Actual browser/CDP control remains stopped after the earlier automatic URL review rejection. Therefore the planned genuine browser journey, physical phone, accessibility and hosted checks remain unevidenced. Node fixtures or SQL checks must not be described as those checks passing. Native builds, any live inventory or migrations, activation and store/member release remain in the final release phase.


## Combined foundation candidate

Root composed33accepted G04paths and4accepted G06pure paths onto628da104 in the main candidate checkout, then ran the full current app suite:7954pass/0fail/4skips outof7958, with types/lint passing. All37source hashes still match the reviewed inputs after testing. The main checkout has the adjacent website clone, so four website consistency checks that skipped in the isolated exports executed and passed here. The remaining skips are three optional PostgreSQL bridges and unavailable ffprobe; exact checks are recorded in the local checkpoint log. This candidate has165source migrations and excludes all unreviewed U05SQL166 and Task5screen changes. The saved foundation6ce8b1a canonical run47314383677 passed App (7950pass/7958total/8skips) and failed Database at performance_test.sql:25: club_asset_work lacks covering indexes for asset_id and (asset_id,task_id). A separate additive migration20271101400000_club_asset_work_index.sql is reserved for the bounded correction. Every165predecessor remains immutable; the separately stopped U05slot is neither included nor required. No hosted/physical qualification is inferred.

## Task5 candidate under review

Twelve owned paths add Rides to Club equipment, equipment custody/service screens and the existing Bus service entry. Nine actual-component mounted tests pass; full isolated app7959pass/0fail/8skips outof7967, types/lint, qualification-script typecheck and shell syntax pass. The844-module web qualification bundle compiled, but no browser or live SQL bridge was run. Root independently verified all2302baseline unowned paths and all165migrations unchanged. Report SHAec605c405bd7376316b3966c7af344d0916f83a3e1f2c6e48bac811653046845; frozen review diff SHA8b0486ff4a6095dc8f99ddc19a1fbe8211adb786bca916dd27a5373fc78ea7af. Independent Task5 review is pending; these paths are not yet in main.

## Reviewed additive index correction

Canonical foundation CI identified the two work-reference indexes missing from the original165-migration candidate. The separately allocated20271101400000_club_asset_work_index.sql adds one non-partial B-tree on(asset_id,task_id); all165predecessors remain unchanged and the independent U05slot is absent. The unchanged complete performance gate reproduced exit3, then passed with exit0. Actual indexed lookups include taskless and voided records. A new166-migration replay and unchanged equipment SQL pass, with types/lint. Independent specification and quality review pass (SHAa617e3655e377e4318c5cc5d4952b4ad382bb9a169e66a7e9624ad0ca8d16251). The replay retained the earlier live-ride warning that pg_cron is unavailable and scheduled cleanup was not installed in that local fixture; this is not a hosted result. Corrected canonical CI remains pending.

## Acting-role catalogue integration

Canonical5cfc2e8 run47319106128 passes App7950/7958/8 and the former index gate, then fails acting_test.sql at the unregistered date-aware helper. The independently accepted correction changes only acting_test.sql and club_assets_test.sql. Both catalogue directions bind the exact private.club_asset_operator_on(uuid,date) OID; other same-name overloads remain checked. Forty-eight direct authority comparisons distinguish eight subjects, two viewers and three dates. Extra role probes verify held chapter membership separately from transferred national duty and legal appointment eligibility. Deliberately wrong subject, exclusive final day and stale decision date each fail their intended assertion. The complete tracked equipment suite passes. The complete acting suite passes via a reversible one-expression loopback transport adaptation for Windows; the exact tracked file requires canonical Linux verification. Types/lint pass. All166migrations and2303other source paths are unchanged. Author reportSHA20c3d547959497605d1f58ca8b3bb1680e7cabe764009665895403dc8ec4c851; independent SPEC/QUALITY PASS SHA cdf2c1f005e2adce3483f101935fe6b22f3ec1f8017338329eb7a20f93b86041. No runtime authority change or hosted action.
