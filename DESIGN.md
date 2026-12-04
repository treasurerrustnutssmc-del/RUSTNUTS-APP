---
name: Rustnuts SMC
description: The club's own app. Ink and steel, bone text, club red, and the Rustnuts Stencil voice.
colors:
  ink: "#111010"
  ink-raised: "#171515"
  steel: "#2a2a2c"
  steel-high: "#353437"
  line: "rgba(244,241,234,0.10)"
  line-strong: "rgba(244,241,234,0.22)"
  bone: "#F4F1EA"
  bone-dim: "#d8d3c7"
  bone-mute: "#96928a"
  club-red: "#8C1C24"
  club-red-bright: "#B92632"
  red-text: "#F2666F"
  ok: "#7BC48F"
  warn: "#E9A83A"
  danger: "#F2666F"
  logo-plate: "#FFFFFF"
  ride-north: "#2B64A8"
  ride-west: "#8C1C24"
  ride-club: "#F4F1EA"
  ride-supported: "#2A7048"
  ride-non-nuts: "#55555A"
typography:
  display:
    fontFamily: "Rustnuts Stencil, Arial Black, sans-serif"
    fontSize: "34px"
    letterSpacing: "1.5px"
  headline:
    fontFamily: "Rustnuts Stencil, Arial Black, sans-serif"
    fontSize: "26px"
    letterSpacing: "1px"
  title:
    fontFamily: "Rustnuts Stencil, Arial Black, sans-serif"
    fontSize: "19px"
    letterSpacing: "1px"
  name:
    fontFamily: "Rustnuts Stencil, Arial Black, sans-serif"
    fontSize: "16px"
    lineHeight: "22px"
    letterSpacing: "0.4px"
  body:
    fontFamily: "Helvetica Neue, Helvetica, Arial, sans-serif"
    fontSize: "15px"
    lineHeight: "22px"
  body-strong:
    fontFamily: "Helvetica Neue, Helvetica, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: "22px"
  small:
    fontFamily: "Helvetica Neue, Helvetica, Arial, sans-serif"
    fontSize: "13px"
    lineHeight: "18px"
  label:
    fontFamily: "Helvetica Neue, Helvetica, Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "1.4px"
rounded:
  sm: "4px"
  md: "8px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.club-red-bright}"
    textColor: "{colors.bone}"
    typography: "{typography.name}"
    rounded: "{rounded.sm}"
    height: "48px"
    padding: "0 16px"
  button-primary-pressed:
    backgroundColor: "{colors.club-red}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.bone}"
    rounded: "{rounded.sm}"
    height: "48px"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.danger}"
    rounded: "{rounded.sm}"
    height: "48px"
  card:
    backgroundColor: "{colors.ink-raised}"
    rounded: "{rounded.md}"
    padding: "16px"
  input:
    backgroundColor: "{colors.steel}"
    textColor: "{colors.bone}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "48px"
  chip-red:
    backgroundColor: "{colors.club-red}"
    textColor: "{colors.bone}"
    rounded: "{rounded.sm}"
  chip-steel:
    backgroundColor: "{colors.steel}"
    textColor: "{colors.bone-dim}"
    rounded: "{rounded.sm}"
---

# Design System: Rustnuts SMC

Source of truth: `src/theme.ts` (tokens) and `src/ui/primitives.tsx` (components). If this file and the code disagree, the code wins, and this file gets fixed. The names of the north star and rules are Claude's (24 Oct 2026, under Jeff's blanket design approval), and Jeff can veto them.

## Overview

**Creative North Star: "Stencilled on Steel"**

The app should feel like the club itself: a black clubhouse wall with the name sprayed through a stencil, a red patch, and steel. It is dark because the club's look is dark (the website, the logo on black, the skull icon), not because dark is fashionable. Surfaces are flat ink and steel. Text is warm bone, never pure white. The club red is the one loud colour, and it's saved for things that matter: the main action, a rank earned, the selected answer.

The stencil does the talking. Titles, names, numbers, dates, buttons, tabs and chips are all set in Rustnuts Stencil, so even a list of rides reads as the club's. The plain body face is only there for sentences, typing and fine print, where a stencil stops being readable.

It's built for a phone in a hand beside a bike. Targets are big, there's one clear action per screen, contrast is high, and nothing hides behind hover.

**Key Characteristics:**
- Ink background, bone text, one club red.
- Rustnuts Stencil wherever a word is short enough to be a label.
- Flat surfaces, separated by hairlines and tone, not shadows.
- Real club artwork only: the logo, disc, skull and flannel.
- Ride colours are the website's key, always shown with their name.

## Colors

Warm near-black and bone, with one deep club red and a separate set of state colours.

### Primary
- **Club Red** (`club-red`): the patch red, from the logo. Used for filled chips for Full and Nomad, and the pressed state of the main button. It's the West ride colour too.
- **Bright Club Red** (`club-red-bright`): the main button, the selected choice, and tab badges.
- **Red Text** (`red-text`): red that's readable as text on ink. Used for the active tab, the focus ring and outlined FNG chips.

### Neutral
- **Ink** (`ink`): the screen background and headers.
- **Raised Ink** (`ink-raised`): cards.
- **Steel / High Steel** (`steel`, `steel-high`): inputs, quiet chips, pressed states and avatars' surroundings.
- **Hairline / Strong Hairline** (`line`, `line-strong`): card borders, dividers and outlined buttons.
- **Bone** (`bone`): headings, names and primary text.
- **Dim Bone** (`bone-dim`): running text.
- **Muted Bone** (`bone-mute`): labels, fine print and inactive tabs.
- **Logo Plate** (`logo-plate`): the white plate the real logo sits on, and the label colour on the North, Supported and Non-Nuts ride chips. Sponsors' logos sit on the same plate, as a small square tile, since logos are made for white. It's never used as a surface anywhere else.

### States
- **OK, Warn, Danger** (`ok`, `warn`, `danger`): each sits on a 12% tint of itself for chips and notices. These are separate from the brand red, so an error never looks like a rank.

### Ride key
- **North** (`ride-north`), **West** (`ride-west`), **Rustnuts, the whole club** (`ride-club`), **Supported** (`ride-supported`) and **Non-Nuts** (`ride-non-nuts`). Each has its own text colour, at least 4.5:1, in `rideColors`.

**The One Red Rule.** Red marks the one thing that matters on a screen: the action, the earned rank or the chosen answer. If two things on a screen are red and only one matters, the other one changes.

**The Website Key Rule.** Ride colours match the club website's calendar key exactly, and always appear with their name, never as colour alone.

**Chat colours** (`chatAreaColors`, 1 Dec 2026). Each chat in the Chat list wears its area's ride colour on its icon square and a 4px stripe down the row's left edge: chapter and big table chats their chapter's colour, ride chats their ride's. Two chat-only colours: **Whole club grey** (`#9A979E`, ink icon) for whole-club chats (Whole club, Family, All boards, committees, mixed groups and Rustnuts ride chats), lighter than Non-Nuts grey so the two never match; and **NEC gold** (`#C9A227`, ink icon) for the NEC chat and its topics. A topic takes its chat's colour; private chats stay uncoloured. The chat's send and voice button wears the same colour (club red in private chats). The chat's name always says the area, so colour is never the only signal.

**Person colours** (`personColour`, 2 Dec 2026). In chats, each person's initials circle and name wear a colour of their own: a steady pick from seven (teal, orange, lilac, pink, lime, mint, rust; nothing near gold) by member id. A sitting chapter President wears their chapter's ride colour and the National Chairman wears NEC gold; those three colours never go to anyone else. West red and North blue names use a lighter tint so they read on the chat background. Initials are at least 4.5:1 on their circle, and names at least 4.5:1 on a bubble.

**Person colours** (`personColour`, 2 Dec 2026). In chats, each person's initials circle and name wear a colour of their own: a steady pick from seven (teal, orange, lilac, pink, lime, mint, rust; nothing near gold) by member id. A sitting chapter President wears their chapter's ride colour and the National Chairman wears NEC gold; those three colours never go to anyone else. West red and North blue names use a lighter tint so they read on the chat background. Initials are at least 4.5:1 on their circle, and names at least 4.5:1 on a bubble.

## Typography

**Display Font:** Rustnuts Stencil (falls back to Arial Black on the web)
**Body Font:** the platform sans (Helvetica Neue on the web, the system face on phones)

**Character:** A heavy club stencil for every short word, with a quiet plain sans for sentences. The stencil is the voice, and the sans gets out of its way.

### Hierarchy
- **Display** (34): the welcome and big moments.
- **Headline** (26): screen titles.
- **Title** (19, uppercase): section titles.
- **Name** (16/22): names, ride titles, dates and numbers on cards, and buttons.
- **Body** (15/22): sentences, notes and bios.
- **Small** (13/18): fine print, such as "Updated …" and helper text.
- **Label** (11, bold, uppercase, 1.4 tracking): field labels only.
- Chips and tab labels use the stencil at 11.5.

