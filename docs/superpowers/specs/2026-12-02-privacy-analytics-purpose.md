# iOS usage analytics declaration

Bounded release correction, approved within the release-polish audit on 2 December 2026. Self-approved under the repository's standing design rule; no build or submission is authorised by this document.

`src/data/usage.ts` sends screen/error-category usage counts, and the navigator starts that sender. `docs/store/privacy-answers.md` already calls for Analytics alongside App Functionality for Product Interaction and Other Diagnostic Data. Their `app.json` entries still declare App Functionality alone.

Add `NSPrivacyCollectedDataTypePurposeAnalytics` to those two existing purpose arrays, retaining `NSPrivacyCollectedDataTypePurposeAppFunctionality`. Preserve all data types, ordering, linkage, tracking, API reasons, permission copy and other configuration. No telemetry behaviour changes. No UI change; Impeccable's UI-edit passes do not apply.

The approved approach corrects the native declaration to describe existing behaviour. Editing only store metadata would leave the bundled manifest stale; disabling analytics would change a working feature beyond this reconciliation. The dedicated regression test reads the actual manifest input and detects either missing Analytics purpose. The existing complete-manifest test needs two purpose-map entries so it no longer asserts the old omission; its Windows interpreter repair remains unchanged.

Acceptance: observe the new regression fail before the config edit, then pass alongside config tests, typecheck and lint. The root owns combined-branch checks/review. This is native configuration: a newly built iOS binary is required; existing builds 5/6 are not repaired by OTA. Recompute both platform fingerprints in the normal clean build environment before a later release; do not force an old runtime.

Primary sources checked 2 December 2026: [Apple privacy purposes](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacycollecteddatatypes/nsprivacycollecteddatatypepurposes), [Apple TN3184 with the Analytics raw value](https://developer.apple.com/documentation/technotes/tn3184-adding-data-collection-details-to-your-privacy-manifest), [Apple App Privacy details](https://developer.apple.com/app-store/app-privacy-details/), [Expo privacy manifests](https://docs.expo.dev/guides/apple-privacy/).
