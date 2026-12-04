# G01 maintenance attachments implementation plan

Approved design: `docs/superpowers/specs/2026-12-03-maintenance-attachments-design.md`. Existing dream G01, not a new feature family. Begin with independent pure contracts while V04 leaf work proceeds; shared integration has one root owner. Release last, stop at 10% remaining.

1. Contract author: new `src/domain/maintenanceAttachments.ts` and focused tests; new `src/data/maintenanceAttachmentsApi.ts` strict DTO parser and tests. Freeze limits, owner rules, immutable requests, revision/result states and disposable read semantics. No existing source/schema or network implementation. Send exact exports before consumers start.
2. Root allocates a new migration number and backend owner after contract handoff. Build manifest/reservation/receipt/erase/orphan lifecycle plus bounded binary Edge endpoint. Follow existing journal lock order and purge queue. Author supplies exact shared-worker/config changes to root, no live apply.
3. Provider author implements isolated demo/state/provider and platform file/read/handoff adapters from frozen contracts. Root adds any canonical journal mutation/erase seam. No global/shared private metadata cache and no new native package.
4. UI author implements the dedicated screen, then root wires saved-history entry actions/routes and deletion copy. Preserve service editor text, costs and existing PDF export exclusion. Check actual mounted actions, 320/390 layouts and explicit handoff cleanup.
5. Register shared demo/SQL cases; run affected tests and independent backend/lifecycle/provider/UI reviews. Repair important findings, then one combined app/types/lint/preview checkpoint. Native and hosted proof stay distinct and feed final release, with no main merge or submission mid-build.

Each author reports exact changed files, tests and hashes. Do not stage/commit another author's unfinished files. This plan authorizes implementation under the already delegated dream scope; it does not claim the feature is built.
