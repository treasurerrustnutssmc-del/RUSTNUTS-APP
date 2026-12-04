# Optional recorded costs in service exports

Bounded addition approved by root under the existing task authority. Default service report stays byte-for-byte cost-free. No migration, dependency, new cost store, receipt feature or change to maintenance authority.

Audit: maintenanceExport already owns the complete private one-book report and safe native/browser artifact lifecycle. maintenanceCosts already supplies a revision-pinned, complete owner-only cost list with explicit null versus integer cents, including Family and retained-book access. Reuse these readers and existing providers; do not duplicate them or widen permission.

Add optional `recordedCosts: {entryId, amountCents}[]` to the report snapshot. Absence means excluded. Opt-in reads the complete service report and existing complete cost list; exact book and full entry identity/revision/content must match before attaching costs. Derive subtotal and recorded/unrecorded counts from validated integer cents. Unknown costs say Not recorded; actual zero says $0.00 AUD. If none are known, subtotal says No costs recorded. Disclose that the subtotal excludes unrecorded work, is not full ownership cost, and provides no receipt, tax or valuation claim.

Controller gains optional costsApi factory and `load(includeRecordedCosts=false)`. Default does not call the cost reader. Cost inclusion participates in the freshness key; all post-platform-await owner-book checks also require the original book/revision, so a changed amount, deleted entry, archived book or other revision change denies stale handoff and removes artifacts. Failed/partial reads clear the preview.

Screen has an explicit Include recorded costs (AUD) switch. It is off on each focus visit and after background/foreground return, with the existing sharing exception. Busy state disables the visible switch. Toggling immediately clears/reloads the report; no prior cost output remains during loading or refusal. No preference is persisted. Existing account/session guard governs both sources; no outgoing destination is chosen automatically.

Root owns shared product/design/privacy notes and independent visual/release review. Worker edits only maintenanceExport-prefixed source/tests and these own docs. Release stays held.
