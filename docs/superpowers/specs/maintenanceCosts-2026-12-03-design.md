# Optional private service costs

Bounded next-build increment, self-approved under AGENTS.md and the delegated approved dream scope. No release or hosted database change is authorised here.

Owners optionally record one actual AUD amount against existing work. Unknown is null, never zero; zero is an explicit amount. Parse decimal input as digits into integer cents, with no rounding. Bound each amount to 0..99,999,999 cents (AUD 999,999.99). No estimate, receipt, supplier, payment, attachment or new dependency.

## Approaches

Adding a field to work would automatically flow through existing JSON/export paths. A separate private cost table keyed by entry avoids that coupling and keeps the current export honestly costs-excluded. Choose the separate table, but increment the existing entry and book revisions atomically for a cost change. This prevents stale work/cost edits from overwriting a newer record. Use the existing maintenance lock order and owner checks. Approved active-book owners may set/change; all retained owners may read and clear, including Family, suspended owners and archived books. Never expose data through the garage, ClubData, contacts or notifications.

Each explicit confirmation sends an immutable request tuple (book, entry, expected revision, nullable cents) with owner-scoped idempotency. Retry returns a receipt without reapplying an older amount. Deleting work erases its cost and tombstones receipts. Account deletion cascades all cost data. The existing pinned-token transport and capture guard prevent dispatch or publication under a changed account.

An outer app-session lifetime provider, above all keyed account wrappers, retains separately keyed source/owner attempts through account switches, profile loading/errors and approval/session remounts. Actual authentication session-null clears all pending payloads and invalidates old completions; nullable rendered member data is never a sign-out signal. Epoch-guarded authentication bootstrap ignores late reads and errors. Confirmed account erasure clears only that source/owner through its lifetime erasure signal, including deletion confirmed after another owner signs in. Demo uses explicit persona sign-out and erasure signals. Disposing the app clears everything. Nothing is written to disk; restarting the app requires refreshing current history before making another change. This cannot duplicate a cost because there is only one current value per entry and every new mutation uses the current entry revision.

Read all work rows plus nullable costs by existing date/id keyset, 30 per page. All pages carry the same book revision; refuse mixed revisions. Recheck owner and book revision after completion before displaying the recorded total. Bound the full source to 10,000 rows and fail honestly if exceeded; never present a partial total. Copy: “Recorded total”, “Excludes work with no recorded cost. This is not the full cost of owning the bike.” Old service PDF remains costs-excluded.

## Direction contract

THESIS: one bike’s private actual costs, reached from its history; no dashboard or spending score.
OWN-WORLD: existing ink, bone and club-red tokens; stencil labels and numbers; standard Screen, Field, Notice, Button and ConfirmButton.
STORY: owner sees the total’s limits, finds existing work, optionally records an amount, then confirms the exact save/change/clear.
FIRST VIEWPORT: bike label, privacy and total caveat, then dated work rows. Selected work opens an inline labelled amount form with current value and explicit confirmation.
FORM: narrow extension of the existing maintenance list, no seed or replacement visual identity.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Verification

Test amount boundaries/malformed input, unknown versus zero, owner isolation, Family, archived and suspended read/clear, entry revision races, immutable retries and deleted receipts, account changes at async boundaries, malformed response rejection, complete paging, failed refresh hiding totals, and SQL cascades on a fresh synthetic PostgreSQL 17 database only. Root owns integration, independent review, whole-app checks and phone inspection. No commit or push by this lane.
