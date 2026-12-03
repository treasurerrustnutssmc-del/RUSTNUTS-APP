# Dream expansion implementation plan

**Latest authority,3December:** Jeff now asks to deliver this reviewed batch to members, or submit for approvals, once release gates clear. Finish the current batch and release preparation before opening more dream work. The10%usage stop remains.

> **For agentic workers:** Use Superpowers executing-plans task by task. Scope and owned-file boundaries below are mandatory.

**Goal:** Complete as much of the eight dream areas as can be safely built and checked before the user's 10% weekly usage floor, without a member release.

**Architecture:** Independent feature modules extend current data and navigation. Root owns shared integration; each worker writes its bounded detailed plan before implementation and reports interfaces to root. No production changes or new scheduled jobs.

**Tech stack:** Existing Expo58/React Native0.88/TypeScript/Supabase and existing website/Clubhalla stack after inspection.

**Spec:** ../specs/2026-12-03-dream-expansion.md

## Work

- [x] Availability worker: design and TDD domain/API/demo/live/state/UI in new availability-prefixed files; reserved new migration20271101240000; owned isolated SQL tests. Root handles entry/navigation/provider/parity/runner wiring.
- [x] Ride jobs worker: design and TDD domain/API/demo/live/state/UI in new rideJobs-prefixed files; reserved new migration20271101250000; owned isolated SQL tests. Root handles ride/preparation/navigation/provider/parity/runner wiring.
- [x] Service export worker: design and TDD private report generation and owner-scoped controller/UI in new maintenanceExport-prefixed files; existing schema only. Root handles maintenance entry/navigation integration.
- [x] Root: inspect interfaces and current guards, integrate one coherent batch, fresh independent reviews, affected and combined checks, phone-width journeys, save source and evidence. Check usage before each next increment.
- [ ] Continue remaining eight-area backlog in dependency order using separate bounded plans, audit existing features before building, and keep held or externally gated work explicit.
- [ ] Stop workers, save a precise handover and report tested/unfinished/release gates at the usage floor. No continuing worker is implied after stopping.

## Coordination

Workers must not edit App.tsx, root navigation, shared data providers, existing screens, PRODUCT/DESIGN, parity.json or test-db.sh without root assigning ownership. No commits/pushes by workers; root commits reviewed increments. Root reserves migration names. Local PostgreSQL17 at127.0.0.1:54329 has synthetic databases only; each worker uses a unique disposable database name and leaves existing databases untouched. No hosted credentials, member data or external messaging.

## Saved checkpoints and active next increments

- 56e678e: first four reviewed additions; c805c0a corrects attribution FK indexes caught by canonical CI.
- fd10d23: reviewed Club year report, optional quiet chat hours, gallery-selection duplicate hints and report-handoff correction. Root replay:151 migrations,1878 matching parity cases; native/live gates remain.
- Checkpoint three: My ride jobs reader (270), private recorded costs (280), After the ride, photo slideshow, ride day sheet, coordinated privacy wording and the acting-role CI repair are reviewed and locally integrated.5,458 app passes/1skip,153 migrations/1,913 parity cases and107 locally adapted SQL files; see the checkpoint-three record for exact limits and canonical CI status.
- Gallery virtualization is implemented and independently reviewed: complete loaded collections, stable selection, explicit older pages and reachable small-phone footer. Root verified600 synthetic photos, last-item selection and account clearing. See galleryList plan for exact results.
- Lost & Found draft is held locally at63c6656 after its independent review was rejected automatically for possible cybersecurity risk. It is excluded from the candidate; do not retry/reroute the blocked review.
- Next bounded audit: optional recorded-cost inclusion in the existing private service report, off by default, without a schema change.
- Clubhalla: refreshed the separate feature explanation against these checkpoints. Current Clubhalla source remains inaccessible through both connected accounts; no code/deployment or Rustnuts member migration is implied.
