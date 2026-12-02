# Seventh batch verification — reviewed local checkpoint

G03 Borrow gear passed its final independent review and local verification on 03/12/2026, as an increment over app 3a7cb20. Website source remains 139d3d8. The final candidate contains 68 selected paths and the committed dependency lock. This is a reviewed source checkpoint, not production activation or delivery to members' phones. V12 gallery removal, its held SQL200, the dependency candidate, Home Safe and guest buddy are excluded.

## Final result

The final committed-lock candidate passed **4,744 app tests**, with zero failures and one existing ffprobe-dependent skip. Whole typecheck, lint and forced-demo web export passed. Main bundle: `index-0aa4e0fe79ec538cf901775636b5789d.js`. The unchanged SQL190 passed fresh application of all 146 migrations and the compatibility, concurrency and shared-parity checks recorded below. No redundant SQL run was made for the final UI/demo-only fixes.

Independent reviews covered the complete lending increment and its final nine-file fix. The last two Important findings are resolved: erased demo owners' catalogue text is scrubbed from retained and newly loaded board rows; requests invalidated by item edits give both people a truthful closing/re-request path. All six lending selectors use 48px minimum choices, and historical labels use readable accepted terms rather than later catalogue renames. A process-memory Minor remains deferred: observed bearer ownership entries can accumulate across refreshes until restart. Expiry-aware pruning must preserve denial of still-usable erased-account tokens.

The earlier account-deletion corrections pin the initiating token and guard actual fetch, preserve a genuine replacement account, and keep auth/cache cleanup pending until device-only recovery completes. Independent installed-SDK probes checked failed replacement writes, unknown stored ownership and successful replacement. Retry never repeats server deletion. If every device write fails and the process exits before recovery, old bytes can remain and the in-memory warning is lost; no durable recovery guarantee is claimed.

The full fictional borrowing journey passed through request, owner acceptance, borrower agreement, handover, return claim, owner receipt and explicit relisting. Final checks at 320 and 390px covered the revised request instructions after an actual catalogue edit, wrapping titles and action clearance above ride controls. Category/audience choices measured 48 CSS pixels. The cleanup warning's latest copy was checked at both widths. Native keyboard/notch/accessibility, installed-phone interruption and live-backed release checks remain outstanding.

Evidence is retained under `C:/Users/trish/.codex/tmp/rustnuts-seventh-final-fixed-checkpoint`, including the exact source manifest, full test/type/lint/export logs and UI_CHECKS.md. The plan's ignored review workspace remains intact while this feature branch is unmerged. Hosted migrations, Edge deployment, privacy disclosures and native/store activation remain governed by the release checkpoint.

The sections below preserve earlier verification stages and their limitations; the final result above supersedes their in-progress status.

## Lending core and SQL review

Independent core review is clear after correcting enum-string coercion and rejecting operation-inappropriate command fields before hashing or receipt lookup. All 52 focused tests passed. SQL 190 independently passed dedicated tests, eight real overlapping-session groups and additional privacy/strict-input/deletion probes on a clone of the clean 145 schema. Hash: `BF43BB25E56200536F0CB7A5FA335466055AF7FB568C56939181144524F1B587`.

Provider, screens, report integration and phone journeys remain in progress and outside that clearance.

## Shared demo/database rules

Root added 33 Lending cases to the existing shared JSON, observed red failures before adding the adapter, then executed them against the real demo transaction store. The full 1,770 demo checks pass (1,760 cases plus 10 fixture checks). On an isolated clone of 145 plus frozen 190, all 1,760 SQL cases agree, including exact refusals.

Cases cover chapter/whole-club visibility, approved non-Family access, bidirectional blocks, no board loan access, minimal settlement after block/owner erasure, real due dates without an invented future horizon, duplicate/accepted requests, posting consent, acknowledgement before handover, stale revisions, custody/return/paused state, exact retry and removed-history replay.

The first SQL adapter run failed because the common fixture already includes Gravel blocking Spanner while this isolated scenario's demo context starts unblocked. Setup now clears only that pair's block within each rolled-back case, then applies the requested case block. Seed RPC refusals propagate rather than silently producing an absent source. No product rule or pre-existing case was changed.

