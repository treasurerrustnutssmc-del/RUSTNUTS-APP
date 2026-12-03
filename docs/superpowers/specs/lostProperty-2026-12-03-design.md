# Ride lost property — bounded design

Approved implementation direction by root on 03/12/2026; Jeff may veto. This extends the established Operate UI, with no new brand assets.

Help supports skill/tools/trailer/lift requests and offers; Swap supports sale/swap/free/wanted listings. Neither has a ride relation or this lifecycle. This feature keeps their contracts intact.

One screen belongs to an existing ride, including historical rides resolved by ID. Current approved non-Family members see Open and My notices, in explicit 20-row pages. A notice contains Lost or Found and a club-visible description of at most 160 characters. Keep identifying proof and contact details out of the notice and discuss those privately. There are no photos, public/guest access, contact fields, claim records, custody records, money or notifications.

Only the poster can mark an open notice resolved or withdraw an open/resolved notice. No edit or reopen. The wording is “Marked resolved by the poster”; changing a notice does not prove an item was physically returned. My notices retains the poster's own resolved/withdrawn history. Other members only see open notices by currently approved non-Family posters; current ride access, member visibility, both block directions and open reports apply. Creation uses the existing posting-rules gate. Existing member-profile controls handle private messages, blocking and profile reports.

Notice-level ReportBox uses the existing content-report queue. The snapshot contains the notice kind/description and ride reference; report reasons and board facts never enter ordinary notice reads. Reported notices disappear immediately for the reporter. Existing canActOnContentReport/private.can_act_on_content_report authority handles dismissal/takedown, including existing held/acting rules. No new board powers or queue are introduced. All existing report kinds delegate to their original functions.

New RPC-only notices and request receipts use owner+request idempotency, immutable retry tuples, expected revisions and row locks. Same-request Retry can never recreate a later withdrawn notice. Check request only reads the receipt. Unknown writes retain the exact attempt in a foreground, account/mode/ride-scoped lifetime; no new attempt until resolved. No durable background queue is claimed. Auth changes, A→B→A, blur/background, unavailable schema and offline/stale refresh hide facts. Reads and writes pin the initiating owner token and recheck current guards.

Owner or ride deletion removes notice content and replaces the notice's report snapshots with “Notice no longer available”. Existing report records retain their established moderation lifetime. Receipt tombstones prevent replay from recreating removed content; account erasure deletes that account's receipt records and foreground pending requests. Report snapshot writes lock the notice before reading its evidence; moderation locks notice then reports so deletion cannot race an upsert and restore erased content.

Root owns entries, navigation, provider/report integration, PRODUCT/DESIGN/privacy, parity and canonical runner wiring. Worker owns lostProperty files, migration 20271101290000 and its SQL tests. No production changes, releases, commits or outgoing messages.
