# Guest passes, member help and My plans checkpoint

Adds device-held passes for new app/web-preview charity bookings, explicitly offered and organiser-approved guest meet-ups, Help requests/offers and My plans for personal rides/crew/jobs. The separate reviewed website branch shares discovery/booking services; existing website bookings do not automatically gain a device pass. Existing-booking recovery, cross-device transfer, included-person passes, buddy assignment and host/bike photos remain future slices.

## Combined verification

- **4,329 app tests: 4,328 passed, one skipped, zero failed.** Full typecheck and lint passed after the final source fixes; demo web export passed outside the repository.
- Fresh local PostgreSQL 17.12 applied **all 138 migrations**. Isolated affected suites passed for guest passes, Help, moderation, ride-ins, charity/website bookings, participation, Saved, gallery/search/cursor, routes and live rides. **1,660 shared demo/SQL cases agree**, including refusal messages.
- The initial combined run caught a duplicate UUID constant in the single-file edge bundle and static weekday/weekend wording in demo Help titles. Namespacing the constant and using evergreen seed titles fixed these without weakening assertions.
- Independent reviews of guest SQL, guest client/edge/controller/UI, Help and My plans found no remaining Critical or Important findings after fixes. Guest SQL probes cover concurrent replay, last-place contention, cross-event collisions, publication withdrawal, expiry/departure after lock waits, permission loss and party bounds. Root reran the final durable dblink regressions successfully against the integrated schema.

## Observed journeys

- **Help:** 390px list/form and 320px detail. Create a synthetic tool request, Mark answered, Close, reopen with a new expiry, find it in My posts, see an expired own post, and open an empty private chat without sending anything. The phone-discovered stuck-loading race was repaired and confirmed in a frozen export. Edit-read errors now offer Retry and pull-refresh; independent code checks passed, but phone-level failed-RPC injection remains unverified.
- **My plans:** 390px/320px ride list, a Going-to-Maybe change reflected on Back, another account's empty state and Browse rides. A populated synthetic Spanner check showed one Going/Tail Gunner ride and an assigned first-aid job; ticking it removed it from open jobs. That job screenshot was desktop sized. Independent date/crew/account probes passed.
- **Guest:** a synthetic host offered a Lara station meeting for Ride for Kids, explicitly chose the name/guidance and approved the exact card. Switching to the public visitor retained it. A rider/passenger booking created one pass for two people; the guest chose a display name and joined with two people. Host review showed only that chosen name/count. Withdrawal removed meeting details from the guest pass while preserving the booking. Leave and Forget worked; Forget ended at No active pass on this device. Pass confirmation/party controls were reviewed at 320px; host and booking flow at 390px.
- The first guest phone run exposed a device-pass provider nested inside account-keyed Saved state. Moving it directly beneath ClubProvider fixed persona-switch loss; an integration regression and the complete repeated phone journey passed. Independent review also fixed stale responses after failed Forget and stale attendee details after organiser-role loss/read failure.

## Native and release limits

Expo Crypto 58.0.9 and SecureStore 58.0.3 are new native dependencies. Config introspection confirms Android backup exclusions and no added Face ID permission. Actual iOS/Android secure storage, remembered-pass restart and native rendering require rebuilt binaries/device checks. Web passes are session-only. Replay digest comparison is fixed-length; ordinary pass lookup uses an indexed digest, without a whole-system constant-time promise.

Canonical Linux CI awaits a draft PR: the club connector rejected creation and the Windows browser workflow did not complete. Existing dependency-audit records and SDK patch drift remain documented in `2026-12-02-dependency-readiness.md`; no finding was dismissed. No hosted migration, real member/booking change, message, store submission or production release occurred.
