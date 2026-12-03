# Dream expansion implementation plan

> **For agentic workers:** Use Superpowers executing-plans task by task. Scope and owned-file boundaries below are mandatory.

**Goal:** Complete as much of the eight dream areas as can be safely built and checked before the user's 10% weekly usage floor, without a member release.

**Architecture:** Independent feature modules extend current data and navigation. Root owns shared integration; each worker writes its bounded detailed plan before implementation and reports interfaces to root. No production changes or new scheduled jobs.

**Tech stack:** Existing Expo58/React Native0.88/TypeScript/Supabase and existing website/Clubhalla stack after inspection.

**Spec:** ../specs/2026-12-03-dream-expansion.md

## Work

- [ ] Availability worker: design and TDD domain/API/demo/live/state/UI in new availability-prefixed files; reserved new migration20271101240000; owned isolated SQL tests. Root handles entry/navigation/provider/parity/runner wiring.
- [ ] Ride jobs worker: design and TDD domain/API/demo/live/state/UI in new rideJobs-prefixed files; reserved new migration20271101250000; owned isolated SQL tests. Root handles ride/preparation/navigation/provider/parity/runner wiring.
- [ ] Service export worker: design and TDD private report generation and owner-scoped controller/UI in new maintenanceExport-prefixed files; existing schema only. Root handles maintenance entry/navigation integration.
- [ ] Root: inspect interfaces and current guards, integrate one coherent batch, fresh independent reviews, affected and combined checks, phone-width journeys, save source and evidence. Check usage before each next increment.
- [ ] Continue remaining eight-area backlog in dependency order using separate bounded plans, audit existing features before building, and keep held or externally gated work explicit.
- [ ] Stop workers, save a precise handover and report tested/unfinished/release gates at the usage floor. No continuing worker is implied after stopping.

## Coordination

Workers must not edit App.tsx, root navigation, shared data providers, existing screens, PRODUCT/DESIGN, parity.json or test-db.sh without root assigning ownership. No commits/pushes by workers; root commits reviewed increments. Root reserves migration names. Local PostgreSQL17 at127.0.0.1:54329 has synthetic databases only; each worker uses a unique disposable database name and leaves existing databases untouched. No hosted credentials, member data or external messaging.
