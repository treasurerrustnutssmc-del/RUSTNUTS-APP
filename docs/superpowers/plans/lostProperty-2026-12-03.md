# Ride lost property Implementation Plan

> **For agentic workers:** Use Superpowers executing-plans inline. Root schedules independent review; do not spawn children or edit shared files without coordination.

**Goal:** Current members can find a ride's lost/found notices, privately contact posters, resolve/withdraw their own notices, and report offending notices through existing moderation.

**Architecture:** Domain predicates and pure demo store mirror RPC-only SQL. Owner-pinned API validates every payload. A foreground hub retains exact pending requests by account/mode/ride and exposes synthetic report state to existing SocialProvider adapters. The screen uses established primitives and historical ride selection.

**Tech stack:** Existing Expo58/React Native0.88/React19/TypeScript/Supabase/PostgreSQL17; no dependencies.

**Spec:** ../specs/lostProperty-2026-12-03-design.md

## Review focus

- Lost/revoked owner access, bidirectional blocks and reports hide all notice facts.
- Historical ride selection does not rely on the future-only calendar.
- Uncertain writes preserve the exact tuple and receipt; CAS/retries cannot revive withdrawn/removed content.
- Moderator authority is the existing held/acting board predicate; report snapshot evidence is retained.
- Source/account/focus changes prevent late responses or navigation from restoring private facts.

## Work

- [x] RED domain/demo/state/API tests, implement smallest passing modules.
- [x] SQL migration290 and focused synthetic tests, including request replay, CAS, block/report, permissions and deletion.
- [x] Runtime hub/provider and wrapping mobile screen; report adapters for root integration.
- [x] Scoped tests, lint, typecheck and fresh isolated PostgreSQL clone checks; no full export/suite.
- [ ] Root independent review and phone inspection. Feature remains held from release.

## Worker verification (03/12/2026)

34 focused tests passed across lostProperty domain/API/demo/read/request/report/hub/parity/actual-screen tests and reused myRideJobsLive transport tests. The actual ReactDOM screen harness runs retained and pending contact callbacks through focus loss, background, A→B→A, approval loss and source replacement (10 denied scenarios plus one current contact). It caught stale source navigation; capture now includes the rendered ClubData object and page key. Request erasure tests caught and fixed a late finally clearing a newer request's running state.

Fresh local synthetic PostgreSQL17 clone `lostproperty_20261203e` from `dream153s_base`: migration290, `lost_property_test.sql`, 16 shared SQL/demo cases (same refusal messages), and four independent-connection lock-overlap probes passed. Races cover same-request create, competing resolve/withdraw, deletion racing report evidence, and owner erasure versus waiting creation. The report/delete test was added after independent review reproduced a stale snapshot upsert; notice-first locks now prevent it. The probe is `src/data/lostPropertyConcurrency.testkit.ts`; its database/host guards allow only distinct local lostproperty_ databases. The shared SQL-only generator is `src/data/lostPropertySqlParity.testkit.ts`; Windows validation replaces generated `\\o /dev/null` with `\\o NUL` in a temporary artifact.

`npx tsc --noEmit --pretty false` and scoped ESLint passed. Root-owned integration has its own caller/deletion tests. Root owns independent review, phone inspection, PRODUCT/DESIGN/privacy, and any eventual release; this worker made no production database calls, commits, release or outgoing member messages.

## Integration contract

`LostPropertyScreen({rideId,onMember,onBack})` resolves exact historical rides and performs a fresh club read before facts appear. Mount `LostPropertyHubProvider` outside ClubProvider/loading and mode-keyed provider trees. Hub exports `changed`, `subscribe`, `snapshot`, `demo`, `state`, `demoReports`, `saveDemoReports`, `boardReport`, `requests(source,ownerId,rideId)`, `eraseAccount(ownerId)`, `clear`. Confirmed account deletion alone calls `eraseAccount` for the initiating owner; ordinary access loss retains uncertainty.

`reportLostPropertyDemo(ctx,state,reports,id,reason,now,newId)` internally adds authoritative historical demo rides. `resolveLostPropertyDemo(me,club,reports,state,id,remove,now)` uses existing held/acting authority. `reportLostPropertyLive(db,me,current,id,reason)` pins the owner transport and accepts only a confirmed UUID report id. Reports share the existing queue and ReportBox kind `lost_property`; rendered demo board reports use `hub.boardReport` for erased-evidence updates. Pending requests are foreground-only; no durable offline/background queue is claimed.
