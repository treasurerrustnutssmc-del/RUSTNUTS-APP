# Find photos and older ride albums

Bounded extension of the existing member gallery, approved by root under the autonomous build scope. Members can find a remembered photo without loading the whole history, or open any permitted past ride album even before photos have been added.

## Behaviour

- Photos keeps its three-column grid and existing viewer/source links. An explicit Search action applies case-insensitive literal keywords across captions/message text and associated ride title/place. Every whitespace-separated keyword must occur; `%`, `_` and punctuation are literal. Limit query text to 100 characters.
- Optional **Posted year**, **Ride** and **Added by** filters combine with keywords. Posted year uses the media group's upload/message timestamp in Australia/Melbourne, not a guessed capture date. Changing filters starts a fresh page; stale requests cannot replace the current query.
- New authenticated search returns permitted media total, a source-qualified composite cursor `(created_at, group UUID, gallery boolean)`, and whether older results remain. Never split a chat message, lose timestamp ties, round PostgreSQL cursor precision or filter only a downloaded page. Existing photo RPCs remain unchanged.
- **Ride albums** replaces the tab label Ride walls. Search title/place and **Ride year** (ride start in Australia/Melbourne). Browse past rides including empty noncancelled albums; cancelled past rides remain only when they contain visible media. Paginate by `(starts_at, ride UUID)`. Open the existing ride album screen and preserve upload rules.
- Filter options derive from permitted data. Contributor IDs come only from visible media; labels come from members already available to the caller. Missing or blank labels are omitted from the named picker; anonymous/former contributions remain visible under All contributors. Never expose blocked identities through options, counts or search text.

## Privacy and compatibility

Search applies approval, non-Family membership, readable-chat, non-direct-chat, block and removal rules before matching, totals, options or pagination. Authenticated functions use the existing guarded gallery query architecture, empty search paths and explicit grants; no RLS relaxation. Private helpers are not callable by clients. Search does not join private member records or add member names to searchable text.

The member-private gallery and the public website are distinct. `public_site_photos` continues to expose only separately approved public content; this change adds no website gallery, publication action or public search endpoint. Typed query/page contracts can be reused by an authenticated web surface later. No external search/AI service, native dependency, uploads or live writes.

## Phone presentation

Preserve DESIGN.md ink/steel/bone and stencil headings. Use existing Field/Button/Choices/ListRow patterns. Keep search visible; reveal optional filters inline, with searchable ride/contributor choices and clear selected values. Keep controls at least 44px, allow wrapping at 320/390px, and show result counts, loading, retry, empty results and Clear. Photos remain the visual focus once filters collapse. Root owns actual phone-size browser review; device performance/accessibility remains a separate check.

## Validation

RED/GREEN domain, demo and SQL cases cover combined keywords/filters, literal punctuation, Melbourne year boundaries, hidden direct/board/group media, blocked/removed items, anonymous authors, denied members, exact totals, timestamp/source collisions, entire-message pages, microsecond cursors, empty/cancelled/older albums and pagination. Live adapter tests preserve complete cursors and parameters. Existing cursor/gallery/privacy tests remain green. Add stale-query state tests, typecheck, lint and an independent review before integration.
