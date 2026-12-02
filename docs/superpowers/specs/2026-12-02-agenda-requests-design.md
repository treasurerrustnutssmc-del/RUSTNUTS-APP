# Ask for an agenda item

Jeff, 2 Dec 2026: "can we also add a area a member can ask for an item to be added to the agenda for a meeting?"

Bounded work. It builds on the meetings that already exist (Club business › a meeting › Agenda).

## What a member does

On a meeting they can see that's still to come (not cancelled), a member taps **Ask for an agenda item**,
writes what they want discussed (up to 80 characters) and, if they like, a few words of detail (up to 500),
and sends it. Their requests for that meeting show under the agenda with where they're at:

- **Waiting**: the board hasn't answered. They can take it back while it's waiting.
- **On the agenda**: the board added it.
- **Not this time**: the board declined it, with the board's reason if one was given.

Who can ask: approved members who can see the meeting, except Family (they have no club rights).
Board and NEC meetings are only seen by the board, who edit the agenda themselves, so in practice
it's general, special and AGM meetings. Three waiting requests per member per meeting at most.

## What the board does

Whoever runs the meeting (the chapter's board, or the NEC for whole-club meetings: the same people who
can edit it) sees **Asked for by members** on the meeting, each with who asked, the item and details.

- **Add to agenda** puts it at the end of the agenda, with "Raised by <road name>." and the details
  as the item's notes. The board can then move or reword it with Edit meeting, as with any item.
- **Decline** with an optional reason (up to 300 characters).

Only before the meeting starts can an item be added; after that it can only be declined.
The meeting's row in Coming up shows how many requests are waiting, for those who run it.

## Who hears

- A new request: the scope's Secretary (chapter Secretary, or NEC Secretary for whole-club meetings),
  or everyone who runs the meeting when no Secretary is seated. Their "approvals" setting, like join
  requests. Not the asker. Tapping opens the meeting.
- An answer: the member who asked, always (it's their own request). Tapping opens the meeting.

## Where the rules live

- `src/domain/agendaRequests.ts`: the rules and words, used by the demo and by the app before it asks.
- `supabase/migrations/20271080000000_agenda_requests.sql`: table `agenda_requests` (row-level
  security: your own, or the meeting's runners), `ask_agenda_item`, `withdraw_agenda_item`,
  `answer_agenda_item`, `list_agenda_requests`, and the two push triggers. Same order and words.
- `src/data/agendaRequests.tsx`: one store, demo or live, like app feedback.
- Account deletion: requests go with the member (`on delete cascade` plus the forget trigger).
