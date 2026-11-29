# Patch vote alerts: tell every Full Member their vote is needed

Bounded work. Design approved by Claude (Jeff's 24 Oct rule), shown to Jeff, who can veto.

## Why

Jeff, 29 Nov 2026: "we need a pop up alert when members are required to vote for fng ... all members
votes are required for membership to be forwarded to patched". A patch vote is unanimous over every
Home Chapter Full Member (constitution 4.9), so one member who never opens the app holds an FNG up.
Today the only nudge is the "vote waiting for you" row on Home's Needs you card, seen only by members
who open the app and look. Jeff picked "Phone alert and in-app pop-up" on 29 Nov (7:37pm Sydney).

## Goals

1. When a patch vote opens, each elector's phone gets a push: "Your vote is needed".
2. Each evening while the vote is open, electors who haven't voted get a reminder push. The last one
   (vote closes within 24 hours) says it's the last day.
3. While a member has a patch vote waiting, a pop-up covers the app each time they open it (and each
   time it comes back from the background), until they vote. "Vote now" opens the vote; "Later" puts
   it away until the app is next opened.
4. Tapping either push opens that vote.

## Non-goals

- Other votes (board, NEC, removal). Only patch votes, which need every member. The same pieces could
  carry other votes later.
- No new phone build: the pushes use the existing Club news channel and sound, and the pop-up is
  JavaScript, so it ships by over-the-air update.
- No setting to turn it off: a patch vote can't pass without every vote, so it isn't optional.

## Anti-goals

- Never show how anyone voted, or who has and hasn't voted, to anyone (4.9 confidential).
- Never a phone `Alert` dialog (AGENTS.md); the pop-up is the app's own overlay.
- Never nag someone who has voted, isn't on the vote, or whose vote has closed.

## Approaches

1. **Database trigger + nightly job + app overlay (chosen).** A trigger on `vote_electors` (the rows
   written when a vote opens) queues one push per elector in `private.push_outbox`; a pg_cron job at
   08:00 UTC (7pm Melbourne in summer, 6pm in winter) queues reminders for electors with no
   `voted_at`, one per vote per Melbourne day. The send-push function already sends any queued row on
   the Club channel, so it needs no change. The app shows the overlay from data it already has
   (`businessFor(...).needsMe`).
2. Pushes sent from the app when the President opens the vote: misses reminders and relies on one
   phone staying online. Dropped.
3. Phone-scheduled local reminders: only works for members who already opened the app since the vote
   opened, which is exactly who doesn't need it. Dropped.

## Design

Database (`supabase/migrations/20271030000000_patch_vote_alerts.sql`):
- `private.is_patch_vote(votes)`: electorate `chapter_patched`, unanimous, a subject member and no
  subject role (a 9.3 board-seat removal vote is also `chapter_patched` about someone, but names the seat).
- Trigger `vote_electors_push_patch` after insert: push to the elector (not the person who opened it,
  who is on the screen; their reminders still come from the next evening), title "Your vote is needed", body "<FNG>'s patch vote is open. Every Full
  Member has to vote. Closes <Dy DD/MM/YYYY h:mm am>.", data `{kind: 'vote', voteId}`, dedupe
  `patch-vote:<vote>`.
- `private.patch_vote_reminders()`: for open patch votes opened before today (Melbourne) and not yet
  past `closes_at`, each elector with no `voted_at` who is still an approved member, while the FNG is still an FNG, gets "Still waiting
  on your vote" (or "Last day to vote" within 24 hours of closing), dedupe
  `patch-vote-reminder:<vote>:<Melbourne date>`. Scheduled daily at `0 8 * * *` where pg_cron exists.

App (OTA):
- `notificationTarget`: kind `vote` opens `Vote` with that `voteId`.
- `src/domain/voteNudge.ts`: `patchVotesWaiting(me, data, now)` from `businessFor().needsMe`, keeping
  patch votes, with the FNG's name and close time, soonest closing first.
- `src/ui/VoteNeededPopup.tsx`, mounted next to `IncomingBanner`: a dimmed full-screen overlay with
  one card, stencil heading YOUR VOTE IS NEEDED, a line per waiting vote, "Vote now" and "Later".
  Shown when the list is non-empty, the member is signed in past the waiting screen, and the open
  screen isn't Vote, Live ride, Check-in or the photo viewer (it waits until a rider is off those).
  "Later" (or Android's back button) hides it until the app next comes back from the background
  (AppState background to active only, so Control Centre or Face ID don't bring it back). Coming back
  also reads the club again, at most every 5 minutes, so a vote opened meanwhile pops up.
  Screen reader: announced, `accessibilityViewIsModal`.

Independent review (29 Nov) found: removal votes caught as patch votes (fixed), stale data on return
(fixed by the refresh), iOS inactive bringing it back (fixed), covering the live ride (fixed),
reminders after an FNG leaves (fixed), Android back (fixed).

## Left to the builder

Exact wording polish, card styling within DESIGN.md.

## Change, 29 Nov 2026: no name on the phone alerts

Jeff asked that the person the vote is about be hidden from the alert. A push can show on a lock
screen, so the opening alert and the reminders no longer name the FNG ("A patch vote is open. Every
Full Member has to vote before an FNG can be patched."). The vote screen and the in-app pop-up still
name them. The FNG never gets any of it: they aren't on their own vote, and the reminders also skip
the subject outright. Migration `20271030000100_patch_vote_alerts_no_name.sql`.

## Change, 29 Nov 2026 (later): the name stays; the FNG never sees it

Jeff clarified: "It only needs to be hidden from the person the vote is about .. eg diesel is up for
patch and he shouldn't see the vote is happening". So the alerts name the FNG again for the voters
(`20271030000200_patch_vote_alerts_named.sql`), and the FNG never learns their vote is on: they aren't
an elector (only the chapter's Full Members are), both the opening alert and the reminders skip the
subject outright, and votes reach a member only as an elector or board member (`club_business`,
`canSeeVote`), so no Home row, Business list, vote screen or pop-up shows it to them. Tested in
`patch_vote_alerts_test.sql` and `voteNudge.test.ts`.
