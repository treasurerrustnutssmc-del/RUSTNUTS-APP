# Edit a chat message, for 5 minutes after sending (1 Dec 2026)

Jeff, 1 Dec 2026: "Can we add an edit message option with a 5 minute time limit?"
Bounded work. Claude approved this design (standing rule since 24 Oct); Jeff can veto.

## What a member sees
- Tap one of your own messages. For 5 minutes after you sent it, the actions show **Edit** next to
  Reply. After 5 minutes it's gone (Remove my message stays, as now).
- Edit puts the message's words in the message box, with a bar above it: "Editing your message ·
  until 9:42 pm" and an X to stop editing (whatever you'd been typing before comes back). While editing,
  the photo, camera, poll, GIF and voice buttons step aside: an edit changes the words only. The send
  button becomes a tick ("Save edit").
- The edited message shows **edited** in small type at its foot (with the time when the time shows),
  for everyone, in every chat: whole club, chapters, boards, rides, groups, topics, private chats, the
  Family chat. VoiceOver says "edited" too.
- Saving after the 5 minutes are up is refused with "Messages can only be edited for 5 minutes after
  sending." and the words stay in the box, so nothing typed is lost.

## Rules (same words in `src/domain/chat.ts` `editProblem` and `public.edit_message`)
In this order, like the other chat actions:
1. Signed in, can use the chats, the message exists, you can read its chat (the chat's own refusal),
   and it hasn't been removed ("That message was removed.").
2. Only your own: "You can only edit your own messages." Moderators can't edit anyone else's words
   (they can still remove them).
3. "A poll can’t be edited." (its question and answers are locked) and "A voice note can’t be edited."
4. Within 5 minutes of sending, by the database's clock: "Messages can only be edited for 5 minutes
   after sending."
5. As for sending: not to someone blocked either way in a private chat ("You can’t message them."),
   not in a closed topic.
6. The new words: "Write something or add a photo." when it would leave the message empty (a photo
   message can lose its caption, a words-only one can't lose its words); "Keep it under 4,000
   characters."
Saving the same words changes nothing (no "edited" mark).

## Database (`supabase/migrations/20271070000000_chat_edit.sql`)
- `messages.edited_at timestamptz` (null until edited).
- `public.edit_message(p_message uuid, p_body text)`, security definer, for signed-in users only:
  checks the above, then sets `body`, `edited_at` and `updated_at` (so phones hear it through the live
  feed, like reactions and removals). Members still can't write to `messages` directly.
- Reports keep what was said when it was reported (message_reports.body), so editing doesn't hide
  anything from the moderators.
- An edit doesn't send a new notification, and tags added in an edit don't ring anyone (the push goes
  out once, on sending). Pushes already sent show the old words.

## App
- `Message.editedAt` (undefined while the club's database doesn't have edits yet: the Edit action
  stays hidden until the SQL is in, so the SQL and the app update can go in either order).
- `chat.edit(messageId, body)` in both the demo and the live chats; demo rules mirror the database's,
  with shared parity cases in `supabase/tests/parity.json` (fixture messages can say `minutesAgo`).

## Shipping
One SQL run (then a read-only check), merge, production OTA update. No native build.
