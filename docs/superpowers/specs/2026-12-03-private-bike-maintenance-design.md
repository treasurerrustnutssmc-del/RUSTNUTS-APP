# Private bike maintenance: service history and due tasks

Architectural G01 increment, designed on 03/12/2026 under Jeff's standing autonomous-build instruction and AGENTS.md self-approval. Root opened the sixth local implementation batch on 03/12/2026 after independent spec approval. Migration `20271101180000_bike_maintenance.sql` and the text/history/task/odometer slice are complete locally. Independent core, provider/screens and final receipt-recovery review are clear, and root verified the synthetic member/Family journeys at 390px and 320px. Native-device checks, live-backed phone verification, hosted migration deployment and activation remain separate release work; no hosted change is authorised by this document.

## Job, evidence and chosen approach

A bike owner can answer: what work did I do, which parts did I use, and what is due next? For example: oil changed at 38,000 km; next due at 44,000 km or 01/06/2027. The first usable increment records that work, keeps it after removing the bike profile, and shows due tasks without sending reminders.

The pre-implementation audit identified these reusable foundations:

- `src/domain/types.ts:90`: Bike has make/model/year/nickname/project and fuel range. Range is kilometres to the fuel light, never an odometer.
- `src/screens/me.tsx:235` and `src/screens/family.tsx:224`: both Me views already have Garage, own bike editing and Add a bike. Preserve their existing bike-row action.
- `supabase/migrations/20261024070000_review_fixes.sql:408`: existing bike save/remove use `auth.uid()` ownership. `20270650000000_performance_tidy.sql:238` also prevents direct ownership transfer. These existing bike rules do not gain new restrictions.
- `20270560000000_audit_decisions.sql:65`: basic bike labels are member-visible; registration is owner/board. Private service content must not enter either projection.
- `src/domain/social/builds.ts` and `20270415000400_build_threads.sql`: project updates and their media have social visibility. They are separate from private maintenance.
- `src/domain/busLog.ts`: useful kilometre/date validation examples, but bus authority, costs and records are unrelated.
- `20270580000000_delete_my_account.sql:15` and the later `private.forget_member` in `20270870000000_acting_roles.sql:1864`: an anonymised member row survives account deletion. A member foreign key alone cannot erase this journal.

Considered direct bike-child entries (simple, but bike deletion destroys history), an independent owner notebook linked to a bike (selected), and a complete private vehicle/receipt/recurring-service system (later). The notebook gives a useful finished flow without a second public garage or a servicing recommendation engine.

## Scope and permission boundary

- Approved owners, including Family, create/edit their own notebook, entries, odometer and tasks. Owning the bike is mandatory; board, NEC, mechanic, chapter, household and project-build permissions grant no journal access.
- An authenticated, non-deleted owner whose approval is pending, suspended or declined can read and erase existing own records through a limited self-service entry. They cannot open a new notebook or add/edit maintenance data. This is a deliberate maintenance policy; existing bike RPC permissions remain unchanged.
- Add `canUsePrivateBikeHistory(me)` and `canWritePrivateBikeHistory(me)` to `src/domain/access.ts`; the first requires a present authenticated member, the second additionally requires `approval === 'approved'` and includes Family. SQL additionally verifies that the auth account exists and the member is not marked `account_deleted_on`. Demo tracks account erasure explicitly, not by comparing the displayed name to "Former member".
- A forgotten account or issued token belonging to a deleted auth user has no read, write or erase authority. A sign-out or account change immediately removes rendered private content and pending-operation authority.
- No journal content in `ClubData`, the live club cache, AsyncStorage, browser storage, assistant context, analytics, public feeds, member detail, board screens, Saved, chats, Garage builds or gallery search. In-memory state is acceptable. No raw notes in logs/errors.
- No notifications, email, chat messages, calendar records, background jobs, manufacturer intervals, automatic mileage, public sharing, attachments, receipt upload, export, costs/payment processing, or new dependencies in this increment.

## Records and lifecycle

Use dedicated RPC-only tables with RLS enabled and direct grants revoked from `public`, `anon` and `authenticated`. Owner checks remain inside every definer function with an empty search path. Do not expose generic table writes or an owner-supplied ownership field.

