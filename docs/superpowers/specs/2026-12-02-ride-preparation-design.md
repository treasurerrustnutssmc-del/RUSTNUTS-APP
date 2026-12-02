# Ride preparation

2 December 2026. Bounded first slice of E09/O04, self-approved under Jeff's autonomous build instruction. This is a private read-only summary of existing ride records, not a new jobs register, safety certificate or event approval.

## Experience

Ride detail offers **Ride preparation** to the existing briefing writers: approved non-Family ride managers and that ride's assigned Road Captain. A single phone screen groups the recorded Road Captain/Tail Gunner, route, planned stops and latest briefing-read counts. Plain states such as Unassigned, Assigned, No route linked, Archived route and No briefing yet name the facts. Optional stops or absence of a route are never portrayed as a legal or safety failure. Do not invent a percent-ready score or an all-clear badge.

Each useful row opens the incumbent screen/action if its existing permission permits it: PickCrew for managers while crew is editable; Route/PickRoute with the existing route rules; Briefing/EditBriefing; PlanRide while editable. When the viewer can read but not change a fact, retain the readable state without offering the denied action. Keep a direct return to the full ride. Use existing typography, icons, list rows, buttons and spacing; no second dashboard or new colours.

Cancelled, off/postponed and finished rides show their actual state prominently. Retain recorded facts for reference without presenting outstanding work as urgent or enabling existing actions past their allowed cutoffs. Show the latest briefing read count using the existing going-member/current-version selectors; no private contact details, certification dates, medical information, guest names or individual unread roster. Phrase counts as recorded member responses rather than full event attendance.

## Data and authority

Compose `writesBriefing`, `managesRide`, `crewChangeProblem`, `routeOf`, `rideRouteProblem`, `briefingOf`, `readCount`, `editBriefingProblem`, `briefingStops`, `editPlanProblem`, `activeCall` and current ride dates. No SQL, provider mutation, new grants or new source of truth. Inputs are the existing account-scoped ClubData. Recompute on data/authority changes; loss of permission hides the summary even if its route is still mounted.

Refresh on focus and provide an explicit Retry. During first load/refresh or any loadError/refreshError/savedAt stale snapshot, suppress the readiness facts and state that preparation information could not be refreshed. An account change or late refresh must not restore the previous account's summary. A successful refresh is only a recent snapshot: existing destination screens and server actions remain final authority.

Website: these officer/member counts remain private. The website continues to consume only the approved public ride projection (labels, host, time/place, public description and explicit guest invitation). Do not add readiness to public feeds.

## Acceptance

1. Manager and assigned RC see preparation for their ride; ordinary member, Family, pending, suspended or wrong-chapter officer do not. Role loss hides it immediately.
2. Missing RC/TG, route or briefing produces precise recorded-state wording and only permitted existing actions. Assistant TG/officers are not invented mandatory gaps.
3. A newer briefing makes old reads stale; only Going members count. Unrelated rides never affect counts.
4. Planned stops outrank route waypoints exactly as the existing briefing does; missing stops remain optional. Archived linked routes are explicitly identified.
5. Cancelled/off/postponed/past state is correct, and destination action gates match current domain selectors.
6. Loading, failed refresh, cached offline data and late account responses show no confident stale preparation summary; Retry restores current data.
7. 390px and 320px demo rendering, long titles, empty/populated states and return/action navigation remain usable.

No native dependency or store change is introduced by this slice. Independent review, meaningful regression tests, typecheck/lint and root demo visual verification precede its checkpoint. Native/live behavior remains a release verification item.
