# Shared website ride labels

2 December 2026. Bounded integration repair, self-approved under Jeff's autonomous website/app instruction and AGENTS.md. Superpowers design/test/review and Impeccable incumbent website styling apply. No hosted change or publication.

The new app supports one host and several descriptive labels, but `public_rides()` preserves a single-category legacy signature and the website uses that one label for chapter lists. A North + Whole club + Supported ride can therefore disappear from both chapter lists. Website fallback Google descriptions also parse only the first Label tag.

Selected approach: add `public_rides_labeled()` alongside the unchanged legacy RPC. Reuse the existing public projection for its exact publication window, cancellation and app-note privacy; append effective labels, host category and guest-welcome boolean from the same rows. The existing `/rides` service switches to the additive projection and explicitly allowlists output fields. No new calendar, accounts, content publication or table grant. Database deployment must precede the Edge adapter; older website clients still receive their existing fields.

The website consumes typed labels when present and parses repeat/comma-separated Label/Labels tags only for legacy calendar fallback. Whole club lists once in both chapters; a host-only event lists under that chapter; external labels alone retain existing calendar-only placement. Hosting does not imply public guest permission. Typed labels outrank prose. Legacy category determines the calendar colour; captions show host, Whole club, supported/external status and Guests welcome when explicitly supplied. All label text is an allowlisted value. Existing artwork, fonts, layout and charity booking flow remain intact.

Use Melbourne dates for upcoming filtering and display independent of the visitor's timezone. Multi-day rides remain until their last day; all-day end dates are exclusive. Keep cancellations visible and clearly named. No private app notes or member details are exposed. Tests cover North + club + supported, West-only, no-host external, duplicates, legacy tags, malicious values, Melbourne day boundaries and inclusive/exclusive endings.

Alternatives rejected: encoding labels into free-form notes obscures authority and conflates public and private prose; changing the legacy return signature breaks installed clients; maintaining a website-specific event list duplicates the source.

Root owns migration 150, API ride blocks and website calendar/helper changes. Host-recognition owns separate guest photo blocks. Independent review and synthetic phone/desktop rendering precede commit; live event correction and deployment remain release work.
