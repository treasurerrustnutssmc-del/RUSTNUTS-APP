# Club year report plan

1. Write failing domain tests for year selection, archived exclusion, date precision, readable attribution, minimal snapshot and escaped HTML.
2. Implement the domain snapshot and print HTML.
3. Write failing controller/source tests for refresh failure, permission/account changes, pagination completeness, export content changes and cleanup.
4. Implement fresh live/demo source adapters and controller using existing history policy; use pinned-token reads and existing transport cleanup factories.
5. Build the preview screen using shared primitives and Club-specific native/web wrappers.
6. Run focused tests, lint and typecheck. Root owns route integration, independent review and phone/demo/live checks. No full suite, production data, SQL, dependencies, commits or pushes in this lane.
