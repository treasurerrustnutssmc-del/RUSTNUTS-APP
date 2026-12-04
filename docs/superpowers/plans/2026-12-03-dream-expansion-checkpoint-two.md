# Second expansion checkpoint: reports, quiet chat and gallery selection

3 December 2026, Australia/Sydney. Stacks on c805c0afaa883f3a92984dd60d27e3b777ac9f0c in draft PR239. This is reviewed source for a future member release. No hosted migration, push deployment, main merge, OTA or store submission is authorised by this checkpoint. Latest account reading: 33% weekly remaining; stop at the user's 10% floor without using a reset.

## Included

- A deliberate Club year report for current non-Family history keepers: one year's nonarchived stories and honours, preserved date precision and display-name credits, fresh authority/content reads, paginated completeness and escaped PDF content. No photos, roster, contacts, attendance or generated founder/officer lists.
- Optional daily quiet hours under Me → Notifications, off initially. Melbourne club time, start-inclusive/end-exclusive, overnight and daylight-saving handling. Ordinary chat messages and tags only; existing per-chat mutes, category preferences and emergency/live-ride paths remain intact. Enqueue, dispatch and later stacks omit quiet-time chat backlog. Schedule revisions contain metadata only and are removed with the account.
- Selection-local gallery duplicate hints. Every selected file remains; known same-source or matching-content groups require Keep all selected or ordinary Remove. Native SHA-256 reads are serial and bounded, with no network download. Unsupported/error/timeout results preserve known partial matches and let other selections proceed. The existing uncertain-upload recovery is unchanged. The existing gallery is not searched.
- A shared report-handoff correction: private service-history and Club year exports stay cancellable through the final asynchronous checks. They enter the system-window state only immediately before native sharing/browser printing.

Only one added schema migration: 20271101260000_quiet_chat_hours.sql. The held gallery200 and buddy220 changes remain excluded.

## Review findings and corrections

Fresh independent reviewers found and rechecked three Important issues. Report handoff originally ignored backgrounding before the system window actually opened; a callback now marks the true boundary. A duplicate timeout originally discarded already verified content matches; guarded partial evidence now survives errors/timeouts. Quiet-hour minute scans originally multiplied through unread chat stacks while holding the notification transaction gate; bounded interval arithmetic replaced them.

All three reviewers closed their findings, with no remaining Critical or Important issues in their scope. Separately, CI on the first checkpoint found missing ride-job attribution indexes; c805c0a contains the reviewed correction and the disposable database performance-advisor suite passes.

## Observed validation

- Combined application run before the final SQL performance correction: 5,271 passed, one skipped, zero failed. Typecheck and Expo lint passed. The later report notice edit only converts mixed raw children to one styled string; focused report/controller/transport tests and type checks also passed during review.
- Report review independently exercised ten lifecycle scenarios with both controllers and native/browser transport factories; 58 focused tests passed. These simulate OS events and do not claim actual installed-phone behavior.
- Gallery: 26 focused tests passed, including retained content matches after error/timeout, late completion, replacement selection and account loss/restoration. Scoped lint/type checks passed.
- Quiet hours: 29 focused TypeScript tests passed. Independent clean PostgreSQL17 databases passed privacy, dispatch, no-backlog and four real ordering races, plus 5,940 minute-oracle comparisons and exact microsecond DST boundaries. The original 50-recipient/100-unread workload fell from 8,605 ms to 226 ms, compared with a 102 ms no-schedule baseline on the review machine. These are synthetic local measurements.
- Root's first combined replay applied all 151 migrations through260; quiet/chat/mute/push/stack/availability/ride-job suites passed and all 1,878 demo/database parity cases agreed. A final replay after the performance correction and with the advisor suite is recorded separately below when complete. Exact committed-source CI remains required.
- Rendered demo checks at 390×844 and 320×740: report discovery, truthful empty year, recorded day/month dates and credits; quiet-hours default off, explicit overnight save and disable; gallery two-file selection, honest unsupported-content wording, Add still enabled, ordinary Remove and discard. The report notice contrast was corrected after visual inspection. Only existing repository logo fixtures were selected locally; no gallery publication occurred.

## Remaining gates and independent work

Actual native hash latency/URI behavior, share/print UI, platform background events and live-backed UI still require installed-device/approved-schema checks. The native digest API cannot cancel its current read; serialization and byte caps limit it, while timeout rejects late results. A text report is not the full photo yearbook, and selection hints are not an existing-gallery deduplication service.

My ride jobs and private service costs are separate work in progress and are excluded from this checkpoint until independently reviewed. Prepared release PR237/build7 remains separate. Keep the existing backup/recovery, production migration/function, website privacy, real-device and store gates explicit; preview and merged source do not mean member delivery.

Final root replay after the performance fix: all 151 migrations through260 applied; quiet hours, chat mutes, push, chat push, chat stacks, tags, identity mentions, availability, ride jobs and the performance-advisor suites passed. All 1,878 parity cases agreed. Evidence: task-local dream151r-check.ps1 and dream151r-integration/sql.log. Targeted final lint also passed after the notice styling correction.

Canonical run47043924055 found a test-fixture clock bug in the existing auth cleanup suite: its exact Realtime assertion minted a second synthetic B token after the clock advanced. The test-only correction reuses the issued token, keeps exact comparisons and explicitly crosses a second boundary. A fresh independent review passed 10focused tests on Node22.23.5 plus a mock-restoration probe; worker ran34related checks. Production auth code is unchanged. The corrected commit requires its own CI.
