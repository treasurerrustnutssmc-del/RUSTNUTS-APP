# Consistent route-file byte-order-mark validation

Bounded repair discovered by the full database suite. The existing app reader and SQL regression require exactly zero or one leading byte-order mark (BOM). The save_route function removes one, then relies on libxml to reject another. PostgreSQL 17.12 on this Windows host accepts the remaining BOM, so the old SQL test fails at `only one is dropped` and the database accepts a file the app rejects.

Design: explicitly reject a remaining leading BOM after the existing single-BOM removal and byte-size check, before parsing XML. Preserve function signature, privileges, authentication/role checks, locking, error order and stored data semantics. Replace only this existing function via a new migration; do not modify historical migrations or relax tests. Existing documents without a BOM and normal one-BOM documents remain accepted.

Evidence before implementation: unchanged ride_routes_test.sql fails at line 300; direct `xml_is_well_formed_document(chr(65279)||'<gpx/>')` returns true on local PostgreSQL. The app's gpx.test.ts independently asserts that two BOMs are refused. References: [PostgreSQL XML functions](https://www.postgresql.org/docs/17/functions-xml.html), [Supabase database functions](https://supabase.com/docs/guides/database/functions).

Verification: run the unchanged full route SQL test on an isolated clean schema with the new migration, existing GPX and demo-route tests, full database suite, and an independent review of the function diff. This is a synthetic local change only; production deployment remains separate.
