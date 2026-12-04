# Daily tools: existing features and remaining scope

4 December 2026. Read-only source audit for D09, U05 and G06, while archive corrections and the independent D08 rules unit proceed. This is a scope correction, not another feature or a live-service claim.

## Already present

| Member capability | Current source | Boundary |
| --- | --- | --- |
| My plans | `src/screens/myPlans.tsx`, `src/domain/myPlans.ts` | Going/Maybe rides, crew duties and meeting actions, with links to ride jobs, catch-ups, service tasks and loans. |
| Personal ride calendar subscription | `src/screens/rideCalendar.tsx`, `src/data/calendarLinkApi.ts`, `src/domain/calendarFeedLinks.ts` | Existing Google, Outlook and Apple subscription/share options for Going rides, plus deliberate link replacement. This must not be rebuilt as a missing feature. |
| Calendar backend and file | `supabase/migrations/20271020000000_personal_ride_calendar.sql`, `supabase/functions/calendar-feed/index.ts`, `supabase/functions/_shared/rideCalendarFeed.ts` | Private bearer link to Going rides, cancellations and trip legs. External calendars choose their refresh time. It does not include Maybe rides, service tasks or all other commitments. |
| Ride and acting reminders | `src/data/reminders.tsx`, `src/domain/notifications.ts` | Existing phone scheduling for Going rides two hours before, or at 7 am Melbourne time for all-day rides; acting-stint reminders seven days and one day before. Current preferences/sounds apply. |
| Service and loan-return lists | `src/screens/serviceReminders.tsx` and the dated service/loan verification records | Existing in-app task/due views. These increments did not add automatic push delivery. |
| Quiet chat hours | `src/screens/quietChatHours.tsx`, `src/domain/quietChatHours.ts`, `supabase/migrations/20271101260000_quiet_chat_hours.sql` | Optional daily Melbourne-time silence for chat notifications and tags. Quiet chat is not a photo/activity digest. |
| Controlled document library | `src/screens/documents.tsx`, `src/domain/documents.ts` | Existing document authority, dated approval/commencement, versions, correction by a new version, review cycles, sign-off and Find in this document. Reuse this system and its current access checks. |
| Club links and help | `src/screens/clubLinks.tsx`, `src/domain/clubLinks.ts`, `src/screens/help.tsx`, `src/screens/helpPosts.tsx` | Existing official external links, member skills/mechanics and expiring help requests/offers. They are not a general dated member-tip library. External link destinations were not revalidated in this audit. |

`Me` and `My plans` already link to the actual `RideCalendar` stack registration. Existing calendar test files cover link construction, token replies and calendar HTTP/rendering behavior. The canonical database runner includes `calendar_feed_test.sql`; both canonical jobs passed at `75d97e6` in run `47241880528`. This audit adds no new test or requalification of installed calendar applications.

## Remaining implementation decisions

- D09: add only the chosen reminder gaps against existing sources and preferences. A separate calendar export for other commitment types would require its own precise scope; the Going-rides subscription is already implemented.
- U05: optional photo/activity digests remain a distinct increment. A bounded search of current app, Edge Function and migration source found no photo/activity/daily/weekly digest implementation. Existing chat stacks, mute and quiet hours are not evidence of that feature.
- Keep every new reminder/digest optional. Define eligible source, current permission, timing, cancellation and duplicate prevention before adding delivery. Do not enable a schedule or send a message during source work.
- G06: the controlled document library already has versions, dated approval, review and correction controls. The remaining gap is a permitted combined entry/search surface and dated member tips/references with their own attribution/correction status. A bounded exact-word source search found no general knowledge-shelf implementation. Design must distinguish member advice from controlled rules, reuse existing readers and permissions, and define the new content lifecycle before source changes. It must not rebuild the document system or quietly add a public publishing surface.

Hosted migration/function state, actual notification delivery, installed calendar refresh, platform permissions and source access after account changes remain separate release checks. The connected Supabase project list did not expose Rustnuts during this turn; no live calendar link or member notification was requested.

Further bounded source scoping: `src/domain/siteNews.ts` and `src/data/siteNews.tsx` implement board-published public website news, reused on Home; public news shows the newest five currently valid notices. These are distinct from `src/domain/notices.ts` and `src/screens/notices.tsx`, which contain private attendance/dues status proceedings and must not be treated as general club activity for a photo/activity digest. No U05 design, schedule or new delivery behavior is approved by this observation.


## U05 photo-digest source boundary

Further read-only inspection at committed64a8f70:

