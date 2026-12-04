# Saved, guest charity and gallery checkpoint

This checkpoint adds private Saved routes/messages, public charity discovery and strictly published bookings, server-side gallery search and older ride albums. It includes the explicit GPX BOM guard, named live-ride test fixtures, clearer gallery labels and the lower default floating ride-comms position. Guest event passes, guest meet-ups, buddy photos and member help requests are separate work in progress and are not included.

## Verification

- Combined app suite: **4,252 tests; 4,251 passed, one skipped, zero failed**. `npm run typecheck` and full `npm run lint` passed. A demo web export passed to a temporary directory outside the repository.
- Initial full app run exposed one stale heading-copy expectation and three generated-site comparisons after recovering the sibling website checkout. The heading test now expects the approved "Member sign in" copy while retaining its level-one accessibility assertion. All seven generated website text files matched the expected content exactly after CRLF normalization; restoring their committed LF bytes cleared the comparisons without changing website content. Fonts and Chris's 17 road-rule diagrams also matched byte-for-byte.
- A fresh local PostgreSQL 17.12 database applied **all 136 migrations** through `20271101090000_route_gpx_bom.sql`. Isolated clones passed Saved, guest charity, gallery search, existing gallery/cursor, website signup, charity signup, participation, route and live-ride tests. **1,623 shared demo/SQL parity cases agree**, including refusal messages. Windows-only output-path adaptations remain in temporary files; assertions are unchanged.
- Independent reviewers found no remaining Critical or Important issues in Saved, public guest charity, gallery search, or the GPX/live-fixture/comms corrections. Guest review included two-session booking-capacity and publication-withdrawal probes. Saved review included concurrent-key and account-reset request probes.

## Phone checks

- Saved at 390px and 320px: empty state, save a route, locate it in Me, save a chat message, read its fresh content, and remove it from Saved.
- Public guest flow: discover the supported charity ride without membership, view cause/time/place/capacity, register a synthetic helper and see the separate booking/payment/declaration/arrival explanation. Fixed four mixed-child Notice bodies to use explicit themed text; root visually verified readable helper confirmation at 320px.
- Gallery at 320px and 390px: caption search, zero-results recovery, Clear, separate Posted year and Ride year filters, 2025 album filtering, an older empty album, and photo-to-chat-to-Back navigation. Server-side tests cover matches beyond the initial page; the small demo gallery itself does not prove that large-volume case.
- Native iOS/Android rendering and live deployment checks remain release gates. The demo uses synthetic data only.

Follow-up in the frozen batch-two demo: root cancelled a synthetic shop order, archived it, found it with Show archived cancelled orders, restored it, and verified it stayed out of Open orders and Home Needs you. Home's total fell from 11 to 10; unrelated legacy merch reminders remained. This does not establish the cause of the real Dysco reminder. Root also created a North-hosted Whole club + Supported ride with Guests welcome and verified the combined badge wraps inside its card at 320px, with the title and actions readable.

## Website and release boundary

The separate `rustnutssmc` website branch consumes the same new guest-event and booking endpoints; its patch, tests and phone review are tracked separately. Rollout order remains migration, site-api, then clients. No migration was run on the hosted database, no real booking/member record was changed, and no store submission or public update was made. New native guest-pass storage dependencies are outside this checkpoint. Current branch push/commit is a review checkpoint, not evidence that members received an update.
