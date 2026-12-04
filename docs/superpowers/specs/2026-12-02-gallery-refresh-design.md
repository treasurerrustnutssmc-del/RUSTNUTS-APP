# Refresh Photos and ride albums on return

## Scope and approval

Bounded reliability repair, self-approved under the repository's standing rule and explicitly assigned by the coordinating agent on 2 December 2026. Jeff can veto. No production operation, database change, dependency, commit or store submission is included.

The current viewer removes an item only from its private array. Photos and RideWall remain mounted underneath it; they do not reload on return. RideWall also lacks pull-to-refresh and a failed-load retry.

## Approaches

1. Broadcast gallery mutations through ChatProvider. This could preserve cached pages but expands shared provider state and still misses changes made in chat or on another device.
2. Reload existing permitted RPC results on screen focus, with a small latest-request controller. This also catches changes made in chat and is the chosen bounded approach. Like the existing manual refresh, returning to Latest reloads its first page rather than retaining stale older pages.

## Behavior

- Photos and RideWall load on initial focus and every return focus, including after gallery addition, take-down and visiting chat.
- Pull-to-refresh uses the same operation. A visible “Try again” button retries a failed load; initial failure must not leave an endless loading spinner.
- Only the latest active request can update results, errors or loading status. Leaving a screen invalidates pending work. A slower older-page response must not append removed/previously permitted data over a fresh response.
- Re-rendering the chat context must not create a focus/reload loop. Requests use the current provider through a ref while their focus callbacks remain stable.
- Preserve server filtering by replacing a refreshed page/album with the returned result. Keep existing route IDs, labels, artwork, gallery actions and styling.
- No pagination/schema repair, upload-retry redesign, gallery rename or native module is included. These remain in the feature audit.

## Files and verification

- `src/screens/photos.tsx`: focus lifecycle, error/retry state and RideWall refresh.
- `src/data/galleryRefresh.ts`: small React-independent latest-request controller used by both screens and by older-page loads.
- `src/data/galleryRefresh.test.ts`: meaningful asynchronous scenarios: changed content after return, reversed response order, failed retry, invalidation on leave and old pagination versus refresh.

Run the focused regression tests, relevant existing gallery/chat-feed tests, TypeScript and lint. The coordinating agent owns full-suite, independent review and real-phone visual/flow validation. This change is expected to work in the current native runtime because it adds no native dependency/configuration; that is not a release compatibility guarantee.
