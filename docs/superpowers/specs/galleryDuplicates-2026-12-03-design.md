# Gallery duplicate hints — bounded design

Self-approved under AGENTS.md; Jeff can veto. This is a bounded foreground-selection improvement, separate from held moderation/removal work and any release.

Members should see a possible duplicate warning before deliberately adding a selected batch. The app keeps every selected file. Only the ordinary existing Remove action removes one from the batch; source files are never changed.

## Approaches

- Metadata similarity is cheap but unsafe for burst photos. Dimensions, byte size, duration and dates do not establish that two files are the same; reject this approach.
- Repeated local source references identify a possible repeated selection without reading files. Use this fallback on every platform, explicitly labelled as a source hint.
- Bounded native SHA-256 compares contents in this selection with stronger evidence. Use the installed Expo SDK58 streaming `File.digest('SHA-256')`, only on absolute local `file:///` URIs, serially, at most ten files, 20 MiB per file and 80 MiB total. No dependencies, downloads, copying, uploads or JavaScript whole-file buffers. Web, `content://`, remote and unknown sources are not hashed. Actual file size and modification time are checked before and after; unreadable/changed/oversize files remain selected and unverified.

The third approach plus the second fallback is the chosen design. Digest values and source URIs never appear in notices, logs or persisted records. No past gallery, other draft or other account is searched. A matching digest is labelled “Matching local contents”, not proof of a visual duplicate after editing.

## Interaction and proof

Place one quiet, wrapping notice immediately below the existing selected-file list and before Album/publish. Show “Possible duplicates in this selection”, the matching selected labels and whether the evidence is matching local contents or the same selected source. State that all files are still selected and the ordinary Remove buttons decide what stays. “Keep all selected” acknowledges this exact selection and leaves the draft unchanged. The ordinary Add remains the publish action.

The integration owns selection/account/focus guards, acknowledgement and publication gating. Selection changes invalidate the acknowledgement. Hash completions must call the captured GalleryGuard before and after every await; the root integration additionally checks current selection/focus/lock state. An invalid guard rejects rather than returning a usable report. No duplicate check edits, unlocks, stages, submits or discards a GallerySession. Uncertain attempts continue to the existing Check this upload action with their exact immutable attempt.

No comparison outcome asserts “no duplicates”. Missing metadata, unsupported sources and hash failures are incomplete evidence, not a publication error. The bounded detector returns groups and how many contents were checked.

## Contract

- `galleryDuplicateSelectionKey(files)` identifies exact ordered IDs, labels and media metadata in the current batch; it is only in-memory.
- `inspectGalleryDuplicates(files, guard, reader)` returns `{selectionKey, groups, checkedContentFiles, selectedFiles}`. Groups contain selected IDs and `same-source` or `matching-content`, never raw fingerprints.
- `readGalleryDuplicateFingerprint(uri, byteBudget, guard)` uses the platform adapter; its result charges attempted bytes even when hashing fails.
- `GalleryDuplicateNotice({files, report, reviewed, onKeepAll, disabled?})` is presentational and calls only the acknowledgement callback. Root owns the existing AddToGallery integration.
- `useGalleryDuplicateReview(session, enabled)` receives `enabled = focused && !locked && !picking`. It returns `status` (idle/checking/ready/unavailable), `report`, `reviewed`, `checking`, `needsChoice`, `keepAll()` and `canPublish()`. `canPublish()` rechecks the latest selection and captured owner/focus guard. Root calls it immediately before initial submit and uses it for initial Add disabled state; uncertain receipt checks bypass duplicate review entirely.
- The pure review controller times out after eight seconds, retains source hints and content matches established before the interruption, and marks the check unavailable. Only an identified group requires acknowledgement. Native digest has no cancellation API: its one in-flight read may finish, but the adapter serializes across cancelled/replaced checks and checks guards again before queued I/O. No late result is accepted. Byte caps use actual pre-read file stats; detected size/date changes invalidate the result. No stored photo is copied or locked.

## Evidence and remaining checks

Official SDK58 reference: https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/#digestalgorithm and `info(options)`, read 03/12/2026. Installed Android and iOS code streams the digest in 65,536-byte chunks. Installed dependency is `expo-file-system ~58.0.11`; API signatures agree with the versioned reference.

Targeted tests must cover equal/different content, kind separation, metadata/burst false positives, unknown metadata, repeated source, serial count/byte bounds, stat changes (including dates), unreadable files, invalidated account guards, preservation and acknowledgement selection identity. Root owns combined checks, independent review and 390×844 demo/live phone journeys. Actual native picker/hash latency still needs an installed-build check; no camera or actual user files are used in this development task.
