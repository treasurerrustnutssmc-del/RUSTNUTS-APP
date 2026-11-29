# Polls in the chats, with locked answers (29 Nov 2026)

Jeff, 29 Nov 2026: "can we add the ability to create polls inside the chats where the options cant be
changed or added too?"
Bounded work. Claude approved this design (standing rule since 24 Oct); Jeff can veto.
Casual chat polls only. The club's formal votes (patch votes, meetings: votes, vote_electors,
vote_ballots) stay exactly as they are and share nothing with this.

## What a member sees
- In any chat they can post in, a poll button next to the photo and GIF buttons opens **New poll**:
  a question, two to ten answers (an "Add an answer" row until ten), and a switch "Members can pick more
  than one". A line says plainly: "Once it's posted, nobody can change the question or the answers, or add
  answers. Not even you."
- The poll goes in the chat as its own message: the question, then each answer as a row with a bar,
  the count and a tick on what you picked. Tap an answer to vote; tap it again to take your vote back; on
  a one-answer poll, tapping another answer moves your vote. Under it: "7 voted · Pick one" (or
  "Pick any"), and "Who voted" opens a page listing each answer with the names.
- Votes are named, like Messenger's polls: anyone in the chat can see who picked what.
- Whoever started the poll, or anyone who moderates that chat, can **End poll** (from the message's
  actions, with a confirm). An ended poll keeps its results, shows "Poll ended", and takes no more votes.
  It can't be reopened.
- Removing the poll's message (its author or a moderator, as for any message) takes the poll and its
  votes away with it. Reports, blocking, pins and replies work as for any message.
- The poll message's words are "📊 " and the question, so the push ("Wes: 📊 Brekkie where?"), the
  chat list, Catch me up, reports and app builds from before polls all read sensibly.

## Rules (same words in `src/domain/chatPolls.ts` and the database)
- Starting: whoever can post in the chat (`postProblem`'s rules: readers of the chat, not someone
  blocked in a private chat, not a closed topic, club rules agreed). Then:
  question 1 to 200 characters; 2 to 10 answers; each answer 1 to 80 characters; no two answers the
  same (ignoring case and spaces at the ends).
- **Locked**, enforced by the database, not just the app:
  - members can only read the poll tables (no insert, update or delete);
  - a trigger refuses any change to a poll's question, its one-or-many setting, or its chat, and
    refuses reopening an ended poll;
  - a trigger refuses any change to an answer, and refuses a new answer except while the poll itself is
    being made (same transaction).
  - So the only ways in are `start_poll`, `vote_poll` and `end_poll`.
- Voting: anyone who can read the chat (same as reacting), while the poll's message is still there and
  the poll hasn't ended. `vote_poll(message, answers[])` sets your whole choice at once; an empty list
  takes your vote back. One-answer polls take at most one. Every answer must be one of that poll's.
- Ending: the starter, or whoever moderates the chat (`can_moderate`), once.
- People you've blocked still count in the totals, but their names are left out of your Who voted list
  (the app only knows who you've blocked, not who blocked you).
- Delete my account takes the member's poll votes too, like their reactions.
- One vote change at a time per poll (the database locks the poll row), so two quick taps can't leave
  two answers on a one-answer poll.

## Shipping
- SQL `supabase/migrations/20271040000000_chat_polls.sql` (3 tables, 3 triggers, 3 functions, a
  tidy-up when a poll's message is removed). One run.
- OTA for the app. No native build. Until the SQL is in, the poll button says polls aren't switched on
  yet, and messages load as before.
- Order: SQL first or OTA first both work.