Independent adapter review is clear: 33 focused cases, whole typecheck, unchanged 1,727 prior cases/fixture data, generated SQL case count, Linux runner wiring and bash syntax passed. The reviewer did not run the full Linux database runner. ESLint excludes `.mts` scripts; generation and actual SQL execution verify them instead. Root scoped TypeScript lint and diff check passed.

Evidence: C:/Users/trish/.codex/tmp/rustnuts-lending-parity-{red,demo,full-demo,db}.log and rustnuts-lending-parity-generated.sql. Fresh 146 complete-migration compatibility verification is running separately; its result will be recorded before staging.

## Fresh 146 compatibility checkpoint

Root applied all 146 migrations through 190 from scratch to `integrated146seventh_clean` and kept that database as an immutable synthetic template. Twenty compatibility groups passed on isolated clones: access, account deletion, agenda, feedback, acting roles, guest passes, Family, Help, founder seed, host recognition, maintenance, polls, money, shop, purge, lending, member content rules, gallery submission, informal plans and Saved extensions. The host-recognition group includes its existing race check. All eight lending concurrent-session groups and all six maintenance races passed; all 1,760 shared SQL cases agree. The copied 190 hash matches the reviewed hash above. V12 migration 200 was explicitly excluded.

The first runner stopped after the maintenance fixture because its generated database name did not satisfy that harness's maintenance_* guard. Root retained the guard, cloned the clean schema into `maintenance_seventh_final`, and resumed the uncompleted groups. No test assertion or product code was changed. Logs `integrated-146-seventh.log` and `integrated-146-seventh-resumed.log`, scripts `verify-seventh-lending-sql.ps1` and `verify-seventh-lending-resume.ps1`, under C:/Users/trish/.codex/tmp/rustnuts-pg-checks preserve the failure and successful continuation. Existing Windows adapters only change output redirection, local dblink addressing and the relative founder-seed include.

The canonical feature runner now includes lending_library and its actual concurrent-session harness. Canonical Linux CI, native devices, hosted database and actual member records remain untouched.

## Bounded phone control spacing

Root extended the already reviewed reserved-control route list to the five Borrow gear screens. This reuses existing measured bottom space for the live ride overlay; it adds no new navigation, animation or control. PRODUCT/DESIGN and Impeccable craft floor were read before the edit. Existing ride/control checks and frozen 390/320px loan-form journeys will verify the result with the combined candidate.

## First frozen app candidate — review fixes required

Root copied 54 selected files onto reviewed 3a7cb20 under C:/Users/trish/.codex/tmp/rustnuts-seventh-checkpoint/rustnuts-app. The independently blocked dependency candidate, V12, E17 and scratch are excluded. npm ci used the committed lock SHA256 `C47B6F680079708FAF55497A93D899BAFB63E4A3918A9F4EBA891FADC1A146FA`, retaining cross-spawn7.0.6. Whole typecheck and lint passed; 4,688 app tests passed with one existing ffprobe-dependent skip and no failures. Forced-demo export passed, main bundle `index-aec6b373e9cb97724b121b7625093d84.js`. Logs and candidate-manifest.json are in that checkpoint folder. Website test inputs use only the previously proved artifact-only line-ending equivalents; website source is unchanged.

At 390x844 root navigated Member Spanner → Members → Help and mechanics → Borrow gear, requested Torque's fictional tent after explicit private-record understanding, and opened the saved loan. The record shows Requested and accurately says nothing is reserved or handed over. Catalogue titles wrap and those controls stay clear of the two live ride bubbles. The full owner collection/return journey and 320px checks remain pending after the review fixes. This was a local fictional browser test, not a native/live-backed run.

Independent integration review found one Critical live-deletion account-identity race and six Important state/copy/reporting findings. The author is fixing all seven with regressions; exact internal review packet/report are retained in the plan workspace. These first candidate green checks do not approve that source or supersede the required fixes/re-review. No actual account deletion or hosted operation was used to reproduce them.
