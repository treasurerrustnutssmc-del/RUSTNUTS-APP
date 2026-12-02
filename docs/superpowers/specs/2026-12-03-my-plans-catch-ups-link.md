# Catch-ups from My plans

Bounded navigation refinement, self-approved under Jeff's autonomous-build instruction on 03/12/2026. During the synthetic phone review, finding Catch-ups required Members → Help and mechanics → Catch-ups. The related personal planning screen had no link to it.

Add a single Catch-ups row just below the My plans introduction, before potentially long ride/job lists. Use existing card/list-row typography and the cafe icon already associated with Catch-ups. The copy explicitly says to choose Mine for personal plans; it does not imply the upcoming list is a private commitment or merge informal plans with official rides. Existing source screen, its current permissions and Mine filter remain authoritative.

Alternatives: a new top-level tab would expand navigation for a small feature; fetching and merging Catch-ups into My plans would introduce another private asynchronous list. The selected direct link completes the route with no new data state, permission, dependency or copied records.

Verification: existing 12 My plans/Catch-ups rule tests, scoped lint and whole typecheck pass. Frozen demo export `index-9b589e7ebc3794ab21b4e7a056f7ef4b.js` at loopback8103: Me → My plans → Catch-ups → Mine shows the synthetic member's own Shed afternoon, then Back returns directly to My plans. The new row is visible before the ride list at 390x844 and 320x844. No new test merely duplicates JSX labels. No deployment claimed.

The same review exposed pre-existing live-control overlap on My plans' lower meeting/calendar/job controls. Extend the established reserved-space classification to MyPlans, as in the companion comms-form design. Confirm that final layout in the combined sixth-batch preview; this first link preview precedes the MyPlans reservation change.
