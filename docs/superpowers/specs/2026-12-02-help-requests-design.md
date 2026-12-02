# Help requests and offers

Approved bounded slice, 02/12/2026. Root approved the design under Jeff's standing self-approval rule; Jeff can veto. Implements full-dream ledger C/D06. This is an extension of Help, not a new club module.

## Existing coverage and choice

`src/domain/social/help.ts` and `src/screens/help.tsx` already provide a durable skills directory (including tools and trailers), members who can help, trusted mechanics and vouches. `src/domain/social/swap.ts` already has Wanted parts and Found/Back on actions. `src/domain/rideInTogether.ts` coordinates meeting before an official ride. None tracks a general, time-limited request or offer through its outcome.

Add **Requests and offers** inside **Help and mechanics**. Keep the skills and mechanics sections, with a quiet shortcut to existing **Swap and sell** for wanted parts. Adding temporary availability to each skill profile was rejected because it cannot describe a particular job or its resolution. A second directory or loan marketplace would duplicate existing work and expand this slice unnecessarily.

## Member flow and visual design

Operate mode, using existing Stencilled on Steel tokens, typography and primitives. From Help, **Requests and offers** opens a list with **Open** and **My posts**, category filters and a single red **Post a request or offer** action. Rows show Need a hand / Can help, title, category, owner, audience and an explicit expiry date. My posts also shows Answered, Closed and Expired records; a removed post remains visible only to its owner with a removal notice and no reopening action.

Categories: **Skill**, **Tools**, **Trailer or ute**, **Lift**. A skill post may choose one existing help skill. Parts remain in Swap and sell, linked from the form without silently creating a listing. Lift copy says **Arrange the lift privately with the member.** It does not make an official ride, dispatch help, book the Rusty Bus or promise transport.

The form has Need a hand / Can help; category; title (80 characters); details (1,000); optional suburb or area (60); optional existing skill for Skill posts; audience **My chapter** or **Whole club**; and **Open until** (DD/MM/YYYY, Melbourne). No photo upload, precise-location field, phone field or new contact store. Plain text may describe the job; the area hint asks for a suburb or public meeting area.

Default expiry is seven Melbourne calendar days from today. A date from today through 90 calendar days ahead is valid; the post remains open until the start of the following Melbourne day. Every post expires. Reopening requires a newly valid expiry date, defaulting to seven days ahead. UI shows **Open until DD/MM/YYYY (Melbourne)**; expired posts never remain in Open because a background cleanup job did not run.

Owner detail actions: **Edit**, **Mark answered** (requests) / **Mark taken up** (offers), **Close**, and **Reopen** when answered, closed or expired. A fresh expiry is part of reopening. Answered/taken-up and closed are explicit stored states; Expired is derived only for an open record whose end day passed. Edit does not implicitly reopen. The owner can close an expired post; marking answered after expiry is allowed to record what happened. Removed posts cannot be edited, answered or reopened. Use inline error/busy states and two-tap ConfirmButton for Close/Take down; no pop-up dialogs.

Other readers get **Message [name]** only when existing `directProblem` permits a private chat. This opens the chat with no composed or sent message. Otherwise show **View member**, preserving profile/phone visibility and the actual private-chat restriction. Reporting reuses ReportBox and the existing board queue; an open report hides the post from its reporter. Board removal keeps the record and closes associated reports by the existing moderation workflow.

All actions are at least 44pt; useful text at least 13pt. Filter chips and owner buttons wrap at 320px and 390px. Status is written, never colour alone. A list row is one clear accessible label; form labels remain visible; disabled/busy states and inline refusal text are explicit. The 390x844 and 320px preview must show long titles, an empty list, an expired own post and a rejected contact action.

## Audience and safety contract

Only approved non-Family members can read or post, including existing approved Introduced/Legacy access; private-message rules remain stricter. The author must still be an approved non-Family member for other readers to see the post. Both block directions hide posts, names and counts. The caller's identity comes from authentication, never input. New and edited content requires current posting-rules consent.

