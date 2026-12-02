<!-- impeccable:product-schema 1 -->

# Rustnuts SMC app

Facts come from Jeff (founder, National Chairman and treasurer) unless marked *(inferred)*. Inferred lines are Claude's reading of the club and the build so far; Jeff can veto any of them.

## Platform

adaptive

One Expo codebase ships to Android and iPhone through the stores (public on the App Store and Google Play from launch day, Australia only, under the club's organisation accounts), with a web build used for previews. Day to day the app is built and tried on Android first, because Jeff works from a Samsung Galaxy S25 Ultra; neither store goes first at launch.

## Users

- **Members of Rustnuts SMC**, a social motorcycle club in Melbourne with two chapters, West and North. There are about 30 people on the roster: Full members, Nomads, FNGs (prospects), Supporters, Family, and Legacy (members who left in good standing). They open the app to see who's riding, when, and where, and to answer whether they're coming.
- **The board and officers**: presidents, VPs, sergeants-at-arms, secretaries, road captains, tail gunners and the ride committee. They also approve people, set ranks, appoint positions, and later lock routes and run ride briefings. Admin stays in the background, so members open the app for the fun stuff.
- **People applying to join** (Introduced). They see the public face of the club and apply, and see nothing members-only until they're approved.
- **Guests at a published charity event** can book without a club account. A private event pass shows their own booking and guest meet-ups explicitly offered by a current member host and approved by a charity organiser. A host may separately consent to a portrait, bike photo and chosen bike description for booked guests; an organiser approves that exact version. Removing photos keeps the meet-up and its attendance intact. Meet-up attendance stays separate from the ride declaration, payment and arrival. Remembering the pass is optional on a personal native device; web passes last only for the current session. One-to-one buddy assignment remains a separate increment.
- *(inferred)* Most use is on a phone, often outdoors at a servo or beside the bike, in bright light, sometimes with gloves on and in a hurry before kick-off.

## Product Purpose

The club's private members' app, developed by Jeff Ostler. Jeff retains the rights he owns in the original application software. The [root licence](LICENSE) grants Rustnuts Social Motorcycle Club Incorporated permanent, non-exclusive use for club purposes without a licence fee, including source copies, modification and replacement maintainers. Third-party licences, club branding and documents, member-content rights and personal-information responsibilities remain separate. Jeff controls the main app build and will maintain it while he is able; the club may choose anyone to maintain its implementation at any time. Jeff may build and license separate versions using his own software rights for other clubs without reducing Rustnuts' rights or his maintenance undertaking; club assets and member information are excluded. Jeff confirms that the club chairman, sitting presidents and treasurers signed the agreement and assignment. The repository's [detailed agreement](docs/licensing/CLUB-SOFTWARE-LICENCE.md) and assignment texts are review drafts to reconcile with the signed originals, which were not supplied for this review. The root grant does not depend on signing new documents. The [licensing record](docs/licensing/README.md) preserves valid earlier permissions and records unresolved ownership and historical MIT questions. It holds who's who (ranks, chapters, positions, bikes, emergency contacts), lets the board approve and manage members, and runs the ride calendar with RSVPs, fed from the same calendar as the club website. Stage 2 adds ride roles, locked GPX routes handed off to OsmAnd or MyRoute, briefing cards, Road Rules sign-off and booking the Rusty Bus. Success means members use it as *the* place the club lives, and the board stops running the club out of spreadsheets and group chats. Nobody in the club sees it until launch day, the day both stores approve; nothing is held back for a later reveal (Jeff, 14/11/2026).

## Positioning

It is built for this one club and nobody else. It knows the club's real ranks (Introduced → FNG → Full, with Nomad and Legacy), its real positions and chapters, its website calendar's colour key, its trademarked artwork and its typeface. A generic club or event app couldn't truthfully claim that.

## Operating Context

- **Chapters:** West and North. The NEC (El Jefe, plus the two chapter presidents) sits above both.
- **Ride calendar:** comes from the club website's Ride Calendar (www.rustnutssmc.com.au, largely built by Dysco). Its colour key is North, West, Rustnuts (whole club), Supported Club Rides and Non-Nuts.
- **Member records:** the roster started as chapter spreadsheets and was loaded silently. A member's record links to them the first time they sign in with their email.
- **The member disc:** the round MEMBER patch is earned at Full membership, and Nomads keep it. It sits in its Chapter Compass Ring (constitution v4 6.5): a red W for West, a red N for North, and all four letters red (National) for El Jefe as National Chairman only. Everyone else, Presidents and NEC officers included, wears their own chapter.
- **The Rusty Bus:** the club van, used for charity rides and vehicle recovery.
- **Times:** dates are shown DD/MM/YYYY. Times are Melbourne time.

## Capabilities and Constraints

- **Catch-ups:** approved non-Family members can suggest coffee, shed sessions or other informal plans for their chapter or the whole club. Members answer In, Maybe or Can’t make it. The host can edit or cancel; once another member answers, the time and place stay fixed even if that answer is cleared. Plans close at their end time and cancelled plans stay in Mine. Existing blocks and reporting apply; respondent names are visible only to the host. Catch-ups create no official ride obligations or automatic alerts.
- **Sharing to an album:** incoming phone photos and videos can go to one explicitly chosen ride album, with shared text used as a caption only by choice and website permission initially off. Per-file preparation/upload failures can be retried; an unconfirmed submission retains its exact batch so checking it cannot publish duplicates. Foreground sessions survive navigation and temporary account changes for the original approved account. App termination and native share-extension delivery still need installed-build testing; this is not a durable background upload queue.
- **My plans:** approved non-Family members can see their own Going/Maybe rides, crew duties and open assigned jobs under Me. Cancelled rides remain labelled, and a declined RSVP with a remaining crew duty is flagged. Existing ride, job and calendar controls remain authoritative; the view creates no new commitments, reminders or public sharing.

- **Private Saved:** members keep references to routes, chat messages, documents, readable pictures/videos and swap listings under Me. Current source access is checked whenever Saved is read or an item is opened; deleted or inaccessible items show no old text and can be removed. Family can save only sources they already have permission to read, including their readable Family attachments. Documents open the current version with its current signing controls, then allow deliberate historical reading. Sold listings remain readable while the source is available. Saved is private, sends no alerts and does not change source permissions.
- **Do this again:** ride managers can start a new draft from a current or past ride. A new date/time is required; route and stops are separate optional choices, old stop times are cleared and website publication starts off. People, RSVPs, bookings, crew, briefings and approvals are never copied. An uncertain submission can retry the same request without creating a second ride.
- **Ride preparation:** authorised ride organisers can review existing crew, route, planned stops and current briefing reads in one private view. Existing permissions and edit destinations remain authoritative. Cancelled and past rides are references; refresh errors or stale cached data do not show a misleading current checklist. There is no readiness score or safety certification.
- **Built so far:** sign-in by emailed code; member profiles, bikes, regos and emergency contacts; approvals, ranks, hiatus, Legacy and positions; a claimable roster; the ride calendar and RSVPs, synced every 15 minutes.
- **Stage 5 (meetings and votes):** board and general meetings with agendas, minutes that members read as a draft once the meeting's held and the board then confirms; action items; votes by the board or patched members, with quorum, majority, two-thirds or unanimous, secret ballots and the chair's casting vote on a tie. Patch votes start from Manage member. The rules follow the constitution (v4, Final Club Edition, 25 Oct 2026, in the project files under `reference/`): draft minutes within 7 days, quorum a third of voters (51% for the NEC; a board needs a majority and at least three), Nomads off chapter votes, one NEC vote per chapter, a chair who may cast or let a tie fall (never on a vote about a member: that tie is lost, 10.7), a national vote counts only with voters from at least 51% of the chapters (10.6), the National Secretary and Auditor are seated by the Chairman after a two-thirds NEC vote about them for that seat (11.6, 11.8), and a patch vote needs every Full Member's yes. A vote stays open at most 60 days (inferred).
- **Stage 5B (treasurer):** each chapter and the Club keep their own fund. The treasurer (or the National Chairman or Secretary) records money in and out under the club's payment codes; spending waits for two approvals from the fund's board (the sitting Presidents for the Club fund), never the person being paid, before it's paid (13.3). Mistakes are voided, never deleted. Confirmed fee payments go in with one tap. The monthly Treasurer's Report is worked out from the ledger and presented to members, who read it from Me (13.8). The board approves each fund's budget with a carried vote (13.4), and the National Auditor can read every fund (11.8). The Treasurer's Report for a meeting covers any period inside a financial year, like Jeff's October 2026 report: cash position, each fund's movement, month by month, a read-out for the meeting, receipts and payments, the treasurer's notes and the checks. It shares as a PDF and, once presented, every member reads it from Me.
- **Access rules:** these live in `src/domain/access.ts` and are mirrored by row-level security. Every approved member, Legacy included, sees the same members-only areas.
- **No pop-up dialogs.** The web preview can't show them, so anything destructive uses a two-tap confirm.
- **Navigation:** state-based React Navigation. No URL routing on the web build.
- **No messages to members** (emails, invites, pushes) until the app is finished.
- **Live ride location** (not built yet): ride day only, opt-in, switches itself off, nothing kept.
- **Store listings:** the copy is written. Google Play's is saved in Play Console; the App Store's is drafted and goes in once the club's Apple account exists.
- **The website's "Get the app" section** goes live on launch day, with the invites (Jeff, 14/11/2026).

## Brand Commitments

- **Wordmark and logo:** the RUSTNUTS stencil wordmark and the EST 2019 logo are the club's trademarks. The club uses the logo with the Australian flag, so the app does too. Always use the real artwork in `assets/`. Never retype "RUSTNUTS" in a lookalike font, never redraw it and never recolour it.
- **Typeface:** Rustnuts Stencil (a heavier, renamed Stardos Stencil under the OFL licence) is the club's typeface. Use it as much as possible: titles, headings, names, buttons, tabs, chips, badges, numbers and dates. Use the plain body font only for running sentences, typed input and fine print.
- **Member disc:** shown only on Full members and Nomads.
- **Flannel:** an accent only (welcome, waiting screen, Home greeting, the disc moment).
- **Icons:** the app icon is the skull mascot on black.
- **Voice:** plain Australian English, short and direct. Club words are used as the club uses them (FNG, patch, Nomad, El Jefe).
- **Imagery:** don't use the group photo of the men.

## Evidence on Hand

- **Brand files:**
  - `assets/logo.png` (the logo with the flag)
  - `assets/member-disc-west.png`, `-north.png` and `-national.png` (the compass patches), and `assets/member-disc.png` (no chapter letter, for a chapter without its own patch yet)
  - `assets/skull.png` and the app icons
  - `assets/flannel.jpg`
  - `assets/fonts/RustnutsStencil-Regular.ttf` with `OFL.txt`
  - Brand originals in the project files under `brand/`.
- **Demo data:** the demo build uses made-up members and rides (`src/data/demoData.ts`). The real roster is live in the database only.
- **No quotes from members, testimonials or photos of rides yet.** Don't invent them.

## Product Principles

1. **The club's own, not a template.** Every rank, role, colour and word is the club's real one. When in doubt, use what the club already says and shows.
2. **Members first, admin out of the way.** The things a rider opens the app for come first. Board tools are there for those who hold the positions, and quiet for everyone else.
3. **Private by default.** What's members-only stays members-only, live location is opt-in and short-lived, and nothing goes out to anyone without Jeff's yes.
4. **Quick to read beside the bike** *(inferred)*. Big targets, high contrast and the answer up top, because it gets used in a hurry, outdoors, on a phone.
5. **Earned marks stay earned.** The disc, the patch and the ranks mean something in the club, and the app never hands them out loosely.

## Accessibility & Inclusion

- **Touch and contrast:** touch targets of at least 44pt, and text contrast of at least 4.5:1 (3:1 for large stencil headings). Every ride colour pair already passes.
- **Screen readers:** each list row reads as one clear label.
- *(inferred)* Expect older eyes and bright sunlight. Don't go below 13pt for anything a member needs to read, and never carry meaning by colour alone. Ride colours always come with their name.

## Members and Money (Stage 4)

- **Check-ins:** a chapter's board (or the NEC for whole-club rides) opens a check-in at a meeting or ride and holds up a QR code with a six-character code under it. Members and introduced applicants scan it or type the code. The board can tick people off by hand, on the day or afterwards.
- **The way in:** an introduced applicant's three months, two meetings and one member ride are counted from the day they asked, and shown to them and their board. The board records its vote when it approves or declines.
- **FNG reviews:** at 6, 9 and 12 months, then every 3 months. Patching someone in needs nine months and a carried patch vote of the chapter's Full Members, not the board's tally. Not continuing makes them a Supporter. Carrying on past twelve months adds a one-off continuation fee of half the Full fee (Jeff, 25 Oct 2026). Only Full members pay a yearly fee; everyone else is free.
- **Constitution v4 (25 Oct 2026):** the rules follow v4, the Final Club Edition (`reference/` in the project files; audit in `docs/superpowers/specs/2026-10-25-constitution-v4-audit.md`). Only Full and Nomad members hold positions, Nomads only Non-Board ones; learner permit riders can't be FNGs; only the NEC brings someone back to Full or Nomad; meetings need 7 days' notice (14 for an Annual Chapter Meeting, a National Club meeting or the Association AGM). Family is an app-only status with no Club rights.
- **Fees (Jeff, 24 and 25 Oct 2026):** the chapter board sets the amounts for each club year, which runs from one AGM to the next (the AGM date is recorded by the National Chairman or Secretary; 1 August is assumed until it is). A full year is $360. Someone patched in partway through pays for the whole months left, to the nearest dollar. The treasurer's books stay on the financial year (1 July to 30 June). Members on hiatus don't pay. The treasurer, or the National Chairman or Secretary, raises the year's fees, records and confirms payments, and issues receipts (W26-0001). Members pay by PayID or bank transfer and tap "I've paid this"; nothing is charged by card.
- **Privacy:** a member's charges are seen by them and their chapter's board. The board's vote count and note on a decision are the board's only.
- **Reminders** are in the app only (Home and Me). No emails or pushes to members.

## Stage 3 (lane B): chat and photos

- **Chats:** the whole club, each chapter, each chapter's big table (its board), the NEC, the ride and charity committees, one chat per ride, and private chats between two people. Facebook Messenger is what the club uses now; this replaces it.
- **Who sees what:** approved members see the whole-club chat, their own chapter's chat and ride chats. Board, NEC and committee chats are for the people who sit on them. People who might join (Introduced) get the whole-club and ride chats only, and no private chats until they're FNGs.
- **Banter matters:** photos, videos, GIFs (GIPHY) and link cards are first-class. Replies, reactions, pins (moderators), reports and blocks are in.
- **Photos:** a club-wide photo feed (never private chats) and a ride wall for each ride, built from the photos posted in its chat.
- **Ride comms** (open-mic voice while riding, big connect and disconnect buttons) is Stage 6, not this stage.

## The club shop (in-app merch ordering, 1 Nov 2026)

- **Why:** members order club gear (Member, Family, Better with you, R U OK) from the Merch tab instead of only through Discord `/buy`. Both feed Chris's Make.com pipeline, which numbers the order (RSMC#…) and emails a pro forma invoice with the club's bank details; Chris fulfils it. Spec: `docs/superpowers/specs/2026-11-01-in-app-merch-ordering-design.md`.
- **Who orders what:** Member = Full and Nomad; Family = Family members plus Full and Nomad; the rest any approved member; Legacy nothing. Family-view accounts don't see the shop yet.
- **For a member:** **Club shop** at the top of the Merch tab lists the designs they may order (from the lowest price). A design shows its garments with sizes, colours and how many; **Add to cart** keeps up to 10 lines. **Checkout** takes the email and mobile for the invoice, then **Ship to me** (address prefilled from their profile, "Save for next time") or **Collect at the next club meeting**, with the items, shipping from the app's table and "Your invoice is the final word on the total." **Send order** sends it; if Make doesn't answer, the order is kept and the shop sends it on. **Your shop orders** lists their orders with status (Held, Sent, Paid, Posted, Collected, Cancelled); an order shows its lines, delivery, total and, while it waits for payment, the club's bank details with the invoice's order number as the reference. They can cancel while it's Held or Sent, and reply to the invoice email to tell the shop. Bank transfer only. Discord orders don't show in the app.
- **For the people who run the shop:** **Run the club shop** at the top of the Merch tab (the NEC Chair and Secretary, the Presidents and Treasurers, and anyone they name as a shop runner, Chris). Orders by queue: not sent to Make (send again), waiting for payment, paid (mark posted or collected), done. The catalogue editor (designs with who may order them, garments with price, sizes, colours, on or off sale), the shipping table (a copy of Make's, so the cart can show a total) and naming shop runners (seat holders only).
- **For the treasurer:** on a sent order, **Mark paid** with the day and the amount received (the app's total filled in): one CR-005 line in the Club fund. Nobody marks their own order paid.

## Stage 7: social extras

- **Why:** the small reasons to open the app on a day with no ride. Design in `docs/superpowers/specs/2026-10-27-social-extras-design.md`, built one piece at a time.
- **Shout-outs:** birthdays and patch anniversaries this week, on Home. Birthdays are opt-in from Me and keep the day and month only, never the year. Anniversaries are for members who are Full or Nomad now, from one year patched. "Say g'day" opens a private chat; the app never posts for anyone.
- **On this day:** photos and videos posted on today's date in earlier years, on Home, by the photo feed's rules (group chats you can read, never private chats, nothing removed, nobody you've blocked).
- **Help and mechanics (Who can help):** on the Members tab. Members say what they can lend a hand with (servicing, tyres, electrics and so on) from Me; pick a skill to see who can help, your own chapter first. Below that, the club's trusted mechanics: anyone approved can add a workshop, whoever added it or the board can change it or take it off the list, and members tap "I've used them" so the list shows who's been there. Nothing is ever deleted.
- **Requests and offers:** inside Help and mechanics, members post a specific request or offer for a skill, tools, a trailer/ute or a lift, to their own chapter or the whole club. Posts expire after their chosen Melbourne day (seven days ahead by default, up to 90). The owner marks it answered/taken up, closes it or reopens it with a fresh date; My posts keeps the history. Contact follows existing private-chat and profile rules and sends nothing automatically. Lift arrangements are agreed privately. Reports use the existing board queue; both block directions and current membership apply. Wanted parts remain in Swap and sell. These posts are member-private and are not published on the website.
- **Swap and sell:** on the Members tab. Approved members list parts and gear for sale (whole dollars), to swap, free, or wanted, with up to six photos. Open listings newest first, with filters, and what sold in the last 30 days below. "Message the seller" opens a private chat; the app never writes the message. The seller changes it, marks it sold (or found) and back on; the seller or the board takes it down, and it's kept, never deleted. Nothing from anyone you've blocked, and a suspended seller's listings disappear.
- **Garage builds:** on the Members tab. The owner of a project bike (switched on in their garage) posts updates with words and up to four photos; members follow the most recently updated builds first and can message the owner. No comments. The poster or the board takes an update down, and it's kept. A bike that stops being a project keeps its thread to look back on.
- **History and hall of fame:** on the Members tab, in the Chapters card. A timeline of the club's story, oldest first, headed by its founding (from the founder positions), and a hall of fame: founders, honours (life members, awards, a member or someone typed in), and past office holders from ended positions. Any board member or the NEC adds, changes and takes off entries and honours (kept, archived); every approved member reads them.
- **Bragging rights:** on the Members tab. The club's yearly awards (ride of the year, best photo, best breakdown story, or any name the board gives). The board or NEC opens an award with a kind (a ride, a photo or a story), the year it covers and two closing days. Members nominate up to three things each while nominations are open (club rides from that year that have been ridden, a titled photo, or a titled story), then vote once each, never for their own, changeable until voting closes. Counts stay hidden until it closes; then the most votes win (ties share). Withdrawn nominations and awards taken off are kept, hidden.
- **Invites to and from other clubs:** on the Rides tab (Other clubs). Any member passes on an invite another club gave us (the event, its day, where, details, and whether it's for West, North or the whole club). The board or Ride Committee of that chapter (any chapter's for the whole club, or the NEC) answers for the club: going or not, and if going, whether it goes on the club calendar as a Supported Club Ride or a Non-Nuts Event; once the event shows up in Rides, they link it so members answer on the ride. From one of the club's own rides, its managers invite another club and record their reply (coming, how many bikes). The app keeps a list of other clubs (name, town, how to reach them). Nothing is sent from the app: invitations and replies are text the member shares themselves, and they never mention the app.
- **Voice notes:** in any chat. With nothing typed, the send button is a microphone: one tap records (no holding, so it works in gloves), up to two minutes, then send or bin it. A voice note goes on its own, with no words or photos. It plays in the chat, and the chat list, pinned bar and replies call it "Voice note". Voice notes stay out of Photos, ride walls and On this day. Needs a new phone build (a new native module); the demo has one, spoken by a computer voice.
- **Badges:** on Me and each member's page (approved members, who already see who came to what). Worked out from check-ins, nothing stored or posted: club rides (first, 10, 25, 50, 100), Big 4s that counted for them (first, 4, 10), kilometres on the routes of those rides (1,000 to 25,000), and the states and territories those routes went through (two, three, five, every one). States are read against simplified borders, so a ride hugging a border can be a few kilometres out.

## Who sees what, and who acts (Jeff's launch-audit decisions, 29 Oct 2026)

- **National roles see every chapter, act in their own:** the National Chairman, the National Secretary and the sitting Presidents read every chapter's board records (private details, emergency contacts, regos, conduct, 5.5 notices, attendance, board chats, board meetings and draft minutes, votes, draft merch and orders). Only a chapter's own board acts there: approving and declining applicants, changing a member's status, giving notices, recording conduct and setting hearings, excusing and marking attendance, Big 4 waivers, running check-ins, opening and editing its meetings and votes, publishing its documents, putting up its merch and deciding its orders, moderating its chats, seating people and ending terms (8.2, 12.3). National powers stay national: Big 4s, national votes, bringing someone back to Full or Nomad (5.6), Road Rules, audits, proposals and contributions. Jeff holds a seat on both boards, so nothing changes for him; Roger reads North's records but can't act in North.
- **Open proposals and contributions are board and NEC business:** a new-chapter proposal shows to chapter boards, the national roles, whoever put it forward and the named founders until it's decided or withdrawn (12.1); a national contribution shows to the boards and the national roles until settled (13.6). Then everyone sees them.
- **Attendance and sign-ups are the member's and the board's:** meeting check-ins are read by the member, their chapter board (with the national roles) and the Auditor; ride check-ins stay every member's, because badges and ride walls are built on them. Who's coming to a ride's hub, and who's signed up for a charity ride, is read by the member (their own), the ride's organisers and the boards for their own chapter's members; everyone still sees the numbers (riders, pillions, beds, places left).

## Attendance rules, Big 4 rides, terms and the card (28 Oct 2026)

- **Big 4 rides:** the NEC (the Chair, a Chapter President, or the National Secretary) marks a club, North or West ride as a Big 4 ahead of time, for the whole club or one chapter (5.11). It can't be added or taken off once the ride's day has come.
- **Meeting kinds:** a meeting check-in is opened as a monthly meeting, a special or annual meeting, or another event, so the right ones count (5.2, 5.4).
- **Where you stand:** Full Members see their monthly meetings against 80% and their Big 4 rides against two; Nomads two in three and one Big 4; FNGs half of the monthly meetings and half of the Big 4 rides since their trial began (the 4.6 list, Jeff's pick of 29 Oct 2026; other rides and events don't count). Only activities that had a check-in count. The member, their chapter board (with the national roles) and the National Auditor see it; other members see the badges, not the counts (Jeff, 29 Oct 2026). The board's Attendance screen lists the chapter, Behind first. It never changes anyone's status: that's still the board's decision after the 14-day notice (5.5).
- **Excused:** the member's chapter board can excuse them from one check-in with a reason (work, family, health, injury, distance). It drops out of their count. Only the member, their chapter board (with the national roles) and, for check-in excusals, the National Auditor see the reason.
- **Before a Big 4:** members see whether they've made two of the last three meetings (5.4); Supporters see they can't join (5.8). It's shown, not enforced, for now.
- **Terms:** each position shows when its term ends (two years; the National Auditor twelve months; terms recorded before 1 August 2026 run from then, 17.6). The Board screen lists terms that have ended or end within 60 days. Re-elected means end the term and appoint again.
- **Membership card:** on Me, with the real logo, name, status, chapter, member since, patched (Full and Nomad, with the disc), the club year and whether this year's dues are paid.

## Family view (29 Oct 2026)

- **Who:** Family is an app-only status for partners and grown-up kids, with no Club rights (5.8). Like everyone in the app, they're 18 or over: the join form asks every applicant to say so (Jeff, 3 Nov 2026, for Google Play's 18+ audience). The club is family-oriented (1.3, 1.4), so family get a small view of their own.
- **What they see:** four tabs. Home (a welcome, the next three rides, the club links), Chat (only the Family chat, the one club chat members share with Family, where they read and post; added 3 Nov 2026), Rides (the calendar the website shows: when, where from, notes and the colour key, with no answers, crew, routes or briefings, and no Going button) and Me (their profile, emergency contacts for when they're on the back of a bike, a Family membership card with no disc or dues, the club links).
- **What they don't:** the directory and phones, the other chats, the photo feed and ride walls, the board, meetings and votes, attendance, fees and the books, conduct, merch, documents, Road Rules sign-off, the Rusty Bus, live ride and the social extras. The database enforces it; members still see family in the directory, and can't open a private chat with them.
- Specs: `docs/superpowers/specs/2026-10-29-family-view-design.md` and `docs/superpowers/specs/2026-11-03-family-chat-design.md`.

## Ask the club (31 Oct 2026)

- **What:** an assistant on its own screen, opened from the Ask the club quick button on Me, for approved members (not Family). It answers questions about the constitution, the Road Rules, the ride calendar, the Rusty Bus and the member's own fees in plain words, citing clause numbers, and it can propose doing things: answer a ride, take or leave a crew spot, call a ride off or postponed, book or cancel the Rusty Bus, log its km or keys, post in a chat, and add a ride.
- **Nothing happens without a tap:** every action shows as a card checked with the app's own rules, and only runs when the member taps Confirm, as the member, so the database rules hold. Money, votes, statuses, positions, conduct and deleting are left to their own screens.
- **Adding a ride:** ride runners get a ready-filled Google Calendar entry on the Rustnuts Rides calendar to save; anyone else's ride idea goes to their chapter's Road Captain (or President) as a private message.
- **Cost and limits:** Claude Opus 5.5 through the club's own Anthropic account, 15 questions a member a day, and a US$20 monthly budget kept by the database, after which it rests until next month. Questions and answers aren't kept by the club.
- **Switched off until launch:** its quick button on Me shows only once the `assistant_on` setting is true. The demo has a small scripted version that never touches the network.
- Spec: `docs/superpowers/specs/2026-10-31-club-assistant-design.md`.
