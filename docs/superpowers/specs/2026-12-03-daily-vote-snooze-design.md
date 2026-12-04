# Daily reminder after Later on a patch vote

Bounded extension requested by Jeff on03/12/2026, pointing to the existing Your vote is needed popup and clarifying "if they hit later". Root self-approves this routine design under the standing autonomous-build instruction; Jeff can redirect it. The user-facing choice is Later snoozes today's outstanding patch votes until the next Melbourne calendar day.

## Existing behavior and selected approach

`src/ui/VoteNeededPopup.tsx` currently keeps one in-memory dismissed member ID, clears it after background-to-active, refreshes club data at most every five minutes and checks vote expiry every minute. `src/domain/voteNudge.ts` obtains eligible uncast patch votes from the existing business/voting rules. Existing database migrations already define nightly push reminders; this request changes the in-app Later action, not those schedules. Their production activation is not established by this source audit.

Keeping the current per-opening reminder would continue to interrupt more often than daily. An in-memory day flag would forget Later on restart. Select a small local day-and-vote snooze journal using the already-installed storage, plus the existing clock and eligible-vote list. No backend field, cron, notification permission, native dependency, ballot write or new global notification system.

## Behavior

- Only currently eligible, uncast, open patch votes may produce this popup. Existing vote eligibility and closing rules remain authoritative; no new access or exposure of ballot choices.
- Later and Android Back while the popup is visible snooze only the votes currently shown, for the current member on this phone until the next Melbourne calendar date. Background/foreground and ordinary app restart on the same account/day retain the snooze.
- A newly opened eligible vote with a different ID may appear on the same day. A snoozed existing vote does not hide a new vote. Each visible vote keeps its existing source ID.
- The next Melbourne day re-enables an outstanding vote on foreground, restart or the existing minute tick while the app stays open. This uses calendar dates, not elapsed24hours, including daylight-saving transitions.
- Casting, closure/cancellation, loss of eligibility, missing vote, sign-out or source refresh removing the vote stops the popup through current data rules. Refresh and existing loading/error behavior remain compatible. No stale storage response may make another member's popup appear or disappear.
- Vote now opens the ordinary Vote route and does not create a daily snooze or cast a vote. Existing protected routes remain protected: Vote, LiveRide, RunCheckin and MediaViewer. Returning without casting may show the outstanding prompt again; only Later is the daily snooze.
- Preserve the existing popup artwork/layout and buttons. The Later accessibility label/hint must say it reminds tomorrow if still needed. A short visible line may clarify this if needed, without changing the ballot secrecy or governance copy.

## Local persistence boundary

Use one versioned, bounded local journal for the current live account, holding only owner ID, Melbourne date and opaque vote IDs. No names, ballot choices or copied vote details. Demo/review uses separate ephemeral storage and cannot alter live snoozes. No cross-device sync is promised.

Read hydration must settle before showing a previously snoozed popup, avoiding a visible flash on restart. A failed or malformed read must not permanently hide outstanding votes. Later dismisses immediately in memory; a failed persistent write may lose snoozing after restart and must not create an unhandled rejection. Old day entries are pruned. On a known sign-out/deletion or replacement account, discard the former current-account journal using a serial owner-aware boundary; a stale completion cannot overwrite/clear the replacement user's journal. Do not clear a stored live journal merely because startup authentication is still loading. New owner IDs never inherit another account's snooze. This is a local convenience preference, never an authority source.

## Acceptance and review

Meaningful tests exercise the actual popup with fictional club state and intercepted local storage/AppState/navigation: Later then same-day foreground; remount/restart; next-day foreground/minute tick across Melbourne midnight/DST; successful cast/closure/ineligible actor; a second new vote; two accounts and delayed storage reads/writes; malformed/failed storage; Vote now without snoozing; Android Back; protected routes. Keep existing voteNudge tests intact or extend them for the new explicit day predicate, with actual business rules executing.

Independent review, focused tests, whole types/scoped lint, explicit test-file typecheck and390/320 rendered checks precede inclusion in a combined verified candidate. Root owns combined verification and eventual feature-branch commit. No release or real-member push is part of this task.
