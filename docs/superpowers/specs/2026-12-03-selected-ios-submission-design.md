# Explicit iOS submission build — bounded design

3 December 2026. Source-only preparation; no EAS operation, credential access, upload or submission is authorised here. Root approved this bounded design before implementation.

The Store build workflow currently chooses the newest finished production build without matching it to the checkout. Require an explicit `ios_build_id` for `ios-submit`; all other dispatch paths retain their current behavior. Refuse an absent/malformed UUID before credential setup. Fetch only that ID with `eas build:view "$SELECTED_BUILD_ID" --json` and validate its metadata before Apple credential setup.

A small pure helper accepts the build response and selected ID, `git rev-parse HEAD`, and the checkout's EAS project ID. Require the same build/project, `IOS`, `production`, `FINISHED`, `STORE`, explicit non-simulator status, usable HTTPS build artifact and a complete 40-character `gitCommitHash` equal to the checkout. Missing/unexpected metadata fails closed with a corrective instruction. This proves recorded commit equality; it is not artifact provenance, native testing, store approval or release permission.

Write only validated ID/artifact URL to a runner temporary file; never log signed URLs or untrusted metadata. The submit step consumes that file, retains the existing IPA download and privacy-manifest check, then submits by the same selected ID. No newest-build fallback. Keep the existing App Store app-ID requirement and every non-submit build command.

Audit: installed npm-cache EAS CLI 28.0.0 (`build/commands/build/view.js`, `build/graphql/types/Build.js`, generated schema) returns one Build object with `id`, `app.id`, `platform`, `buildProfile`, `status`, `distribution`, `isForIosSimulator`, `artifacts.buildUrl`, and `gitCommitHash`. Its by-ID query does not enforce the local project, so the helper does. Current official [EAS CLI reference](https://docs.expo.dev/eas/cli/) documents `build:view [BUILD_ID] --json` and `submit --id`; [iOS submission guidance](https://docs.expo.dev/submit/ios/) requires a production IPA. No EAS CLI command was executed during this audit.

Synthetic tests cover missing/wrong/malformed selection, build shape, project, platform, profile, status, distribution, simulator, artifact and source; signed URLs never appear in refusal output. Workflow input enters quoted shell variables. Fresh independent review is required before this source work is declared reviewed. Root owns the obsolete workflow assertion in `src/appConfig.test.ts`.
