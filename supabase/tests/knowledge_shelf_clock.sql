\set ON_ERROR_STOP on
do $$ begin assert current_database()='knowledge_shelf_clock'; end $$;
-- A read-visible cutoff is independent of a waiter's MVCC snapshot. Advancing the
-- sequence once maps actual transaction-start vs post-release wall times to two days.
create sequence ks_fixture.cutoff as bigint;
select setval('ks_fixture.cutoff',9000000000000000000);
grant select on ks_fixture.cutoff to authenticated;
create or replace function private.club_date(at_time timestamptz default now()) returns date
language sql stable set search_path='' as $$
  select case when extract(epoch from at_time)*1000000 < (select last_value from ks_fixture.cutoff)
    then date '2026-12-04' else date '2026-12-05' end
$$;
update ks_fixture.dates set seeded_day=private.club_date();
update public.document_versions set approved_on='2026-11-01',
  commences_on=case id when ks_fixture.id('P1') then date '2026-11-29' when ks_fixture.id('P2') then date '2026-11-30' else date '2026-12-15' end
where document_id in (ks_fixture.id('policy'),ks_fixture.id('procedure'));
update public.positions set started_on='2026-11-01' where member_id=ks_fixture.id('officer');
insert into public.positions(member_id,chapter_id,role,started_on,acting_until,acting_why,covers)
select ks_fixture.id('reporter'),chapter_id,role,'2026-12-01','2026-12-04','Synthetic short cover',id from public.positions where member_id=ks_fixture.id('officer');

create table ks_fixture.withdraw_targets(entry_id uuid,first_report uuid,second_report uuid,unrelated uuid);
create function ks_fixture.receipt_wait() returns trigger language plpgsql as $$
declare f ks_fixture.withdraw_targets;
begin
  if current_setting('ks_fixture.barrier',true)='withdraw-receipt' then
    select * into strict f from ks_fixture.withdraw_targets;
    assert new.entry_id=f.entry_id and (select state='withdrawn' from private.knowledge_entries where id=f.entry_id);
    assert (select count(*)=2 from public.content_reports where id in(f.first_report,f.second_report) and resolved_at is not null);
    assert (select resolved_at is null from public.content_reports where id=f.unrelated);
    perform pg_advisory_xact_lock(29,606);
  elsif current_setting('ks_fixture.barrier',true)='create-receipt' then perform pg_advisory_xact_lock(29,606);
  end if;
  return new;
end $$;
create trigger ks_test_receipt_wait before insert on private.knowledge_receipts for each row execute function ks_fixture.receipt_wait();
create function ks_fixture.review_wait() returns trigger language plpgsql as $$
begin
  if current_setting('ks_fixture.barrier',true)='review-update' then perform pg_advisory_xact_lock(29,606); end if;
  return new;
end $$;
create trigger ks_test_review_update before update of reviewed_on on public.documents for each row execute function ks_fixture.review_wait();
-- Wait inside the original delegate's precondition; its canonical scope refusal is produced
-- by the original require_scope, after the competitor retires the acting officer's seat.
alter function private.require_member() rename to ks_fixture_original_require_member;
create function private.require_member() returns uuid language plpgsql volatile security definer set search_path='' as $$
begin
  if current_setting('ks_fixture.barrier',true)='delegate-scope' then perform pg_advisory_xact_lock(29,606); end if;
  return private.ks_fixture_original_require_member();
end $$;
revoke all on function private.require_member() from public,anon,authenticated;
-- The second gate follows completion of a source projection. Keep the real gate intact.
alter function private.ks_day() rename to ks_fixture_original_gate;
create function private.ks_day() returns boolean language plpgsql volatile set search_path='' as $$
begin
  if current_setting('ks_fixture.barrier',true)='after-projection' then
    if current_setting('ks_fixture.prechecked',true)='yes' then perform pg_advisory_xact_lock(29,606);
    else perform set_config('ks_fixture.prechecked','yes',true); end if;
  end if;
  return private.ks_fixture_original_gate();
end $$;
revoke all on function private.ks_day() from public,anon,authenticated;

-- Count the real inherited scope refusal across the rollback boundary. Sequence
-- increments survive rollback; neither the canonical command nor its predicate changes.
create sequence ks_fixture.scope_refusals;
alter function private.require_scope(uuid) rename to ks_fixture_original_scope;
create function private.require_scope(p_chapter uuid) returns void language plpgsql volatile security definer set search_path='' as $$
begin
  perform private.ks_fixture_original_scope(p_chapter);
exception when raise_exception then
  if current_setting('ks_fixture.barrier',true)='delegate-scope' and sqlerrm='Only that chapter’s board can do that.' then
    perform nextval('ks_fixture.scope_refusals'::regclass);
  end if;
  raise;
end $$;
revoke all on function private.require_scope(uuid) from public,anon,authenticated;
