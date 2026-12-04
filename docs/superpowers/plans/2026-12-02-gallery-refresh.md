# Gallery refresh implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this bounded task inline. The coordinating agent owns independent review and full-suite validation.

**Goal:** A member returning from a photo take-down, add or ride chat sees fresh gallery content and can retry a failed load.

**Architecture:** Stable focus callbacks read through the current chat provider. A small asynchronous request controller accepts only the newest active response, also covering a pending older-page request.

**Tech stack:** Existing React hooks, React Navigation, React Native primitives, TypeScript and Node/tsx tests. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-02-gallery-refresh-design.md`.

## Constraints and review focus

- Only photos.tsx, its dedicated controller/tests and these documents are owned by this task.
- Do not edit chat.tsx, shared primitives, ChatProvider, database/schema or native configuration.
- Do not change access filtering, gallery labels or route names.
- On return, Latest restarts its first page, matching existing manual refresh.
- A late pre-removal result, late pagination result, failed retry, blurred screen and provider re-render must not restore stale content or loop.
- No commits or production operations; root coordinates release and full-suite checks.

## Task 1: Refresh lifecycle and regression checks

- [x] Write controller tests before the real implementation. Inject deferred reads and assert changed content, stale success/error suppression, retry recovery, cancellation and older-page invalidation.
- [x] Run `node --import tsx --test src/data/galleryRefresh.test.ts`; record the expected red result.
- [x] Implement `createGalleryRefresh<T>(handlers)` in `src/data/galleryRefresh.ts`. Expose `refresh(read): Promise<void>`, `run<R>(read, apply): Promise<void>` and `cancel(): void`. Handlers receive a loaded value, an error or null, and a busy boolean. Only the latest generation can settle visible state.
- [x] In photos.tsx, use stable focus callbacks with current-provider refs for Photos and RideWall. Remove duplicated mount/add refresh effects. Pass each screen's refresh to Screen and provide “Try again” on errors; older-page work uses the same request controller.
- [x] Run focused controller, gallery and chat-feed tests, then `npm run typecheck` and `npm run lint`. Inspect the diff for hook-dependency loops and response races.
- [x] Send the change and evidence to root for independent review and device walkthrough. Record any unperformed checks rather than claiming phone verification.

## Execution record

- Design approved for bounded inline implementation by root; self-approval standing rule applies.
- Baseline: shared branch `codex/rustnuts-release-polish-2026-12-02`, starting at `529aa97`.
- Full-suite and device checks are intentionally assigned to root; no production operations or commits.
- Ruling: pass each read to `refresh` and update provider refs in effects, rather than passing ref-reading closures during controller construction. The repository's React lint rule forbids ref access during render; this keeps callbacks stable without disabling the rule.
- Fresh red/green: controller scaffold failed five of six assertions; the implemented controller passes all six. The initial scaffold also left two rejected deferred reads unconsumed; the real request controller handles them. Final targeted command `node --import tsx --test src/data/galleryRefresh.test.ts src/data/chat/chatList.test.ts src/domain/gallery.test.ts`: 21 passed, 0 failed, 0 skipped.
- `npm run typecheck`: exit 0. First lint caught refs written during render; after the ruling above, `npm run lint`: exit 0. `git diff --check`: exit 0.
- Impeccable source passes: critique keeps the existing gallery hierarchy; audit confirms retry reuses Button semantics, initial failure stops its loading spinner, and requests cannot publish after blur; polish preserves copy/tokens/artwork. Phone-size demo/live visual checks, VoiceOver/TalkBack, and device return-flow checks remain unperformed and assigned to root. No visual score is claimed.
- Implementation reference checked: [React Navigation useFocusEffect](https://reactnavigation.org/docs/use-focus-effect/) (stable callbacks and cleanup), and the repository's [Expo SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/). No new Expo or native API was added.
- Independent review remains a release gate owned by root; this task's checks do not replace it or the full suite.
# Phone-size verification follow-up

At 390 × 844, the demo photo removal flow reproduced another stale snapshot:
Photos → viewer → Open the chat → remove photo message → Back returned to the
viewer with its original item list. Photos itself correctly refreshed from four
items to three when the viewer closed.

The bounded follow-up uses React Navigation's `popTo('Chat', { chatId })` for
Open the chat. It returns to an existing chat or replaces the viewer when there
is no earlier chat, so Back reaches the refreshed gallery instead of a stale
viewer snapshot. Existing direct viewer removal behavior is unchanged. This
follows the current StackActions documentation; verify the flow again in the
demo and include it in the final typecheck and independent review.