- `private.gallery_search_groups()` and `club_photos_search()` have their latest definitions in `20271101080000_gallery_search.sql`. They already combine direct Gallery uploads with photo/video posts from readable non-direct chats. Direct chats and their child chats, removed posts/media and caller-blocked uploaders are excluded. The existing album list/count/cover derives from the same permitted groups.
- These helpers use the current authenticated caller and `private.can_read_chat`, which delegates to the current chat policy. A background service cannot safely reuse the caller helper as though its service identity were the member. Any future worker projection needs an explicit actor-authorized contract and parity with the existing source, including chapter/board/committee chat changes and erasure. No fake user JWT or widening of gallery permission is implied.
- Website consent/publication is a different flow from member gallery access. A personal digest must not treat website approval as a requirement for already permitted private member photos, or as permission to disclose other material.
- Existing `NotificationPrefs` and `notificationsApi.ts` save ride reminders, ride changes, new rides, approvals, sound, chat and tag preferences with backward-compatible RPC arities. A new photo choice must not be silently dropped by that older-backend fallback or changed by an old client saving unrelated settings. D09's separately guarded explicit choice/save pattern is a reviewed dependency to evaluate once its final correction is accepted.
- Existing Gallery search is query/year/ride/author plus grouped cursor. It has no bounded since/until window. A new digest cannot claim to enumerate a week by repeatedly searching a moving unbounded feed or using only the first60items. Define a stable bounded period and a current-permission landing state, with limits, expired-link behavior and no private content embedded in notification data.

Root's proposal for later design is default Off and an optional weekly photo/video roundup using the existing notification worker. Daily activity summaries, email, direct-message summaries and a duplicate schedule are not implied by U05's photo-digest requirement. The authored spec must state the frequency/window, opt-in boundary, current eligibility, recipient deduplication/expiry and old-client behavior before implementation. This is scoping only; no migration is reserved, preference is set, schedule is enabled or notification is sent. Existing urgent/ride/vote and D09 behavior must remain qualified independently.

### Source correction and design progress at6aa0403

The latest `private.gallery_search_groups()` definition is actually in `20271101200000_gallery_removal_requests.sql:621`; the earlier reference to the080000 search migration is superseded for this helper. Root verified both declarations in the actual migration chain. The new definition includes current Gallery removal-request visibility. The existing background `private.member_can_read_chat` in `20270301000500_chat_push.sql:30` temporarily changes the request subject; the proposed U05 implementation must instead use an explicit recipient projection and compare it against canonical authenticated access in shared SQL fixtures.

The original catalogue U05 row is personal categories, quiet hours, photo digest and important event changes (`2026-12-02-full-dream-build-ledger.md:165`). It does not require a new general text-activity or email digest. The architectural weekly photo/video proposal now exists in its isolated plan workspace and is undergoing independent buildability review. Monday evening, first-full-week consent and bounded generic keyed delivery are proposed design choices; no source or migration is yet authorised by this audit.

## G06 source seams for the remaining knowledge shelf

Further read-only inspection at6aa0403 found the following existing contracts. These are inputs to a later design, not a new content or publication policy.

- `readsDocument` and `libraryGroups` in `src/domain/documents.ts` already distinguish approved readers from pending applicants, who can read only the Registered Rules and Constitution. Preserve the current library and version reader rather than copying rule text into a new tips table.
- `inForce`, `shownVersion` and `documentBanner` already distinguish current, upcoming, awaiting and superseded versions. A combined result needs the exact version/source and this status; a search hit must never label an unapproved future version as the rules currently in force.
- `club_documents()` metadata deliberately omits document bodies. `toDocuments` puts only previously fetched version text back into the client cache. A local search over cached bodies cannot claim to search the full library. Its null-to-empty conversion also cannot prove a fresh empty authoritative result for a new combined search.
- Board files have their own reader/writer checks in `src/domain/boardFiles.ts`: board/NEC access is separate from ordinary document readership, and held versus acting duty affects writes. Any future combined search must filter by the actual source before counts, snippets or pagination and recheck before opening the file.
- The existing `Documents`/`Document` routes and approved member Help and mechanics surface can be reused. The latter is a directory of people and skills, not a dated advice library. Static club links are reference destinations; this inspection did not verify their current external content or licensing.
- Original G06 asks for a permitted shelf/search with source/date/correction status that distinguishes member advice from approved rules or verified technical guidance. Source attribution, publication/correction/withdrawal and identity erasure for new member tips still need an explicit design. No tip records, public publishing, search index or additional background service have been created.
