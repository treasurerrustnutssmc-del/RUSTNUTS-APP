# Three-feature integration

Architectural continuation, 3 December 2026. The user directs inclusion of gallery removal requests, personal guest Ride Buddy and Lost & Found before the next member release, with store work last. This plan resumes their existing specifications rather than expanding the feature set. Base: `7d171a82d39b6acc1367a4d6cd54351da5e02e64`; working branch `codex/dream-three-features-2026-12-03`.

## Global constraints

- Preserve Chris's changes and the reviewed base. No main merge, production migration, website publication, OTA or store submission until the combined candidate passes its gates.
- Preserve the frozen original checkout and the reviewed release packet. Copy only named feature files; never merge the entire held Lost & Found branch.
- Existing gallery and Buddy designs in the original checkout and Lost & Found specification at `63c6656` govern behaviour. The user has authorised autonomous routine implementation choices. Buddy remains optional, adult consent is explicit, and a guest's ordinary booking/pass must work without it.
- One content report queue. Gallery and Lost & Found report kinds and resolver branches must coexist with all existing kinds. No new member-directory or public access follows from either feature.
- Computer Use is available through `@oai/sky`; use signed-in services when needed. All validation fixtures use synthetic local data. Actual native device tests remain distinct from browser phone previews.
- Earlier broad agent responses ended with `cyber_policy` content flags, not database tool denials or technical vulnerability verdicts. A completed bounded request/own-history review found no discrepancy; that is not full gallery clearance. Use small ordinary development units with clear expected behaviour. Stop any flagged unit; do not retry it through another route.
- Do not consume reset credits or purchase capacity. Stop at 10% weekly usage remaining.

## Ordered tasks

1. Preserve exact feature foundations and source provenance on this branch. Record previous tests as historical, not current combined validation.
2. Integrate gallery request/history, a canonical demo report store, source checks, provider and navigation wiring, and truthful moderator states. Complete the remaining scoped database correctness reviews and focused fixtures.
3. Complete Buddy consent/selection lifecycle and adapters, then optional app and website guest/host/organiser experiences. Keep work in owned files until shared integration is coordinated.
4. Port only Lost & Found modules and its deliberate shared changes; reconcile report kinds, resolve/delete behaviour and fixtures. Complete scoped review of current behaviour.
5. Run integrated app/database/website checks, inspect affected phone journeys, and obtain independent review of the final exact candidate. Resolve important findings before delivery.
6. Prepare backup and reconcile live schema/Edge state, then new source-matched native builds and store submission. The prior checkpoint build is not the delivery target.

## Ownership and conflict scan

| Work units | Shared contract or file | Ruling |
| --- | --- | --- |
| Gallery and Lost & Found | content_reports kinds, providers, report resolver, Reports screen | Gallery integration owns shared client files first; Lost & Found ports isolated modules first, then root reconciles shared patches. Never overwrite the resolver with an older definition. |
| Gallery and Buddy | authenticated actor and gallery media are separate | Buddy touches only its own domain/DTO/SQL/fixtures until root assigns guest provider work. No generic gallery authority changes. |
| Buddy and existing host recognition | exact selected publication and recognition version | Reuse recognition's explicit public approval; personal introduction consent is additional and optional. |
| All three and testing | shared parity runner and full check baseline | Root coordinates runner/parity merges and runs combined checks after units settle. Agents run only owned focused checks. |
| Gallery task internal | earlier isolated foundation versus missing UI | Preserve the existing source, add meaningful failing integration tests, and review the changed result rather than treating old tests as feature completion. |
| Buddy task internal | proposed detailed design versus user-authorised intent | Self-approve routine consent-first choices consistent with the written spec; report a material new policy decision rather than inventing it. |
| Lost & Found task internal | held branch includes unrelated gallery edits | Extract exact named modules and hunks; no whole-branch cherry-pick. |

## Progress

- Browser control restored through the supported Windows Computer Use runtime; signed-in Rustnuts Supabase functions page verified.
- New branch created from the reviewed base; pre-existing untracked `supabase/.temp/` untouched.
- Foundation inventory verified; nothing from these three features was in `7d171a8`.
- Gallery request/own-history bounded read-only review completed with no concrete finding. Later SQL and all integration remain unapproved.
