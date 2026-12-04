# Officer continuity verification

4 December 2026. Reviewed officer continuity increment following `e8126918aafc97aafe8628bfe7978ba7849fee31`. All four task reviews and the final whole-feature correction review pass. Final combined checks and both configured web exports pass on the frozen corrected source; canonical App and Database CI now pass in the combined archive-foundation checkpoint `75d97e6` (run `47241880528`), which leaves the reviewed officer source unchanged. [Approved design](../specs/2026-12-04-officer-continuity-design.md) · [Implementation plan](2026-12-04-officer-continuity-plan.md)

## Local source evidence

| Check | Result |
| --- | --- |
| Focused officer continuity, practice, Board files and offline cache suites | 165 passed, zero failed and zero skipped on Node `v24.21.0`. Four behavioral regressions failed before the final correction and passed afterward. |
| Scoped TypeScript | Passed with strict compiler settings including the changed entry, practice and export tests and their real provider dependencies. |
| Scoped ESLint | Passed on the corrected source and test paths with zero warnings. |
| Operator guide | All 10 links checked against local targets. All five linked licensing files matched their checkout revision. [Operator guide](../../handover/officer-continuity.md) |

### Navigation and access

- The signed-in club stack registers the actual Handover preview screen. Board files still offers one Meetings and votes shortcut. Each permitted folder offers one preview using its checked chapter and role. Explicit null/null opens Club info. A missing, malformed, removed or denied folder exposes no preview action.
- The same stack registers Officer practice only in demo or review mode. The mounted entry opens the reviewed practice screen as the fictional National persona. A chapter officer sees the instruction to choose National in the Demo strip. Live Board files provides neither the practice action nor that instruction.
- Focus, foreground, provider identity and accepted source changes invalidate saved navigation callbacks. A real LiveClubProvider companion test shows both role or chapter transitions are signalled before React commits. The Board files test consumes the same observation and refuses an old handler during and after those transitions. Android focus remains inactive across a folder remount while the native window is blurred.
- A supported offline startup still opens existing Board folders and Meetings and votes for the current saved owner. A mounted real-provider regression proves cached paperwork remains accessible while checked handover data, matching and export remain unavailable. Confirmed sign-out retires the saved callback. The shared persistent Android window observer also keeps practice inactive across a blurred remount; fresh native focus opens a new idle practice lease.
- The entry harness checks the stack registrations in source and mounts the actual route components and shared controls. It follows the captured navigation action through a synthetic focus and stack boundary. Provider, reader and screen suites separately exercise current authority and the approved demo mutations. [Entry and successor tests](../../../src/screens/officerContinuityEntry.test.ts) · [Actual live provider tests](../../../src/data/officerContinuityLiveProvider.test.ts) · [Practice provider tests](../../../src/data/officerPracticeProvider.test.ts)

### Original print and successor lookup

The first fictional National officer and a separately mounted West Secretary opened the same West Secretary folder through Board files. The fixture supplies two paperwork rows with identical filenames and original dates. The test computed each full reference from the source identity independently and compared the on-screen references and every row sent to the native print boundary.

| Fixture | First printable index | Successor's printable index after insertion and date change |
| --- | --- | --- |
| Original `CX_4UNIp1AC3giErXY9ue8VVxoHjMupvn64L6claVZk` | PDF · Added 04/12/2026 | PDF · Added 03/12/2026, moved to the last row |
| Lookalike `ZkGQO27MnaVhSt_N_pAFsjvVM69rehz9b6nDHJloCpI` | PDF · Added 04/12/2026 | PDF · Added 04/12/2026, second row |
| Inserted `C8_wES7TqdQ4aCon_YEKhbuYaecalnkE8dXWBXtahzM` | Absent | PDF · Added 04/12/2026, first row |

The successor pasted the exact reference taken from the first captured print input. The current checked view announced “Matching record” for the original row. After that row was removed, the successor reopened the folder and received “This reference can’t be matched in your current view.” The lookalike stayed visible with its own reference. Both printable previews and the HTML passed to the synthetic print boundary omitted private filenames, storage paths and raw IDs. Each deliberate print reached one synthetic share action.

Mounted hosts used 390 × 844 at standard type and 320 × 844 at 200% type. Tests checked complete labels and reference strings, the copy warning, and the match and unmatched announcements. Host props are source evidence. Actual layout, visual focus and assistive technology behavior require a rendered or installed app.

## Combined checks against the frozen corrected source

| Check | State at this verification |
| --- | --- |
| `npm test`, `npm run typecheck`, `npm run lint` | 7,033 passed, zero failed, zero cancelled and four skipped out of 7,037; full types and lint passed. |
| `npm run test:db` | The combined officer/archive-foundation checkpoint `75d97e6` passes canonical Linux App and Database CI in run `47241880528`. The reviewed officer source is unchanged in that increment. |
| Demo web export and live-configured web export | Both passed on the final corrected source. Demo preview: 13.42 MB, 36 inlined assets. Live configuration used an invalid synthetic URL and key with dotenv disabled; compilation made no hosted calls. |
| Independent integration review | All four task gates pass. Whole-feature review raised two Important and two Minor findings; the single correction wave and scoped rereview address all four, with no new finding. |

The four ordinary-suite skips are the unavailable optional ffprobe check and three opt-in local PostgreSQL aggregates for charity places, group-bed waits and maintenance attachments. Their feature-specific database evidence remains in their own verification records; canonical CI runs separately. Two existing V13 tests emitted Node's experimental `v8.queryObjects` warning. No new officer warning was reported. Exact final source, bundle, log and review hashes are in the local `final-combined-verification.json` artifact. The earlier combined result is retained as historical evidence.

The final export notice asks the officer to check their chosen destination. The real browser adapter test covers its timeout without an afterprint event and observes one iframe disposal. Actual saving and recipient receipt are never established by a handoff. The Clubhalla brief now explicitly calls for each receiving club's electorate, reserve and acting cover, calendar/time zone, support contact and designated custodian.

## Release evidence outstanding

- Inspect rendered phone-size layouts and larger type in both builds on a permitted browser and on allocated Android and iPhone devices. Check keyboard focus and assistive technology, the warning and full reference rows, PDF page breaks, and representative file and meeting-action coverage.
- Print or share a real PDF, inspect its fields, and confirm a recipient can open it and use its complete reference from a fresh authorised visit. Verify cancel, background and temporary-file cleanup on the supported devices and browser. The local harness verified the handoff call with synthetic platform I/O.
- Confirm the deployment and deployed access rules separately. Verify current primary and alternate operator access, backup custody and retention, and an authorised isolated restore with object, database and permission checks. The operator guide records the procedure. Actual hosting, release and recovery remain separate approvals and evidence.
