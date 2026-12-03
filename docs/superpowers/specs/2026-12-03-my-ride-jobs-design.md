# My ride jobs

Bounded read-only increment, self-approved under Jeff's standing autonomous design authority, within the dream expansion. Root integrates shared files and performs independent review; no production activation.

## Audit and approach

My plans currently derives meeting action items from ClubData.actionItems. The new private.ride_jobs checklist is separately stored and read per ride; it does not appear in those action items. Current canReadRideJobs/private.ride_jobs_list and rides_for_members permit current approved non-Family members to read existing rides. There is no findMyCommitments implementation to extend. Cancelled rides remain readable.

Considered merging every ride checklist into ClubData (eager private data and N+1 requests), calculating a mirror commitment store (drift), and a dedicated paginated own-assignment reader. Choose the reader: query the existing assignee index directly, join existing rides once, and use the existing RideJobs screen for all writes. The demo adapter must read the same existing ride-job Map, not a second seed or write path.

## Data contract

MyRideJob fields: id, rideId, description, dueOn, rideTitle, rideStartsAt, rideAllDay, rideCancelledAt. No other assignee, contacts, actor history, crew, route, briefing or private extra data. Open jobs only, assignee=auth.uid(), current approved non-Family membership and actual undeleted auth/member account. Past rides remain until their jobs are completed/cancelled/reassigned, and cancelled rides are explicitly labelled.

RPC public.my_ride_jobs_page(p_cursor jsonb default null,p_limit integer default20) returns {items,nextCursor}. Cursor {ownerId,createdAt,id} is tied to the current account and sorts immutable job.created_at then job.id ascending. Page size1–50, default20. No total/count promises. Read permissions follow existing ride jobs; the RPC derives identity and grants no new table access. Database reads are one bounded query using existing assignee indexing, not a request per ride.

## Flow and freshness

Root adds My plans → My ride jobs. MyRideJobsScreen accepts onRideJobs(rideId). Each row shows description, ride/date, optional due date and clear Cancelled ride label; row opens existing RideJobs. Intro explains these are open assignments and refresh checks new assignments.

Only the current page is retained. Next/Previous replace rows after an authoritative request; cursor history contains IDs/timestamps only. Refresh starts again at page1, so new assignments sorting before an old cursor are discoverable. Pages are live views, not a frozen export; current assignments/revocations are rechecked on every page request. Empty later pages offer Return to first page rather than claiming no assignments exist. No global count or silent truncation.

Screen focus and AppState activity form the privacy boundary. Hiding unmounts the page, clears private rows, cancels timers and invalidates in-flight responses. Resume rereads. Visible pages refresh from the current cursor every30 seconds, clearing prior rows before awaiting; only an active screen polls. Local loading/error/offline club data fail closed. Live transport verifies/pins the owner's session token, guards at actual fetch and response, and rejects account A-B-A changes. No offline private cache or automatic write.

## Verification and ownership

New myRideJobs-prefixed domain/data/screen files/tests plus reserved migration20271101270000 and isolated my_ride_jobs_test.sql. Root owns demo-store additions, MyPlans route/link, shared database types/parity/runner/PRODUCT/DESIGN. TDD covers assignment changes, completion/cancellation, missing rides, cancelled rides, tie pagination and foreign cursor, actual demo source, malformed RPC projection, account/auth/focus race and stale page responses. SQL uses a unique disposable local database with repo stubs; shared cases run demo and live rules. Root runs combined checks and390px demo/live inspection.

Existing brand, primitives, stencil and48px actions are inherited; no artwork or dependency changes. Fresh Supabase changelog/RLS and Expo58 docs checked03/12/2026; no relevant breaking change affects this read-only RPC.
# Historical checklist navigation review fix

Bounded correction approved under the existing autonomous scope: a job can belong to a finished ride which `ride_calendar` correctly omits. The existing `RideJobsScreen` must resolve the selected ride independently of that calendar before deriving its permission scope.

Use the existing `public.rides` primary-key SELECT and `rides_for_members` RLS policy. Read exactly the selected ID with a pinned initiating user's token, use the existing `toRide` mapper, and build a private copied context for this screen. Never persist this ride into global ClubData, trust route-supplied ride facts, load all historical rides, or add another completion endpoint. Cancelled rides remain valid follow-up checklists. Missing or denied rides display the existing unavailable recovery state.

The screen must discard the private selected context and outstanding reads on account/authority/mode/selected-ID changes, focus loss and backgrounding; resumption performs a fresh authoritative read. Manual refresh also reloads the selected ride. Reads and existing list/save/complete calls use an initiating-owner-pinned transport and stale response guard. Existing server functions remain the final authority for each operation, including reassignment or revocation after opening.

Verification: reproduce an own open job on a finished cancelled ride absent from the calendar, resolve that selected ride, and complete through the existing checklist in demo and local SQL. Test lost approval/Family/missing ride, owner A-B-A during token lookup, late selected results after focus/account invalidation, and no global context mutation. Root owns rendered navigation checks and independent re-review.