**The Stencil First Rule.** If it's a title, heading, name, button, tab, chip, badge, number or date, it's in Rustnuts Stencil. The body face is only for running sentences, typed input and fine print.

**The Real Wordmark Rule.** "RUSTNUTS" as a wordmark is always the artwork in `assets/logo.png`, never typed text styled to look like it.

## Layout

- **Width:** a single column, with content capped at 640 wide (`MAX_CONTENT_WIDTH`) so it never sprawls on a desktop browser.
- **Spacing:** steps of 4, 8, 12, 16, 24 and 32. Groups inside cards sit 8 to 12 apart, sections sit 24 or more apart, and there's more space above a section title than below it.
- **Navigation:** a bottom tab bar for the top-level sections (Home, Rides, Members, Board when you hold a board position, and Me), with a stack for detail screens such as a member or a ride.
- **Safe areas:** screens respect the safe areas, and the keyboard never covers the field you're typing in.

## Elevation & Depth

Flat. There are no drop shadows. Depth comes from tone: ink for the page, raised ink for cards and steel for controls, with 1px hairline borders. Pressed states darken or shift to steel instead of lifting.

**The Flat Clubhouse Rule.** Nothing floats. If something needs to stand out, it gets red or the stencil, never a shadow.

## Shapes

Small, firm corners: 4 on buttons, inputs, choices and chips, and 8 on cards and notices. Only avatars and the member disc are round. Borders are hairlines, and no card or row ever gets a thick coloured edge stripe.

## Components

### Buttons
- **Shape:** gently squared (4), at least 48 tall, with uppercase stencil labels at 16.
- **Primary:** bright club red with bone text. Pressed, it turns to the deeper club red.
- **Secondary:** a transparent button with a strong hairline border and bone text.
- **Danger:** an outline in the danger colour. Anything destructive goes through **ConfirmButton** (tap twice) because pop-up dialogs aren't allowed.
- **Quiet:** text only, with a steel pressed state.
- **Focus:** a 2px ring in red text colour. **Disabled:** 45% opacity. **Busy:** a spinner in place of the icon.
- **Why a button is off:** the line under a disabled button that says why ("Too few board members outside this can decide it…", a date the rules refuse) is small text in the danger colour, on every form. A form's "required" field says so in its hint rather than in red before anything is typed.
- **Home's Next ride answers** (Going, Maybe, Can't go) are the one row of buttons with slim sides: the three share the card's width equally, use 4 at the sides so "Can't go" fits on one line on phones about 380 wide and up, and stretch to one height where a label still wraps. While an answer saves it shows as chosen and the other two dim, with no spinner, so the row never changes height; another tap does nothing until the save has finished.

### Chips
- **Style:** small squared tags with uppercase stencil text at 11.5 and an optional icon.
- **Tones:**
  - Red: Full and Nomad.
  - Red outline: FNG.
  - Bone outline: Introduced, Legacy and roles.
  - Steel: Supporter and Family.
  - OK, Warn and Danger: states.
