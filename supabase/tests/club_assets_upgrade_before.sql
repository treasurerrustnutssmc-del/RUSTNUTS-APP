\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$ begin assert to_regclass('private.club_asset_subjects') is null,'fixture must run on the genuine predecessor'; end $$;
create function pg_temp.pid(k text) returns uuid language sql immutable as $$ select md5('service-upgrade:'||k)::uuid $$;
insert into auth.users(id) select pg_temp.pid(k) from unnest(array['operator','owner','borrower','gone','direct','self']) k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.pid(k),(select id from public.chapters where slug='west'),'Synthetic '||k,'full','approved',private.club_date()
from unnest(array['operator','owner','borrower','gone','direct','self']) k;
insert into public.positions(member_id,chapter_id,role,started_on)
values(pg_temp.pid('operator'),(select id from public.chapters where slug='west'),'treasurer',private.club_date()-1);
create function pg_temp.as_member(k text,statement text) returns jsonb language plpgsql as $$
declare r jsonb;begin
  perform set_config('request.jwt.claim.sub',pg_temp.pid(k)::text,true);set local role authenticated;
  execute statement into r;reset role;return r;
end $$;
insert into public.bus_bookings(first_day,last_day,purpose,driver_id,status,booked_by)
select private.club_date()+n,private.club_date()+n,'recovery',pg_temp.pid('owner'),s::public.bus_status,pg_temp.pid('owner')
from (values (1,'approved'),(2,'declined'),(3,'cancelled')) v(n,s);
do $$ begin
  perform pg_temp.as_member('owner',format('select to_jsonb(public.hand_bus_keys(%L,null))',pg_temp.pid('borrower')));
  perform pg_temp.as_member('owner',$q$select to_jsonb(public.log_bus_km(100,'2020-01-01 BC',null,''))$q$);
  perform pg_temp.as_member('owner',$q$select to_jsonb(public.log_bus_km(900,'2019-01-01',null,''))$q$);
  perform pg_temp.as_member('owner',$q$select to_jsonb(public.log_bus_km(1100,'2020-01-01',null,''))$q$);
  perform pg_temp.as_member('owner',format('select to_jsonb(public.strike_bus_km(%L))',(select id from public.bus_km where km=1100)));
  perform pg_temp.as_member('owner',$q$select to_jsonb(public.log_bus_cost(private.club_date(),'service',1020,null,null,'Synthetic service'))$q$);
  perform pg_temp.as_member('owner',$q$select to_jsonb(public.log_bus_cost(private.club_date(),'repairs',2040,null,null,'Synthetic repair'))$q$);
  perform pg_temp.as_member('owner',format('select to_jsonb(public.strike_bus_cost(%L))',(select id from public.bus_costs where amount_cents=2040)));
  perform pg_temp.as_member('gone','select to_jsonb(public.delete_my_account())');
  assert exists(select from public.members where id=pg_temp.pid('gone') and account_deleted_on is not null);
end $$;
create temp table proof_loans(kind text primary key,item uuid not null,id uuid not null);
do $$ declare form jsonb:=jsonb_build_object('category','tools','description','Synthetic test item','area','West',
  'audienceChapterId',(select id from public.chapters where slug='west'),'state','listed');
  kind text;item uuid;l uuid;r jsonb;d date:=private.club_date();begin
  foreach kind in array array['active','returned','pending','held'] loop
    item:=(pg_temp.as_member('owner',format('select public.create_lending_item(%L,%L)',gen_random_uuid(),form||jsonb_build_object('title','Training '||kind)))->>'itemId')::uuid;
    if kind in ('active','returned') then
      l:=(pg_temp.as_member('borrower',format('select public.request_lending_loan(%L,%L,%L)',gen_random_uuid(),item,jsonb_build_object('expectedItemRevision',1,'dueOn',d+7)))->>'loanId')::uuid;
      perform pg_temp.as_member('owner',format('select public.act_on_lending_loan(%L,%L,1,''accept'',%L)',gen_random_uuid(),l,'{"conditionNote":"Synthetic"}'));
      perform pg_temp.as_member('borrower',format('select public.act_on_lending_loan(%L,%L,2,''acknowledge'',''{}'')',gen_random_uuid(),l));
      r:=pg_temp.as_member('owner',format('select public.act_on_lending_loan(%L,%L,3,''handover'',''{}'')',gen_random_uuid(),l));
      assert r->>'state'='out';
      if kind='returned' then
        r:=pg_temp.as_member('owner',format('select public.act_on_lending_loan(%L,%L,4,''confirm_return'',''{}'')',gen_random_uuid(),l));assert r->>'state'='returned';
      end if;
    else
      r:=pg_temp.as_member('borrower',format('select public.request_lending_dates(%L,%L,%L)',gen_random_uuid(),item,
        jsonb_build_object('expectedItemRevision',1,'pickupOn',d+2,'dueOn',d+7,'expectedDay',d)));
      assert r->>'state'='date_requested'; l:=(r->>'reservationId')::uuid;
      if kind='held' then
        r:=pg_temp.as_member('owner',format('select public.act_on_lending_dates(%L,%L,1,''accept_dates'',%L)',gen_random_uuid(),l,
          jsonb_build_object('conditionNote','Synthetic','expectedDay',d)));assert r->>'state'='date_held';
      end if;
    end if;
    insert into proof_loans values(kind,item,l);
  end loop;
end $$;
create function pg_temp.legacy_snapshot() returns jsonb language plpgsql as $$
declare tbl regclass; rows jsonb; snapshot jsonb:='{}'; k text; l proof_loans;begin
  foreach tbl in array array['public.bus_bookings'::regclass,'public.bus_key_handovers'::regclass,'public.bus_km'::regclass,
    'public.bus_costs'::regclass,'public.lending_items'::regclass,'public.lending_loans'::regclass,'private.lending_receipts'::regclass,
    'public.ledger_entries'::regclass,'public.ledger_approvals'::regclass] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)),''[]'') from %s r',tbl) into rows;
    snapshot:=snapshot||jsonb_build_object(tbl::text,rows);
  end loop;
  for l in select * from proof_loans loop
    foreach k in array array['borrower','operator'] loop
      snapshot:=snapshot||jsonb_build_object(l.kind||k,pg_temp.as_member(k,format('select public.%I(%L)',
        case when l.kind in ('active','returned') then 'lending_loan' else 'lending_reservation' end,l.id)));
    end loop;
  end loop;
  foreach k in array array['owner','borrower','operator'] loop
    snapshot:=snapshot||jsonb_build_object('costs_'||k,pg_temp.as_member(k,'select coalesce(jsonb_agg(to_jsonb(r) order by id),''[]'') from public.bus_costs r'));
  end loop;
  return snapshot||jsonb_build_object('acl',(select jsonb_object_agg(p.oid::regprocedure::text,jsonb_build_array(p.proacl,p.prosecdef,p.proconfig))
    from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace) and (p.proname like '%lending%' or p.proname like '%bus%')),
    'tables',(select jsonb_object_agg(c.oid::regclass::text,jsonb_build_array(c.relacl,c.relrowsecurity)) from pg_class c
    where c.relnamespace in ('public'::regnamespace,'private'::regnamespace) and (c.relname like 'bus_%' or c.relname like 'lending_%')));
end $$;
create temp table proof_before as select pg_temp.legacy_snapshot() as snapshot;
commit;
\echo G04 predecessor fixture recorded three Bus booking states, keys, readings, protected costs and four G03 loans