1. `bike_maintenance_books`: UUID id, immutable `owner_id REFERENCES auth.users(id) ON DELETE CASCADE`, nullable unique `bike_id REFERENCES public.bikes(id) ON DELETE SET NULL`, snapshot make/model/year/nickname, `archived_at`, nullable `odometer_km`/`odometer_on` pair, positive revision, created/updated timestamps. Snapshot fields are copied from the verified own bike by the server, never accepted from form JSON. One current notebook per bike. A removed book can be started again for a still-owned bike under a new id; never revive the erased history.
2. `bike_maintenance_entries`: UUID id, book FK cascade, performed date, kind `service|repair|parts|inspection|other`, summary, optional odometer, parts text, notes, revision, timestamps. There are no photographs, registration/VIN, contact fields or invoices.
3. `bike_maintenance_tasks`: UUID id, book FK cascade, title, nullable `due_on` and `due_km` with at least one present, nullable `completed_at`, revision and timestamps. An archived book pauses every still-open task by derived state; completion is distinct from pause.
4. `bike_maintenance_receipts`: owner-scoped random request id, operation, book/result references, canonical payload SHA-256, completion/removal state. Store no original input text. Owner FK cascades with auth deletion. Deleted result/book references are cleared; their minimal consumed-key tombstone remains until account deletion, with the hash cleared, so an old retry cannot recreate erased work. The tombstone contains only owner, random request id, operation and removed state, never former bike/entry text or ids.

Use PostgreSQL's built-in `pg_catalog.sha256(convert_to(text,'UTF8'))` for the SQL fingerprint and an injectable SHA-256 port in demo, backed by already installed Expo Crypto at runtime. Canonicalisation has fixed field order and explicit nulls; SQL and demo share cases. The server computes its own fingerprint and never trusts a client hash. This avoids assuming a pgcrypto extension/schema absent from the current clean test fixture.

### Removing a bike and an account

- Before deleting a bike, a database trigger locks and archives any linked notebook, freezes the bike's last current make/model/year/nickname, and clears its bike reference. This covers existing clients and direct permitted bike deletion. Editing a bike before deletion is reflected in its live journal label; a removed-bike label is then frozen. A new bike with the same name is unrelated.
- Archiving preserves history and the last recorded odometer. No new work, task, odometer or editing is allowed on an archive; the owner can read or permanently delete individual entries/tasks or the entire notebook. Tasks remain visible as Paused, never due alerts for a bike no longer held.
- Changing the project flag has no effect on maintenance. Bike ownership cannot be transferred through these RPCs. A defensive ownership check suppresses writes if a privileged external change makes the linked bike belong to someone else; it never transfers the notebook.
- Bike removal copy: "Remove this bike profile and its rego? Your private service history will stay in Removed bikes. You can delete that separately."
- Retain records until owner erasure or account deletion; no scheduled retention job. Auth-user cascading deletion erases books, entries, tasks and receipt tombstones even though the member row survives. Tests cover both `delete_my_account` and direct synthetic auth-user deletion. Account deletion still follows existing seat/step-down rules.
- `DemoClubProvider` currently validates via `act.deleteMyAccount(ctx)`, sets club data, then signs out. Add a demo journal store owned by that provider, outside `ClubData`, exposed through a separate `BikeMaintenanceDemoContext`. On successful validation, purge that member's journal store synchronously before sign-out. On refused deletion, purge nothing. Bike save/remove similarly notify this store only after the existing action validates, using the current pre-removal bike for the frozen label. No inference from filtered Family data or a missing profile is used to erase history.

## Input and due-state contract

- Dates are real ISO `YYYY-MM-DD`, displayed `DD/MM/YYYY`. Work/odometer dates cannot be later than the current Melbourne club day. Due dates can be in the past. No arbitrary future servicing horizon.
- Whole kilometres range from 0 to 2,000,000 inclusive. Zero supports a new bike; negative, fractional, infinite, unsafe and formatted non-numeric values are refused. Blank is null where optional.
- Trim text and count Unicode code points. Summary/task title: 1–120. Parts: 0–1,000. Notes: 0–2,000. Parts are a description, not inventory or a supplier catalogue. Empty optional text is the empty string.
- A work entry's historical odometer is independent of the current reading. Backdated work never updates the current reading. Updating the current reading requires its observed date and expected book revision. Decreasing its value or moving its observed date backwards requires an explicit "Correct this reading" confirmation; it is a correction, not a rollover/replacement engine.
- For an open task, `today >= dueOn` or a known `odometerKm >= dueKm` means Due. Show each supplied threshold and remaining date/km separately. If a kilometre threshold is supplied but the reading is unknown, expose that uncertainty even when a date threshold is still in the future. Do not call the bike "Up to date" from incomplete evidence. Show the reading's observed date; no estimate of distance since then.
- Due-state order is Completed, Paused for an archived book, Due if either known threshold is reached, Reading needed if distance cannot be evaluated, then Upcoming. Due today/at the exact kilometre is due; past thresholds show overdue distance/days.
- Completion records work and closes one task in one transaction. It requires the expected task revision. No automatic next task; the owner explicitly adds another with chosen absolute thresholds. Deleting the resulting history entry does not reopen the task; the delete confirmation says so. Completed tasks can be deleted, not reopened.

