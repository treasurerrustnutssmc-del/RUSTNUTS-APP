# Shared website ride labels implementation plan

> Use superpowers:executing-plans. Root implements this bounded repair; a fresh reviewer checks the complete patch.

**Goal:** A multi-labelled ride appears automatically in the correct website chapter lists with its host intact.

**Architecture:** Additive public SQL projection, the existing allowlisted site-api, and a pure website calendar helper used by the incumbent home page.

**Tech:** PostgreSQL 17, existing Supabase Edge TypeScript, plain website JavaScript and Node tests; no dependency.

**Spec:** `docs/superpowers/specs/2026-12-02-website-ride-labels-design.md`.

**Constraints:** No hosted writes, copied calendar, direct table grants, private app notes, publication or changes to artwork. Migration before Edge deployment. Legacy RPC remains unchanged.

**Review focus:** Mixed host/club/external labels, legacy fallback, injected extra fields, private website-off rides, visitor timezone and cancelled/multi-day events.

- [x] Add failing API allowlist and SQL/public projection assertions; observe red. Create migration through CLI and rename to `20271101150000_public_ride_labels.sql`; implement and pass on a private clone of integrated138_clean.
- [x] Add failing website projection and chapter/date tests, then implement `app/ride-calendar.js`, additive `rideToEvent` fields and minimal home-page integration. Preserve old category colours and fallback.
- [x] Run affected API tests, full website suite, whitespace checks; inspect 320px/390px and desktop synthetic multi-label content.
- [x] Fresh independent review and focused re-review; important timezone finding resolved. Current limits recorded and SQL registered with the combined runner. Website checkpoint is separate; app files await the combined fourth-batch checkpoint.

Documentation consulted: Supabase changelog and database functions guide on 2 December 2026; no applicable breaking change for these fixed-path SQL/RPC APIs.

Evidence: website suite 81 passed, one skipped; site-api 24 passed; typecheck passed. Scoped Edge lint reports only two pre-existing import-order warnings, zero errors. Original public_rides and new public_ride_labels SQL pass sequentially on synthetic `public_labels_review`. New SQL registered after the existing public feed test. Local 8785 website preview showed correct West/North membership and wrapping at desktop, 390px and 320px with long titles and cancellation. No real event or website write occurred.

Ruling: the rendered calendar exposed literal `/undefined` destinations for app-created events because the incumbent mapper set `url: undefined`, which FullCalendar rendered as text. The mapper now omits absent/unsafe destinations and preserves valid HTTPS calendar links. Added a failing mapper import/regression, then six calendar tests passed within the full 81-pass suite. This repairs an observed broken navigation without inventing a new event page. Final rendered href confirmation and independent review remain.

Final review evidence: all four app calendar entries have no href. Review found visitor-local grid dates despite Melbourne chapter dates. A seventh red-to-green calendar scenario now covers four visitor zones, summer/winter, the Melbourne DST jump and all-day dates. FullCalendar 6's documented named-zone UTC-coercion mode receives Intl-converted Melbourne wall times/offsets and a matching now callback; no dependency. Final website suite: 82 passed, one skipped. Root rendered the 4 December 13:30 UTC synthetic event as 5 December 12:30 am with the browser timezone temporarily set to Los Angeles, then cleared the override. Fresh reviewer re-read both timezone and repeat-ride fixes: no remaining important findings. Public-feed SQL also passed in the combined 142-migration synthetic database; no hosted write or release.
