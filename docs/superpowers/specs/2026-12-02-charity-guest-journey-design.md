# Charity visitors, ride meet-ups and a familiar face

**Status:** source-audited design proposal, 2 December 2026. Architectural extension; no product code, live access change, form activation, attendee data or messaging is authorised by this document. Root coordinates the independent builder review and presents the design to Jeff before implementation. The existing solicitor/declaration draft remains separate.

## Outcome and supplied requirements

A person who knows nobody in the club can install the app for one charity ride, understand the event, book the right places, find where to go, complete their own event declaration, and recognize the person meeting them. They can use a guest-welcoming meet-up and optionally request a buddy without applying for club membership. Jeff also wants an optional picture of the buddy and their bike so newcomers know whom to look for.

The experience must make membership optional, show only approved event information, retain private member-only meet-ups, and grant no member-directory or club-chat access. Host/contact, time, guests-welcome wording, a simple meet-up RSVP, and event-specific updates are required. Buddy name, portrait, bike photo/description and contact are separate event permissions, never an automatic export of a private profile, bike registration, phone or emergency contact.

**Mode and visual authority:** Operate. Reuse PRODUCT.md, DESIGN.md, the approved Rustnuts artwork and existing mobile components. The guest's job is to arrive confidently; do not lead with membership administration, rank terminology or a legal form.

## Current behavior: verified from source

| Surface | Evidence | Consequence for a total outsider |
|---|---|---|
| Welcome | `src/screens/public.tsx:43-66` describes a members' app; primary **Sign in**, secondary **Charity ride sign-in**, separate **Ask to join**. | A guest door exists, but its label sounds like authentication or an arrival task rather than event discovery. |
| Unknown-email login | `src/navigation/RootNavigator.tsx:370-385`; `src/screens/public.tsx:114-211,326-333`. | Completing ordinary email sign-in without a member record routes to **Ask to join**. No visible charity escape is offered on that screen. A charity visitor must not be forced down this path. |
| Pending / Introduced | `src/domain/access.ts:92-99`; `src/screens/public.tsx:493-546`. | Pending membership requires board approval. Introduced is a membership status, not a temporary charity guest identity. |
| Guest navigation | `src/navigation/RootNavigator.tsx:657-658`; `src/domain/participationLinks.ts`. | GuestCharity and RideParticipation are available outside the membership branches. A supported charity link identifies a ride only; the server still decides visibility. |
| Guest discovery | `src/screens/guestCharity.tsx:13-68`; `supabase/migrations/20271090000000_ride_participation.sql:264-278`. | The list contains only public charity rides with an enabled, current declaration form. Closing or invalidating the form removes the event from discovery, even when a visitor still needs event information. |
| Guest detail / booking | `src/screens/guestCharity.tsx:71-117`. | Title, date and location are shown. Start time, cause/about, public contact, meeting options, buddy and updates are absent. The form books a rider and optional passenger; helpers have no corresponding app choice. |
| Existing public event information | `src/domain/websiteSignups.ts:52-66`; `public_charity_rides()` in `20270710000000_website_charity_signups.sql`. | Cause, about, time, helper jobs, closing date and capacity already have a public projection. Reuse it rather than copying the private Ride object. Align publication checks with the stricter guest participation gate. |
| Booking response / recovery | `src/data/guestBooking.ts`; `siteApi.ts:418-445`; `20270790000000_chatgpt_audit_fixes.sql:124-129`. | Success is only `{ok:true}` and the screen's success state is in memory. Repeat email is deliberately refused, not overwritten. A lost response or app restart has no self-service booking receipt; the current remedy is contact the club. Older specs describing overwrite are stale. |
| Declaration / privacy | `src/domain/participationContract.ts`; `src/screens/rideParticipation.tsx:52-81,214-235`; `src/data/rideParticipationApi.ts`. | Separate rider, passenger and guardian declarations and minimal receipt recovery already exist. Booking, payment, declaration and arrival are explicitly distinct. Contact, registration and emergency details remain restricted to the authorised desk. |
| Ride in together | `src/screens/rideInTogether.tsx`; `src/domain/rideInTogether.ts`; `20271101010000_ride_in_together.sql:1-77`. | Host, public meeting place, departure, join/leave, cancellation and retry logic exist. All reads/writes require approved membership. A place being public does **not** mean its offer or attendance list is public. Only hosts see all member attendees. |
| Buddy / photos | `src/domain/types.ts:51-115`; `src/domain/social/builds.ts`; `20270415000400_build_threads.sql:34-64`. | No buddy-assignment model, member portrait or bike-image field exists. Garage build posts have private project-bike photos; their storage permissions must not be widened or reused as guest consent. |

