# Club year report — implementation evidence

## Contract for root integration

- Screen: `HistoryYearReportScreen`, from `src/screens/clubYearReportScreen.tsx`.
- Route: `HistoryYearReport: { year?: number } | undefined`, header `Club year report`.
- Entry/route gate: `clubYearReportAllowed(me, data.positions)` from `src/domain/clubYearReport.ts`. It combines existing `canKeepHistory` with the non-Family rule in current history RLS. The screen also gates itself; live source refreshes that authority.
- Root owns navigation, the existing History entry, PRODUCT/DESIGN updates, independent review and rendered phone checks. This lane changed only new `clubYearReport*` files.

## Test-first proof

Observed red failures before implementation for year validation, precision/archive filtering and escaped HTML; five source failures for complete pagination, keeper loss, acting expiry, identity loss and missing exact count; eight controller failures for preview/export/race behaviour; then Family denial, session token capture/A-to-B-to-A, and three actual installed-SDK query boundary failures. Empty skeletons were replaced only after those failures were observed. Display-name fidelity also had observed red assertions before using existing `displayName`.

Final focused command:

```text
node --import tsx --test src/domain/clubYearReport.test.ts src/data/clubYearReportSource.test.ts src/data/clubYearReportSession.test.ts src/data/clubYearReportQuery.test.ts src/data/clubYearReportController.test.ts
23 tests passed, 0 failed
```

The query tests use the installed Supabase client with a fixture fetcher: exact count, range, deterministic order, year/archive filters, minimal referenced-name columns, pinned bearer, server errors and post-await account invalidation. No real member data, live queries or SQL changes were involved.

Controller tests exercise the reviewed native/browser transport factories. They verify no PDF before a preview, refresh failures removing old content, changed content requiring a new preview, account switch during assets, late cancelled preview suppression, revocation during native availability, changed text before native share, browser-ready revocation and temporary artifact cleanup.

Targeted ESLint and `git diff --check` are clean. The first concurrent typecheck found only another lane's `quietChatHours.ts:11` errors; root was notified. See the lane handoff for the final rerun result.

## Source and permission evidence

- `src/domain/social/history.ts`: `canKeepHistory`, history date precision and data shapes.
- `src/domain/social/help.ts`: current approved board/NEC role via `isAnyBoard`.
- `supabase/migrations/20270415000500_history.sql`: approved-member, nonarchived history/honours RLS and keeper actions.
- `supabase/migrations/20270530000000_family_view.sql`: approved-member source access excludes Family.
- Existing `members` and `positions` RLS remain authoritative; minimal referenced names use the same display-name rule as History. A former member is shown when no readable name exists. Recorder labels describe who recorded an item, not original authorship.

## Bounded design pass

Single-context source review only; root owns the independent rendered review. This is an extension of the existing History/service-export vocabulary: shared Screen/Field/Button/Card/Notice primitives, stencil headings, ordinary body text and existing 48dp controls. The screen distinguishes loading, errors, permission loss, empty years, sharing and unconfirmed completion; input changes discard an old preview. Initial lists are bounded to 20 visible records per section with explicit Show more. The report uses the existing bundled logo/font through `reportAssets`; no new logo or mascot was created.

## Limits and release checks

- This is a text report of kept entries and honours, not a photo yearbook or full historical archive. No media, member directory, attendance or structured contact data is read into it. Stories and notes remain as entered; the keeper reviews them before choosing recipients. Generated founding/past-office-holder sections are not included.
- Live reads are fresh protected requests, not a new transactional server snapshot. Content is compared again after assets and platform preparation and immediately before handoff. Concurrent database edits are not locked. A changed report requires another preview.
- After an OS handoff, an external copy cannot be recalled. Native cache cleanup and web frame cleanup reuse the reviewed export transports; the app does not claim a saved or delivered result merely because the window closed.
- Root must check the registered route at 390×844, empty and populated years, approximate dates, long text, permission loss, year changes and foreground/back behaviour. Actual browser print/save and native PDF sharing remain observed-device release checks; no successful real print/share is claimed here.
- No migrations, dependencies, production writes, commits, pushes or outbound messages. Weekly allowance checked during work: 36% remaining on the last poll, above the lane's 15% stop threshold.

SDK docs checked: [Expo 58 Print](https://docs.expo.dev/versions/v58.0.0/sdk/print/), [Sharing](https://docs.expo.dev/versions/v58.0.0/sdk/sharing/), [FileSystem](https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/), [Supabase select](https://supabase.com/docs/reference/javascript/select), [range](https://supabase.com/docs/reference/javascript/range) and [changelog](https://supabase.com/changelog.md).
