# Catch-ups: informal member plans

Architectural slice, self-approved under the standing autonomous-build instruction on 02/12/2026. Root selected the separate plan/answer model after the read-only D04 audit. No member messages, hosted changes, native dependencies or public content are authorised by this slice.

## Intent and approaches

An ordinary member can suggest coffee, a shed session or a BBQ, choose who sees it, get simple answers, and cancel it. It ends at a chosen time. This is an informal invitation, not a ride, attendance obligation or officer assignment.

Considered extending Help requests/offers (wrong lifecycle and no answer model), creating chat polls (locked wording and automatic message notification path), and separate small records within existing SocialProvider. The third is selected: reuse Help's permission/report/visual conventions without changing Help semantics. Existing ride-in offers require an official ride; guest meet-ups require charity approval and remain separate.

## Records and rules

- `informal_plans`: id, owner_id, request_id, original_input receipt, title (1–80 code points), details (0–1000), place (1–160), starts_at, ends_at, audience_chapter_id, revision (positive integer), schedule_locked, cancelled_at, taken_down_at, created_at, updated_at. `(owner_id,request_id)` is unique. An exact canonical create retry returns the same id even after expiry/cancellation; changed payload for that key is refused. The original receipt is internal, never returned in member reads.
- `informal_plan_answers`: primary key `(plan_id,member_id)`, answer `in|maybe|out`, updated_at. Null desired answer clears the row. The host is not automatically counted. Once any other member answers, schedule_locked stays true even after clearing; changing start/end/place then requires a new plan. Audience is always immutable. Title/details can be edited while open. Edit, answer and cancel require the expected plan revision; meaningful edits/cancellation increment it, answers lock the schedule atomically under the plan lock without invalidating unrelated members' response forms. An identical desired answer/cancel retry is idempotent.
- Start must be now or later when creating or changing it; end strictly after start and after now. No arbitrary scheduling horizon. Once `now >= ends_at`, state is Ended and writes except removal/report moderation are refused. No reopening. Cancellation is owner-only and preserves history. Expiry is computed from server time, not a job.
- Readers/creators/respondents are approved non-Family members. Creation chooses own chapter or whole club, matching Help. An owner retains their own history after moving chapter; other readers need current audience membership and an approved non-Family owner. Both block directions and open reports hide content. Source permissions are checked on every read/write. Pending, suspended, Family and anonymous accounts get no new access.
- Response rows/counts use current eligibility, current plan audience and both block directions between viewer/respondent and owner/respondent. A reported plan cannot leak through answers. Only the owner sees eligible respondent identities; others receive safe counts and their own answer. No response body or private contact data is stored.
- Existing content reporting gains `informal_plan`; current report moderators may take down a plan, not edit its schedule or answer for someone. Report snapshots remain in the existing private moderation system. Removed sources reveal no old content outside the owner's existing history boundary. Account deletion removes owned plans/answers; no orphan receipt containing private text remains.

## Member journey

Help and mechanics adds Catch-ups (Coffee, shed sessions and BBQs). List has Upcoming and Mine (owned or currently answered), sorted by start time with bounded paging. Cancelled plans remain in Mine. Cards show title, Melbourne time/place, host and status. Detail has one compact answer group, clear-answer action, and separate host controls. Existing contact rules open a permitted private chat without sending anything. Report uses the existing report UI. Form uses familiar date/time fields and audience choices; a locked audience is displayed as a fact, and locked schedule fields explain cancellation/new-plan recovery. Errors are inline with Retry/Refresh; unsuccessful actions keep the form.

Source reads are request-owned and cleared on focus/access/session changes and failure. Writes bind initiating account identity/generation and do not dispatch for a later account after asynchronous work. Foreground/focus and expiry timers refresh visible state; the server is final at the exact boundary. Demo uses synthetic session time/data and the same rules.

## Boundaries and verification

No rides/RSVPs/crew/attendance/jobs/calendar records, automatic chats/push/email, website/guest publication, media upload/album, new provider or new Family permissions. V02 owner integrates the three navigation routes. Root owns PRODUCT/ledger, commits, combined runner/parity registration, independent review and phone checks.

Required tests: ordinary-member create and exact retry; validation/refusal parity; audience and owner-only controls; frozen audience/permanent schedule lock; end/cancel states; safe answers/counts under either block/reports/approval/chapter changes; edit/answer/cancel races and stale revisions; account-switch read/write suppression; malformed API payload/error clearing; database direct-access denial and no side-effect rows/messages; useful demo create/read/answer/clear/cancel flows. No native/live visual claim until root verifies it.
