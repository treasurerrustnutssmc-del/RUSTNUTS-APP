# Multiple ride labels with stable chapter ownership

## Intent and approval

Architectural data change with a bounded UI. Jeff wants the existing ride buttons to allow combinations such as North + Whole club, without a wizard. He confirmed that supporting another club and welcoming non-members are separate concepts. Root approved this design on 2 December 2026 under the repository's self-approval rule; Jeff can veto. No live event update, database deployment, notification send or store submission is included.

The reported example is the existing Pre Xmas Pub Run on 5 December 2026. Root verified its public source as category North. This change must retain a single ride ID and its existing RSVPs; the app's calendar and Home should match all its selected labels.

## Approaches and choice

1. A `clubWide` flag is smallest but cannot represent a North-organised group supporting another club. It is insufficient for the clarified request.
2. Separate a new host foreign key from a new event type everywhere. This is conceptually clean but replaces the existing authority representation across crew, attendance, incidents, routes and existing app clients.
3. **Chosen:** keep `category` as the organising/permission category and add a canonical optional `labels` array plus an informational `guestsWelcome` flag. New helpers distinguish display/filter labels and external-event semantics from chapter authority. Legacy rows without labels mean their existing category only.

## Model and invariants

- Existing categories remain `north`, `west`, `club`, `supported`, `non_nuts`.
- At most one of North/West is the organising chapter. Selecting the other chapter replaces it; selection order never determines authority.
- Whole club may coexist with the organising chapter and an external-event label. Supported and Non-Nuts are alternative external-event labels, not synonyms for guests being welcome.
- The primary category is deterministic: North/West when selected, otherwise Whole club, otherwise Supported/Non-Nuts. It must agree with the stored category. Empty, duplicate, conflicting or inconsistent label arrays are refused with matching app/SQL rules.
- Missing labels preserve legacy semantics. SQL stores a nullable label array so old sync payloads can be distinguished from explicit new selections.
- `guestsWelcome` defaults false, is an explicit optional choice, and grants no account, guest-signup, attendance, RSVP or safety-policy rights.
- Ordinary edits from an old client preserve labels and guestsWelcome when the organising category is unchanged. An intentional category change without a labels payload falls back to the newly selected single category.
- Existing category-based manager checks remain authoritative. Both the old and new organising category are checked on edit. A West officer cannot take over a North ride by rearranging or adding labels.

## User experience

- Keep the existing ride form and its category buttons. Make them checked multi-select buttons with a short explanation of one organising chapter plus applicable ride labels.
- Add a distinct Guests welcome toggle with text that says existing guest/sign-in requirements still apply.
- Ride cards, details, Family view, albums, replay and assistant context display the selected labels. Host colour remains the primary colour; labels explain additional visibility.
- Calendar filters match any selected label, without duplicating the ride. Home's next ride follows the same helper. Live ride/comms matching also uses labels, but Supported still requires an explicit Going/Maybe RSVP.
- External-event semantics follow the external label, so adding North cannot make a Supported/Non-Nuts event eligible as a Big 4 or an outgoing club-owned invitation. Organising permissions remain tied to category.

## Source/consumer map

- Calendar/Home: `src/domain/rides.ts`, `src/screens/rides.tsx`; live Home/comms: `src/domain/liveRide.ts` and callers.
- Authority retained: `newRide.ts`, `crew.ts`, `attendance.ts`, `routes.ts`, `rideLegs.ts`, incident/check-in SQL and `private.manages_ride*`.
- Event-kind checks: `big4.ts`, `invites.ts`, their SQL functions, invite screen and Supported comms logic.
- Form/save/demo: `editRide.tsx`, `newRide.ts`, `rideActions.ts`, `rideLive.ts`, `LiveClubProvider.tsx`, `database.types.ts`, shared parity fixtures.
- Data adapters: `liveData.ts`, `chat/liveChat.ts`, social ride rows, `private.ride_json`, `family_rides` and `ride_calendar` (the latter already serializes complete ride rows).
- Feed import: `supabase/functions/_shared/ics.ts`, `syncRides.ts`, `apply_ride_sync`. Preserve takeover protection and original event keys.
- Display/export: ride badges, Family details, album swatches, assistant labels, replay labels, next-leg drafts, public rides and new-ride push audience. Personal subscribed calendars/reminders are RSVP-based and keep those rules.

## Import and public website compatibility

- Parse combined and repeated `Label:` lines, including HTML, plus all iCalendar CATEGORIES values at their existing precedence. Prefer complete explicit label sets at the highest available source; do not infer unknown hosts or guest permission from free text.
- Untagged events retain the established Non-Nuts fallback. Conflicting host/external labels fail that feed safely instead of silently assigning a host. A failed feed must not cancel existing rides.
- Sync keeps the same `(feed, UID, start)` identity and honours app takeovers. Older sync payloads preserve existing labels for an unchanged primary category; new payloads explicitly carry their complete labels.
- Preserve the `public_rides()` return signature for the existing website. Project a whole-club-labelled chapter ride to public category `club` so both chapter calendars show it. External labels project to their external category. Include only generated host/guest wording in public notes for app rides; never leak their private notes. Feed notes retain their existing public behavior.
- Add a distinct `save_ride_with_labels` RPC and keep the old nine-argument `save_ride` as a compatible wrapper. Do not create ambiguous overloads.

## Delivery and validation

- Reserved migration: `20271101020000_ride_club_visibility.sql`, after the current ride-in-together migration. Keep grants, empty search paths and approved-member checks explicit.
- Deployment order: migration, matching sync function, then compatible app update; confirm existing deployed clients can still save through the old RPC. This task only prepares those artifacts.
- Regression tests cover North + Whole club visible once to West/Home, deterministic host, denied cross-chapter edits, supported comms opt-in, legacy defaults/edits, combined feed labels, old/new sync payloads, website projections and private-note exclusion. Shared demo/database parity cases cover valid/invalid labelled saves.
- Root runs the official PostgreSQL suite and phone/browser visual verification. The implementation agent runs focused app tests, TypeScript and lint, records evidence and hands the diff to root for independent review.
- No new native API/dependency/configuration is planned; a native rebuild is not expected solely for these JS/SQL changes, subject to final runtime/release review.
