# Bounded gallery list performance refinement

Status: design only. Implementation and new test files are held until root confirms checkpoint 3 is saved. Existing authorization covers this bounded refinement; no release is authorized.

## Audit and outcome

PhotosScreen's latest results and RideWall both render every loaded FeedItem through PhotoGrid's array map inside Screen's ScrollView. For N loaded photos, N MediaTile components mount, including media-source hooks and images well below the viewport. MediaViewer already uses FlatList and is outside scope. The older-page cursor, deduplication and request-generation controller already exist and must remain the sources of truth.

Replace only these long photo-grid scroll surfaces with a top-level React Native FlatList using three columns. The loaded array stays complete; virtualization limits mounted cells, not accessible content. The list must own vertical scrolling rather than nesting inside Screen's ScrollView. Preserve the existing ink background, content-width cap, safe-area spacing, three-pixel image gaps, text, button order, labels and routes. Measure the available container width so three equal square cells fit at phone widths and after orientation changes. Keep source-aware photoItemKey identities and existing MediaTile labels.

Headers/search/status/actions become stable React header/footer elements in the same list, not inline component factory functions which would remount active inputs. Keep explicit Show older paging and current server counts/cursors; no automatic loading, slicing or arbitrary item cap. Do not assume a fixed header height in getItemLayout. The album-tab presentation is preserved; reuse the list frame with single-column rows only if that does not require a visual redesign or access/pagination changes.

The AfterRide and AlbumSlideshow button conditions, copy, icons and navigation payloads remain unchanged. MediaViewer and provider/SQL/navigation/shared primitives are not edited.

## Interaction and current-source safety

List item activation resolves a stable source key against the current loaded snapshot before opening MediaViewer, yielding its current index and the complete current items array. A callback captured before filter/tab/account/access reset cannot open the old collection. Appending an older page preserves existing keys and the intended media index; removing or reordering items cannot select a different item accidentally.

Retain createGalleryRefresh's generation cancellation and appendPhotoPage's cursor/deduplication semantics. A scope reset for owner/mode/current membership and relevant chat visibility invalidates visible old snapshots and callbacks; it does not invent a new read permission. Focus return still re-reads the authorized provider. Any Ride chat asynchronous navigation callback must also belong to the current visible scope.

The standalone list must retain handled keyboard taps, pull-to-refresh state, and bottom safe-area room. Screen's native field-reveal context is private, so it cannot simply be assumed to work after removing that ScrollView. Use documented native keyboard avoidance/insets in the new frame and verify that typing, moving between filter fields and tapping Search remain usable; do not add dependencies or change shared primitives. Existing 48-point action controls stay intact.

## Verification and limits

Observe red tests for a production list-selection/controller helper, then implement it. Cover complete loaded collections, mixed chat/gallery IDs, append/reorder/removal, tab/filter reset, owner/access change, and stale callbacks. Use the existing galleryRefresh, photoCursor and gallery search test suites to verify no cursor, stale-request or filtering regression. Avoid source-text assertions and tests that merely restate style constants.

Root's bounded rendered pass should compare mounted media cells for a representative long loaded collection before/after, confirm late cells remain reachable, open a cell beyond the first page and verify the viewer index, and check headers/search/explicit paging/refresh in portrait and landscape at 390px/320px. The native keyboard path requires a phone or simulator for confirmation; browser results alone do not prove native keyboard behavior. Root owns combined checks, export, phone review and fresh independent review. Worker runs focused tests/lint/typecheck after the checkpoint signal.

References checked against installed Expo 58 / React Native 0.88: [Expo 58](https://docs.expo.dev/versions/v58.0.0/), [FlatList](https://reactnative.dev/docs/flatlist), [VirtualizedList](https://reactnative.dev/docs/virtualizedlist), [KeyboardAvoidingView](https://reactnative.dev/docs/keyboardavoidingview), [ScrollView](https://reactnative.dev/docs/scrollview). The versioned RN links redirect to current 0.88 documentation. Impeccable's optimize and craft-floor references were read; this is a refinement of the existing Operate surface, with no brand or visual-world change.
