# Ride album entry wording

Bounded clarification, 3 December 2026. Jeff permits clearer names and asks that existing capabilities be audited before creating duplicates. Superpowers audit found the ride already links to its album through RideChatRows; route reviews already exist in RouteRatings on the route screen. No new post-event destination is needed for this increment.

The album subtitle currently says it contains photos from the ride chat. The reviewed album implementation also contains direct gallery contributions and videos. Change that subtitle to **Photos and videos shared for this ride.** Keep the existing Ride album title, destination, permissions and position. This is an Impeccable clarify pass using the existing typography and ListRow; no layout or artwork change.

Root owns the one-line edit in src/screens/chat.tsx. It is a reversible copy correction with no new rule or data; do not add a test that only repeats the string. Include typecheck/lint and the ride-to-album journey in the combined sixth-batch phone inspection. Existing chat/gallery behavior remains covered by the combined suite.

Status: designed and implemented; combined verification pending.
