# Gallery removal verification — integration pending

The reviewed app checkpoint remains 3a7cb20. V12 domain/demo core passed independent review with 20 focused tests; migration 200, adapters and shared UI require their own review. Root database results below are not a release approval or evidence of publication.

## Frozen database candidate

Migration `20271101200000_gallery_removal_requests.sql` SHA256 `A5156BCD82F75D1EDC23404F2651C1C10E3E94AE8EE512865B5B3B254A6EE456` is based on reviewed lending migration 190. Root applied all 147 migrations from scratch to `integrated147gallery_clean`, then used isolated clones for fixtures. No hosted database was used.

All 24 compatibility groups passed: access, account deletion, agenda, feedback, acting roles, guest passes, Family, Help, founder seed, host recognition, maintenance, polls, money, shop, purge, lending, member content rules, gallery submission, informal plans, Saved extensions, removal requests, site photos, gallery search and gallery cursor. The host recognition fixture includes its existing concurrency check. All eight lending and six maintenance concurrency cases and the 17 named gallery-removal overlap cases passed. All 1,760 existing shared SQL cases agree with the demo. V12-specific shared parity is still to be added during integration.

Root evidence: C:/Users/trish/.codex/tmp/rustnuts-pg-checks/verify-gallery-removal-sql.ps1, integrated-147-gallery.log and integrated-147-gallery copied sources. The SQL hash above matches the copy actually applied. Windows adapters only change output redirection, local dblink addressing and the founder fixture's relative include. Canonical Linux CI remains a separate check.

## Erasure repairs within this slice

The implementation found gallery cleanup previously depended on DELETE of member_private, which is not present for every auth account. The new auth-before-delete path and old gallery hook share idempotent gallery-only owner cleanup after sorted target locks. The new path closes other requesters' open statuses, deletes this requester's own gallery-report records, removes owned sources/linked website listings and queues stored files. Existing general account cleanup may also queue the same gallery paths; tests assert distinct path coverage and no additional work from repeating the new helper, not a false global queue uniqueness claim.

V02 submission receipts referenced retained member rows, so auth erasure did not remove caption/path payloads. The gallery cleanup now erases those receipts. Publishing and removal paths take an auth-row lock first, preventing queued work from recreating sources or receipts after deletion. True DELETE auth.users tests cover accounts with and without member_private and both race orderings. Other content retention is unchanged.

## Intentional legacy fixture change still pending

The old gallery_test.sql line 110 expects another member to read an unlisted upload. Source-bound storage now permits only its eligible owner while staging; ordinary readers need a current readable listed source. The V12 author verified legacy fixtures with a temporary copy changing only that expectation and Windows redirection. Root has not yet changed the canonical fixture or included this old gallery fixture in the 24-group claim above. During integration, update that narrow expectation and retain explicit owner staging, permitted listed and removed-listed refusal checks.

## Remaining work

The independent SQL review was automatically rejected for possible cybersecurity risk before returning a verdict. Root has not retried or bypassed that rejection. Migration 200 remains unapproved and excluded from reviewed checkpoints despite its local test evidence. The separate adapter/state review found one Important retained-session lifecycle defect. Fix round 1 retired replaced draft/confirmed references while preserving busy/uncertain exact retries. Two observed red regressions and a third preservation test now pass; independent scoped re-review confirmed the finding addressed with all seven state tests and separate reproductions green. State SHA256 is `83FED28CA8D2B4B63F82E17476B7F3CA64120B01ECE2DF0C245C609EE607BADF`. The adapters/state/store/bridge review is clear; shared integration remains unopened.

Independent SQL/adapter/state review, canonical demo report-store integration, current-source media/signing/viewer guards, status/request/review UI, shared parity, frozen full app checks and phone journeys remain. No owner/client file deletion, public posting, hosted activation or member messages occurred. Previously signed URLs/downloaded copies remain subject to the documented expiry limits; source withdrawal cannot recall them.