Source audit only: no real guest, member or charity record was loaded or changed. The existing local focused participation, links, pending recovery, charity API and meet-up tests passed **47/47**. They verify existing behavior, not the proposed journey. No native outsider walkthrough is claimed.

## Approaches

1. **Copy and information only:** rename the guest door, reuse the public charity feed and show the ride desk contact. Smallest improvement, but it does not deliver meet-up RSVP, a recognizable assigned buddy or dependable return access.
2. **Recommended: an event guest area beside membership:** reuse charity events, reservations, declarations and member ride-ins; add a deliberately published guest projection, a limited guest pass and optional buddy assignment. This meets the request without turning guests into members.
3. **Separate guest social accounts and chat:** persistent profiles, messaging and cross-event friend/buddy features. More account management, moderation and private-data exposure than this task needs; defer.

Recommendation is an engineering/design proposal under the standing self-approval rule, not a claim that Jeff has approved every implementation detail below.

## Visitor journey

1. **Choose a purpose.** Welcome offers **Join a charity ride** and **Member sign in**, with **Interested in joining the club?** kept separate. Public guest routes also have a visible escape from SignIn, Join and Pending so an accidental login does not trap someone. Preserve any selected event through navigation; no automatic application, member row or approval request.
2. **Choose the event.** Show explicitly published, guest-enabled charity rides independently of declaration readiness. A shared event link opens the same event page in the installed app or public web experience; retain existing accepted links. No store install or account is required to read the public page.
3. **Understand the day.** The event page leads with cause, date, explicit local time/timezone (or All day), public start place, host organisation, a short approved description, booking availability and the ride desk contact. Clearly distinguish the official start from an earlier ride-in meet-up. Only explicitly published text is allowed; never show private notes, crew lists, membership labels or contact fields by joining onto member tables.
4. **Reserve places.** Reuse the existing charity capacity transaction. Offer **Book a bike** (rider plus optional passenger), **I am already included in a booking**, and existing configured helper jobs when offered. Describe exactly who is counted. Selecting a meet-up or buddy never reserves another ride place. A passenger's separate declaration does not create another booking.
5. **Return to my ride.** A successful reservation gives a non-identifying reference and limited event pass. **My charity ride** shows booking state, selected meet-up, buddy request/assignment, updates and the declaration entry. Older website reservations are not claimed merely by typing an email: use organiser-assisted recovery until a separately designed verified-email recovery exists.
6. **Meet and ride in.** The page offers **Meet here and ride in together** only when an organiser has approved an offered point for guests. Show host's chosen event name, public place, meet/departure time, contact route and **Guests welcome**. **Meet you there** / **Leave this meet-up** is an event-pass RSVP. Make clear that this is separate from the official ride booking and briefing. No guest can create public offers in the first version.
7. **Find a familiar face.** **First time? Ask for a buddy** is optional. Say **Requested — not assigned yet**, then show an actual assignment only after the volunteer accepts. The card shows the chosen event name, opt-in portrait, bike photo/description, where/time to meet and event contact. Without photos, show a useful description and the ride desk fallback; do not invent a portrait or imply an unavailable buddy is assigned.
8. **Complete the existing declaration.** Show **Complete your ride sign-in** when its current form is open, or a precise unavailable/not-open message. Keep the existing per-person/guardian flow and receipt. Booking, payment, declaration and arrival remain separate states. Never mark a declaration accepted from a booking, meet-up RSVP or buddy assignment.
9. **Arrive and finish.** Show public arrival instructions and a fixed-purpose **I'm here** / **I need help finding the group** request to the assigned buddy or desk. Do not report attendance automatically from GPS, opening the app or signing a form. Optional club-interest information comes after the event tasks, never as a requirement.

## Minimal architecture and authority

### Public event projection

Reuse the charity event and publication fields. A guest event must satisfy the existing conservative guest boundary: charity guest sign-ups enabled **and** either a public-feed ride or an explicitly website-published app ride. `guestsWelcome` is descriptive and never authorises access by itself. The guest projection contains only reviewed public event fields and status. Declaration availability is a separate property/API, not the event's existence.

