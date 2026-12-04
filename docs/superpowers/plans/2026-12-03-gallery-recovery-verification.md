# V04 pending gallery upload recovery: source checkpoint

3 December 2026. Original dream item V04. Build-first, release-last; this checkpoint does not publish an update or apply a database change.

## Implemented behavior

An installed native live app saves one prepared batch for the current project/owner before the first upload. The saved plan contains the exact request, object paths, prepared-body digests, consent and original displayed album title. Reopening discovers it without the share inbox and sends nothing until Resume or Check. Ambiguous publication uses the original request before any media repair. Confirmation is recorded before cleanup and remains discoverable until acknowledged. Web and demo remain explicitly session-only.

Failed or uncertain account deletion retains a hidden batch; explicit recovery verifies the initiating Auth user and a fresh own-member approval/status/deletion row. Only definite raw HTTP success from account deletion authorizes the local erase tombstone. Another account cannot read or clean these files, and same-owner sign-out/sign-in cannot revive old callbacks.

## Executed checks and review

- Combined working tree: 5,965 app tests passed, one existing skip. This run also includes the new G01 contract and binary leaves, which are not part of this V04 commit. Full lint and typecheck passed; a fresh preview build passed. Final display repairs have maintained RED-to-GREEN cases and additional focused verification.
- Independent contract/native review: 62 focused checks plus six probes; repaired interrupted terminal-history cleanup ordering. Controller review covered real serialized restarts and exact-request/no-auto-send behavior.
- Independent stage/deletion review: real SDK and temporary files, wrong/partial remote bytes, bounded streaming, duplicate upload, deferred deletion, account replacement and raw error responses; important findings repaired and rechecked.
- Independent provider/UI review: mounted real providers and journal adapters; fresh own-member eligibility, Family/Introduced rules, no duplicate auth subscription, same-owner retirement, hidden deletion state, restored ride titles and confirmation navigation. The final retained-title review ran 79 focused checks plus independent Add-to-new-registry recovery probes. The final caption and confirmation-copy changes received separate bounded reviews.
- Phone layout critique/audit/polish used the actual Add screen, theme and primitives in a synthetic native-state web fixture at 390 and 320 pixels, plus enlarged text. Checked pending, uncertain, deletion-pending, confirmed cleanup and unreadable/quarantined states. Saved captions now wrap in full; confirmation uses one styled text child. These are layout checks, not installed native persistence proof.

Ignored execution reports and logs are in `.superpowers/sdd/2026-12-03-three-feature-integration/`: `v04-local-independent-review.md`, `v04-controller-independent-review.md`, `v04-stage-deletion-independent-review.md`, `v04-provider-ui-independent-review.md`, `v04-confirmation-copy-review.md`, `v04-repaired-full-app-tests.log`, `v04-repaired-typecheck.log`, `v04-repaired-lint.log` and `v04-final-preview-build.log`.

## Release gates and precise limits

This is foreground, explicit restart recovery after a completed local save; it makes no OS-background, Wi-Fi-only, hardware-failure or fsync guarantee. Installed iPhone/Android force-close, disk pressure, media permission, large-video, native callback and accessibility journeys remain final-release work. Expo may create a picker/manipulator cache file before returning its URI; process death in that narrow window can leave an unattributable platform cache artifact. Known owned files are tracked and cleaned without scanning unrelated caches.

No Supabase migration is required for V04. G01's receipt migration, endpoint, bucket and shared cleanup registration are a separate in-progress increment. Neither feature is reported as live until the final source-matched deployment/build/store gates pass.
