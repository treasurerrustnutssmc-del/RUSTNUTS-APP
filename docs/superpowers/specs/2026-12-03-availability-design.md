# Voluntary member availability

Bounded increment of dream-expansion, self-approved under Jeff's standing autonomous design authority. No production activation.

## Intent and scope

An approved non-Family member can say they are up for a ride, can help, or would like a catch-up. This is an explicit temporary note, never inferred presence. One current row per owner; no location, contacts, GPS, pushes, external sharing, background queue, history archive or public/guest projection.

## Approaches

1. Add availability to each profile: fewer records but makes an ephemeral signal part of identity and leaks lifecycle concerns into shared profile edits.
2. Reuse Help/Catch-up posts: established moderation but misrepresents being available as a request or a scheduled commitment.
3. A small separate member-owned note, with the existing member screen as contact/block/report entry. Chosen: truthful temporary state, narrow source and explicit expiry. The member profile remains the contact authority. Direct note-specific moderation is outside this slice; root must assess before release.

## Contract

`AvailabilityInput`: kind (`ride|help|social`), note (trimmed 1–160 Unicode characters), `audienceChapterId` (explicit null = whole club, otherwise current own chapter), `durationHours` (explicit 1, 4 or 24).

`AvailabilityNote`: ownerId (primary key), kind, note, audienceChapterId, startedAt, expiresAt, endedAt (nullable), revision (positive integer). Save uses expectedRevision (0 only when no row); end uses expectedRevision and always derives owner from auth. Save replaces the one existing row only after that note ends/expires; no implicit renewal/edit. Revision increments even when republishing. All expiry comparisons use instants with exclusive upper bound. Server supplies start and expiry. No table grants, RLS enabled, RPC-only API. Members and auth users are checked live, owner must currently be approved and non-Family. Both block directions hide peer rows. Own last row remains visible to explain ended/expired state and provide its revision; all peer reads require active expiry/audience/current owner. Chapter changes do not broaden old notes: old scoped note stops being visible when owner's chapter differs.

RPCs: `member_availability_list()` returns JSON array; `member_availability_save(p_input jsonb,p_expected_revision integer)` returns the saved JSON row; `member_availability_end(p_expected_revision integer)` returns updated row. Names/payloads parsed strictly; never expose contact fields. Atomic save/end and stale revision rejection prevent retries changing a newer note.

## UI and integration

One Availability screen using existing Screen/Choices/Field/Button/ConfirmButton/ListRow tokens. Own active note appears first with exact expiry and End now. Otherwise show explicit kind/audience/duration choices with no initial selection and a short note field. Clear the draft on account/access change. Below: active member notes and View member actions; Catch-ups and Help shortcuts reuse existing flows. No status suggestions imply someone's current whereabouts. Empty/loading/error/retry states are explicit. Dates DD/MM/YYYY, Melbourne time. Root owns navigation/provider wrapping/My plans entry and shared documentation/parity integration. Screen accepts onMember/onCatchUps/onHelp callbacks, avoiding root route edits.

## Failure and lifecycle

Access key includes viewer identity/status/approval/chapter, peer eligibility/chapter and block revisions. Render masks stale state immediately; lifecycle clears async work on identity/auth/access change. Live RPC pins the verified session token, checks identity after auth await and before fetch, and rejects a stale response. Demo writes check current authority immediately before mutation. Requests never automatically retry; unknown write results tell the member to refresh before trying again. Reads fail closed and never display stale notes after refresh failure. Clock refresh occurs on focus and every 30 seconds, with an exact timer at the nearest expiry.

Review correction: private rows exist in the visible screen only. A pure lifecycle controller combines navigation focus and AppState activity (the installed react-native-web maps browser visibilitychange to AppState). Losing either clears rows, cancels polling and invalidates pending requests. Returning performs a new authoritative read before showing notes. While visible, refresh every30 seconds after the preceding read settles; the read clears old rows before awaiting, so an outage never retains stale notes. This discovers incoming blocks, ended notes and owner suspension that outgoing-only client block data cannot detect. No reads from the globally mounted provider while Availability is hidden, and no automatic write retries. Use screen-focus wiring outside the session-keyed form to avoid a remount/focus loop. Android blur/focus additionally treats the notification drawer as inactive. Current RN0.88 AppState and React Navigation focus-effect docs plus installed web implementation checked before coding.

## Verification

TDD domain/demo/read-write guards and live transport, isolated SQL cases for matching rules, atomic stale revisions, both block directions, account/auth deletion, chapter changes, malformed payloads, direct table/anon/private-function access. Root runs shared parity/whole-app checks and fresh independent review. Browser phone-width review is preview evidence; installed-device and hosted activation remain separate gates.

Documentation checked 03/12/2026: https://docs.expo.dev/versions/v58.0.0/ ; https://supabase.com/changelog.md ; https://supabase.com/docs/guides/database/postgres/row-level-security . No relevant breaking change applies to this RPC-only Postgres/JS increment.