Add a small versioned guest-information record only for missing public content such as desk contact, arrival instructions and event notices. Existing `runsCharity` authority manages this record. A changed/cancelled event shows an explicit latest status rather than an apparently empty list. If publication is withdrawn, public reads stop; holders of existing event passes retain only a minimal closure/cancellation notice and desk contact, not any newly private ride details. Server status always wins over a cached card.

### Event pass, booking and consent

Extend the **new-booking** path with a versioned reference/pass contract. Before submission, the client creates a cryptographically random 256-bit, event-scoped bearer capability and a stable request ID; the server stores only the capability digest and returns a non-identifying reference. Bind retries to that same capability and payload so a lost response can be checked without asking the server to recover plaintext from a hash. Keep the secret out of public URLs, logs and analytics. The public ride ID is not a credential. The pass can read/change only its own guest meet-up RSVP, buddy request and event contact requests. It does not reveal a participant roster, legal declaration, emergency details, payments or member data.

Create the reservation, idempotency key and pass atomically under existing capacity locks; retries with the same request return the same result, while changed payloads are refused. Existing website booking clients retain their existing response and duplicate-email protections. Do not infer ownership from a matching email, name, receipt reference or device ID. A declared passenger can obtain a limited guest-service pass without creating another reservation; the UI describes booking inclusion as self-reported until the desk confirms it.

For the first version, lost booking/pass recovery goes through the published desk contact. A verified-email recovery flow is a later addition, not ordinary membership login. No names, declarations, child details or contact forms are persisted on shared devices. Offer explicit **Remember this ride on this device** and **Forget this ride**; persistent credential storage must pass a platform security review before the remember option ships. If that is not available, use session-only credentials and clearly explain reference/desk recovery. Do not silently add a native storage dependency or claim the existing minimal declaration receipt token grants these new powers.

### Guest-welcoming meet-ups: extend, do not duplicate

Keep `private.ride_in_offers` and the member APIs private and unchanged by default. Add an explicit, versioned **guest publication** linked to an existing offer: organiser approval, host acceptance, selected public name/place/time/contact and open/withdrawn state. Publication is separate from the host's original members-only post. No historical offer becomes public when this feature is installed. Editing approved public details requires a new reviewed publication; cancellation/withdrawal immediately closes guest joins and emits an event update.

A separate guest-attendance relation links a publication to an event-pass identity, with unique/idempotent joins and leave operations. It does not populate the member-ID attendance relation or create member RSVPs. Reuse departure, cancellation, ride cutoff and lock rules. Organisers and the assigned host see only a chosen guest display name/party count and deliberately shared contact needs; other guests see their own RSVP, never a list of people or children. Original member-only offers and their attendance stay invisible to guests.

### Buddy card and contact

An approved adult volunteer explicitly opts into a **specific event**, picks the name guests may see, uploads one portrait and optionally one bike photo plus a short bike description, previews the guest card, and accepts assignment. Organisers assign only consenting volunteers, respecting an explicit availability/capacity value. A buddy request is optional and does not promise availability. A cancelled assignment removes the old card and returns to the desk fallback; it never silently selects someone else.

Publish the card only to the assigned guest/guardian's event pass, the volunteer and the authorised organisers. Public meet-up listings can expose the approved host name but not automatically the buddy photos. No navigation to MemberDetail, private garage, phone, address, plate, licence or emergency contacts is provided.

Member/Bike records currently have no dedicated identity photos. Add narrowly scoped event-buddy media and consent records rather than changing global profiles. Reuse existing picker/resizing/upload primitives where appropriate, but use a separate private bucket and endpoint-issued short-lived media URLs after event/assignment checks. A volunteer may explicitly choose to copy an existing photo; never expose its original private storage path. Strip metadata, validate media server-side, and provide crop/replace controls with a reminder to exclude plates, home addresses and uninvolved people. Show names/descriptions as text so photographs are not the sole means of recognition.

