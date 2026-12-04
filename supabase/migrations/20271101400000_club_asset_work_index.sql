-- Keep asset lookups indexed for unlinked and voided work as well as linked work.
create index club_asset_work_asset_task on private.club_asset_work (asset_id, task_id);