- **Role chips** carry the short form ("TREAS", "SAA (WEST)"); Me spells full terms out ("TREASURER (WEST)"). An acting seat always says Acting, so a stint never reads as a full term, in the longest words that fit on one line at 360 wide (`roleChipTexts`, `chipLabel`, `CHIP_CHARS`). Where the chips have a line of their own (member detail and Me, 294 of room) it's spelt out, "ACTING TREASURER (NORTH)", up to 31 characters; a longer one takes the short role, "ACTING SMO (NORTH)". In a member row (the Members list, Help and the private-chat picker, 216 of room) and a chat name line it takes the short role, "ACTING TREAS (NORTH)", 190 wide, up to 22 characters; past that it drops its chapter, which is always the member's own, "ACTING RIDE COMM". Larger system text can still wrap a chip, inside the chip rather than off the card. A screen reader hears an acting chip's whole title ("Acting Social Media Officer (North)"); in chat the name button says it too ("Crank’s page, Acting Treasurer (North)"), since its own label hides the chips. A full-term chip is read as shown, except inside that name button, which reads only the name. A covered holder's chip is unchanged.
- **Acting chip:** where a list already names the role (the Auditor's Membership records), a stint carries a bone "ACTING" chip in place of the term's Ending or Past term chip, and its line reads "Jet for Smokey · since 05/11/2026 · until 13/12/2026", the until date being the last acting day.
- **Ride chips** use the ride key colours.
- **Filter chips** on the Rides tab work as toggles at least 44 tall. When on, a chip fills with its colour and shows a tick. When off, it's outlined with a colour square.

### Acting titles
Someone acting in a role, until a date, always shows as acting, in the stencil like every title. Acting and full titles never merge, even for the same role.
- **Short form** (lists, buttons that act on one seat): "Acting Treasurer (North)". The covered holder keeps their own title, "President (North)", unchanged.
- **Long form** (member detail, Me, the Treasurer's Report "Prepared by", the assistant): "Acting Treasurer (North) until 13/12/2026", the until date being the last acting day, DD/MM/YYYY.
- **Chip form:** "ACTING TREASURER (NORTH)", or "ACTING TREAS (NORTH)" in a member row or a chat name line; shorter still where those won't fit on one line at 360 ("ACTING SMO (NORTH)", "ACTING RIDE COMM"; see Chips).
- **NEC list:** one row per chapter, for whoever casts its vote: "Smokey, President (North)", "Jet, Acting President (North), for Smokey until 13/12/2026", or "Jet, Acting President (North) until 13/12/2026" for an empty seat. The Chapters screen's National card is a roll in that form: the Chairman, the Secretary, the chapter rows, then the Auditor.
- **Home header:** the header names the home chapter first, so a seat there drops its "(North)" ("North chapter · Road Captain, Acting Treasurer"). A stint's title goes last and its until date on a line of its own under it ("until 13/12/2026"), so the title never wraps to three lines at 390 wide. The line wraps between titles, never inside one (each title, with its comma, is its own piece).
- **Member detail and Me:** the chips sit on a full-width row under the name, in role order on both, so a stint's chip stays on one line at 360 wide (a long one takes the short role, see Chips). Member detail lists each seat in the long form with its dates under it; Me splits the long form, the chip then "Acting until 13/12/2026" under the chips.
- **Cover on Me and Home:** under the profile card, each full board seat gets one panel (`coverPanels`). Free to arrange: a closed group "Arrange cover while I'm away", its line naming the seat and who can stand in ("President (North) · Jet (VP) can stand in", or "4 can stand in"); open, it holds the stand-in choices ("Jet (VP)", the VP first), the Until date (four weeks by default, the cap in its hint), the Why, and "Ask for cover", whose confirm lists what moves and what stays, then each warning as its own paragraph. A date the rules refuse (past the cap, past the stand-in's licence) shows as the Until field's own error; the Why's hint starts "Required.". A request waiting: the section "Cover asked for your seat" with "Withdraw request", whose confirm says what closing it does. Covered: the section "Your seat is covered" with the notice in body text and "I'm back" (both on Home too, under the header). A seat nobody can cover now keeps the closed group with the reason as its line: "· Refer it to the NEC (8.6)" with the 8.6 words for a board too small to decide it, "· Not now" with the seat's own refusal (the holder is acting somewhere, the board voted their request down in the last 28 days, the Auditor's seat), or "· Nobody can stand in now", which may take two lines at 360 wide.
- **Confirms on acting actions:** the armed label stays short so it fits beside Cancel at 360 wide ("Yes, appoint", "Yes, ask", "Yes, start it"); its accessibility label says the whole action ("Yes, appoint Jet as Acting Treasurer"). The Vote screen's kind chip for a vote that ends a stint says "End acting vote", not Removal vote. A line saying why an acting action can't go ahead uses the danger colour.
- **A stand-in with no Board tab, on Me:** the section "You're asked to act", the request in body text ("Crank asked for you to act as President (North) until 13/12/2026: … If you can't, decline it.") and a secondary "Decline" `ConfirmButton` whose confirm says what closing it does.

### Cards / Containers
- **Cards:** raised ink with a hairline border, 8 corners and 16 padding, and no shadow. A card is never nested inside another card.

### Inputs / Fields
- **Style:** a steel fill with a hairline border, at least 48 tall, 4 corners, and body text in bone.
- **Labels:** each field has a label above it in the label style.
- **Focus:** red text colour.

### Navigation
- **Tab bar:** ink, with stencil labels at 11.5. The active tab is red text colour and inactive tabs are muted bone. The Board tab carries a red count badge for people waiting.
- **Headers:** ink. The Home header shows the skull.

### Choices
- A row of answers you can pick from (for example Going, Maybe, Can't make it), at least 40 tall. The chosen one is bright club red. On the ride screen the answer buttons are 72 tall, with an icon above the label.

### Notices
- Tinted blocks for info, OK, warning and danger, with an icon, an optional stencil title and body text. They're used for empty states and for reasons something can't be done.

### Top strips
- Full-width strips above every screen, under the notch: the refresh strip (danger tint, "Try again" in red, since it's a recovery) and the waiting-share strip. The first strip takes the top safe area, so the screens below don't pad for the notch twice.
- **Waiting-share strip:** for anyone without "Share to the club" (signed out, asking to join, waiting for approval or declined, family) when something is shared in from another app. Steel, a hairline under it, a share icon, a one-line stencil title (`type.name`) and a small body line, aligned to the top. Its one button is quiet stencil text in muted bone, so the screen's red stays the one that matters. Screen readers are told when it appears.
  - Signed out: "Sign in first", "It opens once you sign in as a member. If it doesn’t, share it again." and **Don’t keep it**. The share is kept, so it opens in Share to the club after sign-in.
  - Asking to join, waiting or declined: "Members only", "Only approved members can share into the club chats." and **Got it**.
  - Family: "Members only", "Family accounts don’t have the club chats." and **Got it**.
  - The button lets the share go. For everyone but the signed out, it also goes when they leave the app, since it can never open.

### Crew
- **Crew section** (ride screen, under the answers): one card with a row each for RC, TG and ATG, then each Officer. A row has a steel tile with the stencil short form, the road name (or a muted "Open") and the full role under it, and its buttons below.
  - **Buttons:** "I'll do it" on an open spot only when you hold no spot on that ride. Crew managers get Pick or Change, and "Add officer" on the open Officer row.
  - **Take off / Step down:** the first tap is a secondary (outline) button, so a full crew doesn't make a card of red. The confirm step ("Yes, take off" / "Yes, step down") is the danger style.
  - **Locked:** on a cancelled ride or after the ride day the crew is a record. Only the people who crewed show, with no buttons and no Open rows. If nobody crewed, the section isn't shown.
- **Pick crew screen:** the role as the title, the ride and date under it, a line on who can crew, then Going, that chapter's standing holders and everyone else, each by road name. A member already on this ride's crew carries a "Now RC" (or TG, ATG, O) chip, so it doesn't read as a standing position. Tapping a name saves it and goes back. A refusal shows under that name. Last, **Not signed**: members who could crew but haven't signed the Road Rules (or theirs ran out), with "They can crew once they’ve signed the Road Rules." and rows that can't be tapped: a dimmed avatar, the name in dim bone, the same "Has it now" or "Now RC" chip when they're on this ride's crew, and the Who's signed line ("Never signed", "Ran out DD/MM/YYYY") in small amber stencil beside a document icon. The line on who can crew adds "and have signed the Road Rules" once a version is published.

### Route
- **Route shape** (`RouteShape`): the route's line in bone on a steel tile, with an ink edge under it. The start is a green dot and the finish a hollow bone square drawn under it, so a loop shows both. A key (Start, Finish) sits under the full shape; list rows get a 56 square thumbnail with no key. No map tiles.
- **Distance and climb:** stencil fact lines with icons, like the ride screen's date and time: km to one decimal place, climb in whole metres ("84.2 km", "1,240 m climb").
- **Chapter chip:** North and West in their ride colours, and Whole club in the Rustnuts (club) colours.
- **Ride screen Route section** (between the answers and the crew): one card with the route's name (tapping it opens the Route screen), the shape, distance and climb, the numbered stops, and **Open in maps app**, a secondary button here because the chosen answer is the screen's red. Crew managers get **Choose route**, or **Change** and **Remove** (`ConfirmButton`). After the ride day, or on a cancelled ride, it's a record with no buttons. With no route and nothing the viewer can do, the section isn't shown.
- **Route library** (from a row at the top of the Rides tab): chapter filter chips like the Rides chips, then one card of rows (thumbnail, name, distance, chapter chip), newest first. Managers get **Add route**, the screen's red.
- **Route screen:** chapter chip, the name, distance and climb, the full shape, then **Open in maps app** as the primary. Notes, numbered stops and the rides using it follow. Managers get **Edit** and **Archive** (`ConfirmButton`, secondary first tap).
- **Add / edit route:** **Pick GPX file** is the red until a file is read, then **Save** is. The summary (shape, distance, climb, stops) shows for checking before saving, with **Replace file**. Chapter choices only offer what the person can file under.
- **Choose route:** the ride and date, a switch for every chapter's routes (off: the ride's chapter and whole-club), then the library rows. The route already on the ride carries an "On this ride" chip. Tapping one saves it and goes back.
- On the web, **Open in maps app** reads **Download GPX** and saves the file instead of opening the share sheet.

### Briefing
- **Ride screen Briefing section** (between Route and Crew), approved members only: one card with the first hazard in stencil beside a warning icon and a muted "+N more", chips for "Road Rules changed" (warn, alert icon), "You’ve read it" (ok, tick) or "Updated since you read it" (warn, refresh icon), the read count ("6 of 9 going have read it") in small stencil, and **Open briefing card** (secondary, since the chosen answer is the screen's red). With no briefing, writers get "No briefing yet" and **Write briefing** until the ride day is over; everyone else sees nothing.
- **Briefing card screen:** one tall card, read at a glance in a car park, with sections split by hairlines and the card's big stencil (19/26) for hazards, the route's name and crew names. Top to bottom: the ride (Cancelled chip, title, date, "Meet 8:30 am", the meeting place opening maps); the route (name, distance and climb, numbered stops, **Open in maps app** as secondary), hidden with no route; hazards, one per line with an amber warning icon; **Changes for this ride**, only when there are any, in a warn-tinted block with a 2px amber border on all four sides (never a side stripe) and the stencil label "The RC has changed these Road Rules for this ride"; notes; the crew (RC, TG, ATG, Officers as tiles with names) with "First aid: <TG>" or "No Tail Gunner yet" in amber; and "If something goes wrong" with the safety order (7.6) and the stopped-rider line. Sentences there are body text at 17/25. Then the updated line in small print, the read count for every approved member ("6 of 9 going have read it", small stencil beside a people icon), and **Got it**: the screen's one red, 64 tall. Once read it becomes "You read this at 7:42 am" (the date too when it was another day) with a quiet **Read again**; an out-of-date read shows a warn notice, "Updated since you read it", above Got it. The card keeps the version it opened on: when the RC saves a newer one while it's open, the text stays put and a warn notice at the top, in a live region ("The RC updated this briefing while you had it open."), offers **Show the update** (secondary). Got it still sends the version on screen, so on an old one it's refused, and that refusal carries the same **Show the update**. A writer back from Edit sees their own save straight away.
- **For writers**, under the card: "Not read yet" with a count, one card of Going riders who haven't read it ("Hasn’t read it" or "Read an earlier version"), each opening the member, or "Everyone going has read it". Then **Edit briefing** (secondary) while the briefing can still change.
- **Write / edit briefing:** the ride and date, then one field per hazard (48 tall, it wraps and grows with a long line, and Return finishes the line rather than starting a new one) with a 48 square ✕ to remove it (an only, empty line can't be removed), **Add hazard** (secondary, off at the 12 limit), the changes and notes as multiline fields, and **Save briefing** as the red. Over-long fields are marked as you type; refusals show under Save in a live region, including "Someone else saved this briefing while you were editing…" when another writer saved first (nothing is lost from the form, so it can be copied). Saving goes back to the card. Nothing on it is destructive: clearing means editing.

### Road Rules
- **Road Rules screen:** "Version N" as the headline with "Published DD/MM/YYYY by <name>" under it in stencil, a steel **What changed** block (stencil label, hairline edge) when the version has one, then the text on one card: `# ` lines are stencil headings (19/26), `- ` lines are bullets with a small drawn bone-mute square (never a typed glyph), and paragraphs are body text at 17/25. Nothing else is formatted. The screen keeps the version it opened on: when a newer one is published while it's open, the text stays put and a warn notice at the top, in a live region ("A new version was published while you had this open."), offers **Read version N** (secondary). Sign still sends the version on screen, so on an old one it's refused, and that refusal carries the same **Read version N**. A publisher back from Publish sees their new version straight away.
- **Sign box** (its own card under the text, current version only): unsigned, the stencil pledge "I’ve read the Road Rules and will ride by them" and **Sign the Road Rules**, the screen's red, 64 tall. Signed, "Signed on DD/MM/YYYY. Good until DD/MM/YYYY." beside a tick, with a quiet **Sign again**; when due soon the line is amber with a clock, and once it has run out it reads "Ran out DD/MM/YYYY." in the danger colour, and Sign again becomes the big red button. Refusals show under the button in a live region.
- **For the NEC** (publishers): **Publish a new version** (secondary), a **Who’s signed** row with the count for your chapter ("2 of 10 signed · West"), and a Versions card, newest first, with the current one chipped "Current" and older ones opening read-only. A board member off the NEC gets only the Who’s signed row, under "For the board". An older version has no sign box and a quiet line, "This is an older version.", with a red-text **Read the current one** link.
- **Publish Road Rules:** a tall multiline field prefilled with the current text, with the formatting hint under it and a stencil character count once it passes 90% of the limit; a What changed field; an **Everyone signs again** native switch on a card (on by default, hidden for version 1); and **Publish version N** as the red, through `ConfirmButton` with a note above the confirm step ("Everyone will be asked to sign again." or "Sign-offs carry over: nobody is asked to sign again."). An empty or over-long text, or an over-long What changed, shows under its field as you type and again in small danger text under **Publish version N**, which stays off until it's fixed. Publishing goes back to the Road Rules.
- **Who’s signed:** chapter choices in the Rides chip style, one at a time, starting on your chapter (the NEC also gets Whole club; a board member with one chapter gets no chips and the chapter's name after the count), the count in stencil beside a people icon, then **Not signed**, **Due soon** and **Signed** cards in name order, each row's line in small stencil ("Good until", "Ran out", "Never signed", "Signed an older version").
- **Me:** a Road Rules row whose title is the state in stencil: "Signed until DD/MM/YYYY" in bone, "Due DD/MM/YYYY" in amber, or "Not signed" in the danger colour with a red icon tile.
- **Ride screen prompt (the Going gate):** while the ride takes answers, an unsigned or expired member gets a warn notice right above the answers: "Sign the Road Rules to say Going." in body text, or "Sign the Road Rules before you ride." when a Going from before the sign-off lapsed still stands, with small print under it: "Your sign-off ran out on DD/MM/YYYY." once it has run out, and "If you change your answer, Going stays off until you sign." when Going stands, and a big full-width **Read and sign**, 56 tall, that opens Road Rules. It's the screen's red until an answer is chosen; then the answer has the red and the button is secondary. **Going** stays visible but off (45% opacity, and an accessibility hint, "Off until you sign the Road Rules.", tied to the prompt's sentence on the web by an id unique to the screen). A Going given before the sign-off lapsed stays chosen at full strength. Maybe and Can't make it work as usual, and refusals show under the answers in the live region. Signing and coming back turns Going on.
- **Ride screen nudge:** once the ride has started but before its last day is over, when it no longer takes answers, the softer warn notice above Your answer, "Sign the Road Rules before you ride", one line on why, and **Read and sign** (secondary, since the chosen answer is the screen's red). Hidden on cancelled rides, after the ride, whenever the prompt shows, and for anyone current, due soon, Legacy or not yet approved.
- **Briefing card:** "Road Rules: version N" as a link row at the end of "If something goes wrong". Writers get **Road Rules not signed**, with a count, after Not read yet, only when someone going is unsigned or has run out; each row's line is small stencil, as on Who’s signed.
- **Board screen:** a **Road Rules sign-off** row under Meetings and votes, on the same card, for anyone who can open Who’s signed, with that list's count for your chapter in small stencil ("2 of 10 signed · West", or "Nothing to sign yet"). It opens Who’s signed.

### Rusty Bus
- **Rides tab row:** "Rusty Bus" under Route library on the same card, with a bus icon tile and the day's state in small stencil ("Free today" or "Out today: Recovery, Diesel"), plus " · N waiting" for bus managers. It opens the Rusty Bus screen.
- **Rusty Bus screen:** a header card with a steel bus tile and the day's state in stencil at 22 (opening today's booking when it's out), then **Book the Rusty Bus**, the screen's one red, 64 tall, for people who can book (everyone else gets the refusal line in small print). Bus managers get **Waiting for a yes**, oldest asked first, each row with the days, "Club event · asked by Spanner" and any clash as an amber stencil line beside an alert icon ("Clashes with Charity ride 17/01/2027"). **Coming up** groups Booked and Waiting bookings under month labels in small uppercase stencil; a booking already under way sits under this month. **Yours** lists your own Declined, Cancelled and Not answered ones from the last 30 days, a no's reason under it. Each group (Waiting for a yes, each month, Yours) is one card with hairline rows: days in stencil (one date for a single day), "Purpose · Name driving", a linked ride's title beside a calendar icon (with "The ride was called off or moved." as an amber stencil line when that ride is cancelled), then the status chip at the bottom, as on the Rides rows. A row's screen-reader label includes its clash line or reason.
- **Status chips:** Booked (OK, tick), Waiting (warn, clock), Declined (danger, cross), Cancelled (steel), and Not answered (steel, hourglass) for a Waiting booking whose days passed with no yes. Not answered is shown only; it's still stored as Waiting.
- **Booking screen:** a declined booking leads with a danger notice ("No from Rusty", the reason, then "Said no on …" as a stencil line); a cancelled one with an info notice ("The bus is free for these days again." when it had been Booked, then "Cancelled on …" as the same stencil line). Then one card: status chip, the purpose as the headline, stencil fact lines for the days (with "N days") and the driver, the ride as a link row opening the ride (a cancelled ride adds the amber "The ride was called off or moved." line, and for whoever can cancel, "Cancel this booking if the bus isn’t needed, or book again for the new ride."), notes as body text, and under a hairline "Booked by" (or "Asked for by", when it was never Booked), "Yes from", and "Waiting for a yes from the board or NEC" or, once its days have passed, "The days passed without a yes." Anyone else looking at a Waiting booking that clashes (its booker, say) sees the amber clash line, read-only. Managers on a Waiting booking get **Your call**: the clash line, **Say yes** (the red; off while it clashes), a reason field, and **Say no** (`ConfirmButton`, secondary first tap). **Cancel booking** is a `ConfirmButton` with a secondary first tap and a note on what it frees. Refusals sit in a live region at the bottom.
- **Book the Rusty Bus:** First and Last day side by side (DD/MM/YYYY, typed with the slashes added; the last day follows the first until it's typed), a warn-tinted clash block as you type, purpose choices, **For a ride?** as one card of radio rows (No ride, then the calendar rides on those days; radio rows follow the list-row style with a bone on state, while the purpose chips use the standard Choices red for the chosen answer), the driver (you by default) with **Pick someone else** opening a find field and the approved members as radio rows, notes, a line on what happens next, and the button: **Book it** when it's booked straight away, **Ask for it** when it waits. Book it is off while a straight-away booking clashes, as Say yes is, and the clash block says why, in words for whoever is reading (a manager is told to pick other days or cancel that booking; anyone else to ask the board). Saving replaces the form with the new booking.
- **Ride screen:** a "Rusty Bus booked" (OK) or "Rusty Bus asked for" (warn) chip with a bus icon in the header's chip row, opening the Rusty Bus screen; when the booking's days aren't exactly the ride's own, the chip adds them ("Rusty Bus booked 07/11/2026 – 08/11/2026"). Crew managers who can book get a red-text **Book the Rusty Bus** link at the bottom of the header card while the ride is still to come and has no booking, opening the form with the ride and its days filled in. When another Booked booking already holds the bus on the ride's days (often the old booking of a ride the website moved), they get a steel "Rusty Bus booked those days" chip in its place, opening the Rusty Bus screen. On a cancelled ride the chip turns amber, "Rusty Bus still booked" (or "still asked for"), and opens the booking, which says the ride was called off or moved. Chips inside a link show the press: a steel one lifts to steelHi with the stronger hairline edge.

### Signature pieces
- **Member disc:** the real round MEMBER patch art in its Chapter Compass Ring (West, North or National, see `compassFor`), shown only on Full members and Nomads.
- **Flannel:** a flannel photo under a 76% ink wash. It's an accent only, used for the welcome, the waiting screen, the Home greeting and the disc moment.
- **Logo and skull:** the real artwork, never redrawn or recoloured.
- **Result stamp (Stage 5):** a closed vote's result is a slightly tilted stencil stamp, green for Carried and bone for Lost or No quorum. It's used only on the vote screen.
- **Date block (Stage 5):** a meeting row leads with a steel block showing the day number and weekday in stencil. It's faded when the meeting is cancelled.
- **Sponsor card:** a 64 px logo tile (the logo on the white logo plate, or a steel tile with a shop icon when there's none), the name in the stencil with a chapter chip, the blurb, then the member deal set off by a club-red rule on its left with a red MEMBER DEAL label. The Visit button names the site's plain address.
- **I'm here check-in (21 Nov 2026):** on the day, the ride's Check-in card leads with a red **I'm here** button (hand icon) and the small line "A ride leader gets a notice to confirm you're here." Tapped, it becomes a list row "Waiting for a ride leader" (clock badge), then "You're checked in". The crew and board see a row "Confirm N waiting" (red hand badge) or "Who's here". The check-in screen leads with **Waiting to be confirmed**: each rider as a row, then a red **Confirm** button filling the line and a quiet **Not here**. The code is a backup behind a quiet "Show a code to scan".
- **Check-in code (Stage 4):** the QR sits on a bone plate (scanners need dark on light), with the code under it in the stencil at 40 and wide tracking. Besides the logo plate (the club's logo and sponsors' logo tiles), it's the only bright surface in the app.

### Money (Stage 4)
- Amounts are always stencil numbers as `$250.00`. A paid amount is OK green; what's owing stays bone, and a charge's state is a chip (Paid, Part paid, Due soon, Overdue, Waived).
- One red action per money card: "I've paid this" for the member. Treasurer actions on a chapter screen are secondary, so a page of claims doesn't turn red.
- Receipts show as an OK chip with the receipt number.

### Treasury (Stage 5B)
- Ledger lines show money out with a minus sign (`−$599.00`) in dim bone and money in in bone. A void line is struck through in mute and stays in the list.
- An entry's state is a chip: Paid (OK), Approved (bone), Needs approval (warn), Void (steel). Banked late is a warn notice on the entry (13.1).
- The red on Treasury is the approval badge; Money in and Money out are secondary. "Approve this payment" and "Present to members" are the red actions on their screens. Voiding is a two-tap danger button with a reason.
- The Treasurer's Report reads like the club's paper one: opening balance, the seven credit and seven debit codes (zeros in mute), each fund's closing balance, less the cash float, then the bank figure in H2.
- Months step with a pair of 44px chevrons around the month name in stencil.
- The report for a meeting follows Jeff's paper report: cash position (the bank figure in H2), each fund's closing with its opening, in and out underneath, month by month with the net, the read-out in italics inside quotes, then receipts and payments by code (largest first, a Totals / Each line switch for whoever reads the lines), the treasurer's notes and the checks with green ticks. Amounts out are in brackets, as on paper. "Present to members" is the one red action; Save draft and Share as PDF are secondary; Delete draft is a two-tap danger button.
- The printed report is ink on white: the real logo top left, headings in the stencil, the club red only for rules and section titles, and the footer "RUSTNUTS SMC | A0119901K | Treasurer's report • <month>" on every page.

### Ride comms bubbles
- While a ride's comms are on, a round 56 bubble per ride (most three) floats on the right edge over every screen: steel with a 2px strong hairline ring, a headset, the connected count in the stencil on an ink disc at its top left, and the ride's short name in the stencil under it on an ink tab. On air on that ride, the ring is 3px bright club red and the headset becomes a mic.
- Joined to its left, a 48 round Emergency button: ink with a 2px danger ring and a danger warning icon. One tap turns it into a danger-filled pill "SEND EMERGENCY" in ink stencil; a second tap sends; it disarms after 6 seconds. Then "SENDING…", "SENT" or "WAITING" (no signal) in the same pill.
- Tap the bubble for a panel beside it (raised ink, strong hairline, 8 corners): ride name, leg, "6 connected" or "On air · 6 riders", Connect / Switch to this ride or Mute and Disconnect, Open live ride, Hide this bubble, and the emergency note in a danger tint when one's been sent.
- **The one exception to the Flat Clubhouse Rule.** Jeff asked for a bubble that floats, so this does, still with no shadow: the ring on steel stands it off the screen. Nothing else floats. It drags up and down, steps aside while the keyboard is up, and pops in once (240 ms ease-out, none with Reduce Motion).

## Do's and Don'ts

### Do:
- **Do** set every title, name, number, date, button, tab and chip in Rustnuts Stencil.
- **Do** keep one red thing per screen that matters, and make everything else bone, steel or ink.
- **Do** make every tap target at least 44pt (48 on Android) and keep text contrast at 4.5:1 or better.
- **Do** show ride colours with their names, in the website's key.
- **Do** use ConfirmButton for anything destructive, and a Notice for "why not".
- **Do** show dates as DD/MM/YYYY and times in Melbourne time.

### Don't:
- **Don't** type "RUSTNUTS" in a font to fake the wordmark, or redraw or recolour the logo, disc or skull.
- **Don't** show the member disc on anyone who isn't Full or Nomad.
- **Don't** use drop shadows, glows, gradient text or glassy blur.
- **Don't** use pop-up dialogs (`Alert`).
- **Don't** put a small uppercase eyebrow label above a heading. The heading speaks for itself.
- **Don't** use the group photo of the men.
- **Don't** use the flannel as a general background. It's for its four moments only.

## Stage 3 (lane B): chat and photos

- **Tab bar:** Home, Chat, Rides, Members, Board (board members), Me. Chat carries a red unread count; its spoken label is "Chat, N unread".
- **Chat list:** one card of rows. Each row has an icon badge (club, chapter flag, big table, NEC, committee, ride) or the person's avatar for a private chat, the chat name in stencil, the last message on one line, the time in stencil and a red unread count.
- **Chat mute (next-build branch):** an Alerts action in every readable chat opens Chat notifications. A crossed bell in the header and list announces muted state. The screen states whose alerts change, shows the confirmed deadline or Until you unmute, and offers four 48pt duration choices with an explicit save and Unmute control. Parent-topic coverage is explained with a link to the parent settings. Failed requests show unknown state and Check again; no optimistic success. Reserve room for ride controls on narrow phones using the existing comms layout.
- **Bubbles:** other people's messages are outlined ink cards with the avatar at the bottom left and an author line (stencil name, rank chip, top role chip). Your own are filled steel, right-aligned, with no author line. Runs from one person within a few minutes share one author line. The author line and the message are two buttons in the bubble, the name above the message (their page; the message's actions), never one inside the other, so a screen reader stops on each. Together they cover the whole bubble: the name's strip, its padding included, opens the page, and the rest selects the message. Where the name opens no page (Family viewers, a former member) it's plain text inside the message's button, so a tap there selects the message. On iPhone, VoiceOver reads a button as one item and never looks inside it, so there the message's button stands aside for VoiceOver (it keeps every tap) and a plain layer behind the content is the message's stop: it says the name (when it isn't a button), the quote ("Replying to Rusty: …"), what's attached, the words and the time when it shows, and a double-tap selects the message. After it, in screen order, the voice note's play button, each photo or video, each link in the words and the link card are stops of their own, each saying its own name. The plain text is hidden so it isn't read again as a stop of its own (the voice note's time is read while it plays or is paused part-way, since the button only says the length). A GIF has no stop: its tap selects the message, which the message's stop already does and names. Android and the web already reach each control, so they keep the plain tree. Day labels (Today, Yesterday, DD/MM/YYYY) sit centred in stencil.
- **Tapping a message** opens its actions under it: six reaction squares, Reply, Pin (moderators), Report, and a two-tap ConfirmButton to remove. Reaction counts sit under the bubble as pills.
- **Composer:** steel field one line high that grows to six lines, with photo, camera (phones only) and a stencil GIF button to its left, and a red send square to its right. The GIF panel opens under it and says "Powered by GIPHY".
- **Tags:** typing @ in a chat's message box opens a pick list on a steel card above the box: up to five 44pt rows, `@everyone` first (red megaphone disc and "rings everyone here" in small body text), then road names with their avatar, in stencil, narrowing as you type. A tap puts "@Tinman " in the box. In messages a tag is bold red text; one that calls the reader (their name or @everyone) also gets the danger wash behind it. Me › Notifications has a **Tags** switch under Chat messages.
- **Media:** one photo fills the bubble at its own shape (from 2:1 wide to a little taller than square); two to four sit in a two-across grid. Videos show a still with a play mark. Link cards are steel with the site in stencil.
- **Photos screen:** Latest / Ride walls choices, a three-across grid with 3pt gaps, and a black full-screen viewer with the poster's name, the date and "Open the chat".

## Stage 7: social extras

- **Shout-outs card (Home):** a stencil "Shout-outs" title, then one row per person: avatar, name in stencil, a gift or ribbon icon with "Birthday" or "3 years patched" in body text, and the day on the right in stencil ("Sat 31/10"), or a red "Today" chip. Today's rows (not your own) end with a 44pt outlined "G’day" button (chat icon and stencil word) beside the row, never inside it, so a press can't reach both.
- **Day and month grid (Birthday):** steel squares with stencil numbers, the picked one in bright club red. Four months or six days to a row so the grid fills the card at phone width; every square is 44pt tall.
- **On this day card (Home):** stencil title, "A year ago" (or the day, "28/10", across several years) on the right, three square tiles with 3pt gaps, then a secondary "See all N" button. Its screen groups by year under section titles with the full date on the right.
- **Members, The club in numbers (bottom of the Members tab):** a small table with a row for each chapter and a Club row, and Patched (Full only), Nomads, FNGs and Legacy columns. Column heads are small labels, and the names and numbers are in the stencil at reading size, centred, with a zero in muted bone. Rows are split by hairlines, with a stronger line above the Club row. Each row reads as one sentence to a screen reader ("West: 7 Patched, 0 Nomads, ..."). Roster places nobody has claimed yet are counted.
- **Member list (Members tab and a chapter's screen):** each chapter splits its members into groups, in this order: Patched, Nomads, FNGs, Hang Arounds (the Introduction Phase), Supporters, Family, Legacy. Each group has a small label with its count ("LEGACY · 2") over its own card of member rows, names in order. Empty groups are left out.
- **Help and mechanics (Who can help):** a row on the Members tab under Chapters (construct icon). The screen leads with wrapping 44pt skill chips (steel, stencil, the picked one in bright club red), then member rows, then an "Add your skills" button, then "Trusted mechanics" as list rows (suburb · speciality · "Used by 3" under the name) ending in an "Add a workshop" row. A workshop's screen shows its details as key and value rows, call and website buttons, an "I’ve used them" toggle, and Edit and Take off the list (a ConfirmButton) for whoever can change it.
- **Swap and sell:** a row on the Members tab under Help and mechanics (price-tags icon). The screen leads with a red "List something" button, then 44pt filter chips (All, For sale, Swap, Free, Wanted), then one card per listing: an 88pt square cover photo (a steel square with a tag icon when there's none), the title in stencil, the price chip (red for a price, outlined red for Wanted, steel for Swap and Free), seller and chapter, and the date in stencil. "Recently sold" cards are dimmed with a Sold chip. A listing's screen swipes through its photos at 4:3 with "1 of 3" under them; the seller gets Edit, Mark as sold and Take it down (ConfirmButton). The form picks the kind with the same chips and shows photos as three-across squares with a 44pt remove button on each.
- **Garage builds:** the Members tab's Help and mechanics, Swap and sell and Garage builds rows share one card under Chapters. The builds screen starts with "Your projects" (list rows) when you have one, then build cards like the swap cards: 88pt cover (the newest photo, or a steel square with a spanners icon), the bike's nickname in stencil, the full bike in body text, owner and chapter, and "3 updates · 26/10/2026" in stencil. A build shows each update as a card: date in stencil, words, one photo at 4:3 or several two across, and a quiet "Take it down" for whoever can.
- **History and hall of fame:** a row with a trophy badge under Chapters. The screen switches between Timeline and Hall of fame with stencil choices. The timeline groups entries under big red stencil years, each year one card with a rail: a dot per entry (red for the founding, steel for kept entries), the date in stencil (09/03/2019, March 2019 or 2019), the title in stencil and the story in body text. The hall of fame has Founders as list rows with a flag badge, Honours as cards with a red trophy (honour and "Name · 2024" in stencil, the note in small text), and Past office holders as list rows grouped by role, "West · 2019 to 2023". The board gets quiet "Change" buttons; taking something off is a ConfirmButton on its edit screen.
- **Bragging rights:** a row with a ribbon badge in the social card. The screen lists "Up for grabs" and "Past winners" as list rows with a kind icon (map, camera, spanners), red while open, steel once closed, the phase line ("Voting closes 09/11/2026") or "Winner: Coast road" as the subtitle. An award opens with a card: its name in uppercase stencil, the phase line in red stencil, one plain sentence on what to do. Each nomination is a card: title in stencil, ride date in stencil, the photo full width (up to 5:4) or the story, the reason in quotes, who nominated it, and a secondary "Vote for this" button. Your vote and the winner get a red card edge and a chip ("Your vote" outlined, "Winner" solid with a trophy); "Yours" marks your own. Votes show as "3 votes" in stencil only once closed.
- **Other clubs (invites):** a row with a people badge under Rusty Bus on the Rides tab, red with "2 invites waiting for an answer" for those who answer them. The screen switches between Invites in, Invites out and Clubs with stencil choices. An invite row has the ride list's date block (top edge green for Supported, grey for Non-Nuts, red for invites out), the event in stencil, its date in small stencil, "From <club>" in body text and chips for the answer (amber Not answered / No word yet, green We're going / Coming, outlined Not going) and the label or bikes. Invites out group under their ride's name in stencil, the club leading each row. The invite screen ends with the board's answer (stencil choices, then the calendar label), an amber notice while an accepted invite waits for the calendar with Link buttons on the matching rides, and a secondary Share button for the reply or invitation; the line under it says the app sends nothing. Pickers for a club are radio rows with a red edge on the chosen one. On a ride, "Other clubs invited" lists the clubs with their answer chips above a secondary Invite a club button.
- **Voice notes:** with the message box empty and nothing attached, the red send square shows a microphone instead. Tapping it swaps the composer row for the recording bar: a 44 square bin button, a hairline-bordered ink panel with a red dot, the time in stencil ("0:07 / 2:00") and a muted stencil "Recording" (grey dot and "Ready to send" once it stops at the limit), and the red send square (off for the first second). In a message a voice note is a row: a 44 square steel play/pause button, a 4 tall hairline track filling in bone, and the length in stencil (the position while playing).
- **Badges:** a "Badges" section after attendance, one card of four rows split by hairlines. Each row: a steel icon tile (speedometer, trophy, arrow, map), the count in stencil 18 ("23 rides", "3,788 km") with the badge earned as a bone chip, one muted line on what it counts, state chips (VIC, NSW, SA) on the states row, a 4 tall hairline track filling in bone, and a muted stencil line "2 more for 25 rides" (or "Top badge"). No red: badges are a pat on the back, not the one thing on the screen.

## Knowledge shelf in Help

Use a labelled Find field, wrapping source filters, one accessible hairline row per result, and a quiet Club documents action. Document rows state their kind, version, publication date and current status. Member tips and references show the member and shared or corrected date. Keep the note and destination on the checked detail. Use the existing document reader for exact versions. Knowledge cards in Reports offer Review report. Only the checked review shows the entry and moderation actions.

## Requests and offers in Help

Help and mechanics opens with one row into Requests and offers, followed by the existing skills and mechanics. The list uses wrapping Open/My posts and category choices, a single red Post a request or offer action, and compact list rows with the request/offer type, owner, audience, written status and Melbourne expiry date. My posts includes answered, closed and expired history. The form uses existing labelled fields and 44pt choices; plain body text explains the job, while names, labels and actions remain stencil. Detail shows Message member when private-chat rules permit, otherwise View member with the existing refusal. Owner actions are Edit, Mark answered/Mark taken up, two-tap Close and an inline Reopen date/audience form. Report stays quiet. Nothing depends on colour alone; all choices and actions wrap at 320px. Wanted parts links to Swap and sell.

## Private service history

Me and Family Me keep ordinary bike editing under Garage, with a separate Service history row marked Only you. Use the existing stencil headings, plain body/input text and full-width actions. The book separates Current odometer, Tasks, Completed tasks and History; Record work is its main action. A task can be Due, Upcoming, Reading needed, Completed or Paused, written in words independently of colour. A historical service reading must never look like a new current odometer reading.

Work, task and odometer forms are short dedicated screens with DD/MM/YYYY labels, kilometre hints and inline errors. A lower or backdated current reading needs an explicit Correct reading confirmation. Same-owner unfinished text survives revalidation; a stale revision requires an explicit refresh/discard choice. An unconfirmed new submission keeps its original details for Retry same request and Check history. Account/access changes clear private drafts and stop old callbacks. Removed bikes retain their final label with tasks paused and read/delete actions only. Explain the consequence beside each destructive confirmation.

Reserve navigator space below gallery, Catch-ups, My plans and service-history screens for the existing floating live controls. Use the existing measured, capped layout and scroll an oversized control stack. Keep its deliberate drag behaviour, keyboard hiding, safe areas and Emergency action. Verify the lower form actions at 390px and 320px; browser layout checks do not establish native keyboard or screen-reader behaviour.

## Borrow gear in Help

Borrow gear sits beside Requests and offers and Catch-ups. Available and My items are simple choices; My borrowing & lending separates Current from History. Reuse Screen, Card, Field, Choices and full-width Button/ConfirmButton, with stencil headings and plain condition text. Catalogue rows wrap the complete item title and written availability; a long name must not hide the state or return date at 320px.

A private loan names the next responsible person. Accept request, Agree to collect, Handed over, I've returned it and Confirm received back must stay distinct. Condition observations are labelled by their author and event. Settlement views use Other participant, hide contact and the other person's notes, and say collection cannot proceed. A damaged or disputed return is not an automatic judgement or an availability signal.

Loading, refresh failure, foreground re-entry and changed access hide old private facts. Saving and uncertain actions lock changes; Check this action reconciles the original receipt, including after navigation away. Confirmed actions show Open saved record, using pop-to navigation so Back cannot loop through completed forms. History removal states what is removed; unresolved removal never claims an owner-confirmed return. No badges implying safety, ratings, progress scores or public listing controls.

## I'm home safe

Use one quiet member screen reached from Me or ride detail, with the explanation “Send a private message to the people you choose. This doesn't share your location.” Show searchable existing member rows, explicit selected state/count, the exact fixed message with Melbourne time, and a full-width Send home-safe message button. Nobody starts selected. Preserve approved Rusty avatars and road-name-first identity; names and status wrap at320/390px. Reserve room for live ride controls.

After Send, freeze the displayed audience and actual timestamp. An uncertain result keeps Check request and Retry same request distinct; neither changes the request. Say Not confirmed yet when checking finds no receipt. A confirmed result says “Message saved in N private chats. It may not have been read.” Removed/unavailable references show their truthful outcome without restoring names or content. Never add a safety badge, countdown, map, alarm, preselected ride roster or automatic send. A stale view cannot initiate work or navigate for another account.

## Next-build everyday and event tools

**Who's free?** is one clear row under My plans. The form starts with no kind, audience or duration selected. Stencil choices are at least 48pt; the optional activity note uses body type and shows its character count. An active note replaces the form with its chosen audience, Melbourne expiry and an inline two-step End now action. Available members appear as ordinary profile rows, preserving existing contact/block/report controls. Empty, refreshing and unavailable states must not look like an active note.

**Ride jobs** opens from a ride or its preparation view. Job description is the main content; state, assignee and due date are secondary. Managers get a simple inline edit screen, searchable assignee choices and explicit reopen/cancel actions. A completed job names who marked it done and when. No readiness score or second set of crew/briefing controls.

**Service-history export** opens from the owner's service book, including removed bikes. Show the bike, snapshot date, record counts and the exact sharing scope before the PDF action. Web says Print / save PDF; native says Share PDF. Long records wrap and can be revealed in batches without silently truncating the generated report. Use existing real report assets, no new artwork. Errors hide stale private facts.

**Service receipts** open from an existing saved work entry. Keep the work summary, bike and date above the receipt list. Only you and the service-history PDF exclusion are stated plainly. Choose photo, Take photo and Choose PDF prepare a selection; Add receipt is a separate action. An uncertain upload offers Check upload before Retry same upload, preserving its displayed filename. Long names wrap in body text. JPEGs use a private contained preview; PDFs show metadata until Open or save copy is explicitly chosen. Hide private content while the app/screen loses focus or another chooser/share surface is active. Remove receipt uses the standard two-tap confirmation and explicitly keeps the work and cost; parent deletion copy includes receipts. Preserve full-width, reachable actions and scrolling at 390px, 320px and enlarged text. Do not claim a dismissed share window saved a copy.

**First-event checklist** is an optional expanding guide inside a current guest pass. It uses ordered plain steps, existing declaration/contact actions and no completion ticks or progress score. A refresh retains only the user's expansion choice; the guide itself depends on current pass facts. Cancelled, withdrawn, removed and expired passes do not offer travel steps.

The floating ride-comms controls reserve their existing bottom region on the new member screens so every form action remains reachable at 390px and 320px widths. Guest screens retain their existing public layout.

**Club year report** is a quiet row in History for current history keepers. Preview one year with explicit counts, an honest empty state and the exact text-only sharing scope. Keep recorded date precision and readable credit names. The export action is deliberate; a closed share window never claims that a copy was saved or delivered.

**Quiet chat hours** opens from Me → Notifications, with Off as the initial setting. Show Melbourne club time, 24-hour inputs and a separate Save action. Include both chat messages and tags, explain overnight windows and preserve emergency/live-ride settings. Unconfirmed saves offer a fresh read instead of displaying success.

**Personal reminders** opens from Me → Notifications, Service reminders and My borrowing & lending. Stack each category’s heading, confirmed On/Off text, 48-point action and source link so large type can wrap. Family sees service only. Confirm a choice with the current account’s reply. A concurrent change shows the latest choices and asks the member to check them. After a lost reply, Check again reads the choices and an exact retry needs a separate tap. An unavailable notification offers a deliberate path to the member’s own settings. Display phone delivery availability separately from the saved choices.

**Duplicate selection hints** appear immediately below picked gallery files. Explain matching source/content evidence, retain every file and let the member remove an item or explicitly keep all. Unsupported or incomplete checks must never say the selection is duplicate-free. A failed check does not prevent an otherwise valid upload, and uncertain uploads keep their original recovery controls.

## Officer handover and practice

Keep Board files in its existing Board card, with subtitle “Seat handover, club paperwork and folders”. After the folder index introduction, one quiet full-width Meetings and votes row says “Review open action items and who they’re assigned to.” Use existing steel icon, stencil title and unclamped plain subtitle. The whole row is one labelled target and opens the existing source without parameters. Retain folder order and ordinary Back. The signpost carries no count, all-clear claim, successor selector or automatic transfer.

Place Handover preview before file management in each permitted folder, including explicit Club info. Separate duties, paperwork and actions with their current source states. Keep private details on the checked phone view. Preview printable index reveals the same allowlisted rows used by the PDF; preserve the full selectable reference and bounded pages. Find a full reference searches only the freshly checked scope and announces a match or the neutral unmatched message. Web uses Print / save PDF and native uses Share PDF. Keep current-session recovery notices visible without restoring retired content or claiming receipt.

Show Officer practice only in demo or review Board files. A non-National board persona sees the instruction to choose National in the Demo strip. The active entry and screen identify the fictional club. Use one exercise at a time, explicit ordinary actions and source-derived progress. Start again confirms inline; Leave practice and ordinary Back retire the run. Preserve the supplied artwork, shared wrapping rows, stencil controls and plain explanatory text. Synthetic host checks do not replace actual phone, large-text, keyboard, assistive or PDF inspection.

## Daily Later on the patch-vote popup

Preserve the existing vote-needed modal, Rustnuts typography, governance explanation, secrecy statement and ordinary Vote now action. Later explains that the app will remind tomorrow if the vote is still needed; Android Back has the same snooze behavior. Same-day foregrounding must not flash a previously snoozed vote while the local preference hydrates. Do not add a push-permission prompt, new schedule or ballot-choice information.

## Charity ride sign-ups

- **Ride screen, Charity ride section** (after Registrations), approved members only: one card with a steel heart badge, "Raising money for" in the label style over the cause in the name stencil, the counts line in small stencil ("3 riding · 1 pillion · 3 guests · 3 helping", zeros past riding left out), chips (You're riding / You're on BBQ in ok, Closes in warn, Closed or places left in steel, Full in warn), then **Sign up** while you're not in and it's open, else **Open sign-ups**, both secondary because the ride's answers (or Read and sign) are the screen's red. People who run sign-ups see a quiet **Take charity sign-ups** button on a ride without them, so a breakfast run doesn't get a card.
- **Rides list:** a bone-outline **Charity** chip with a heart, after the ride colour and Big 4.
- **Charity ride screen:** the ride title, the heart badge (steel) beside the cause at 19/26, chips, the about card, and the donations line in small print beside a cash icon (it says donations come later). The sign-up card: I'm riding and Bringing a pillion toggles (the pillion only while riding), a 48-square − / + stepper for guests with the number in stencil, guests' names once there are any, Helping with as choices ("Not helping" first), notes, then **Sign up** / **Save changes**. Withdraw is a secondary `ConfirmButton`. Then **Riding** (rows with "Riding + pillion + 2 guests") and one section per job with its helpers, and **Run it** (Share the list, Edit sign-ups) for the people who run it.
- **Run sign-ups screen:** cause, about, closing day, places, and helper jobs one per line in a multiline field; **Take sign-ups** or **Save sign-ups** is the red.
- **Who's on the lists (29 Oct 2026):** the Riding and helper lists on the charity ride screen, and the registrations list on the ride hub screen, show only to the people who run the ride and to board members for their own chapter's members; a member sees their own row. Everyone else gets the counts and one muted small line, "The organisers and the boards see who’s coming; the numbers are everyone’s." No empty "Nobody yet" for them.

## Ask the club

- **Quick button on Me:** "Ask the club" with a chat icon, among the quick buttons under the Membership card, shown only once the assistant is switched on.
- **Screen:** fine print at the top (what it answers from, that it can be wrong, that nothing happens until Confirm), then "N questions left today" in small stencil. With nothing asked, three starter questions as rows in one card.
- **The chat:** the member's words in filled steel on the right; the assistant's on the left in an outlined ink bubble with the skull at the bottom left, in the body face. "Thinking…" sits beside the skull and a spinner in red text colour.
- **Cards:** a proposed action is a plain card: the heading in the title stencil (GOING, RUSTY BUS, NEW RIDE…), the day and the name lines in the name stencil, the rest in the body face. The red is CONFIRM (or the action's own words, like OPEN IN GOOGLE CALENDAR); "Not that" is quiet. A reason it can't be done is a warn notice with no Confirm; after Confirm it's an OK notice titled Done, or a warn notice and Try again.
- **Composer:** a steel box and a red SEND, on an ink2 bar with a hairline above, which rides up with the keyboard like the chat composer.

## Assigned work and private recorded costs

My plans names meeting action items separately from My ride jobs. The latter shows one server-checked page of open assignments, with ride/date/due information and an explicit cancelled-ride label. Next/Previous/First page never imply a complete count. Opening an item uses the existing ride checklist and its current completion controls.

Recorded costs opens from the owner’s service book. Show AUD explicitly, distinguish Not recorded from $0.00, and explain the limited total. A simple amount editor uses an explicit two-step record/change/clear action. Unknown or failed writes keep Check same request; no success appears until a receipt is confirmed. Read-only retained histories can clear recorded amounts. The service report has an Include recorded costs (AUD) switch, off at each visit. Keep the switch visible and disabled during loading/export. Opt-in preview and PDF show amounts, recorded-cost subtotal and unrecorded count, explaining that this is not total ownership cost. The default copy stays cost-free; receipts remain excluded.

After the ride opens from a past ride album. Use the ride name/date, two plain rows for its album and route, then the member's open jobs with the existing checklist action. Show no linked route, unavailable route and archived route distinctly. Refreshing or lost access masks private details. This is a set of optional next steps, with no attendance or completed-event badge.

Photo slideshow uses a contained image on the existing dark surface, an honest count for this page, author/date/caption and large Previous/Next/Play controls. Playback is opt-in and pauses on background, navigation, errors and page ends. Hide floating ride controls to keep the image and actions unobstructed. Current-access refresh clears the previous image while checking; unavailable photos have an explicit retry state.

Ride album ZIP uses a quiet secondary album action, including video-only albums. Its private text preview explains the copy's contents, external retention and size limits before preparation. Keep Full captured album and Selected files distinct; older pages are deliberate, and every selected row remains removable. Show preparation stage, completed files and measured bytes without inventing a total. Ready shows the exact scope, count and ZIP size, followed by a separate Download ZIP or Share ZIP tap. Expired checks require Recheck access and another final tap. Cancel or lost access clears private facts. Size failures show safe aggregate measurements and Choose fewer files. Download requested and Share sheet closed are the final handoff messages. Hide floating ride controls; keep controls, status and errors readable with large text and assistive labels. Native receivers may show an opaque cache filename. Actual phone layout and receiver checks remain release gates.

Ride day sheet opens beside the ride checklist. Show an ordinary text preview, the generation date/time, explicit missing information and source timestamps. Print/save or share PDF is deliberate; View copyable text is a separately checked fallback. Explain that a saved sheet is a static reference and ask the member to review notes for personal details before sharing.

Photo grids use one top-level virtualized list, preserving every loaded item, three responsive columns, stable media references and explicit older-page loading. Search controls remain at the top and ordinary actions at the bottom. Reserve space for floating ride controls so album actions are reachable on small phones. No new photo cap or automatic download is introduced.

## App feedback

Keep the App feedback quick action on Me, with Ideas or issues beneath it. The shared Help/Family row explains that members can request a feature, suggest an improvement or report a problem. The existing screen starts with four wrapping radio choices and no initial selection: Request a feature, Improve a feature, Report a problem and Other. Use the existing 48-point Choices target, a visible contextual detail label, one optional Where in the app field and an optional screenshot. Keep the audience explanation, device/build information and one primary Send feedback action.

Show the remaining detail budget for the selected intent. Changing choices preserves the full draft and picture; an over-budget draft gets an inline correction rather than truncation. Your feedback keeps personal reports, status and the latest reply together. Submission confirmation must distinguish the local demo, confirmed live acceptance and an uncertain send. Both live personal and keeper histories offer the secondary Refresh feedback action without resubmitting. Show acceptance as soon as the server confirms it; the separate history read may continue. Keep uncertain-send recovery with the history even when the member edits the draft. Preserve newer edits during a send and retire drafts and late callbacks on account/session changes. Use the existing theme and artwork; actual phone keyboard, large-text and browser/native inspection remain release gates.

## Gallery removal, guest welcome and Lost & Found

Use the existing gallery viewer to open Request removal, with a clearly labelled optional reason and explicit submit. Uncertain requests keep Check request and Retry same request distinct. My removal requests lists the member's own outcomes without board notes. Reports must distinguish loading, failed load with Retry, unavailable source and a genuinely empty queue; the exact media preview disappears when its source or authority changes.

Keep Ride buddy below the booking/selected meet-up on the guest pass. Consent starts unchecked, and waiting for a host or organiser is plain status text. The confirmed card leads with the name to find, then place and Melbourne departure. Show buddy and bike photos is optional and separate from ordinary group photos. End introduction and meet-up changes use inline confirmation. A host's adult consent and inclusion of approved photos are separate explicit choices, followed by the organiser's own confirmation of that offer. Preserve typing and keyboard focus across unchanged background refreshes; remove stale details when access, sources or validity change. Ordinary pass controls remain usable if Buddy is unavailable.

Lost & Found opens from a ride and After the ride, using the existing Screen, Card, choices and confirmation controls. Show Lost/Found and the complete description, the poster and written state. Open and My notices are explicit tabs with page controls. Mark resolved says who marked it; it never claims an item was returned. Keep private proof/contact advice beside posting. Reserve room for floating ride controls at 320px and 390px. All three flows retain the approved artwork, existing stencil headings and readable body text.

- **Group-bed waiting list (candidate E04a):** keep the ordinary accommodation form, saved registration and Who's coming in the existing hub. Show the member's requested rider/pillion party and retained booking separately; label the waiting state “Waiting — no beds reserved”. Consent starts unchecked and resets when the actual desired details or consent generations change. Manager requests sit under the existing Run it section with the exact party and inline Book 1 bed / Book 2 beds confirmation. Never imply rank, reserved capacity or a partial two-person booking. Keep the editor and sharing controls mounted during refresh and privacy masking. Current saved booking remains distinct from a dirty draft and historical promotion; stale counts are identified while a refresh catches up. Uncertain join, withdrawal and promotion each keep their own recovery action. Use the current club components, plain explanatory body copy, stencil labels and approved artwork. Actual 320/390 and installed-device inspection remains a release gate.

- **Charity bike-place waiting list (candidate E04b):** keep ordinary booking and helper controls beside a separate waiting status. Lead with “On the waiting list · no bike places booked” or “Helper job booked · waiting for bike places”. Show the whole party and require an initially unchecked consent before sending; changes to the consented details reset it. Organisers use the existing Run it section, independent waiting/confirmed pages and inline Book N bike places confirmation. A historical full or promoted response never replaces a fresh booking check. Preserve typed ordinary details, distinguish unavailable reads from a confirmed absence, and keep exact Check/Retry actions after an uncertain response. The public front doors explain that guests must check their pass for updates. Waiting-only views omit booked-only guidance, arrival, recognition and Buddy controls. Use existing theme, stencil labels, readable body text and approved artwork. Actual small-screen, keyboard and assistive checks remain release gates.

## Dated gear reservations

Keep Borrow gear as the main entry, with a deliberate future-date search and a separate view of the member's reservations. Label planned pickup and return by, display dates as DD/MM/YYYY, and give the same four-digit-year guidance to assistive technology. Keep the selected window visible through item details and the request. A request, an accepted reservation and actual collection have distinct written states; search availability never promises a hold.

Show only the current participant's allowed details and actions. Conditions require deliberate confirmation and borrower agreement before collection. Preserve an unsent condition's original day across midnight, with an explicit Use this condition today action after a fresh read. Keep Check and Retry for uncertain commands without silently changing the original request. A custody problem originating from a dated reservation retains neutral wording even through My loans or Borrow gear, without exposing another borrower's dates. Use the existing inline confirmation, theme and artwork; actual phone keyboard, large-type and assistive checks remain release gates.

## Club equipment

Use the Club equipment row on Rides. The catalogue links the Rusty Bus to its existing screen, which adds one Service and attention row. Keep All equipment, Mine, Needs attention and the permitted Retired view distinct. Show the physical holder, appointed custodian, proposed return and actual return due with explicit labels. Appointment, offered handover, confirmed receipt and confirmed storage are different actions. Use the existing Screen, Card, ListRow, Field, Choices and inline confirmation components, with stencil headings and the approved artwork.

Keep an unsent proposed return date while the same authorised member searches and pages through eligible recipients. Clear the visible search, selection and date when access is withdrawn. Discard in-flight results for that old search before another page or a completed result can appear. Preserve an uncertain original command independently, with a deliberate Check original action control. An obsolete recovery control cannot resend the request for a replacement view. Explain that checking can finish an earlier action.

Use written states for service, attention, custody and recovery. Show due work and attention counts even when another condition leads the card. Distinguish Unknown cost from a recorded zero; hide private amounts from members without that permission. A voided linked repair leaves its task visibly open again. Retain readable notes and inline correction messages. Source checks cover contrast and shared control sizes; actual 390×844 and 320px layouts, large text, keyboard reach, outdoor use and assistive technology still need the release's browser and device qualification.