First-version contact is the published ride desk channel plus limited event requests (**I'm here**, **Running late**, **Please contact me**) to the assigned buddy/organiser. Optional adult callback contact is collected for that request with explicit sharing text. No direct access to a member's stored private phone and no club-chat membership. Free-text guest-to-member chat, automated matching and public buddy directories are out of scope. A child is represented through the adult guardian's pass; no child-to-buddy private contact channel.

### Event updates

One event-specific notice feed carries approved time/place changes, meet-up cancellations, buddy reassignment and arrival instructions. Existing ride cancellation/postponement is projected into a guest-safe notice without copying private notes. Update timestamps and **Last checked** are visible; refresh on focus/foreground and pull-to-refresh. A failure retains a clearly marked older copy and disables stale joins/requests rather than inventing success.

The initial complete guest journey includes this in-app feed and the published desk contact. Optional push delivery is a separately enabled part of the same feature: ask **Updates for this ride** only after the person chooses a ride, then request OS permission. Guest devices/subscriptions must be event-pass scoped, separate from the current member-ID device/outbox tables, and never subscribe to club chat. Denial leaves the feed usable. Lock-screen text is generic, with no guest names, child information, contact details or declarations. No production messages are sent during implementation or tests.

## State, privacy and lifecycle rules

- Public visitors read only approved event information and guest-approved meet-up details. They cannot enumerate event passes, assignments, guest attendance or private member records.
- A pass holder sees their own guest-service state. A host sees the minimum operational guest roster for their accepted published offer; a buddy sees only their accepted assignments. Existing charity organisers retain desk authority. Hosts/buddies do not gain declaration, emergency or finance access from those roles.
- Form closed, booking full, meet-up full/closed, buddy unavailable, event moved, cancelled, withdrawn, offline, permission denied, shared-device finish and lost-response retry are distinct states with a desk fallback. No indefinite spinner or silent empty success.
- No location tracking, rider ranking, facial recognition or inference from photographs. No automatic linking to membership, documents, photos, private rides or club chats.
- Proposed operational expiry: new guest-service actions close at the event's end; assignment media/contact access expires within 24 hours afterward, or earlier on withdrawal. The exact purge policy for new guest-service records must be recorded before activation. Existing booking/declaration/incident retention is unchanged and remains with the separate approved policy/legal work.
- Media revocation prevents issuing further URLs immediately; already-issued signed URLs have a short documented maximum lifetime. Do not promise instant deletion from a recipient's screenshots or downloads.

## Delivery slices and proof

1. **Public journey:** clearer guest entry/escape paths; event discovery separate from declarations; complete approved event details/contact/status; correct time/all-day states and existing booking/helper actions. No access expansion or new legal wording.
2. **My event and meet-up:** atomic booking receipt/pass, safe return/forget/recovery, approved publication over existing ride-ins, guest RSVP and event notices. Preserve old clients and member-only meet-ups.
3. **Buddy:** volunteer opt-in, selected name/media, preview/consent, assignment, protected card and limited contact requests. No default publication or automatic assignment.
4. **Delivery and rollout:** independent review of each slice; optional event push only after separate permission, device and delivery tests. Publication/activation remains a reviewed action, not a consequence of merging code.

Before code, the builder should verify the proposed pass storage and publication model against existing auth/cache/hosting constraints, write a task plan and enumerate API/schema contracts. Before shipping, app/domain and SQL parity must prove guest/host/buddy/organiser/stranger boundaries, no information disclosure by guessed IDs, media revocation, cancellation races, same-request retry and capacity concurrency. Old website clients and old native clients must retain their contracts.

Phone verification at 390×844 and 320px, plus native iOS/Android: a total outsider can discover/book without signing into membership; an accidentally signed-in outsider can escape the application; closed declarations do not hide public event information; one bike/passenger is not double counted; a private meet-up never appears; an approved point can be joined/left; a requested buddy is not presented as assigned; an assigned buddy is recognizable from consented person/bike images; revoked photos disappear within the documented URL lifetime; updates remain available when push is declined; and shared-device signers leave no private form details behind. Test screen-reader labels, larger text, long names, missing photos and offline recovery.

## Decisions to confirm before activation

The recommended boundaries above can be built and reviewed with synthetic data. Jeff/organisers still select the real event's public desk contact, approve which meet-ups welcome guests, recruit and obtain opt-in media from actual buddies, choose availability/capacity, and approve the new operational retention/notification settings. The separate solicitor/declaration work controls legal wording. No new legal assurance or coverage claim is supplied here.
