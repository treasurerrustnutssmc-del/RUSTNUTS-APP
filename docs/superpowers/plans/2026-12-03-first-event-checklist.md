# First-event checklist implementation plan

**Goal:** Give an outsider useful next steps without implying a booking completes the other event requirements.

**Architecture:** Pure read-only projection of the existing pass, rendered by a small component inside its existing fresh-read gate. No new endpoint/provider/schema.

**Tech stack:** Existing TypeScript domain, React/primitives and Expo58 app.

1. Write failing model tests: current rider/helper, absent declaration, optional joined/unavailable meet-up, expired/invalid expiry, removed/cancelled/postponed/finished/unpublished/mismatched pass.
2. Implement the small model and render the ordered actions inside the current pass. Delegate declaration/contact to existing controls; no manual completed status.
3. Run focused tests and include changed files in whole type/lint/app and phone-width verification. Fresh independent review before saving a release candidate; maintain source-versus-live distinction.
