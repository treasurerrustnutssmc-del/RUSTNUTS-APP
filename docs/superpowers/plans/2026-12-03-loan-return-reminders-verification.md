# Optional loan return reminder checkpoint

3 December 2026. Branch `codex/dream-loan-reminders-2026-12-03`, based on service-reminder commit `edc6a8f722343a797117af62aea3331244252294`. Separate from the frozen release branch and prepared build7.

## Scope

My borrowing & lending shows existing physical loans' agreed dates plus due today/tomorrow, overdue days or future days. Owner and borrower wording differs. Return claims distinguish waiting from owner receipt checking; erased-owner settlement uses neutral options wording based on actual capabilities. My plans links the existing screen. No loan mutation, pagination/order, private source access or state transition was changed. Opening a row still opens the existing loan record.

Optional means members choose to use the lending records. No automatic message, push alert, schedule or new preference switch was added. No database, native dependency or configuration changes.

## Verification

- Initial date/capability tests failed before implementation. Independent review found an erased-owner action combination missed by the first fixture. A real newLoan -> eraseLendingAccount -> loanView regression reproduced the incorrect waiting wording, then passed after the fix. Scoped rereview reported no remaining Critical, Important or Minor findings.
- Reviewer: 29 focused tests passed across UI rules and actual screen/draft harnesses. Existing draft-retention assertions remain intact. Both harnesses stub the new theme dependency to avoid sending React Native Flow source through the Node runner.
- Final full app suite: **4,951 passed, zero failed, one existing ffprobe-dependent skip; 4,952 total**.
- Typecheck, Expo lint, final demo web export and staged whitespace checks passed.
- Chrome local demo: Member -> Me -> My plans -> My borrowing & lending empty state; existing Borrow gear -> request fictional tent for 04/12/2026 -> owner accepts -> borrower agrees -> owner hands over. Requests/reservations showed dates without return urgency. The physical loan showed owner Due back tomorrow and borrower Return due tomorrow. Borrower return claim changed the cues to waiting for receipt and owner confirm only when received. Actual record navigation and existing two-step confirmations worked.
- Visual checks: 390x844 empty and owner due/receipt rows; 320x740 due row and borrower waiting row, including long title/status wrapping. Narrow content was scrolled to inspect the complete reminder. No new clipping or overlapping controls observed in those rows. Temporary viewport override reset; preview tab/server closed.
- Same-thread demo persona switching showed the vote prompt again and retained per-actor saved-action receipts; those unchanged demo behaviors were handled through their existing controls. They were not taken as evidence of hosted daily-snooze persistence.
- No SQL changed; frozen release canonical database evidence remains separate. No production database operation was performed or repeated for this client-only increment.

Logs: `C:/Users/trish/.codex/tmp/rustnuts-loan-reminders-*.log`; review red reproduction: `rustnuts-loan-review-red.log` in the same directory.

## Release limits

Installed iPhone/Android, live-backed participant/access-switch journeys and integration checks remain pending. Existing lending schema must be activated through the reviewed release process. No merge to main, OTA, deployment, new binary, store submission or member delivery occurred for this increment. Prepared build7, PR237, release checkout 5fd857a, held gallery200/buddy220 and dependency candidate remain unchanged.
