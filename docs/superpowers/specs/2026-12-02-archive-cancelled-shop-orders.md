# Archive cancelled shop orders

Bounded work, self-approved under AGENTS.md and approved by the root on 2 December 2026. Jeff wants to remove the cancelled Dysco/Chris test order from routine shop views. No live order will be changed in this work.

Investigation: Home's Needs you already counts held/paid orders for shop runners and sent orders for bookkeepers; cancelled orders are excluded. Its link opens the whole ShopAdmin screen, whose Done queue includes cancelled orders and has no refresh control. This explains where cancelled history is visible, but does not prove what caused the reported Home alert or whether the phone was stale.

Use a reversible archive instead of hard deletion. Existing shop runners may archive or restore a CANCELLED order only. Preserve status, order lines, cancellation, payments, ledger links and every other field. Add nullable archived_at/by to the order and a locked, authorised RPC; use the same checks and words in the demo. Repeat archive/restore requests are idempotent. No new permissions or dependencies.

Routine ShopAdmin and personal order lists hide archived cancelled orders. ShopAdmin has a collapsed Archived cancelled orders section where a permitted user can open the retained detail and restore it. The detail says Archive cancelled order, explains that history remains and restoration is possible, shows progress/errors, and offers Restore to order list once archived. Ordinary order readers may still open the retained record; only shop runners can change archive state. Add pull-to-refresh on ShopAdmin; leave Home's existing count logic intact.

Approaches considered: hard deletion risks references and removes history; a device-only hide would disagree across phones and demos. A server-persisted archive is the smallest reversible club-wide solution. Older cached/SQL payloads lack archive fields and must continue to appear normally. An absent new RPC reports failure and must not falsely hide anything.

Verification: test role/status refusals, archive/restore/idempotence and exact data preservation, queue separation, old/new live payload mapping, and Home's existing cancelled-order exclusion. Shared demo/database cases plus a dedicated SQL test cover grants, direct-update denial, status constraint and JSON visibility. The root is setting up a local disposable PostgreSQL path; no production testing. Source checks and a phone-size UI review remain separate from database execution.

This is JavaScript plus a database migration, so it introduces no additional native build requirement. Apply the migration before offering the live control. Older app versions will still show the retained orders until updated. No live migration, build, publish or commit is performed here.
