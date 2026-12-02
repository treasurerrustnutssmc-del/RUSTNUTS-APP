# Today's Rustnuts release checkpoint

Scope: Home Safe, daily patch-vote snooze after Later, and the officer handover shortcut. This increment sits on reviewed4aad83c, with maina9bea3a and Chris's charity/incident471c7f2 in ancestry. No unrelated dream feature is added here.

## Independent review

Home Safe and O05 passed the final whole-increment review after one scoped final fix wave. Confirmed chat references are refreshed with the existing read-only receipt on entry/refocus/foreground and before navigation; historical saved facts remain visible on read failure. Demo receipt resolution verifies the conversation instance. Explicit accessible names and readable chooser pressed-state contrast are included. Final fix evidence: six targeted and128focused tests, both typechecks and scoped lint.

Daily Later passed independent review after two scoped repair rounds. The actual mounted live provider tests cover newer sign-out/account events superseding delayed startup and cached-session recovery while network refresh is pending. The persisted journal tests cover bounded cleanup retries, confirmed deletion and replacement-owner preservation. Final scoped evidence:108focused tests, both typechecks and scoped lint. It needs no database migration, native module, new push schedule or changed voting permission.

## Combined candidate

The final isolated candidate is C:/Users/trish/.codex/tmp/rustnuts-today-final-checkpoint: 56 explicit overlay paths on 4aad83c, website 139d3d8, committed dependency lock c47b6f680079708faf55497a93d899bafb63e4a3918a9f4eba891fadc1a146fa. The final run passed 4,925 tests with zero failures and one existing voice-note duration check skipped because ffprobe is unavailable. Whole app typecheck, Expo lint and web export passed. Exported main bundle: index-d6a1fd6b8880b3345fb4669f895119fb.js. Held gallery200, buddy220 and the unreviewed dependency candidate are excluded from this snapshot and release set. After that snapshot only verification/ledger documentation and two redundant blank end-of-file lines changed. Staged executable sources must match the tested bytes after repository-required LF and final-newline normalization.

## Observed browser journeys

The preceding combined bundle has identical final screen sources and differs only in the subsequently fixed live startup/provider test files. At320x844 and390x844 the daily popup wraps fully and exposes Vote now, Later and tomorrow copy. Vote now/back without casting prompts again; Later stays dismissed through ordinary navigation. Me and ride detail reach Home Safe; deliberate fictional send creates ordinary private messages; the refreshed link opens the correct DM; re-entry preserves the original saved count/time; account replacement gives an empty new composer. The earlier root check also covered both recipient DMs, search-retained identity, five-person cap/removal and empty Start another message.

Board files has the complete explicit accessible name, a271.33x86.67CSSpx target at320width, the correct seat folders and a Meetings and votes shortcut. Both paths to the same Business screen and normal Back were observed. Viewport overrides were reset. Detailed observations are in each checkpoint's UI_CHECKS.md. No real ballots/messages or hosted records were created.

## Database and deployment

Unchanged SQL210 has reviewed SHA25629b1dafe047da531204c63b2a0da5db9abb42122ccd2469791bf142f8c446276. Fresh local PostgreSQL17.12 applied147migrations and passed21compatibility groups,18observed overlapping Home Safe race groups and1,793canonical parity cases. This remains local Windows evidence; canonical Linux CI and hosted activation remain gates.

Read-only hosted comparison on3December showed missing/different function definitions in all19candidate migration groups. None matches the final tested function state. Guest-meetup-photo is not deployed; existing affected Edge services need source/version reconciliation. The incomplete hosted migration history is not permission to blanket db push/repair. The release remains held for exact reviewed SQL/service activation and backup/restore ownership.

## Known limits and deferred minor items

- More than128distinct same-day snoozed vote IDs can re-prompt older IDs after restart. This affects reminder convenience, not ballots or account isolation.
- The confirmed Home Safe decoder has a defensive malformed-response gap for an initially anonymous slot; both current adapters bind each slot to its original recipient.
- Shared Field search label11pt, memo-dependency assertion robustness and SQL-generator lint coverage remain documented follow-ups.
- Native iPhone/Android screen readers, keyboard/Back/large text, background/termination, secure-storage restart, notification sounds and live-backed network/block tests are not proved by browser previews or simulated mounted tests. No Android device was attached during this checkpoint.

## Store status and authorization

Jeff authorises submission to Apple and Google if all gates clear. Existing finished EAS build6 artifacts both record maina9bea3a and do not contain this branch. Google production remains4 (1.0.0) with a draft; managed publishing is on. Fresh Apple navigation requires sign-in, so its current listing/review status is unverified. No current-source native build or submission has been made.

The prepared submission packet in the handover folder binds future builds to exact source/build IDs, clean Linux production builds, privacy checks and explicit store review steps. Android's existing EAS submit profile is an internal draft; iOS upload reaches TestFlight. Neither alone submits a public release for review. CI/PR access, hosted activation, factual privacy-disclosure reconciliation, native checks and current store access still need to clear before submission.