## Idempotency, revisions and concurrency

Opening an owned bike notebook is idempotent under its unique bike key. New work and new tasks have provider-owned random request ids created before any request. The UI keeps the same canonical payload/key on an uncertain response and offers Retry or Check history. It does not silently send another create.

Identical owner + request id + operation + payload returns the original receipt, including when the notebook later archives. A different payload or operation under that key is refused. A consumed key whose result was erased returns a generic removed outcome and cannot resurrect data. Other owners' request ids/receipts are never consulted. Original input is not returned in receipt reads. Exact create refusals for missing/archived sources, lost write approval or an already-completed task release the pending attempt because the SQL receipt-first path guarantees no new write, or the auth account has already been erased. Unknown transport errors and malformed responses retain the immutable attempt for checking/retry; generic SQL error codes alone never imply failure before commit. A pending/suspended owner may resolve a previously completed receipt, but cannot use a missing receipt to perform a new mutation.

Entry edits, task edits, odometer corrections and destructive writes carry the expected revision. Every actual child mutation also increments the book revision, so erasing a book from an old detail cannot silently delete newly recorded work. Stale versions return "This record changed. Refresh it and try again." and preserve the form until explicit refresh. Completion races resolve to one entry and one completed task, not two successful independent entries. Retried deletes are successful when already absent, but never reveal a foreign row.

Use a consistent locking order across bike removal, notebook mutation, completion and erasure; recheck ownership/archive/account state after acquiring locks. A queued operation must not write to a deleted/archived bike. Include real two-connection tests for completion/completion, completion/bike deletion, and work/account deletion; rollback must leave no orphan entry or receipt containing private data.

## UI and interaction brief

Mode is Operate: a member beside their bike can scan what needs doing and record work without navigating club administration. PRODUCT.md and DESIGN.md remain visual authority. Reuse screen/card/row/field/ConfirmButton primitives and theme tokens; stencil labels/dates/numbers with readable plain input/body text. No replacement artwork, new visual system, pop-up Alert or invented success statistics.

1. Standard Me and Family Me add a **Service history** row under Garage, subtitle **Only you**. It opens `BikeMaintenance` with Active bikes and Removed bikes. Existing bike rows still open Edit bike. Existing own Edit bike adds a Service history link after the profile fields; a newly unsaved bike must be saved first.
2. `BikeMaintenanceBook` shows the verified/frozen bike label, Only you, current reading with its date, Due tasks and History. One main action, **Record work**; secondary **Update odometer** and **Add a task**. Completed tasks have a quiet history section. Archived notebooks replace edit actions with a Removed bike explanation and safe deletion controls.
3. `BikeMaintenanceEntry` supports new/edit work and record-work-for-task. `BikeMaintenanceTask` supports new/edit open task. `BikeMaintenanceOdometer` is a short dedicated form, avoiding a large detail-screen editor. Forms have explicit labels, inline errors and full-width main action; threshold choices wrap rather than compress at 320px.
4. PendingScreen adds **My service history** only after a successful own-book summary reports at least one existing notebook. It registers only list/detail self-service routes, with read/delete controls and no navigation into member/bike editing. Family has the full maintenance routes without member directory access. The server enforces the same distinction.
5. List states distinguish loading, no bikes, no service entries, no tasks, removed bikes, unavailable data and failed refresh. No-bike text points approved owners to Add a bike; pending owners get no Add action. A failed private detail refresh removes old content and gives Retry. An editor keeps the initiating owner's unsaved values through same-session focus/foreground reload and transient failure, disables writes until a fresh source arrives, and retains its original expected revision. A changed revision requires explicit Refresh-and-discard; a missing source or changed account/access session clears the editor. A same-owner SIGNED_IN refresh does not discard a draft. Do not claim offline sync. With no connection, do not invent a successful save or silently queue a write.
6. Journal history uses a cursor `(performed_on DESC, id DESC)`, page size 30 and maximum requested 100. Equal dates cannot skip rows. Task list uses `(created_at DESC, id DESC)` paging with the same limits; counters/summary are computed across all tasks, not only loaded rows. Book list is owner-only and ordered active then archived, label then id. Detail, paging and forms are invalidated on source/session changes; duplicate-page responses cannot append old-owner rows.

Root completed synthetic browser phone previews at 390px and 320px. Verified maintenance journeys are recorded below. Native Android/iPhone keyboard, large system text, accessibility, offline/auth behaviour and live-backed phone checks remain distinct; browser previews do not establish those results.

