# Room for forms beside live ride controls

Bounded U06 refinement, self-approved under Jeff's autonomous-build instruction on 03/12/2026. Preserve the approved floating ride-comms and Emergency controls, their access rules and gestures.

## Evidence and approach

The fifth-batch synthetic phone review reproduced controls over lower gallery and Catch-ups fields/actions at 390px and 320px. `CommsBubbles` only reserves navigator space for `RideDetail` and `RideInTogether`; other screens draw an absolute overlay over the full form. Existing `rideInCommsLayout` already caps the reserved region at half the display and scrolls an oversized control stack.

Extend that existing route classification to AddToGallery and the three Catch-ups screens. The subsequent My plans shortcut review reproduced the same overlap on its lower job/meeting/calendar controls, so MyPlans is included too. The five new service-history routes use the same rule once registered: list, book, work, task and odometer. Keep the same measured overlay height, safe-area calculation, keyboard hiding, scroll cap and deliberate dragging. No changed ride eligibility, emergency behaviour, prompts, data or dependencies. Other screens retain their present layout. This is a default-position improvement; deliberately dragging controls above their reserved region can still place them over content, as the approved design allows.

## Verification

The failing evidence is the recorded fifth-batch phone flow, rather than a new test that duplicates a route-name list. Run existing layout and comms-rule regressions, TypeScript and scoped lint. Freeze an exported demo build and inspect gallery/Catch-ups forms at 390x844 and 320px with multiple live rides, including lower actions, list/detail navigation and a comms panel. Native keyboard and drag behaviour remain installed-device checks. Independent review checks the small diff before the next checkpoint.

## Verified local result

- Existing 15 comms-rule/layout tests, `npm run typecheck`, scoped Expo lint and diff check pass.
- Frozen demo export `index-5e0ec04c78c41b822b5a4185fdb429c6.js` served only on loopback port8102. Synthetic Member persona, two live ride controls: upload caption, website switch and final actions are clear at 390x844 and 320x844; Catch-ups list, lower create form, detail edit/cancel and return navigation are clear. Opening and closing a comms panel still works. No emergency was raised or connection started.
- Independent source review found no functional/layout regression. Native keyboard/drag and live-backed phone verification remain device/release gates; this preview is not evidence of deployment.
- The five G01 maintenance routes were added after registration. They were not present in this frozen preview; their final reserved layout remains to be checked in the combined sixth-batch preview.
- MyPlans was added after the shortcut's first phone pass reproduced the same lower-control overlap. Its final reserved layout remains to be checked in the combined sixth-batch preview.
