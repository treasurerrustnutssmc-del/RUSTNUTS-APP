# Optional loan return reminders

> Use superpowers:executing-plans for this bounded increment. Independent review before the checkpoint.

3 December 2026. Continues Jeff's authorized dream build; service reminders and Borrow gear remain optional. The prepared release is frozen. Base:edc6a8f on a new branch in the existing isolated worktree.

## Design

Make an existing loan easier to act on: show return due today/tomorrow, overdue days or future days in My borrowing & lending, and link that existing screen from My plans. Distinguish a physical loan from a proposed request, an uncollected reservation and an unconfirmed return claim. A return claim must direct the owner toward checking receipt only when the existing action is available; never tell the borrower to return the same item again or mark it settled automatically. Restricted settlement views retain their redactions and permitted actions.

Alternatives: scheduled push reminders require notification preferences and backend work; a new inbox duplicates the existing loan screen; clear date cues on the current screen plus a shortcut improve daily use within the present scope. Choose the last. Keep existing pagination/order and source access. Do not claim the first page is the whole inventory or change due dates, agreement, handover or receipt state.

Impeccable Operate: reuse existing ListRow/Stack/Small and theme colours. Show date urgency in text as well as colour, with all-line wrapping. No new dialog, permission, storage, schedule, message, native module or database migration.

## Plan

- [x] Red/green tests for role-specific date cues, exact day boundaries, invalid dates, proposed/uncollected/ended states, and capability-aware return-claim copy.
- [x] Add read-only cues to current loan rows and the My plans shortcut. All mutations stay on the existing loan screen.
- [x] Whole app/types/lint/export, demo phone-width and navigation checks, independent review; retain native/live-backed gates.
- [x] Commit/push the separate checkpoint and update the handover without changing build7. Code checkpoint `b1ad795` is on origin; handover saved as `handover/2026-12-02/DREAM_NEXT_LOAN_REMINDERS.md` in the takeover workspace.

Independent review found that a borrower can still withdraw a return claim after the owner's account is erased. The new cue must not promise receipt confirmation in this case. A real newLoan -> eraseLendingAccount -> loanView regression failed on that wording; excluding the existing remove_my_history capability from the waiting branch fixed it. Scoped rereview: no remaining findings; 29 focused tests passed. See the companion verification record.