Audience is whole club or the author's own chapter at save time. A chapter ID is stored explicitly, not inferred from the author's later location. No arbitrary other-chapter audience can be written. The approved owner can still read their own history after moving chapters, but must pick a currently permitted audience when editing or reopening. Ordinary board authority does not bypass the post audience or block filters. Existing authorised moderators may see a reported snapshot and remove its source through the existing report queue; this grants no new general read access.

Closed/answered/expired content remains readable by otherwise eligible readers through an existing detail link and by the owner in My posts; it is absent from Open. Removed content is absent from ordinary readers and contact actions. A suspended, deleted or Family owner is not disclosed to other members. Expiry, permission, blocks and report-hidden state are checked on reads, direct-ID opens and writes, not just in screen filters. No alerts, external search, emergency dispatch, public website projection or cross-club sharing are added.

## Data and interfaces

One `help_posts` table owns `id`, `owner_id`, `kind` (request/offer), `category`, optional `skill`, `title`, `details`, optional `area`, nullable `audience_chapter_id` (null = whole club), `expires_on` (date), `status` (open/answered/closed), `created_at`, `opened_at`, `updated_at`, latest `answered_at`, latest `closed_at`, `taken_down_at` and `taken_down_by`. Reopening updates opened_at and status; it retains the record, original creation time and previous outcome timestamps. This is retained post history, not a new immutable audit ledger. Owner deletion uses existing account-removal conventions: the account-delete trigger removes that owner’s help posts because the existing member row is anonymized rather than deleted. Existing private moderation snapshots retain their current policy; deletion is not blocked.

`src/domain/social/helpPosts.ts` defines the model, input, audience/read checks, validation, derived status and owner transition rules using an injected clock. `src/data/social/helpPostsApi.ts` maps live rows and RPC arguments. Extend the existing Social context/providers; do not add another root provider.

Read with a bounded server page (30 by default, maximum 100), exact matching total and a composite `(opened_at,id)` descending cursor. Query contract: scope Open/My posts, optional category, cursor; no filter of just the loaded first page. The database applies audience/blocks/reporter hiding before counts and cursor. My posts includes retained owner history. Demo uses the same filter/order/page contract. Detail reads recheck current access. Client replaces stale page results when viewer/filter changes and clears prior content on viewer change. Owner actions refresh the current list/detail.

RPC-only mutations: save, set owner status/reopen, take down; row locks validate owner/current state and current membership. Direct table writes are revoked; RLS protects any table read. The same migration extends existing `help_post` report-kind support, source snapshot and resolution; existing report kinds and privileges remain unchanged. No notification trigger is added.

## Acceptance and verification

- Fixed clock: 02/12/2026 in Melbourne, expiry today remains open until the next local midnight; exact boundary becomes expired. Include summer/winter offset and calendar-day validation; 90 days accepted, 91 refused, invalid dates refused.
- Approved member, Introduced, Legacy, Family, pending, suspended, absent owner; own/chapter/other chapter; owner chapter move; both block directions; no hidden identity, content or count leak, including direct ID and guessed report IDs.
- Owner-only save/answer/close/reopen; other member and board cannot resolve for the owner; board can remove through existing authority. Removed content cannot reopen. Closing never deletes. Reopening preserves original creation/outcome history and requires a valid expiry/audience.
- Current posting-rules consent, Unicode character limits, skill/category mismatch, whitespace, contact refusal for Introduced and blocked members; no automatic chat send.
- Exact count and stable composite pagination across equal timestamps; filter/viewer changes cannot show a stale response. My posts includes expired/answered/closed history. Report hides immediately for reporter and remains in existing board moderation.
- Focused Node tests, SQL on an isolated synthetic database, shared demo/SQL parity cases, typecheck/lint, independent review, and root's demo/live phone-size check. Native-device checks remain explicitly unverified until run.

## Ownership and sequencing

Rusty-avatar worker owns new help-post domain/tests, API/tests, screen/tests, this spec/plan and reserved `20271101110000_help_requests.sql` plus its SQL test. After root unfreezes shared files, narrowly extend Social providers/actions/context, Help entry, report mappings, navigator/types and product/design descriptions. Coordinate parity/SQL-runner registration with root. Do not change gallery, app config, dependencies, brand assets, official ride/Bus permissions, global member records or public website APIs. Local synthetic work only; no commits, deployments, hosted mutations or messages to members.
