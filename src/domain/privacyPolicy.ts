/**
 * The app's privacy policy, in one place. The Privacy policy screen shows it, and
 * `npm run build:privacy` turns it into site/privacy.html, the public page both app stores link to
 * (GitHub Pages publishes the site/ folder). A test keeps the page and this text the same.
 *
 * Written from an audit of what the app actually stores and sends (31/10/2026). When a feature
 * starts collecting something new, or sends it somewhere new, change this, bump UPDATED_ON and
 * rebuild the page.
 */

/** Where the policy lives on the web (the address given to Apple and Google). */
/** On the club website; the old GitHub Pages copy (treasurerrustnutssmc-del.github.io/RUSTNUTS-APP/privacy.html) stays up and points here. */
export const PRIVACY_URL = 'https://www.rustnutssmc.com.au/app/privacy.html';

export const PRIVACY_EMAIL = 'apps@rustnutssmc.com.au';

/** ISO date the policy last changed. */
export const PRIVACY_UPDATED_ON = '2026-12-03';

/** A paragraph, or a list of points. */
export type PrivacyBlock = string | { points: string[] };

export interface PrivacySection {
  id: string;
  heading: string;
  blocks: PrivacyBlock[];
}

export const PRIVACY_INTRO =
  'This is how the Rustnuts app looks after your information: what it collects, why, who sees it, where it goes and what you can do about it. We’ve kept it in plain English.';

