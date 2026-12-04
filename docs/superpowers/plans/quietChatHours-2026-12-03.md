# Quiet chat hours implementation plan

Bounded next-build work, self-approved under AGENTS.md and the autonomous dream brief. No release, production SQL, member communication, dependency or brand change.

## Design

An approved member, including Family, explicitly enables a daily window using distinct HH:mm start/end values. Both are Melbourne club time. The start is included; the end is excluded; an earlier end means the following day. During daylight saving, the local clock decides: repeated minutes are quiet each time and skipped minutes never occur. This suppresses ordinary chat and tags only, preserving unread/message access, per-chat mutes, category choices and emergency/live-ride delivery.

A device-only preference cannot stop background pushes. Reusing global category switches would lose the member's choices. Choose a private account preference, owner-bound RPCs, and the existing chat mute transaction gate at enqueue and dispatch. The edge sender already uses push_take, so its transport, dedupe and cleanup remain unchanged. A push already handed to the platform cannot be recalled.

Private schedule revisions contain only enabled window metadata and effective timestamps. They allow stacks and old queued work to omit any notification spanning a quiet period even after hours are edited or disabled. History is consulted only for the one-day stack lookback or pending outbox work. A constant-offset span uses an O(1) local-clock interval check: it either starts quiet or reaches the next daily quiet start. A span crossing a Melbourne offset transition finds its actual instant in at most 38 binary-search steps to microsecond precision, then checks the two constant-offset segments. This relies on Melbourne having at most one offset transition in a span shorter than 50 hours. Spans of 50 hours or more always contain a complete ordinary local day, even when a spring transition skips the chosen window. There is no per-minute scan in production. Retain revisions until account deletion for now, avoiding unsafe cleanup while queued/held work can survive indefinitely. No chat text or official member-profile fields are added.

The screen inherits the existing ink/bone/stencil components. Fields are labelled Start (HH:mm) and End (HH:mm), with Melbourne time and overnight wording. Enabled is initially off and both unsaved times blank. A validated response alone confirms saving; uncertain errors hide saved status and offer Check saved settings. Refresh, focus, foreground and session changes revalidate. No private data or callback crosses account/session/access boundaries; demo state belongs to the mounted data source and erasure removes it.

## Contracts

- src/domain/quietChatHours.ts: QuietChatHours {enabled:boolean,start:string,end:string}; QuietChatHoursSnapshot {memberId,serverNow,settings}; quietChatHoursProblem and isQuietChatTime.
- src/data/quietChatHoursProvider.tsx: QuietChatHoursProvider({children}) and useQuietChatHours(); mount beside ChatMuteProvider inside ChatProvider. Hook exposes data/loading/busy/error/now/refresh/save(settings).
- src/data/quietChatHoursForeground.ts: suppressQuietChat(data). Root ORs this with suppressMutedChat in foregroundNotifications.ts.
- src/screens/quietChatHours.tsx: QuietChatHoursScreen() without required props. Root supplies a Me Notifications navigation row and floating-control clearance.
- RPCs my_quiet_chat_hours() and set_quiet_chat_hours(p_enabled boolean,p_start text,p_end text), returning the snapshot. No caller-supplied owner.
- Reserved migration 20271101260000_quiet_chat_hours.sql and quiet_chat_hours_test.sql; separate quietChatHours parity helper/case fragment for root integration.

## Steps

- [x] Write failing domain, request-identity/state and SQL rule tests; observe expected failures.
- [x] Implement daily time rules, fixed initiating bearer, demo state and provider lifetime guards.
- [x] Add private schema/RPCs, enqueue/dispatch/stack gates; verify full source migration replay and focused existing chat tests.
- [x] Build settings screen; source audit/polish for explicit opt-in and uncertainty. Root owns the independent critique and 320/390px rendered checks.
- [x] Hand off exact root integration and parity contracts; focused tests/types/lint completed. Independent combined review remains with root.

## Verification boundaries

Test HH:mm errors, same-day/overnight endpoints, DST skipped/repeated times, default off, owner isolation, disabled/category/mute compatibility, queued/held work, history after disable, unchanged unread, account erasure, session switch during credential/body awaits and stale responses. The narrow transaction gate must retain dispatch-before/after-write semantics. Live-backed and installed-phone delivery remain release gates. SDK58/RN0.88 and current Supabase RPC/changelog documentation were checked; no new API dependency is required.

## Local evidence, 3 December 2026

29 focused TypeScript tests passed, including the 15 shared-case demo adapters. Typecheck and targeted ESLint passed. The full source schema including migration 260 replayed into isolated local database quiet_260_clean. The new SQL suite passed private RPC ownership/revocation/erasure, HH:mm/DST boundaries, normal/tag enqueueing, held dispatch, history/no-backlog and category/mute compatibility. Four dblink races passed, ordering setting saves and enqueue/dispatch in both directions. Existing chat_mutes, chat_push, chat_push_stack, chat_tags, chat_identity_mentions and push suites each passed against clean clones of that schema.

Root integrated the provider, foreground filter, Family/member navigation, notification entry, floating-control clearance and canonical parity adapters. Canonical combined parity, independent review and rendered phone checks remain root verification work. No live-backed UI or installed-phone delivery claim is made. No commits, pushes, deployment or member messages were performed by this lane.

Impeccable source audit: inherited primitives provide field labels, accessible switch/choice state, 48pt choices, readable theme colours and wrapping vertical layout. Save stays deliberate, inputs disappear while checking/saving, and an unconfirmed outcome offers Check saved settings. Turning Off discards an incomplete unsaved time pair so a hidden invalid input cannot block disabling. The repository-local detector executable is absent. Independent critique is deferred to the root review rather than spawning agents under this lane's no-agents constraint.

## Independent performance finding and correction

**Before the fix:** the original implementation scanned UTC minutes for each unread-message/recipient pair while holding the shared notification gate. The independent review measured 1,388 ms for 1,000 non-quiet 11-hour spans, and 8,605 ms for a full message trigger with 50 recipients and 100 unread messages each, versus 109 ms before schedules. A separate local reproduction measured 1,589.8 ms for the same 1,000 spans. Those are evidence of the rejected implementation, not current performance.

**Correction:** migration 260 now uses the constant-offset arithmetic and bounded transition search described above. Splitting at the real transition preserves both repeated occurrences, excludes skipped wall minutes, and retains the history interval's exclusive end by subtracting one microsecond before its final instant. The enqueue/dispatch gate, stack lookback, dedupe, access, master hold and delivery cleanup remain unchanged.

**After the fix:** the new SQL suite compares 5,940 ordinary, spring/fall-transition and overnight spans against the original UTC-minute oracle, plus exact transition-microsecond assertions. All pass. A 1,000-span relative performance regression measured 5.205 ms for the bounded function versus 1,288.453 ms for the test-only oracle. The full 50-recipient by 100-unread-message regression measured 330.283 ms with schedules versus 154.318 ms without schedules. Both new performance assertions were observed failing against the old implementation; the old full-trigger regression failed after 9.34 seconds. The existing core quiet-hours checks and four real dblink concurrency orderings pass after the correction.

Performance assertions use relative budgets rather than a tight machine-specific deadline: the ordinary span query must beat the oracle by more than 4x, and the full trigger must stay below the greater of 8x its no-schedule baseline or one second. Tests exercise the actual message trigger and assert that both normal messages reach all 50 recipients. Minute sampling exists only in the independent test oracle. Migration/tests were frozen for independent re-review; root owns the final combined full-source replay and advisor checks.