## Async and private-state boundaries

Follow the current D04/V02 regressions, not the older pattern of checking account id only before an await:

- D04: `src/data/social/informalPlansLive.ts` pins the checked JWT on an isolated transport and checks generation at the underlying fetch after the installed Supabase SDK's token await, then checks again after the response. Its test exercises A→B→A and asserts zero underlying stale dispatches.
- V02: `src/domain/gallerySubmission.ts`, `src/data/chat/galleryOwnerAction.ts` and `src/data/shareInLifecycle.test.ts` distinguish real authority changes from a replacement member object. Ordinary same-owner profile refresh does not discard an uncertain operation; sign-out, access-mode change, mode switch and unmount invalidate old generations, including coalesced auth events.
- Implement a namespaced maintenance authority/transport with those contracts; do not refactor the just-reviewed D04/V02 helpers as a side effect. Update authority on primitive identity/write-mode/demo-mode and immediate auth events. Failed reads clear private snapshots; stale callbacks cannot repopulate them.
- Existing-attempt recovery is distinct from new/edit authority: Service history exposes Check pending work/task even after a bike archives or its notebook is erased. Detail and re-entered form routes can resolve the original request without loading a deleted book or completion task. The provider accepts only an already-held request id, reuses its immutable payload and cloned completion task id/revision, and never allocates a new key on this path. Saved, removed and definite-refusal outcomes stay visible after the attempt clears. Account/session guards still apply.
- Provider-held attempts survive screen navigation for the same owner/session. They are invisible to another account. Account sign-out/change clears raw draft content; the running operation retains only a minimal internal attempt until settled and never dispatches as a later user. On a new session, refresh history before recording work again; no cross-restart durable retry is promised.
- The demo store is a provider-scoped external store, not a module-global singleton. It keeps synthetic records across persona switches, projects only the current owner, and explicitly purges on account deletion. The UI controller is recreated/invalidated on session changes; deleting one demo member cannot erase another's journal.

## Follow-ons deliberately unbuilt

Private PDF/CSV/JSON export and receipt attachments are separate increments, not hidden buttons or implied completed functionality. Existing `src/data/reportPdf.ts`/`.web.ts` and `src/domain/meetingReportHtml.ts` establish native/web output and escaped HTML; their Treasurer-specific naming/authority is not reused unchanged. Later export must preview selected owner data, check current authority before generating/sharing, escape HTML or spreadsheet formulas, and clean temporary files. Existing Expo Print/Sharing/FileSystem/DocumentPicker are installed; verify matching SDK 58 docs before touching their APIs.

Receipts need a dedicated private bucket and access-checked downloads, file/MIME/size validation, retry/partial cleanup, erasure and account-cascade handling. Build/gallery buckets are unsuitable. Explicitly publishing a chosen copy to a project thread, recurring intervals, odometer replacement/rollover, reminders and private parts costs remain later designs. The completed local increment adds no dependency or native module. No new native-build requirement was identified for G01 itself; this is not native-device verification or a release-build decision.

## Acceptance and ownership

The accompanying plan assigns domain/data/screens/SQL to the maintenance lane. Root coordinated shared integration, parity/runner registration, independent review and final local checks, and owns PRODUCT/DESIGN/ledger and release records. Permission, lifecycle and refusal behaviour have focused and shared demo/SQL coverage. No production operation, native build, commit or push is authorised by these documents alone.

The local text/history slice is complete, with the following evidence reported by root on 03/12/2026:

- Full app suite: 4,579 passed, one existing skip; whole-project typecheck, lint and export passed using the clean committed lockfile (`cross-spawn` 7.0.6).
- Fifty focused maintenance tests and final independent receipt-recovery review passed. Core and provider/screens review have no remaining Critical or Important findings.
- Local PostgreSQL verification passed all 145 migrations, 15 compatibility groups, six real concurrency cases and 1,727 shared parity cases. Migration180 remains SHA256 `583CC81EDD0661D435AFC7CA5E5C6E3D947E79D1CFBF629C1B8064F2377C42DE`.
- Synthetic 390px/320px member flows passed: unknown kilometres to due, atomic completed work without changing the current reading, editing, removed-bike archive, read and delete. Family created a bike, set a date-only task and completed an inspection; switching member excluded the Family notebook.

Live-backed phone and native-device verification, hosted deployment and activation are separate and are not claimed complete. Export, attachments and notifications remain explicitly unbuilt follow-ons. Root is handling the small archive-delete confirmation copy correction separately; these documents do not claim its final verification.