export const PRIVACY_SECTIONS: PrivacySection[] = [
  {
    id: 'who',
    heading: 'Who we are',
    blocks: [
      'The Rustnuts app is run by Rustnuts Social Motorcycle Club Incorporated (“the club”, “we”), a social motorcycle club based in Greater Melbourne, Victoria, Australia. It is built by the club for its members, FNGs, supporters and their families.',
      `We follow the Australian Privacy Principles in the Privacy Act 1988. For anything in this policy, email us at ${PRIVACY_EMAIL}.`,
    ],
  },
  {
    id: 'collect',
    heading: 'What we collect',
    blocks: [
      'Mostly what you put into the app, plus what the club records about your membership and what the app needs to work. When the club first moves its member roster into the app, your board may load your email, mobile, emergency contact and bike registration from the club’s existing records before you sign in; you can check and change them on the Me screen.',
      {
        points: [
          'Your account: your email address, used to sign you in with a one-time code. There are no passwords.',
          'Your membership: your name, road name, chapter, membership status and dates (introduced, FNG, patched), who introduced you, your application note, positions you hold and your membership card.',
          'Your contact details: your mobile number and your emergency contacts (their name, relationship and phone number).',
          'Charity ride sign-in: the participant’s name, age group, role and seat, the adult signer’s name and any guardian relationship, the ride and instructions, the statements accepted and the time. An adult can also provide a phone number, rider’s bike registration and an emergency contact’s name and phone. A guest bike reservation records the booking name, email and number of places.',
          'Ride incidents: when an authorised officer files a report, it records the officer, time, place, observations, action and follow-up. It can include people involved in the incident.',
          'Your profile, if you add them: a short bio, your birthday (day and month only, no year), your bikes, and each bike’s registration and expiry.',
          'Rider details, if you add them: your licence class and expiry, and your first aid expiry.',
          'Club life: ride RSVPs and sign-ups, check-ins and attendance, meeting apologies and notices, votes and ballots, Road Rules sign-offs, Rusty Bus bookings and logs, ride routes and route files you upload, merch orders, swap and sell listings, build threads, nominations and awards, skills you offer and mechanic reviews.',
          'Club shop orders: what you order (designs, sizes, colours and how many), the email and mobile for the invoice, and how you get it. If you choose shipping, your delivery address goes on the order, and on your profile too if you tick “Save for next time” (you can change it at each order, or ask us to clear it).',
          'Chats: your messages, reactions, photos, videos, GIFs, voice notes and links, how far you’ve read in each chat, which members you’ve blocked, and any message you report.',
          'Knowledge shelf: when you share a tip or reference, approved club members can see your current name, words, shared date, and any source link or source date you add. Correcting it replaces the old words and records the correction date and your explanation. Withdrawal or board removal clears the content and attribution and closes its open reports. A report records a fixed concern and the reported revision. The reviewing officer can inspect the current entry. Minimal identifiers can remain to prevent a repeated submission. Deleting your account erases your shelf contributions and associated reports.',
          'Feedback and issues: if you send a report, what you write, where in the app it happened, a screenshot if you add one, and the app version, build and device (phone type and system version) it came from. It’s linked to your account and read by the app team (the chapter Treasurers and the NEC Chair and Secretary, who look after the app) so they can fix things and reply.',
          'Money: the fees and charges the club raises for you, the payments you tell us you’ve made (amount, date, method and your reference) and the receipts the treasurer issues. The app never asks for or stores card or bank numbers of yours.',
          'Club records: where the constitution needs them, board decisions about your membership and conduct records. If your board excuses you from a check-in or a Big 4 ride, the reason is recorded, which can be health or injury; only you, your chapter’s board, the club’s national office-bearers and (for check-in excusals) the club’s Auditor see it.',
          'Your location, speed and direction, only during a live ride you’ve turned on (see “Location” below).',
          'Forms on the club website (rustnutssmc.com.au): if you send a join enquiry, your name, email, chapter and note go to that chapter’s board; if you sign up for a charity ride, your name, email, phone and answers go only to the people running that ride and are deleted with it. Neither form needs an account.',
          'App usage: which screens each visit to the app goes through, and what kind of error showed on a screen (a connection problem, something you’re not allowed to do, a form to fix, or something else; never the words of the message), with the app version, the phone type (iPhone, Android or web) and whether the visit was signed out, a member, Family or the board. It isn’t linked to you: a visit is a random number made when the app opens (and again when someone else signs in), not linked to you or your phone, and no name, email, phone number, location or device ID is kept with it. Only the board sees it, as screens per visit and totals with no times, and it’s deleted after 90 days. Like everything the app sends, it passes through the request logs described under “Services that help run the app”. You can switch it off on the Me tab, under Privacy: “Help improve the app”; until you’ve signed in, screens are counted unless you switched it off before.',
          'Your phone: a push notification token so the app can send you alerts, your notification settings, and which device type you use (iPhone or Android). Like most online services, our servers also log the IP address and device details of each sign-in, for security.',
        ],
      },
      'We don’t read your phone’s contacts, your browsing, advertising identifiers or anything from other apps. There’s no advertising code in the app, and no analytics service: the only usage counts are the club’s own anonymous ones above. On Android two Google parts the app uses (the Maps SDK that draws ride maps, and ML Kit, which reads the check-in code) send Google usage and diagnostic data; see “Services that help run the app”. The club website (rustnutssmc.com.au) counts page views per day per page so the board knows which pages get read: the count keeps no cookies, no addresses, no device details and nothing about who, and it skips browsers that ask not to be tracked. (The ping passes through the same servers as the app, whose short-lived request logs are covered below under “Services that help run the app”.)',
    ],
  },
  {
    id: 'why',
    heading: 'Why we use it',
    blocks: [
      {
        points: [
          'To run your membership under the club’s constitution: applications, status changes, fees, meetings, votes and records.',
          'To organise rides safely: who’s coming, crews, briefings, where riders are during a live ride, and who to call in an emergency.',
          'To let members talk to each other in club chats and ride comms.',
          'To keep the club’s books and issue receipts.',
          'To send you notifications you’ve chosen, like new messages, ride changes and reminders.',
          'To answer what you ask Ask the club, and to do the things you confirm there.',
          'To keep accounts and the club’s records secure, deal with reported messages and posts, and find and fix problems, including the usage and crash data Google’s map and code-scanner parts collect on Android.',
        ],
      },
      'We don’t sell your information or share it with anyone for their own marketing, and there are no ad networks or ads aimed at you: the only ads in the app are the club’s own sponsors and their member deals. Photos and videos published on the club website promote the club (see “Who in the club can see it”).',
    ],
  },
  {
    id: 'see',
    heading: 'Who in the club can see it',
    blocks: [
      'The app’s rules decide who sees what, and the database enforces them:',
      {
        points: [
          'Approved members see each other’s names, road names, chapter, status, bio, birthday (day and month), bikes and photos, and the chats they are part of.',
          'Your mobile number is seen by your chapter’s board and the club’s national office-bearers, and by other members only if you turn on “Share my mobile with members”. During a live ride, the riders sharing on it can see the ride leaders’ numbers.',
          'Your email, licence and first aid details, bike registrations and emergency contacts are seen by you, your chapter’s board and the club’s national office-bearers. If you raise an emergency or “I’m out” alert on a live ride, the ride leaders also see your mobile and emergency contacts so they can help.',
          'For a charity ride, the people authorised to run its sign-in desk can read the declarations and optional contact details. A shared device may keep a pending request reference so the signer can check whether it arrived. The reference retrieves only a receipt and time. Reports are private to the authorised officer who filed them and, where their role permits, the responsible Road Captain. An officer who steps in under the escalation rules can read their own report.',
          'Your club shop orders are seen by you and the people who run the shop: the NEC Chair and Secretary, the Presidents and Treasurers, and anyone they name to help run it. A delivery address saved on your profile is seen by you, your chapter’s board and the club’s national office-bearers.',
          'Your fees and payments are seen by you, your chapter’s board (including its treasurer), the club’s national office-bearers and the club’s Auditor.',
          'Conduct records are seen by you, the board and, if you appeal, the appeal panel. They are deleted on the schedule the constitution sets.',
          'Family accounts see the home screen, the ride calendar, their own details and the Family chat (the one club chat members share with Family, where they can read and post). In the Family chat they see what’s posted there and the first name, road name, chapter and status of whoever posts or reacts. They don’t see the other chats, the member directory or members’ contact details.',
          'The Social Media Officer, their crew and the NEC can put photos from club chats on the public club website without asking the person who posted them first. Media from one-to-one chats and the Family chat stays off the website. The crew can also approve gallery photos and videos that the uploader has marked OK for the website. The website omits the uploader’s name, although a caption could name someone. If someone else puts one of your photos up, you get a heads-up when notifications are on, and you can take it down in the app any time. An existing website photo link can still load for about an hour after takedown.',
          'Anyone can see the club’s public information, such as chapters, sponsors, club links and published charity events, without signing in. Guest bookings and event passes are private.',
        ],
      },
    ],
  },
  {
    id: 'member-tools',
    heading: 'Member tools',
    blocks: [
      {
        points: [
          'Private service history records the work and parts notes, current odometer reading and date or kilometre tasks you enter for your own bikes. You can optionally record an actual cost in Australian dollars against a work entry, and clear that amount separately. Only the bike owner can see the journal and costs, including when the owner has an approved Family account. Removing the bike keeps its labelled history and pauses its tasks. Deleting your account erases your journal and costs. Exporting a service report is your choice. Recorded costs are excluded by default; you can choose to include them for that report, and the choice resets when you return to the report. A cost-inclusive copy shows recorded amounts and a subtotal that excludes unrecorded costs. Receipt attachments are not included.',
          'Borrow gear shows an item’s title, description, general area and availability to the chapter or club audience the owner chooses. Only the loan participants can see the private due date, accepted terms and each person’s notes on condition and return, subject to current access.',
          'Removing a loan from your history clears your view and your notes. The other participant can keep their record. Account deletion also clears your identity and the details you entered. If you owned the item, its catalogue text is cleared from listings and reports. An anonymous record can remain so the other person can still record what happened to an item that was out. A small request record prevents a retry from restoring erased details and is cleared when the account is deleted.',
          'Saved keeps private links to routes, messages, documents, photos, videos and listings you can access. The app checks your access to the original each time. If the original is deleted or you lose access, you can remove the saved link and the old content stays hidden.',
          'Catch-ups shares a host’s informal plan with the chosen chapter or the whole club. Members can respond In, Maybe or Can’t make it. Only the host receives the list of who responded. Existing blocks and reporting apply. Catch-ups are separate from official ride attendance and send no automatic alerts.',
          'Who’s free shares a short availability note only with the chapter or whole-club audience you choose. It does not infer your location or whether you are online. The note stops appearing to others when you end it or it expires, within 24 hours. Your latest note remains stored until replaced or your account is deleted.',
          'Ride jobs records the task description, optional assignee and due date, status and who changed or completed it. Current approved club members can read the checklist; guests and Family accounts cannot. The checklist keeps completed and cancelled jobs with the ride for follow-up.',
          'Quiet chat hours keeps your optional daily Melbourne-time window and the history of when those settings applied. That history prevents skipped chat alerts from returning in a later notification. It contains schedule details, not message text, is not shown to other members, and is removed when your account is deleted.',
          'I’m home safe sends an ordinary private message to each person you choose when you tap Send. The message includes the time you pressed Send in Melbourne time and uses no location data. It does not verify arrival or provide emergency supervision. The app keeps a receipt with the send time, count and message references so you can check an uncertain send. The receipt contains no message text and is deleted with your account. The messages follow the usual chat rules.',
          'If you tap Later on a patch vote, the app keeps the account, vote and date references on your device so it can remind you in the app on the next Melbourne calendar day if the vote still needs you. The reminder stores no ballot choice.',
          'A gallery removal request records the selected photo or video, your optional reason, a description of the item, and the request and decision times. It hides that item for you while your request is open. You can see your own request history; the board can review the report and its exact media. Removing the source closes outstanding requests and removes linked website listings. Deleting your account deletes the gallery removal requests you made.',
          'Lost & Found stores the ride, poster, Lost or Found choice, short description and notice status. Approved club members other than Family can see current open notices, subject to blocking and reporting. The poster can see their own resolved and withdrawn notices. Keep identifying proof and contact details out of the public-to-members description. Notice reports go to the existing board queue. Deleting the poster’s account or the ride removes the notice and clears its description from report snapshots. An opaque retry record can remain after ride deletion to prevent an old request restoring the notice; deleting the account removes that account’s retry records.',
        ],
      },
    ],
  },
  {
    id: 'guest-passes',
    heading: 'Charity event passes',
    blocks: [
      'You can book a published charity event without a club account. A private pass opens a summary of that one booking and the current approved meet-ups. If you join a meet-up, the event organiser and the current host can see the display name and number of people you choose to share. Joining a meet-up does not make a payment, sign the ride declaration or record your arrival.',
      'Remembering a pass is optional. On the website, a confirmed pass can be remembered in this browser on your own device so you can reopen it after reloading or closing the page. Anyone using that browser may be able to open it, so do not remember it on a shared or public device. On the phone app, Remember keeps the private pass key and its references in your device’s secure storage. Both remembered versions keep only the private key and event/pass references and expiry, not the booking form, names, contact details or declarations. Forgetting a pass removes the saved key from that browser or app and leaves your booking in place. Pass expiry ends access through the pass. The event record rules below still apply.',
      'A meet-up host can choose a portrait, bike photo and short bike description to share with booked guests. An organiser approves that exact version. The app does not copy a profile photo, bike registration, address or private bike record into the meet-up. Removing or replacing the photos affects photo approval and leaves attendance in place. Links already issued can remain usable briefly, and copies already downloaded may remain with the person who saved them.',
      'Ride Buddy is optional. An adult guest who has joined a meet-up can ask its host for a personal welcome using the display name and party size already chosen for that meet-up. The host must separately agree and an organiser must confirm the introduction. The guest’s pass, current host and authorised organisers can see the arrangement; other guests and ordinary members cannot see the pairing. The request records its booking and meet-up references, state, consent and confirmation times and the people who accepted and confirmed it. A host can separately include the exact approved portrait and bike photos in that introduction, or offer a name-only welcome. No date of birth, child details, private phone number or location tracking is added by Buddy.',
      'Ending an introduction or changing the selected meet-up stops the personal welcome from appearing and leaves the event booking in place. Ended request references can remain until the pass expires and routine cleanup removes them. Removing the ride or its pass removes those linked request records. Photos already downloaded cannot be recalled.',
    ],
  },
  {
    id: 'location',
    heading: 'Location',
    blocks: [
      'The app uses your location only when you start sharing on a live ride. While it’s on, the other riders sharing on that ride can see where you are, how fast and which way you’re heading on a map, and the app can keep sharing while your screen is off. It switches itself off when you stop, at midnight as ride day ends, or 12 hours after you switched it on, whichever comes first.',
      'We don’t keep a history of where you’ve been. Only your latest position is stored, and it’s deleted when you stop sharing. Any alert you raise during the ride (like “I’ve stopped” or an emergency) keeps the place you raised it until the ride’s live window closes at midnight at the end of ride day (the day it finishes, for an overnight ride), and is then deleted with everything else from the ride.',
      'Ride weather and maps use the ride’s route and meeting places, not your own location.',
    ],
  },
  {
    id: 'media',
    heading: 'Camera, photos, microphone and voice',
    blocks: [
      {
        points: [
          'Camera: only when you take a photo or video to share, or scan the club’s check-in code. On Android, Google’s ML Kit reads the code on your phone; the picture stays on the phone.',
          'Photos and videos: only the ones you pick to share. Photos are resized before they upload. Media is stored privately and follows the access rules of its chat, listing, post, album or guest meet-up. The public website copies described above are available to anyone. The people who deal with a reported message can open its photo (for a private chat, the reporter’s chapter board).',
          'When you share to a ride album, the app uses the photos and videos you select for that album. Shared text becomes a caption only if you choose it. Website permission starts off. If a submission is unconfirmed, the app keeps the same batch available to check or retry while the app stays open. It does not keep a background upload queue.',
          'Microphone: for voice notes you record and for ride comms. Ride comms is live voice between riders on the same ride. It isn’t recorded.',
        ],
      },
    ],
  },
  {
    id: 'services',
    heading: 'Services that help run the app',
    blocks: [
      'We use these companies to run the app. Each one only gets what it needs for its job:',
      {
        points: [
          'Supabase stores the club’s data and files. Our database is in Sydney, Australia.',
          'When public video sharing is enabled, approved gallery videos and their preview images are copied to the club’s Cloudflare storage for the public website. They appear after the copy is ready. Taking a video down removes it from the website gallery and queues deletion of the Cloudflare copy.',
          'Google (Gmail) sends your sign-in code emails from the club’s email account.',
          'Expo delivers app updates and passes notifications to Google Firebase Cloud Messaging (Android) and Apple Push Notification service (iPhone). They see your device’s push token and the text of each notification. When the app checks for an update it also sends Expo a random install ID and, if an update failed to start, the crash error it gave; we use that to fix problems, and it isn’t tied to you or your account. On Android, Firebase also gets an installation ID, the app version and device details when the app first starts.',
          'LiveKit carries ride comms voice between riders, live. It isn’t recorded. LiveKit gets each rider’s member ID, short name and the ride’s room, plus the phone’s internet (IP) address and device details, and keeps a record of each session.',
          'Ride weather: our server asks WillyWeather (Bureau of Meteorology forecasts) and Open-Meteo (wind gusts) for the ride’s route points and days. They get those points and our server’s address, not yours, and not your name or account. If our server can’t answer, your phone asks Open-Meteo directly, so Open-Meteo gets the ride’s route points and places and your phone’s internet (IP) address. Looking up a ride’s meeting place on the map also goes from your phone to Open-Meteo.',
          'Google Maps (on Android) and Apple Maps (on iPhone) draw ride maps. On Android, Google’s Maps SDK sends Google your phone’s internet (IP) address, device and app details, a random ID, crash reports and how the map is moved and zoomed, which Google handles under its own terms. If you tap Navigate, the route opens in your maps app, under that app’s own privacy terms.',
          'Google ML Kit (on Android) reads the club’s check-in code on your phone. The picture stays on the phone; Google gets a random install ID and usage and diagnostic data about the scanner.',
          'GIPHY supplies GIFs for chats. Your phone asks it directly, so it gets the words you search for and your phone’s internet (IP) address, and GIFs in chats load from its servers. GIPHY handles that under its own privacy policy.',
          'Link previews: when you post a link, our server fetches the page to get its title. The preview picture then loads from that website, so the website sees the internet (IP) address of each phone that shows it.',
          'Anthropic (Claude) answers Ask the club. When you ask it something, your question, the chat so far and a summary of what you can already see in the app (the ride calendar, the Rusty Bus, your own fees, members’ names and roles, and the chats you can post in) go to Anthropic to answer. Anthropic doesn’t train its models on them, normally deletes them within 30 days (longer only if they’re flagged for a safety check) and handles them under its commercial privacy terms. Nothing is done in the app until you tap Confirm.',
          'Anthropic also sums up chats when a member taps Catch me up: the chat’s newest messages (who wrote them, when and what they said) go to Anthropic to write the summary, under the same terms. The summary isn’t kept by the club.',
          'Anthropic also drafts meeting minutes when a board member uses Draft from Otter: the meeting’s transcript (what was said, as the secretary’s Otter.ai account wrote it down), the agenda, the board’s roles and the names, road names, chapters and membership status of members who could have been there go to Anthropic to write a draft, under the same terms. The board member checks the draft before anything is saved.',
          'Ask the club, Catch me up and Draft from Otter each ask your permission in the app, naming Anthropic, before you first use them. Nothing goes to Anthropic from any of them until you say yes.',
          'Club shop orders go to the club’s order system so the shop can number them and email your invoice: Make.com runs the club’s order automation, Google Sheets, Docs and Drive hold the club’s order log and invoices, and Resend sends the invoice email. They see your name, road name, email, mobile, delivery address and the items you ordered.',
          'Ride files you send to Garmin or another app, and things you share out of the app, go only where you choose to send them.',
        ],
      },
      'Some of these companies may handle data outside Australia, such as in the United States. We pick providers that protect it, and we only send what each needs.',
    ],
  },
  {
    id: 'safe',
    heading: 'Keeping it safe',
    blocks: [
      'Everything travels encrypted between the app and our servers. Every table and file in the database has rules that limit who can read or change it, so the app can’t show a member something the rules don’t allow. Only a few club officers who build and run the app can reach the system directly.',
      'If there’s ever a data breach likely to cause serious harm, we’ll tell the people affected and the Office of the Australian Information Commissioner, as the law requires.',
    ],
  },
  {
    id: 'keep',
    heading: 'How long we keep it',
    blocks: [
      {
        points: [
          'Live ride locations: deleted when you stop sharing, and anything left from the ride (including alerts) once its live window closes.',
          'Guest bookings, ride declarations and incident reports are separate event records. Deleting a club account does not automatically erase them. The app has no automatic expiry for these records. Ask the club at apps@rustnutssmc.com.au about access, correction or removal, including for a child or guest.',
          'Notification queue: deleted after 90 days.',
          'Ask the club: the club doesn’t keep your questions or the answers. They stay on your phone for that chat only. The club keeps a count of how many questions each member asks a day (cleared after two days) and what each month costs. Catch me up: the summary isn’t kept, and each one counts as one of the day’s questions. Draft from Otter: the club doesn’t keep the transcript, only the minutes the board saves, and a count of how many times each meeting was drafted.',
          'Conduct records: deleted on the dates the constitution sets.',
          'Financial records, receipts, meeting minutes and votes: kept for at least 7 years, and longer while the club still needs them. That meets the record-keeping rules for Victorian incorporated associations (7 years) and the tax office (5 years).',
          'Your account and profile: until you delete your account. That removes your sign-in, profile, contact details, emergency contacts, bikes, messages, member ride bookings and listings straight away. The club keeps its books, minutes, votes, attendance, conduct records, past board seats, Rusty Bus bookings and logs, routes you uploaded and past merch orders, showing you as “Former member”, and clears your photo files. Reported messages, posts and profiles are generally kept as reported for the board to deal with; the Borrow gear, gallery request and Lost & Found exceptions are described under Member tools. If you’re on the website photo crew, photos you put on the club website straight from your phone stay up until someone takes them down. If the club loaded your place from its member roster, the roster keeps your name, email, membership level and dates, so your membership history stands and a deleted account can’t be used to take that place back without the board. Copies of your club shop orders in the order system (Make.com, Google Sheets, Docs and Drive, and Resend) stay as club financial records.',
        ],
      },
    ],
  },
  {
    id: 'choices',
    heading: 'Your choices and rights',
    blocks: [
      {
        points: [
          'See and fix your details: most of your information is on the Me screen, where you can change it. For anything else, ask us.',
          'Turn things off: location sharing, notifications and phone sharing are all your choice, and you can change them any time in the app or your phone settings.',
          `Delete your account: in the app, go to Me › Notifications and privacy and tap Delete my account (family members: at the bottom of Me; applicants: at the bottom of the waiting screen or the Ask to join form). If you hold a board or national seat, step down first; the National Chairman’s seat changes by the club’s vote, so the Chairman emails us instead. Or email ${PRIVACY_EMAIL} from the email you sign in with and we’ll delete it within 30 days. Deleting your app account doesn’t end your club membership.`,
          `Get a copy: ask at ${PRIVACY_EMAIL} and we’ll send you the information we hold about you.`,
        ],
      },
    ],
  },
  {
    id: 'children',
    heading: 'Children',
    blocks: [
      'Club accounts are for adults, Family accounts included. The app’s join form asks everyone to confirm they’re 18 or over. A parent or guardian may use the charity ride form to give permission for a named child to travel as a passenger. The adult supplies the child’s name, age group and seat. The child does not need an account.',
    ],
  },
  {
    id: 'complaints',
    heading: 'Questions and complaints',
    blocks: [
      `Email ${PRIVACY_EMAIL}. We’ll reply within 30 days. If you’re not happy with our answer, you can complain to the Office of the Australian Information Commissioner at oaic.gov.au or on 1300 363 992.`,
    ],
  },
  {
    id: 'changes',
    heading: 'Changes to this policy',
    blocks: [
      'If we change how the app uses your information, we’ll update this policy and the date at the top, and tell members in the app if the change matters.',
    ],
  },
];

/** "31/10/2026" from an ISO date. */
export function privacyUpdatedLine(iso = PRIVACY_UPDATED_ON): string {
  const [y, m, d] = iso.split('-');
  return `Last updated ${d}/${m}/${y}`;
}
