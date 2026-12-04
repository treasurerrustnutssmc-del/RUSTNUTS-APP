\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$ declare bus uuid:='00000000-0000-4000-8000-000000000004'; a uuid:=pg_temp.pid('gear'); r jsonb; task uuid; k text;
  rev int:=1; l proof_loans;baseline jsonb; begin
  select snapshot into baseline from proof_before;
  assert baseline=pg_temp.legacy_snapshot(),'legacy rows, receipts, ACLs or authenticated outputs changed during upgrade';
  assert (select count(*)=1 and bool_and(id=bus and revision=1) from private.club_asset_subjects);
  assert jsonb_array_length(baseline->'costs_borrower')=0 and jsonb_array_length(baseline->'costs_operator')=2;
  r:=pg_temp.as_member('borrower',format('select public.club_asset_detail_v1(%L,%L)',bus,gen_random_uuid()));
  assert r#>'{asset,meter}'='{"km":900,"on":"2019-01-01"}';
  perform pg_temp.as_member('operator',format('select public.club_asset_apply_v1(%L,''add_task'',%L,1,%L)',gen_random_uuid(),bus,
    '{"type":"routine","instruction":"Synthetic","dueOn":null,"dueKm":800}'));
  assert (pg_temp.as_member('borrower',format('select public.club_asset_detail_v1(%L,%L)',bus,gen_random_uuid()))#>>'{asset,dueServices}')='1';
  select id into task from private.club_asset_tasks where asset_id=bus;
  r:=pg_temp.as_member('operator',format('select public.club_asset_apply_v1(%L,''finish_task'',%L,2,%L)',gen_random_uuid(),bus,
    jsonb_build_object('taskId',task,'performedOn',private.club_date(),'costCents',null,'note','Synthetic')));
  assert r->>'revision'='3';
  assert pg_temp.legacy_snapshot()=baseline and not exists(select from private.club_asset_work where asset_id=bus);
  perform pg_temp.as_member('owner',format('select to_jsonb(public.strike_bus_km(%L))',(select id from public.bus_km where km=900)));
  r:=pg_temp.as_member('borrower',format('select public.club_asset_detail_v1(%L,%L)',bus,gen_random_uuid()));
  assert r#>'{asset,meter}'='null' and r#>>'{asset,revision}'='3';
  r:=pg_temp.as_member('borrower',format('select public.club_asset_apply_v1(%L,''flag'',%L,3,%L)',gen_random_uuid(),bus,'{"type":"damaged"}'));
  assert r->>'revision'='4';
  r:=pg_temp.as_member('borrower',format('select to_jsonb(public.book_bus(private.club_date(),private.club_date(),''recovery'',null,%L,null))',pg_temp.pid('borrower')));
  assert (select status='approved' from public.bus_bookings where id=(r#>>'{}')::uuid),'flag blocked legacy recovery booking';
  r:=pg_temp.as_member('owner',$q$select to_jsonb(public.log_bus_cost(private.club_date(),'service',1100,null,null,'Synthetic follow-up'))$q$);
  perform pg_temp.as_member('owner',format('select to_jsonb(public.strike_bus_cost(%L))',(r#>>'{}')::uuid));
  r:=pg_temp.as_member('borrower',format('select public.club_asset_detail_v1(%L,%L)',bus,gen_random_uuid()));
  assert r#>>'{asset,revision}'='4' and r#>>'{asset,leadCue}'='flag' and not ((r->'asset') ?| array['cost','costCents','runningCosts','keyHolder']);
  select * into l from proof_loans where kind='active';
  r:=pg_temp.as_member('operator',format('select public.club_asset_apply_v1(%L,''rename'',%L,1,%L)',gen_random_uuid(),l.item,'{"label":"Invalid target"}'));
  assert r->>'code'='UNAVAILABLE';
  r:=pg_temp.as_member('owner',format('select public.act_on_lending_loan(%L,%L,4,''confirm_return'',''{}'')',gen_random_uuid(),l.id));
  assert r->>'state'='returned';
  r:=pg_temp.as_member('operator',format('select public.club_asset_apply_v1(%L,''register'',%L,null,%L)',gen_random_uuid(),a,'{"kind":"equipment","label":"Synthetic upgrade asset"}'));
  assert r->>'revision'='1';
  foreach k in array array['self','direct'] loop
    r:=pg_temp.as_member('operator',format('select public.club_asset_apply_v1(%L,''appoint'',%L,%s,%L)',gen_random_uuid(),a,rev,jsonb_build_object('memberId',pg_temp.pid(k))));
    rev:=rev+1;assert (r->>'revision')::int=rev;
    r:=pg_temp.as_member(k,format('select public.club_asset_apply_v1(%L,''log_work'',%L,%s,%L)',gen_random_uuid(),a,rev,
      jsonb_build_object('type','repair','performedOn',private.club_date(),'note','Training author','costCents',null)));
    rev:=rev+1;assert (r->>'revision')::int=rev;
    if k='self' then perform pg_temp.as_member(k,'select to_jsonb(public.delete_my_account())');
    else delete from auth.users where id=pg_temp.pid(k);end if;
    rev:=rev+1;assert (select revision=rev from private.club_asset_subjects where id=a);
    assert not exists(select from private.club_asset_work where asset_id=a and (note is not null or author_id is not null));
    assert not exists(select from private.club_asset_receipts where actor_id=pg_temp.pid(k) or target_member_id=pg_temp.pid(k));
  end loop;
end $$;
commit;
\echo G04 populated predecessor upgrade and post-upgrade legacy and erasure checks passed
