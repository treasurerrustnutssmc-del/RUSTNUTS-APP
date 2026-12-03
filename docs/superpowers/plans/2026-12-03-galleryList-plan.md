# Gallery list implementation plan

Scope: PhotosScreen/RideWall/PhotoGrid portions of src/screens/photos.tsx plus new galleryList-prefixed helpers/tests. Preserve viewer code, root's AfterRide/AlbumSlideshow actions, providers, SQL, shared primitives and navigation.

- [x] Audit actual mounting, request cancellation, cursor helpers, source keys, Screen layout/keyboard assumptions and current installed-version documentation.
- [x] Write bounded design and report it to root. Record the checkpoint hold.
- [x] Wait for root's checkpoint 3 saved signal before any production or test-file edits.
- [x] Add meaningful failing list-selection/controller tests, observe failure, then implement stable current-snapshot activation and scope invalidation.
- [x] Replace the two photo grid scroll surfaces with a top-level three-column FlatList, keeping full data, stable keys, adaptive layout, existing header/footer actions, explicit pagination and refresh.
- [x] Verify focused gallery tests and new cases, lint/typecheck, then source critique/audit/polish once. Report native keyboard limitations candidly.
- [x] Freeze files and hand root exact rendered long-list/late-index/phone checks and independent-review scope. No commit, release, hosted action, dependencies or subagents.

Budget: latest shared usage was 24% remaining. Pause new implementation at 15%, preserving the review/save reserve and the user's 10% stop floor.

## Implementation evidence

Root authorized implementation after checkpoint `2f4f323f89796f4a14dddede3ba47d393531a3a7`. Changes are limited to the specified PhotosScreen/RideWall/PhotoGrid surface, new galleryList selection helper/tests, and an opt-in test fixture. Album-tab rows and the complete MediaViewer implementation stay unchanged. Root's AfterRide and AlbumSlideshow condition/action lines remain unchanged.

The actual FlatList owns the screen's vertical scrolling, measures its capped available width on layout, renders three columns with source-aware keys, and retains every loaded item. Initial/batch rendering is six rows and the window spans five viewports. Header elements preserve search-input identity. Existing Screen spacing/background and safe-area room are reproduced; an empty-grid footer avoids doubled section spacing. Native keyboard avoidance uses the installed KeyboardAvoidingView plus actual navigation header height; handled taps remain enabled. Native keyboard usability is implemented but still needs device confirmation, not a browser-only claim.

The new helper tests observed red before implementation, then passed. The test-only 600-photo fixture also observed red before implementation; it passes through the actual demo search and ride-wall readers, proving all ten 60-item pages remain available, the last item remains addressable, original seed is unchanged, and suspended members receive no results. The full focused set passes 29 tests: galleryList, galleryListPreview, galleryRefresh, gallerySearchRequests, photoCursor, data/domain gallerySearch and gallerySearchApi. Feature ESLint and full typecheck pass. Source critique/audit/polish checked bounded scrolling, complete data, stable source/index mapping, late callbacks, safe-area/keyboard structure and unchanged controls. No browser performance result is claimed yet; root owns that next pass. Latest usage: 22% remaining.

## Separate synthetic preview for root

In an isolated temporary copy only, import `galleryListPreview` from `../galleryListPreview.testkit` in `src/data/chat/DemoChatProvider.tsx` and change its existing seed expression to `galleryListPreview(demoChatData(demoSession.now(), data.rides), 600)`. Do not apply this import to the normal checkout. The helper is never imported by production code and adds no runtime flag.

Export that copy through the existing demo process. On Photos, search `Gallery list preview`: it reports exactly 600 matches and retains the explicit Show older action. On Ride albums, Run to Lorne contains the full long wall immediately, plus its original media. Count mounted elements with an aria-label containing `Gallery list preview` (MediaTile uses imagebutton semantics, not a guessed button role). Compare the old mapped grid's full 600 mounted fixture tiles to the new bounded mount count at the top, middle and bottom; record actual DOM/viewport measurements. Scroll to caption 0001 at the far end and open it: the viewer must show that caption and its actual current collection index. Repeat portrait/landscape and 320px/390px checks, keyboard typing/search, refresh, and owner/filter reset. This evidence and fresh independent review remain root gates.

## Fresh-review callback correction

The independent reviewer reproduced a retained Ride chat handler creating a new guard when invoked after blur/account change/unmount. A fresh token inside the old callback was insufficient, and the existing-chat branch had no initial check. The correction captures the guard in the render that creates the footer, checks it before either branch and checks it again after asynchronous success/failure. Existing actions, routes and permissions are unchanged.

The new galleryListLifecycle test runs the actual Photos module with ReactDOM and the installed React Navigation useFocusEffect, using inert host/media boundaries. It observed the reported red failure before the fix and now passes 18 component scenarios: retained new/existing-chat callbacks after blur, A-B-A, suspension and unmount; pending successes/failures after each reset; and both current authorized actions. The full focused set now passes 30 tests. This harness tests lifecycle behavior, not virtualization performance.

Root reported actual separate-preview measurements: Latest's 600-match search initially loaded 60 with 18 mounted tiles; explicit Show older reached 120 loaded; the 603-item RideWall initially mounted 18, and repeated scrolling remained bounded at 84–114 mounts. Far-end reachability/viewer verification was still pending when this correction was handed back. These are root observations, not a native-device performance claim.

## Root integration and rendered evidence

Independent review is clear after the retained Ride chat correction. A separate narrow review cleared the Photos/RideWall floating-controls reservation. Full candidate checks after excluding the held Lost & Found draft:5,463 app passes,one existing skip,zero failures; full typecheck and lint pass. No schema or dependency change. The prior153-migration/1,913-case canonical database result remains unchanged; this commit receives its own GitHub CI.

Root compared isolated real web exports using600 explicitly synthetic photos. The prior mapped wall mounted600 fixture tiles; the virtualized wall settled at54 at390px, with84-120 sampled during scrolling. All603 total items stayed available: fixture0001 opened with the correct caption at600 of603. Latest search showed600 matches, loaded60 initially and120 after the explicit older-page action. Switching to Family removed the tiles. At320px three columns fit without horizontal overflow. The final long-album footer shows Add photos and Ride chat fully above the floating controls (Ride chat bottom623.7px; first comms top655.7px in an844px viewport). Native frame rate, large text and keyboard still require installed-phone validation. These are mounted-DOM observations, not an FPS claim.

Lost & Found is excluded from this candidate. Its unfinished review was rejected automatically for possible cybersecurity risk; its work is preserved only on local held branch63c6656. No blocked action was retried or rerouted.
