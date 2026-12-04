# Easier app feedback

Bounded next-build design, 4 December 2026. The member needs one place to request a feature or explain how an existing feature could work better. Jeff needs to see which one they mean when he reviews it in the existing app-team inbox.

## From Me to a request

Keep the current Me quick button in place. Label it **App feedback** with the short second line **Ideas or issues**. Under Me › Help, and in the existing Family Me row, keep **Feedback and issues** and use **Request a feature, suggest an improvement or report a problem.** Both open the existing Feedback screen. Keep both stack registrations and the Board and notification destinations.

Start with **What would you like to do?** and four wrapping radio choices in this order. Start with none selected. Show one multiline field, with its visible label following the choice. Allow someone to start typing before choosing. The form has one contextual line, **Where in the app? (optional)**, and one optional photo. A member can send by choosing an intent and writing one sentence.

| Choice | Detail field label | Stored kind | First line of stored body | Detail budget |
| --- | --- | --- | --- | --- |
| Request a feature | What would you like the app to do? | `idea` | Feature request | 984 |
| Improve a feature | What could work better? | `idea` | Feature improvement | 980 |
| Report a problem | What went wrong? | `bug` | Member’s own words | 1,000 |
| Other | What would you like to tell us? | `other` | Member’s own words | 1,000 |

Before a choice, label the field **Your feedback**. Introduce the audience once with **The club’s app team can read and reply to your feedback.** Keep the existing app version, build and device line above the action. Use **Add a screenshot (optional)**, **Remove screenshot**, and **Send feedback**. The review/demo build previews a picked picture and explains **Screenshots are previews only in this demo.** Its reports remain in the local demo session.

Use the existing Screen, Card, Choices, Field and Button patterns and theme. The choices wrap, expose radio state and use a 48-point minimum touch height. Allow the full text of the Help subtitle, form prompts and status messages to wrap at large text sizes. Keep one primary action in the form. Reach it by scrolling with the keyboard open.

## What the reviewer receives

For both suggestion choices save a human-readable heading, one newline, then the trimmed words. A keeper would see the following report.

```text
Feature improvement
Show the starting suburb beside each ride in the calendar.
```

Measure the trimmed detail with the same JavaScript string-length convention as existing app validation. Compute the budget from the heading including its newline and the existing 1,000-unit limit. Show **N of LIMIT** for the member's words. Switching choices preserves the entire draft, optional location and photo. When the budget shrinks below the draft length, show **Shorten your feedback by N characters.** (singular for one), keep all the text and let the member edit. Reject a blank or whitespace-only detail before adding the heading. Keep the 60-unit location, 600-unit reply and five submissions per member per rolling 24 hours.

The existing keeper card and member card display the full body verbatim. Keep the existing kind and status chips, order, open count and latest reply. Old ideas, even ones beginning with similar words, retain their original body and kind. The heading is for readers. It never decides a filter, category, recipient or permission.

## Submit and follow up

Clear the submitted draft only after confirmed success and only if it is still the draft that was sent. Keep newer edits if the member started revising while the request was in flight. On confirmed live success say **Sent to the app team. You can check the status and any reply in Your feedback.** In demo say **Saved in this demo. You can find it in Your feedback.** Clear stale success when starting a new draft. A failure preserves the draft and photo for that member. If the send result is uncertain, say **We couldn’t confirm whether it was sent. Check Your feedback before sending again.** Provide a **Refresh feedback** action for an uncertain result or a history-load error. A history refresh error after a confirmed send is shown with history. Checking the list never resubmits.

Title the existing member list **Your feedback**. Show only the signed-in member’s own rows here, including for a keeper. Explain the empty state with **Your feedback, its status and any reply will appear here.** A status-only change is valid, and a later reply replaces the previous reply. Board › Website and app › App feedback continues to show the existing authorised inventory and reviewer actions. In the reply field use **They can read your reply in Your feedback.** A server acceptance confirms submission. It makes no promise about push delivery, how soon someone will review it or whether the feature will be built.

## Account and draft ownership

Keep draft text, photo, notices and picker/send completions local to one mounted form and one approved account session. A sign-out, persona or mode switch, replacement session for the same member, or loss of approval retires the old draft. A routine token refresh for the same session keeps the draft. Use a synchronous operation guard for double taps, including a Send tap while a picker is outstanding. Picker cancellation leaves existing words intact. A retained handler must never transfer the old draft or publish a late result to a later form.

Live sending must capture the initiating member and session before any media or authentication await. Use an initiating-session bearer and a checked fetch boundary for upload, submit and eligible failed-upload cleanup. Use the current sender’s folder in the private bucket. After a boundary change suppress stale reads, refreshes and notices. An already dispatched operation can finish for its original actor. If cleanup cannot run with that actor, leave the private object to the existing lifecycle. Demo sends are local and must never construct the live client. The source audit identifies the existing identity producers and compatible transport.

## Approaches and confirmed audience

The recommended approach uses the current `idea` payload because the reviewer's task is to read the distinction. It works with deployed clients and the existing database, including push previews built from the report body. A typed request/improvement discriminator would enable reliable filtering and counts, but would need a compatible database rollout and read/write support for older clients and legacy ideas. Those capabilities have no current consumer.

On 4 December Jeff confirmed the shared keeper inbox: Treasurer, National Chairman and National Secretary should all be able to review and respond, with the existing notification preferences. He currently holds two of those positions and wants the responsibility shared. No Jeff-only restriction is requested. The existing source already deduplicates new-feedback outbox entries by member and report, so holding multiple eligible seats does not enqueue duplicate member alerts. No hosted recipient list, phone delivery or live role assignment was verified for this design. The work fits inside the existing feedback flow, with no new destination or public suggestions list.
