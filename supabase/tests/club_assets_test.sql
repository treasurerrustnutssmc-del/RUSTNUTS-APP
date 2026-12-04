\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$ begin
  assert current_setting('plpgsql.check_asserts')='on';
  assert to_regprocedure('public.club_asset_apply_v1(uuid,text,uuid,integer,jsonb)') is not null, 'G04 apply RPC missing';
end $$;
create function pg_temp.gid(n int) returns uuid language sql immutable as $$
  select ('12040000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,is_anonymous) select pg_temp.gid(i),i=9 from generate_series(1,10)i;
insert into public.members(id,chapter_id,full_name,status,approval)
select pg_temp.gid(i),(select id from public.chapters where slug='west'),'Fixture'||i,
       (case when i=7 then 'family' else 'full' end)::public.member_status,
       (case when i=8 then 'pending' else 'approved' end)::public.approval_state from generate_series(1,10)i;
insert into public.positions(member_id,chapter_id,role,started_on)
values (pg_temp.gid(1),(select id from public.chapters where slug='west'),'treasurer',current_date-5),
       (pg_temp.gid(6),null,'nec_auditor',current_date-5);
create function pg_temp.who(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub',pg_temp.gid(n)::text,true)::text
$$;
create function pg_temp.act(k int,op text,rev int,body jsonb,asset int default 100) returns jsonb language sql as $$
  select public.club_asset_apply_v1(pg_temp.gid(k),op,pg_temp.gid(asset),rev,body)
$$;
create function pg_temp.detail(asset int default 100) returns jsonb language sql as $$
  select public.club_asset_detail_v1(pg_temp.gid(asset),pg_temp.gid(999))->'asset'
$$;
-- JSON number display scale is not part of a typed V1 integer.
savepoint scaled_receipts;
set local role authenticated;
do $$ declare meter jsonb; meter_replay jsonb; cost jsonb; cost_replay jsonb; w uuid; b jsonb; cleared jsonb; begin
  perform pg_temp.who(1);
  assert pg_temp.act(3070,'register',null,'{"kind":"vehicle","label":"Scale proof"}',185)->>'revision'='1';
  meter:=pg_temp.act(3071,'set_meter',1,'{"km":900.0,"on":"2020-01-01"}',185);
  assert meter->>'revision'='2';
  meter_replay:=pg_temp.act(3071,'set_meter',1,'{"on":"2020-01-01","km":900}',185);
  assert pg_temp.act(3071,'set_meter',1,'{"on":"2020-01-01","km":901}',185)->>'code'='KEY_REUSED';
  assert pg_temp.act(3071,'correct_meter',1,'{"on":"2020-01-01","km":900}',185)->>'code'='KEY_REUSED';
  assert pg_temp.act(3072,'log_work',2,'{"type":"repair","note":"","performedOn":"2020-01-01","costCents":null}',185)->>'revision'='3';
  w:=(public.club_asset_records_v1(pg_temp.gid(185),'work',pg_temp.gid(999),null,5)#>>'{items,0,id}')::uuid;
  b:=jsonb_build_object('workId',w,'expectedCostVersion',1.0,'costCents',0.0);
  cost:=pg_temp.act(3073,'set_work_cost',null,b,185);
  assert cost->>'costVersion'='2';
  cost_replay:=pg_temp.act(3073,'set_work_cost',null,b||'{"expectedCostVersion":1,"costCents":0}',185);
  assert pg_temp.act(3073,'set_work_cost',null,b||'{"costCents":1}',185)->>'code'='KEY_REUSED';
  assert pg_temp.act(3073,'set_work_cost',null,b||'{"costCents":null}',185)->>'code'='KEY_REUSED';
  assert pg_temp.act(3073,'set_work_cost',null,b||'{"expectedCostVersion":2}',185)->>'code'='KEY_REUSED';
  assert meter_replay=meter and cost_replay=cost,format('integer retries changed: meter=%s cost=%s',meter_replay,cost_replay);
  cleared:=pg_temp.act(3074,'set_work_cost',null,b||'{"expectedCostVersion":2,"costCents":null}',185);
  assert cleared->>'costVersion'='3';
  assert pg_temp.act(3074,'set_work_cost',null,b||'{"expectedCostVersion":2.00,"costCents":null}',185)=cleared;
  assert pg_temp.act(3074,'set_work_cost',null,b||'{"expectedCostVersion":2,"costCents":0}',185)->>'code'='KEY_REUSED';
  assert pg_temp.detail(185)->>'revision'='3';
  assert pg_temp.act(3073,'set_work_cost',null,b,185)=cost,'changed retry overwrote original cost receipt';
  perform set_config('service_test.scaled_work',w::text,true);
  b:=jsonb_build_object('workId',w,'expectedCostVersion',9007199254740991.0,'costCents',null);
  cost:=pg_temp.act(3075,'set_work_cost',null,b,185);
  assert cost->>'code'='STALE';
  assert pg_temp.act(3075,'set_work_cost',null,b||'{"expectedCostVersion":9007199254740991}',185)=cost;
  b:='{"type":"routine","instruction":"","dueOn":null,"dueKm":800.00}';
  meter:=pg_temp.act(3076,'add_task',3,b,185);
  assert meter->>'revision'='4' and pg_temp.act(3076,'add_task',3,b||'{"dueKm":800}',185)=meter;
end $$;
reset role;
update public.positions set ended_on=private.club_date() where member_id=pg_temp.gid(1);
set local role authenticated;
do $$ declare b jsonb:=jsonb_build_object('workId',current_setting('service_test.scaled_work'),'expectedCostVersion',1,'costCents',0);
  opaque jsonb:='{"v":1,"settled":true}'; begin
  perform pg_temp.who(1);
  assert pg_temp.act(3073,'set_work_cost',null,b,185)=opaque;
  assert pg_temp.act(3073,'set_work_cost',null,b||'{"costCents":1}',185)=opaque;
  assert pg_temp.act(3073,'correct_meter',4,'{"on":null,"km":null}',185)=opaque;
end $$;
reset role;
rollback to scaled_receipts;

-- Verify both sinks and sources against real SQL while all legacy tables reject any accidental write.
savepoint service_proof;
create function pg_temp.block_unrelated_write() returns trigger language plpgsql as $$
begin raise exception 'service changed unrelated relation %',tg_table_name; end $$;
do $$ declare tbl regclass;begin
  foreach tbl in array array['public.ledger_entries'::regclass,'public.ledger_approvals'::regclass,'public.bus_bookings'::regclass,
    'public.bus_key_handovers'::regclass,'public.bus_km'::regclass,'public.bus_costs'::regclass,'public.lending_loans'::regclass] loop
    execute format('create trigger service_isolation before insert or update or delete or truncate on %s for each statement execute function pg_temp.block_unrelated_write()',tbl);
  end loop;
end $$;
set local role authenticated;
do $$ declare t uuid; second_task uuid; w uuid; a uuid:=pg_temp.gid(161); day date:=private.club_date(); b jsonb; r jsonb;
begin
  perform pg_temp.who(1);
  assert pg_temp.act(2900,'register',null,'{"label":"Service fixture","kind":"vehicle"}',161)->>'revision'='1';
  assert pg_temp.act(2901,'appoint',1,jsonb_build_object('memberId',pg_temp.gid(2)),161)->>'revision'='2';
  b:=jsonb_build_object('dueOn',day-3,'dueKm',null,'type','inspection','instruction','Instruction from board');
  assert pg_temp.act(2902,'add_task',2,b,161)->>'revision'='3';
  assert pg_temp.detail(161)->>'dueServices'='1';
  t:=(public.club_asset_records_v1(a,'open',pg_temp.gid(999),null,50)#>>'{items,0,id}')::uuid;
  perform pg_temp.who(2);
  assert pg_temp.act(2903,'edit_task',3,b||jsonb_build_object('taskId',t,'dueOn',day-2),161)->>'revision'='4';
  assert pg_temp.act(2904,'finish_task',4,jsonb_build_object('taskId',t,'performedOn',day-1,'costCents',null,'note','Work from keeper'),161)->>'revision'='5';
  r:=public.club_asset_records_v1(a,'work',pg_temp.gid(999),null,50);
  w:=(r#>>'{items,0,id}')::uuid;
  assert r#>'{items,0,cost}'='{"visibility":"hidden"}' and r#>>'{items,0,note}'='Work from keeper';
  perform pg_temp.who(1);
  assert pg_temp.act(2905,'set_work_cost',null,jsonb_build_object('workId',w,'expectedCostVersion',1,'costCents',0),161)->>'costVersion'='2';
  assert pg_temp.act(2906,'void_work',5,jsonb_build_object('workId',w),161)->>'revision'='6';
  assert pg_temp.act(2907,'set_work_cost',null,jsonb_build_object('workId',w,'expectedCostVersion',2,'costCents',10),161)->>'code'='STATE';
  -- Same reporter may file a later occurrence, but cannot reopen its predecessor until the other occurrence closes.
  perform pg_temp.who(3);
  assert pg_temp.act(2908,'flag',6,'{"type":"damaged"}',161)->>'revision'='7';
  select (x->>'id')::uuid into t from jsonb_array_elements(public.club_asset_records_v1(a,'open',pg_temp.gid(999),null,50)->'items') x where x->>'kind'='flag';
  perform pg_temp.who(1);
  assert pg_temp.act(2909,'dismiss',7,jsonb_build_object('taskId',t,'reason','duplicate'),161)->>'revision'='8';
  perform pg_temp.who(3);
  assert pg_temp.act(2910,'flag',8,'{"type":"damaged"}',161)->>'revision'='9';
  perform pg_temp.who(1);
  assert pg_temp.act(2911,'reopen',9,jsonb_build_object('taskId',t),161)->>'code'='STATE';
  assert not(pg_temp.detail(161)->'actions'?'reopen');
  select (x->>'id')::uuid into second_task from jsonb_array_elements(public.club_asset_records_v1(a,'open',pg_temp.gid(999),null,50)->'items') x where x->>'kind'='flag';
  assert pg_temp.act(2912,'resolve_flag',9,jsonb_build_object('taskId',second_task,'on',day,'reason','checked'),161)->>'revision'='10';
  assert pg_temp.act(2913,'reopen',10,jsonb_build_object('taskId',t),161)->>'revision'='11';
end $$;
reset role;
-- Removing the test trigger also removes its dependents. Account deletion then runs all genuine legacy cleanup.
drop function pg_temp.block_unrelated_write() cascade;
delete from auth.users where id=pg_temp.gid(2);
do $$ begin
  assert (select revision=12 from private.club_asset_subjects where id=pg_temp.gid(161));
  assert (select instruction='Instruction from board' and instruction_author_id=pg_temp.gid(1) from private.club_asset_tasks where asset_id=pg_temp.gid(161) and kind='service');
  assert (select note is null and author_id is null and cost_cents=0 from private.club_asset_work where asset_id=pg_temp.gid(161));
  assert (select count(*)=4 from pg_indexes where schemaname='private' and indexname in
    ('club_asset_task_author','club_asset_task_instruction_author','club_asset_task_completion_author','club_asset_work_author') and indexdef like '%IS NOT NULL%');
end $$;
rollback to service_proof;

-- In the same revision and day, a held return affects only people entitled to read it.
savepoint return_projection;
set local role authenticated;
do $$ declare offer uuid; begin
  perform pg_temp.who(1);
  assert pg_temp.act(8000,'register',null,'{"label":"Return projection","kind":"equipment"}',118)->>'revision'='1';
  assert pg_temp.act(8001,'appoint',1,jsonb_build_object('memberId',pg_temp.gid(2)),118)->>'revision'='2';
  assert pg_temp.act(8002,'offer',2,jsonb_build_object('recipientId',pg_temp.gid(3),'dueOn',null),118)->>'revision'='3';
  offer:=(pg_temp.detail(118)#>>'{pending,id}')::uuid;
  perform pg_temp.who(3);
  assert pg_temp.act(8003,'accept',3,jsonb_build_object('offerId',offer),118)->>'revision'='4';
end $$;
reset role;
create function pg_temp.return_views(actor int) returns jsonb language plpgsql as $$
declare r jsonb;begin
  perform pg_temp.who(actor);set local role authenticated;
  select jsonb_build_array(pg_temp.detail(118),
    public.club_assets_page_v1('all',pg_temp.gid(999),null,1),
    public.club_assets_page_v1('attention',pg_temp.gid(999),null,1),
    public.club_assets_page_v1('mine',pg_temp.gid(999),null,1)) into r;
  reset role;return r;
end $$;
do $$ declare hidden jsonb:=pg_temp.return_views(4);seen jsonb:=pg_temp.return_views(3);v jsonb; delta int;
begin
  foreach delta in array array[-1,0,1] loop
    update private.club_asset_positions set return_on=private.club_date()+delta where asset_id=pg_temp.gid(118);
    assert pg_temp.return_views(4)=hidden;
    v:=pg_temp.return_views(3);
    assert v#>>'{0,returnOn}'=(private.club_date()+delta)::text;
    if delta<=0 then assert v#>>'{0,leadCue}'=case when delta=0 then 'return_today' else 'return_overdue' end;
      assert v#>>'{2,view}'<>seen#>>'{2,view}';end if;
  end loop;
end $$;
rollback to return_projection;

savepoint bus_note_author;
insert into public.positions(member_id,chapter_id,role,started_on)
values(pg_temp.gid(2),(select id from public.chapters where slug='west'),'secretary',private.club_date()-1);
set local role authenticated;
do $$ declare bus uuid:='00000000-0000-4000-8000-000000000004'; task uuid;begin
  perform pg_temp.who(1);
  assert public.club_asset_apply_v1(gen_random_uuid(),'add_task',bus,1,
    jsonb_build_object('type','inspection','instruction','Original instruction','dueOn',private.club_date(),'dueKm',null))->>'revision'='2';
  task:=(public.club_asset_records_v1(bus,'open',pg_temp.gid(999),null,50)#>>'{items,0,id}')::uuid;
  perform pg_temp.who(2);
  assert public.club_asset_apply_v1(gen_random_uuid(),'finish_task',bus,2,
    jsonb_build_object('taskId',task,'performedOn',private.club_date()-2,'note','Completion by another author','costCents',null))->>'revision'='3';
  assert public.club_asset_records_v1(bus,'closed',pg_temp.gid(999),null,50)#>>'{items,0,completionNote}'='Completion by another author';
end $$;
reset role;
update public.positions set ended_on=private.club_date() where member_id=pg_temp.gid(2);
delete from auth.users where id=pg_temp.gid(2);
set local role authenticated;
do $$ declare bus uuid:='00000000-0000-4000-8000-000000000004'; r jsonb;begin
  perform pg_temp.who(1);
  r:=public.club_asset_records_v1(bus,'closed',pg_temp.gid(999),null,50);
  assert r#>'{items,0,completionNote}'='null' and r#>>'{items,0,instruction}'='Original instruction' and r->>'assetRevision'='4';
  r:=public.club_asset_records_v1(bus,'decisions',pg_temp.gid(999),null,50);
  assert jsonb_array_length(r->'items')=2 and r#>>'{items,0,actorLabel}'='Former member' and r#>>'{items,0,change,on}'=(private.club_date()-2)::text;
  r:=r#>'{items,0,relatedId}';
  assert public.club_asset_apply_v1(gen_random_uuid(),'reopen',bus,4,jsonb_build_object('taskId',r))->>'revision'='5';
  assert public.club_asset_apply_v1(gen_random_uuid(),'finish_task',bus,5,
    jsonb_build_object('taskId',r,'performedOn',private.club_date(),'note','','costCents',null))->>'revision'='6';
  assert public.club_asset_records_v1(bus,'closed',pg_temp.gid(999),null,50)#>'{items,0,completionNote}'='null';
  begin
    perform public.club_asset_apply_v1(gen_random_uuid(),'reopen',bus,6,jsonb_build_object('taskId',r,'clock',private.club_date()+1));
    raise exception 'production accepted a caller supplied clock';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
rollback to bus_note_author;

savepoint special_readings;
do $$ declare bus uuid:='00000000-0000-4000-8000-000000000004';test_day date; r jsonb;begin
  perform pg_temp.who(1);
  foreach test_day in array array['-infinity'::date,'2020-01-01 BC'::date,'10000-01-01'::date,'infinity'::date] loop
    delete from public.bus_km where id in(pg_temp.gid(193),pg_temp.gid(194));
    insert into public.bus_km(id,read_on,km) values(pg_temp.gid(193),test_day,100);
    if test_day>date '9999-12-31' then insert into public.bus_km(id,read_on,km) values(pg_temp.gid(194),date '2019-01-01',900);end if;
    set local role authenticated;
    r:=public.club_asset_detail_v1(bus,pg_temp.gid(999));
    assert r#>'{asset,meter}'='null' and r#>>'{asset,label}'='Rusty Bus';
    reset role;
  end loop;
end $$;
rollback to special_readings;
set local role authenticated;
do $$ declare r jsonb; o uuid; b jsonb; begin
  perform pg_temp.who(1);
  r:=pg_temp.act(200,'register',null,'{"label":"Training kit A","kind":"equipment"}');
  assert r->>'revision'='1' and r->>'op'='register';
  assert pg_temp.detail()->>'place'='unknown';
  assert pg_temp.act(200,'register',null,'{"kind":"equipment","label":"Training kit A"}')=r;
  assert pg_temp.act(200,'register',null,'{"kind":"equipment","label":"X"}')->>'code'='KEY_REUSED';
  assert pg_temp.act(201,'receive_store',1,'{}')->>'revision'='2';
  assert pg_temp.act(202,'appoint',2,jsonb_build_object('memberId',pg_temp.gid(2)))->>'revision'='3';
  perform pg_temp.who(2);
  b:=jsonb_build_object('recipientId',pg_temp.gid(3),'dueOn',private.club_date());
  assert pg_temp.act(203,'offer',3,b)->>'revision'='4';
  o:=(pg_temp.detail()#>>'{pending,id}')::uuid;
  perform pg_temp.who(3);
  assert pg_temp.detail()#>>'{viewer,pendingRole}'='recipient';
  assert pg_temp.act(204,'decline',4,jsonb_build_object('offerId',o))->>'revision'='5';
  perform pg_temp.who(2);
  assert pg_temp.act(205,'offer',5,b)->>'revision'='6';
  o:=(pg_temp.detail()#>>'{pending,id}')::uuid;
  perform pg_temp.who(3);
  assert pg_temp.act(206,'accept',6,jsonb_build_object('offerId',o))->>'revision'='7';
  assert pg_temp.detail()->>'returnOn'=private.club_date()::text;
  perform pg_temp.who(5);
  assert pg_temp.detail()->'returnOn'='null' and pg_temp.detail()->>'canReadHeldReturn'='false';
  begin perform public.club_asset_records_v1(pg_temp.gid(100),'custody',pg_temp.gid(999),null,20);
    raise exception 'private custody leaked'; exception when insufficient_privilege then null; end;
  perform pg_temp.who(1);
  r:=public.club_asset_records_v1(pg_temp.gid(100),'custody',pg_temp.gid(999),null,50);
  assert jsonb_array_length(r->'items')=7;
  assert pg_temp.act(207,'retire',7,'{}')->>'code'='STATE';
  assert pg_temp.act(208,'receive_store',7,'{}')->>'revision'='8';
  assert pg_temp.act(209,'retire',8,'{}')->>'revision'='9';
  assert public.club_assets_page_v1('retired',pg_temp.gid(999),null,20)#>>'{items,0,status}'='retired';
  perform pg_temp.who(5); assert pg_temp.detail()='null';
  foreach o in array array[pg_temp.gid(7),pg_temp.gid(8),pg_temp.gid(9),pg_temp.gid(19)] loop
    perform set_config('request.jwt.claim.sub',o::text,true);
    begin perform public.club_asset_detail_v1(pg_temp.gid(100),pg_temp.gid(999));
      raise exception 'unauthorized read'; exception when insufficient_privilege then null; end;
  end loop;
end $$;
reset role;
-- All private tables and helpers are audited for every API role, including service_role.
do $$ declare r record; role_name text; priv text; allowed boolean; table_count int:=0; entry_count int:=0; begin
  for r in select c.* from pg_class c where c.relnamespace='private'::regnamespace and c.relkind='r' and starts_with(c.relname,'club_asset_') loop
    table_count:=table_count+1; assert r.relrowsecurity;
    foreach role_name in array array['anon','authenticated','service_role'] loop
      foreach priv in array array['select','insert','update','delete','truncate','references','trigger','maintain'] loop
        if priv='maintain' and current_setting('server_version_num')::int<170000 then continue;end if;
        assert not has_table_privilege(role_name,r.oid,priv),format('%s: %s on %s',role_name,priv,r.relname);
      end loop;
    end loop;
  end loop;
  assert table_count=7;
  for r in select p.*,n.nspname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('private','public') and starts_with(p.proname,'club_asset') loop
    allowed:=r.proname in ('club_assets_page_v1','club_asset_detail_v1','club_asset_people_v1','club_asset_records_v1','club_asset_apply_v1');
    if allowed then entry_count:=entry_count+1;assert r.prosecdef=(r.nspname='private');end if;
    foreach role_name in array array['anon','authenticated','service_role'] loop
      assert has_function_privilege(role_name,r.oid,'execute')=(allowed and role_name='authenticated'),format('%s execute %s',role_name,r.proname);
    end loop;
    assert not exists(select from aclexplode(coalesce(r.proacl,acldefault('f',r.proowner))) where grantee=0 and privilege_type='EXECUTE');
  end loop;
  assert entry_count=10;
end $$;
set local role anon;
do $$ begin
  begin perform public.club_assets_page_v1('all',gen_random_uuid(),null,20); raise exception 'anon allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $$ declare r jsonb; bus uuid:='00000000-0000-4000-8000-000000000004'; begin
  perform pg_temp.who(8);
  begin perform private.club_assets_page_v1('all',gen_random_uuid(),null,20);raise exception 'pending raw call allowed';exception when insufficient_privilege then null;end;
  perform pg_temp.who(5);
  begin perform * from private.club_asset_receipts;raise exception 'receipt read allowed';exception when insufficient_privilege then null;end;
  begin perform private.club_asset_operator_for(pg_temp.gid(1));raise exception 'operator helper exposed';exception when insufficient_privilege then null;end;
  begin perform private.club_asset_apply_v1(gen_random_uuid(),'register',pg_temp.gid(105),null,'{"kind":"equipment","label":"X","actorId":"board"}');
    raise exception 'arbitrary actor accepted';exception when invalid_parameter_value then null;end;
  r:=public.request_lending_loan(gen_random_uuid(),pg_temp.gid(100),jsonb_build_object('dueOn',private.club_date(),'expectedItemRevision',1));
  assert r='{"refused":"This item or loan is unavailable."}'::jsonb;
  perform pg_temp.who(1);
  assert public.club_asset_apply_v1(gen_random_uuid(),'receive_store',bus,1,'{}')->>'code'='UNAVAILABLE';
  assert public.club_asset_apply_v1(gen_random_uuid(),'flag',bus,1,'{"type":"damaged"}')->>'revision'='2';
  assert (public.club_asset_detail_v1(bus,gen_random_uuid())#>'{asset,actions}') ?& array['add_task','flag','resolve_flag','dismiss'];
  assert pg_temp.act(210,'register',null,'{"label":"training KIT a","kind":"vehicle"}',105)->>'code'='LABEL_TAKEN';
  begin perform public.delete_my_account();raise exception 'seat protected deletion succeeded';
    exception when raise_exception then assert position('Step down from your seat' in sqlerrm)>0,sqlerrm;end;
  assert pg_temp.detail()->>'revision'='9';
  assert pg_temp.act(200,'register',null,'{"label":"Training kit A","kind":"equipment"}')->>'revision'='1';
  perform pg_temp.who(6);
  assert pg_temp.act(211,'register',null,'{"label":"Audit training","kind":"vehicle"}',105)->>'code'='UNAVAILABLE';
end $$;
reset role;

-- A President keeps a chapter board seat while the stand-in takes its national duty.
-- Both acting appointments run through day + 2. The acting Road Captain fills a vacancy.
savepoint operator_days;
update public.positions set ended_on=private.club_date()-1,ended_reason='stepped_down' where member_id=pg_temp.gid(1);
insert into public.positions(id,member_id,chapter_id,role,started_on)
values (pg_temp.gid(401),pg_temp.gid(3),(select id from public.chapters where slug='west'),'president',private.club_date()-5),
       (pg_temp.gid(402),pg_temp.gid(2),null,'nec_secretary',private.club_date()-5),
       (pg_temp.gid(404),pg_temp.gid(4),(select id from public.chapters where slug='west'),'vice_president',private.club_date()-5);
insert into public.positions(id,member_id,chapter_id,role,started_on,acting_until,acting_why,covers)
select pg_temp.gid(403),pg_temp.gid(4),chapter_id,role,private.club_date()-2,private.club_date()+2,'Presidential cover',id
from public.positions where id=pg_temp.gid(401);
insert into public.positions(id,member_id,chapter_id,role,started_on,acting_until,acting_why)
values (pg_temp.gid(405),pg_temp.gid(5),(select id from public.chapters where slug='west'),'road_captain',private.club_date()-2,private.club_date()+2,'Vacancy'),
       (pg_temp.gid(406),pg_temp.gid(10),(select id from public.chapters where slug='west'),'secretary',private.club_date()-3,private.club_date()-1,'Lapsed vacancy');
-- A stored seat cannot give a pending member equipment authority.
insert into public.positions(member_id,chapter_id,role,started_on)
select pg_temp.gid(8),id,'sergeant_at_arms',private.club_date()-5 from public.chapters where slug='west';

do $$
declare seat record; viewer int; person uuid; today date:=private.club_date();
begin
  perform pg_temp.who(3);
  assert private.is_any_board() and not private.is_national(), 'covered President keeps chapter membership';
  perform pg_temp.who(4);
  assert private.is_national(), 'acting President takes the national duty';

  for seat in select * from (values
    (1,false,false), -- ended Treasurer
    (2,true,true),   -- National Secretary, no chapter seat
    (3,true,true),   -- covered President, then restored President
    (4,true,true),   -- acting President, then Vice President alone
    (5,true,false),  -- acting Road Captain, then expired
    (6,false,false), -- National Auditor
    (8,false,false), -- pending Sergeant at Arms
    (10,false,false) -- already lapsed Secretary
  ) as seats(member_no,on_last_day,after_expiry) loop
    person:=pg_temp.gid(seat.member_no);
    foreach viewer in array array[seat.member_no,case when seat.member_no=1 then 5 else 1 end] loop
      perform pg_temp.who(viewer);
      assert private.club_asset_operator_on(person,today)=seat.on_last_day,
        format('transaction day: subject %s, viewer %s',seat.member_no,viewer);
      assert private.club_asset_operator_on(person,today+2)=seat.on_last_day,
        format('last acting day: subject %s, viewer %s',seat.member_no,viewer);
      assert private.club_asset_operator_on(person,today+3)=seat.after_expiry,
        format('day after expiry: subject %s, viewer %s',seat.member_no,viewer);
    end loop;
  end loop;
end $$;

-- Put the same stints on the expired side of the transaction-day views.
update public.positions set acting_until=private.club_date()-1 where id in (pg_temp.gid(403),pg_temp.gid(405));
do $$ begin
  perform pg_temp.who(3);
  assert private.is_national(), 'the President has the national duty again';
  perform pg_temp.who(4);
  assert private.is_any_board() and not private.is_national(), 'the stand-in returns to the Vice President seat alone';
  perform pg_temp.who(5);
  assert not private.is_any_board(), 'the expired Road Captain has no seat';
end $$;
rollback to operator_days;

-- Covered and acting members remain operators; a lapsed stint and the Auditor do not.
insert into public.positions(id,member_id,chapter_id,role,started_on,acting_until,acting_why,covers)
select pg_temp.gid(400),pg_temp.gid(4),chapter_id,role,private.club_date()-2,private.club_date()+2,'Training cover',id
from public.positions where member_id=pg_temp.gid(1);
insert into public.positions(member_id,chapter_id,role,started_on,acting_until,acting_why)
values(pg_temp.gid(10),(select id from public.chapters where slug='west'),'secretary',private.club_date()-3,private.club_date()-1,'Lapsed training');
do $$ declare i int; begin
  foreach i in array array[1,4,6,10] loop
    perform pg_temp.who(i);
    assert private.club_asset_operator_for(pg_temp.gid(i))=private.is_any_board();
    assert private.is_any_board()=(i in (1,4));
  end loop;
end $$;
set local role authenticated;
do $$ declare b jsonb; o uuid; r jsonb; begin
  perform pg_temp.who(1);
  b:='{"label":"Training cover kit","kind":"equipment"}';
  assert pg_temp.act(220,'register',null,b,106)->>'revision'='1';
  assert pg_temp.act(221,'receive_store',1,'{}',106)->>'revision'='2';
  assert pg_temp.act(222,'appoint',2,jsonb_build_object('memberId',pg_temp.gid(2)),106)->>'revision'='3';
  perform pg_temp.who(2);
  assert pg_temp.act(223,'offer',3,jsonb_build_object('recipientId',pg_temp.gid(3),'dueOn',null),106)->>'revision'='4';
  o:=(pg_temp.detail(106)#>>'{pending,id}')::uuid;
  perform pg_temp.who(4);
  assert pg_temp.act(224,'appoint',4,'{"memberId":null}',106)->>'revision'='5';
  r:=public.club_asset_records_v1(pg_temp.gid(106),'custody',gen_random_uuid(),null,2);
  assert r#>>'{items,0,change,reason}'='appointment_changed' and r#>>'{items,0,ordinal}'='1' and r#>>'{items,1,ordinal}'='0';
  assert pg_temp.act(225,'appoint',5,jsonb_build_object('memberId',pg_temp.gid(2)),106)->>'revision'='6';
  perform pg_temp.who(3);assert pg_temp.act(226,'accept',6,jsonb_build_object('offerId',o),106)->>'code'='UNAVAILABLE';
  perform pg_temp.who(4);assert pg_temp.act(227,'appoint',6,jsonb_build_object('memberId',pg_temp.gid(4)),106)->>'revision'='7';
  assert pg_temp.act(228,'offer',7,jsonb_build_object('recipientId',pg_temp.gid(3),'dueOn',null),106)->>'revision'='8';
  o:=(pg_temp.detail(106)#>>'{pending,id}')::uuid;
  assert pg_temp.act(229,'appoint',8,'{"memberId":null}',106)->>'revision'='9';
  perform pg_temp.who(3);assert pg_temp.act(230,'accept',9,jsonb_build_object('offerId',o),106)->>'revision'='10';
  assert pg_temp.act(231,'offer',10,jsonb_build_object('recipientId',pg_temp.gid(2),'dueOn',null),106)->>'revision'='11';
  perform pg_temp.who(1);
  begin perform public.club_asset_records_v1(pg_temp.gid(105),'custody',gen_random_uuid(),null,10);raise exception 'guessed stream available';
    exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Populate attributable service columns with fictional data solely to check the erasure boundary.
insert into private.club_asset_tasks(id,asset_id,kind,type,state,due_on,author_id,instruction_author_id,instruction,created_at,updated_at)
values(pg_temp.gid(500),pg_temp.gid(106),'service','routine','open',private.club_date(),pg_temp.gid(3),pg_temp.gid(2),'Other author text',now(),now());
insert into private.club_asset_tasks(id,asset_id,kind,type,state,due_on,author_id,instruction_author_id,instruction,completion_author_id,completion_note,finished_on,created_at,updated_at)
values(pg_temp.gid(501),'00000000-0000-4000-8000-000000000004','service','routine','done',private.club_date(),pg_temp.gid(3),pg_temp.gid(3),'Erased instruction',pg_temp.gid(3),'Erased Bus note',private.club_date(),now(),now());
insert into private.club_asset_work(id,asset_id,kind,performed_on,author_id,note,cost_cents)
values(pg_temp.gid(502),pg_temp.gid(106),'routine',private.club_date(),pg_temp.gid(3),'Erased work note',0);
set local role authenticated;
select pg_temp.who(3);
select public.delete_my_account();
reset role;
do $$ declare item record; r jsonb; begin
  assert (select place='recheck' and holder_id is null and return_on is null from private.club_asset_positions where asset_id=pg_temp.gid(106));
  assert (select revision=12 from private.club_asset_subjects where id=pg_temp.gid(106));
  assert (select count(*)=2 from private.club_asset_events where asset_id=pg_temp.gid(106) and revision=12 and actor_id is null);
  assert (select author_id is null and instruction='Other author text' from private.club_asset_tasks where id=pg_temp.gid(500));
  assert (select author_id is null and instruction is null and completion_note is null and completion_author_id is null from private.club_asset_tasks where id=pg_temp.gid(501));
  assert (select author_id is null and note is null and cost_cents=0 and cost_version=1 from private.club_asset_work where id=pg_temp.gid(502));
  assert not exists(select from private.club_asset_receipts where actor_id=pg_temp.gid(3) or target_member_id=pg_temp.gid(3));
  assert not exists(select from private.club_asset_events where pg_temp.gid(3) in (actor_id,from_id,to_id));
  assert not exists(select from private.club_asset_offers where pg_temp.gid(3) in (sender_id,recipient_id));
  assert (select count(*)>0 from private.club_asset_receipts where digest is null and outcome is null and asset_id is null);
  assert not exists(select from private.club_asset_events e where row_to_json(e)::text like '%Fixture%');
  assert not exists(select from private.club_asset_receipts e where row_to_json(e)::text like '%Fixture%');
end $$;
-- Hidden return dates and operator-only cost changes must leave real bystander/custodian views stable.
do $$ declare a uuid:=pg_temp.gid(107); rd uuid:=pg_temp.gid(700); o uuid; hidden_day date; d jsonb; ref jsonb; this_view jsonb;
  cost_view jsonb; after_cost jsonb; op_view jsonb; page jsonb; cur text; bad text; parts jsonb; begin
  set local role authenticated; perform pg_temp.who(1);
  assert pg_temp.act(710,'register',null,'{"label":"Privacy trainer","kind":"equipment"}',107)->>'revision'='1';
  assert pg_temp.act(711,'appoint',1,jsonb_build_object('memberId',pg_temp.gid(6)),107)->>'revision'='2';
  assert pg_temp.act(712,'offer',2,jsonb_build_object('recipientId',pg_temp.gid(2),'dueOn',null),107)->>'revision'='3';
  o:=(pg_temp.detail(107)#>>'{pending,id}')::uuid;
  perform pg_temp.who(2);assert pg_temp.act(713,'accept',3,jsonb_build_object('offerId',o),107)->>'revision'='4';
  assert pg_temp.act(714,'offer',4,jsonb_build_object('recipientId',pg_temp.gid(5),'dueOn',null),107)->>'revision'='5';
  reset role;
  foreach hidden_day in array array[null::date,private.club_date()-1,private.club_date(),private.club_date()+1] loop
    update private.club_asset_positions set return_on=hidden_day where asset_id=a;
    set local role authenticated;perform pg_temp.who(5);
    d:=public.club_asset_detail_v1(a,rd)->'asset';
    assert d->'returnOn'='null' and d#>>'{viewer,pendingRole}'='recipient' and d->>'canReadHeldReturn'='false' and d->>'mine'='true';
    this_view:=jsonb_build_array(d,public.club_assets_page_v1('all',rd,null,1),public.club_assets_page_v1('attention',rd,null,1),
      public.club_assets_page_v1('mine',rd,null,1));
    if ref is null then ref:=this_view;else assert ref=this_view;end if;
    perform pg_temp.who(2);assert (public.club_asset_detail_v1(a,rd)#>>'{asset,returnOn}')::date is not distinct from hidden_day;
    reset role;
  end loop;
  insert into private.club_asset_work(id,asset_id,kind,performed_on,note,author_id,cost_cents)
  values(pg_temp.gid(715),a,'inspection',private.club_date(),null,pg_temp.gid(6),null);
  set local role authenticated;perform pg_temp.who(6);
  cost_view:=public.club_asset_records_v1(a,'work',rd,null,5);assert cost_view#>'{items,0,cost}'='{"visibility":"hidden"}';
  perform pg_temp.who(1);op_view:=public.club_asset_records_v1(a,'work',rd,null,5);
  reset role;update private.club_asset_work set cost_cents=0,cost_version=2 where id=pg_temp.gid(715);
  set local role authenticated; perform pg_temp.who(6);
  after_cost:=public.club_asset_records_v1(a,'work',rd,null,5); assert after_cost=cost_view;
  perform pg_temp.who(1); after_cost:=public.club_asset_records_v1(a,'work',rd,null,5);
  assert after_cost->>'view'<>op_view->>'view' and after_cost#>'{items,0,cost}'='{"visibility":"operator","cents":0,"costVersion":2}';
  page:=public.club_assets_page_v1('all',rd,null,1);cur:=page->>'nextCursor';assert cur is not null;
  reset role;
  parts:=convert_from(decode(translate(cur,'-_','+/')||repeat('=',(4-length(cur)%4)%4),'base64'),'UTF8')::jsonb;
  bad:=private.club_asset_cursor(jsonb_set(parts,'{0}','1.0'::jsonb));
  set local role authenticated;
  begin perform public.club_assets_page_v1('all',rd,bad,1);raise exception 'noncanonical decimal cursor accepted';
    exception when invalid_parameter_value then null;end;
  reset role;
end $$;
do $$ declare d jsonb; asst uuid:=pg_temp.gid(107); begin
  begin update private.club_asset_subjects set kind='vehicle' where id=asst;
    raise exception 'changed immutable kind';exception when check_violation then null;end;
  begin update private.club_asset_positions set meter_on=private.club_date(),meter_km=2 where asset_id=asst;
    raise exception 'equipment acquired a meter';exception when check_violation then null;end;
  begin insert into private.club_asset_tasks(id,asset_id,kind,type,state,due_km,created_at,updated_at)
    values(pg_temp.gid(716),asst,'service','inspection','open',17,now(),now());
    raise exception 'km task on nonvehicle';exception when check_violation then null;end;
  set local role authenticated;
  perform pg_temp.who(6);
  begin perform public.club_asset_records_v1(pg_temp.gid(106),'work',gen_random_uuid(),null,20);
    raise exception 'custodian of 107 gained work access on 106';exception when insufficient_privilege then null;end;
  begin perform public.club_asset_records_v1(pg_temp.gid(999),'work',gen_random_uuid(),null,20);
    raise exception 'guessed work scope';exception when insufficient_privilege then null;end;
  perform pg_temp.who(5);
  assert pg_temp.act(718,'accept',5,jsonb_build_object('offerId',pg_temp.gid(555)),107)->>'code'='STATE';
  d:=public.club_assets_page_v1('all',pg_temp.gid(700));
  assert d->>'read'=pg_temp.gid(700)::text and jsonb_typeof(d->'items')='array';
  reset role;
end $$;
set local role service_role;
do $$ begin
  begin perform public.club_assets_page_v1('all',gen_random_uuid(),null,10);raise exception 'service RPC allowed';
    exception when insufficient_privilege then null;end;
  begin delete from private.club_asset_offers where false;raise exception 'direct service write allowed';
    exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role authenticated;
do $$ begin
  perform pg_temp.who(3);
  begin perform public.club_asset_apply_v1(gen_random_uuid(),'receive_store',pg_temp.gid(107),5,'{}');
    raise exception 'deleted token created receipt';exception when insufficient_privilege then null;end;
  begin perform private.club_asset_detail_v1(pg_temp.gid(107),gen_random_uuid());
    raise exception 'deleted token raw read succeeded';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- An account-deletion marker is independently authoritative even while the approved real auth row exists.
savepoint marker_only;
set local role authenticated;
do $$ begin
  perform pg_temp.who(1);
  assert pg_temp.act(810,'register',null,'{"label":"Marker training","kind":"equipment"}',180)->>'revision'='1';
  assert pg_temp.act(811,'appoint',1,jsonb_build_object('memberId',pg_temp.gid(5)),180)->>'revision'='2';
end $$;
reset role;
update public.members set account_deleted_on=private.club_date() where id=pg_temp.gid(5);
do $$ begin
  assert exists(select from auth.users u join public.members m on m.id=u.id where m.id=pg_temp.gid(5)
    and not u.is_anonymous and m.approval='approved' and m.status='full' and m.account_deleted_on is not null);
end $$;
set local role authenticated;
do $$ declare rows jsonb; begin
  perform pg_temp.who(5);
  begin perform pg_temp.act(812,'receive_store',2,'{}',180);
    raise exception 'marker-only caller could write'; exception when insufficient_privilege then null; end;
  begin perform private.club_asset_detail_v1(pg_temp.gid(180),pg_temp.gid(999));
    raise exception 'marker-only caller could read'; exception when insufficient_privilege then null; end;
  perform pg_temp.who(1);
  assert pg_temp.detail(180)->>'custodianLabel'='Needs checking','marker-only current name';
  rows:=public.club_asset_records_v1(pg_temp.gid(180),'custody',pg_temp.gid(999),null,20);
  assert rows#>>'{items,0,change,toLabel}'='Member','marker-only historical name';
  rows:=public.club_asset_people_v1(pg_temp.gid(180),'handover','Fixture5',pg_temp.gid(999),null,20);
  assert rows->'items'='[]','marker-only picker';
  assert pg_temp.act(813,'offer',2,jsonb_build_object('recipientId',pg_temp.gid(5),'dueOn',null),180)->>'code'='UNAVAILABLE';
  assert pg_temp.act(814,'appoint',2,'{"memberId":null}',180)->>'revision'='3';
  assert pg_temp.act(815,'appoint',3,jsonb_build_object('memberId',pg_temp.gid(5)),180)->>'code'='UNAVAILABLE';
end $$;
reset role;
do $$ begin
  assert not exists(select from private.club_asset_receipts where actor_id=pg_temp.gid(5) and request_id=pg_temp.gid(812)),
    'marker-only caller retained a receipt';
end $$;
rollback to marker_only;
rollback;
\echo G04 SQL custody, privacy and replay checks passed
