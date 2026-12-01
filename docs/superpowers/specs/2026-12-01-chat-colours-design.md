# Chat colours by area (1 Dec 2026)

**Ask (Jeff, 1 Dec 2026):** colour the chats with the ride colour key, so West chats are the West colour, North chats the North colour, and whole-club chats their own colour. Anything to do with the NEC is gold. On the question of whole-club chats (the Rides key already uses red for West and white for Rustnuts), Jeff answered **grey**.

**Size:** bounded. One app rule, one small database change, one screen section.

## Which colour each chat wears

| Chat | Colour |
|---|---|
| Chapter chat, big table | its chapter's ride colour (North blue, West red); a chapter with no ride colour is whole club |
| Ride chat | its ride's colour (Rustnuts rides are whole-club grey in chats) |
| Whole club, Family, All boards, Ride and Charity committees | whole-club grey `#9A979E` |
| NEC | NEC gold `#C9A227` |
| Group | the colour the board picked, or Automatic: one chapter's people = that chapter, a mix = whole club |
| Topic | its chat's colour |
| Private chat | none (the person's initials) |

Whole-club grey is lighter than Non-Nuts grey (`#55555A`) so the two never match. Both new colours carry an ink icon at over 6:1.

## Where it shows

- Chat list: the icon square is filled with the colour, and a 4px stripe runs down the row's left edge.
- Group info: a **Group colour** row of chips (Automatic, Whole club, North, West, Supported, Non-Nuts). Board members and the NEC (the people who run groups) pick; everyone else sees which colour it is.

## Rules and data

- `src/domain/chatArea.ts`: `chatArea()` works the colour out; `setGroupAreaProblem()` mirrors the database.
- `supabase/migrations/20271060000000_chat_colours.sql`: `conversations.area` (a `ride_category`, null = Automatic), `public.set_group_area(chat, area)` for group runners in the group, and `chat_list()` carries `area`.
- Before the paste is live, the app treats every group as Automatic.
