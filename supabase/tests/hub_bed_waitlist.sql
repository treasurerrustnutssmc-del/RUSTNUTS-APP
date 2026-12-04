-- Synthetic fixtures, including erasure. All changes roll back.
\set ON_ERROR_STOP 1
\set VERBOSITY verbose
begin;
create function pg_temp.person(p_status public.member_status default 'full') returns uuid language plpgsql as $$
declare u uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at) values(u,u::text||'@example.invalid',now());
  insert into public.members(id,chapter_id,full_name,status,approval)
    select u,id,'Synthetic bed tester',p_status,'approved' from public.chapters where slug='west';
  return u;
end $$;
create function pg_temp.ride() returns uuid language plpgsql as $$
declare r uuid := gen_random_uuid();
begin
  insert into public.rides(id,source,category,title,starts_at) values(r,'app','west','Synthetic beds',now()+interval '10 days');
  insert into public.ride_hubs(ride_id,members_only,beds) values(r,false,1);
  return r;
end $$;
create function pg_temp.actor(u uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',u::text,true);
$$;
create function pg_temp.intent(r uuid,p boolean default true) returns jsonb language plpgsql as $$
declare s jsonb := public.hub_bed_waitlist_state(r);
begin
  return jsonb_build_object('expectedEvent',s->'eventGeneration','expectedRegistration',s#>'{registration,generation}',
    'requestId',gen_random_uuid(),'pillion',p,'shareWith',U&'\00a0Sam\feff','notes',' 🛏 X ','consent',true);
end $$;
create function pg_temp.act(i jsonb) returns jsonb language sql as $$
  select jsonb_build_object('operationId',gen_random_uuid(),'requestId',i->'requestId','expectedVersion',1);
$$;
create function pg_temp.expect(stmt text, code text, message text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    assert sqlstate=code and sqlerrm=message, format('wanted %s %s, got %s %s for %s',code,message,sqlstate,sqlerrm,stmt);
    return;
  end;
  raise exception 'Accepted: %',stmt;
end $$;
do $$
declare
  u uuid := pg_temp.person(); manager uuid := pg_temp.person(); outsider uuid := pg_temp.person();
  r uuid; i jsonb; a jsonb; old_receipt jsonb; rec jsonb; s jsonb; j jsonb; option public.hub_staying; g uuid;
begin
  insert into public.positions(member_id,chapter_id,role) select manager,id,'ride_committee' from public.chapters where slug='west';
  foreach option in array array['own','camping','day','group']::public.hub_staying[] loop
    r := pg_temp.ride(); perform pg_temp.actor(u);
    perform public.register_hub(r,option,false,'original','old details');
    i := pg_temp.intent(r); a := pg_temp.act(i);
    j := public.join_hub_bed_waitlist(r,i);
    assert j->>'state'='waiting' and j->>'shareWith'='Sam' and j->>'notes'='🛏 X';
    assert public.join_hub_bed_waitlist(r,i)=j;
    s := public.hub_bed_waitlist_state(r); assert s#>>'{registration,booking,staying}'=option::text and s->'request'=j;
    assert (s#>>'{capacity,taken}')::int=(option='group')::int;
    perform pg_temp.actor(outsider);
    assert public.hub_bed_waitlist_state(r,(i->>'requestId')::uuid)#>>'{request,state}'='absent';
    perform pg_temp.expect(format('select public.withdraw_hub_bed_waitlist(%L,%L)',r,a),'42501','HUB_WAITLIST_UNAVAILABLE');
    perform pg_temp.expect(format('select public.hub_bed_waitlist_review(%L)',r),'42501','HUB_WAITLIST_UNAVAILABLE');
    perform pg_temp.actor(manager);
    s := public.hub_bed_waitlist_review(r); assert s#>>'{items,0,member,id}'=u::text and s#>'{items,0,request}'=j;
    old_receipt := public.promote_hub_bed_waitlist(r,a); assert old_receipt->>'outcome'='capacity_unavailable';
    perform public.save_hub(r,false,null,null,null,null);
    assert public.promote_hub_bed_waitlist(r,a)=old_receipt;
    perform pg_temp.actor(u);
    assert public.join_hub_bed_waitlist(r,pg_temp.intent(r))->>'reason'='already_waiting';
    perform pg_temp.actor(manager);
    a := pg_temp.act(i); rec := public.promote_hub_bed_waitlist(r,a);
    assert rec->>'outcome'='promoted' and rec->>'requestVersion'='2';
    perform pg_temp.actor(u); s := public.hub_bed_waitlist_state(r,(i->>'requestId')::uuid);
    assert s#>>'{registration,booking,staying}'='group' and (s#>>'{registration,booking,pillion}')::boolean;
    assert s#>>'{registration,booking,shareWith}'='Sam' and s#>>'{registration,generation}'=rec->>'registrationGeneration';
    assert s#>>'{capacity,taken}'='2' and not (s->'request' ? 'notes');
    perform public.withdraw_hub(r);
    s := public.hub_bed_waitlist_state(r); assert s#>'{registration,booking}'='null'::jsonb;
    assert s#>>'{registration,generation}'<>rec->>'registrationGeneration';
    assert public.hub_bed_waitlist_operation(r,(a->>'operationId')::uuid)->>'state'='absent';
    perform pg_temp.actor(manager); assert public.promote_hub_bed_waitlist(r,a)=rec;
    assert (select count(*) from private.push_outbox where dedupe_key='hub-bed-promotion:'||(i->>'requestId'))=1;
    assert (select data from private.push_outbox where dedupe_key='hub-bed-promotion:'||(i->>'requestId'))=jsonb_build_object('kind','ride','rideId',r);
    delete from public.ride_hubs where ride_id=r;
    update public.positions set ended_on=private.club_date() where member_id=manager and ended_on is null;
    assert public.promote_hub_bed_waitlist(r,a)=rec and public.hub_bed_waitlist_operation(r,(a->>'operationId')::uuid)=rec;
    perform pg_temp.expect(format('select public.promote_hub_bed_waitlist(%L,%L)',r,a||'{"expectedVersion":2}'),'22023','HUB_WAITLIST_CONFLICT');
    perform pg_temp.actor(u);
    perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,i||'{"notes":"different"}'),'22023','HUB_WAITLIST_CONFLICT');
    assert public.join_hub_bed_waitlist(r,i)->>'state'='promoted';
    update public.positions set ended_on=null where member_id=manager;
  end loop;
end $$;

do $$
declare u uuid := pg_temp.person('supporter'); m uuid := pg_temp.person(); r uuid := pg_temp.ride();
  i jsonb; j jsonb; s jsonb; old_event jsonb; g jsonb; a jsonb; outcome jsonb; mode text;
begin
  insert into public.positions(member_id,chapter_id,role) select m,id,'ride_committee' from public.chapters where slug='west';
  perform pg_temp.actor(u); i := pg_temp.intent(r);
  perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,i-'expectedRegistration'),'22023','HUB_WAITLIST_INVALID');
  perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,i||'{"consent":false}'),'22023','HUB_WAITLIST_INVALID');
  perform public.register_hub(r,'day',false,null,null);
  perform 1 from public.rides where id=r for no key update;
  delete from public.hub_registrations where ride_id=r and member_id=u;
  s := public.hub_bed_waitlist_state(r);
  assert s#>'{registration,booking}'='null'::jsonb and s#>>'{registration,generation}' is not null;
  perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,i),'40001','HUB_WAITLIST_CHANGED');

  foreach mode in array array['insert','raw update','legacy register','legacy withdraw','delete'] loop
    if mode='legacy withdraw' and not exists(select 1 from public.hub_registrations where ride_id=r and member_id=u and withdrawn_at is null) then
      perform public.register_hub(r,'camping',false,null,null);
    end if;
    i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i); assert j->>'state'='waiting';
    g := i->'expectedRegistration';
    if mode='insert' then insert into public.hub_registrations(ride_id,member_id,staying) values(r,u,'camping');
    elsif mode='raw update' then update public.hub_registrations set notes=notes where ride_id=r and member_id=u;
    elsif mode='legacy register' then perform public.register_hub(r,'own',false,null,null);
    elsif mode='legacy withdraw' then perform public.withdraw_hub(r);
    else delete from public.hub_registrations where ride_id=r and member_id=u; end if;
    s := public.hub_bed_waitlist_state(r);
    assert s#>>'{request,reason}'='registration_changed' and s#>'{registration,generation}'<>g;
    assert not (s->'request' ?| array['pillion','notes','shareWith','expectedEvent','expectedRegistration']);
  end loop;

  i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i);
  update public.ride_hubs set beds=5 where ride_id=r;
  assert public.join_hub_bed_waitlist(r,pg_temp.intent(r))->>'reason'='already_waiting';
  a := pg_temp.act(i); assert public.withdraw_hub_bed_waitlist(r,a)->>'outcome'='withdrawn';
  i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i); assert j->>'reason'='use_booking';
  update public.ride_hubs set beds=1 where ride_id=r; assert public.join_hub_bed_waitlist(r,i)=j;
  foreach mode in array array['approval','family','tighten'] loop
    i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i); assert j->>'state'='waiting';
    if mode='approval' then update public.members set approval='suspended' where id=u;
    elsif mode='family' then update public.members set status='family' where id=u;
    else update public.ride_hubs set members_only=true where ride_id=r; end if;
    s := public.hub_bed_waitlist_state(r,(i->>'requestId')::uuid);
    assert s#>>'{request,reason}'='ineligible' and s->'registration'='null'::jsonb and s->'capacity'='null'::jsonb and s->'eventGeneration'='null'::jsonb;
    perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,i||jsonb_build_object('requestId',gen_random_uuid())),'42501','HUB_WAITLIST_UNAVAILABLE');
    update public.members set status='supporter',approval='approved' where id=u;
    update public.ride_hubs set members_only=false where ride_id=r;
    assert public.join_hub_bed_waitlist(r,i)->>'reason'='ineligible';
  end loop;

  foreach mode in array array['schedule','off','postponed','cancelled'] loop
    i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i); old_event := i->'expectedEvent';
    if mode='schedule' then update public.rides set ends_at=starts_at+interval '1 hour' where id=r;
    elsif mode='cancelled' then update public.rides set cancelled_at=now() where id=r;
    else insert into public.ride_calls(ride_id,state,reason,new_day) values
      (r,mode::public.ride_call_state,'Weather',case when mode='postponed' then private.club_date()+2 end)
      on conflict(ride_id) do update set state=excluded.state,reason=excluded.reason,new_day=excluded.new_day;
    end if;
    s := public.hub_bed_waitlist_state(r); assert s#>>'{request,reason}'='event_changed' and s->'eventGeneration'<>old_event;
    if mode<>'schedule' then
      perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,pg_temp.intent(r)),'42501','HUB_WAITLIST_UNAVAILABLE');
      if mode<>'cancelled' then perform public.register_hub(r,'day',false,null,null); end if;
    end if;
    if mode='postponed' then
      old_event:=s->'eventGeneration'; update public.ride_calls set reason='Different reason' where ride_id=r;
      assert public.hub_bed_waitlist_state(r)->'eventGeneration'=old_event;
      update public.ride_calls set new_day=new_day+1 where ride_id=r;
      assert public.hub_bed_waitlist_state(r)->'eventGeneration'<>old_event;
    end if;
    update public.rides set cancelled_at=null where id=r;
    update public.ride_calls set state='on',new_day=null where ride_id=r;
    perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,i||jsonb_build_object('requestId',gen_random_uuid())),'40001','HUB_WAITLIST_CHANGED');
  end loop;

  i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i);
  delete from public.ride_hubs where ride_id=r;
  s := public.hub_bed_waitlist_state(r); assert s#>>'{request,reason}'='parent_removed' and s->'registration'='null'::jsonb;
  insert into public.ride_hubs(ride_id,beds,members_only) values(r,1,false);
  assert public.hub_bed_waitlist_state(r)->'eventGeneration'<>i->'expectedEvent';

  foreach mode in array array['extend','clear','capacity'] loop
    update public.ride_hubs set beds=1,closes_on=private.club_date() where ride_id=r;
    i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i);
    -- Model an elapsed Melbourne closing day without inserting a status read.
    alter table public.ride_hubs disable trigger hub_bed_hub_saved;
    update public.ride_hubs set closes_on=private.club_date()-1 where ride_id=r;
    alter table public.ride_hubs enable trigger hub_bed_hub_saved;
    if mode='extend' then update public.ride_hubs set closes_on=private.club_date()+1 where ride_id=r;
    elsif mode='clear' then update public.ride_hubs set closes_on=null where ride_id=r;
    else update public.ride_hubs set beds=5 where ride_id=r; end if;
    s := public.hub_bed_waitlist_state(r,(i->>'requestId')::uuid); assert s#>>'{request,reason}'='registrations_closed';
  end loop;
  update public.ride_hubs set closes_on=null,beds=1 where ride_id=r;
  update public.rides set starts_at=((private.club_date())::timestamp at time zone 'Australia/Melbourne'),all_day=true where id=r;
  i := pg_temp.intent(r); j := public.join_hub_bed_waitlist(r,i); assert j->>'state'='waiting';
  alter table public.ride_hubs disable trigger hub_bed_hub_saved;
    update public.ride_hubs set closes_on=private.club_date()-1 where ride_id=r;
    alter table public.ride_hubs enable trigger hub_bed_hub_saved;
  -- Action owns the transition if the elapsed request still had displayed version 1.
  a:=pg_temp.act(i); perform pg_temp.actor(m); outcome:=public.promote_hub_bed_waitlist(r,a);
  assert outcome->>'outcome'='closed' and outcome->>'requestVersion'='2';
  a:=pg_temp.act(i);
  perform pg_temp.expect(format('select public.promote_hub_bed_waitlist(%L,%L)',r,a),'40001','HUB_WAITLIST_CHANGED');
  assert public.hub_bed_waitlist_operation(r,(a->>'operationId')::uuid)->>'state'='absent';
end $$;

do $$
declare m uuid:=pg_temp.person(); u uuid; r uuid; i jsonb; a jsonb; o jsonb; mode text;
begin
  insert into public.positions(member_id,chapter_id,role) select m,id,'ride_committee' from public.chapters where slug='west';
  foreach mode in array array['self','direct','actor'] loop
    u:=pg_temp.person(); r:=pg_temp.ride(); perform pg_temp.actor(u);
    perform public.register_hub(r,'own',false,null,null);
    i:=pg_temp.intent(r); perform public.join_hub_bed_waitlist(r,i);
    perform pg_temp.actor(m); a:=pg_temp.act(i); o:=public.promote_hub_bed_waitlist(r,a);
    assert o->>'outcome'='capacity_unavailable';
    if mode='actor' then
      delete from auth.users where id=m;
      assert not exists(select 1 from private.hub_bed_operations where actor_id=m);
      assert exists(select 1 from private.hub_bed_requests where owner_id=u);
    else
      if mode='self' then perform pg_temp.actor(u); perform public.delete_my_account(); else delete from auth.users where id=u; end if;
      assert exists(select 1 from public.members where id=u and full_name='Former member');
      assert not exists(select 1 from private.hub_bed_requests where owner_id=u);
      assert not exists(select 1 from private.hub_bed_registration_generations where owner_id=u);
      perform pg_temp.actor(m); assert public.hub_bed_waitlist_operation(r,(a->>'operationId')::uuid)->>'state'='absent';
    end if;
  end loop;
end $$;

do $$
declare u uuid:=pg_temp.person('full'); m uuid:=pg_temp.person(); r uuid:=pg_temp.ride(); i jsonb; a jsonb; j jsonb; opt boolean;
begin
  assert private.hub_bed_fingerprint('m-crank','r-4','00000000-0000-4000-8000-000000000001',null,true,' Sam ',' 🛏 X ') =
    '2e097e16942d668bbd7e8446031a8f4cc105acb5d71405d3cd4c15ca5541adc2';
  insert into public.positions(member_id,chapter_id,role) select m,id,'ride_committee' from public.chapters where slug='west';
  perform pg_temp.actor(u);
  perform pg_temp.expect(format('select public.join_hub_bed_waitlist(%L,%L)',r,'123'),'22023','HUB_WAITLIST_INVALID');
  update public.members set status='family' where id=u;
  perform pg_temp.expect(format('select public.hub_bed_waitlist_state(%L)',r),'42501','HUB_WAITLIST_UNAVAILABLE');
  update public.members set status='full' where id=u;
  insert into private.app_settings(key,value) values('push_enabled','false') on conflict(key) do update set value='false';
  foreach opt in array array[false,true] loop
    r:=pg_temp.ride(); perform pg_temp.actor(u); i:=pg_temp.intent(r); a:=pg_temp.act(i);
    perform public.join_hub_bed_waitlist(r,i);
    insert into public.notification_prefs(member_id,ride_changes) values(u,opt) on conflict(member_id) do update set ride_changes=excluded.ride_changes;
    update public.ride_hubs set beds=2 where ride_id=r;
    perform pg_temp.actor(m); j:=public.promote_hub_bed_waitlist(r,a);
    assert public.promote_hub_bed_waitlist(r,a)=j;
    assert (select count(*) from private.push_outbox where dedupe_key='hub-bed-promotion:'||(i->>'requestId'))=opt::integer;
    if opt then assert (select status from private.push_outbox where dedupe_key='hub-bed-promotion:'||(i->>'requestId'))='held'; end if;
    assert not exists (select 1 from private.hub_bed_requests where id=(i->>'requestId')::uuid
      and (notes is not null or share_with is not null or pillion is not null or expected_event is not null or expected_registration is not null));
  end loop;
  foreach opt in array array[false,true] loop
    r:=pg_temp.ride(); perform pg_temp.actor(u); perform public.register_hub(r,'own',false,null,null);
    i:=pg_temp.intent(r); perform public.join_hub_bed_waitlist(r,i);
    if opt then delete from public.rides where id=r; else delete from public.ride_hubs where ride_id=r; end if;
    assert public.hub_bed_waitlist_state(r,(i->>'requestId')::uuid)#>>'{request,reason}'='parent_removed';
  end loop;
end $$;


do $$
declare m uuid:=pg_temp.person(); u uuid:=pg_temp.person(); v uuid:=pg_temp.person(); r uuid:=pg_temp.ride();
  i jsonb; j jsonb; a jsonb; saved jsonb; page jsonb; page2 jsonb; earlier uuid; later uuid; role_name text; t text; f regprocedure;
begin
  insert into public.positions(member_id,chapter_id,role) select m,id,'ride_committee' from public.chapters where slug='west';
  perform pg_temp.actor(u); perform public.register_hub(r,'own',false,null,null); i:=pg_temp.intent(r); perform public.join_hub_bed_waitlist(r,i);
  perform pg_temp.actor(v); j:=pg_temp.intent(r); perform public.join_hub_bed_waitlist(r,j);
  assert (select (hub_riders,hub_own,hub_group_beds)=(1,1,0) from public.signup_counts() where ride_id=r);
  assert (select count(*) from public.hub_registrations where ride_id=r and withdrawn_at is null)=1;
  update private.hub_bed_requests set joined_at='2026-12-04T12:01:02.123456Z' where ride_id=r;
  earlier:=least((i->>'requestId')::uuid,(j->>'requestId')::uuid); later:=greatest((i->>'requestId')::uuid,(j->>'requestId')::uuid);
  perform pg_temp.actor(m); page:=public.hub_bed_waitlist_review(r,null,1);
  assert page#>>'{items,0,request,id}'=earlier::text and page#>>'{next,requestId}'=earlier::text;
  assert (page#>>'{next,joinedAt}')::timestamptz='2026-12-04T12:01:02.123456Z'::timestamptz;
  page2:=public.hub_bed_waitlist_review(r,page->'next',1);
  assert page2#>>'{items,0,request,id}'=later::text and page2->'next'='null'::jsonb;
  perform pg_temp.expect(format('select public.hub_bed_waitlist_review(%L,null,51)',r),'22023','HUB_WAITLIST_INVALID');
  perform pg_temp.expect(format('select public.hub_bed_waitlist_review(%L,%L)',r,'{"joinedAt":"yesterday"}'),'22023','HUB_WAITLIST_INVALID');
  a:=pg_temp.act(i); saved:=public.promote_hub_bed_waitlist(r,a); assert saved->>'outcome'='capacity_unavailable';
  alter table public.ride_hubs disable trigger hub_bed_hub_saved;
  update public.ride_hubs set closes_on=private.club_date()-1 where ride_id=r;
  alter table public.ride_hubs enable trigger hub_bed_hub_saved;
  update public.positions set ended_on=private.club_date() where member_id=m;
  assert public.promote_hub_bed_waitlist(r,a)=saved;
  assert public.hub_bed_waitlist_operation(r,(a->>'operationId')::uuid)=saved;
  assert (select state='waiting' from private.hub_bed_requests where id=(i->>'requestId')::uuid);
  perform pg_temp.actor(u); assert public.hub_bed_waitlist_state(r)#>>'{request,reason}'='registrations_closed';
  foreach role_name in array array['anon','authenticated'] loop
    foreach t in array array['private.hub_bed_events','private.hub_bed_registration_generations','private.hub_bed_requests','private.hub_bed_operations'] loop
      assert not has_table_privilege(role_name,t,'select,insert,update,delete');
    end loop;
    for f in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace and starts_with(proname,'hub_bed_') loop
      assert not has_function_privilege(role_name,f,'execute');
    end loop;
    foreach f in array array['public.hub_bed_waitlist_state(uuid,uuid)','public.join_hub_bed_waitlist(uuid,jsonb)',
      'public.withdraw_hub_bed_waitlist(uuid,jsonb)','public.hub_bed_waitlist_review(uuid,jsonb,integer)',
      'public.promote_hub_bed_waitlist(uuid,jsonb)','public.hub_bed_waitlist_operation(uuid,uuid)']::regprocedure[] loop
      assert has_function_privilege(role_name,f,'execute')=(role_name='authenticated');
    end loop;
  end loop;
end $$;

do $$
declare u uuid:=pg_temp.person(); r uuid; i jsonb; j jsonb; seen jsonb; booked boolean;
begin
  foreach booked in array array[false,true] loop
    r:=pg_temp.ride(); perform pg_temp.actor(u);
    if booked then perform public.register_hub(r,'own',false,'old','old booking'); end if;
    i:=pg_temp.intent(r); j:=public.join_hub_bed_waitlist(r,i); assert j->>'state'='waiting';
    delete from public.members where id=u;
    assert exists(select 1 from auth.users where id=u);
    j:=public.join_hub_bed_waitlist(r,i);
    assert j->>'state'='closed' and j->>'reason'='ineligible' and j->>'version'='2'
      and not (j ?| array['notes','pillion','shareWith','expectedEvent','expectedRegistration']),
      'a completed member DELETE must leave only a terminal acknowledgement';
    seen:=public.hub_bed_waitlist_state(r,(i->>'requestId')::uuid);
    assert seen->'request'=j and seen->'registration'='null'::jsonb and seen->'capacity'='null'::jsonb;
    insert into public.members(id,chapter_id,full_name,status,approval)
      select u,id,'Synthetic restored member','full','approved' from public.chapters where slug='west';
    assert public.join_hub_bed_waitlist(r,i)=j and public.hub_bed_waitlist_state(r)->'request'=j;
  end loop;
end $$;
-- A single administrative statement may remove multiple member rows. All
-- surviving auth identities must have a minimal decision when it returns.
do $$
declare u uuid:=pg_temp.person(); v uuid:=pg_temp.person(); r uuid:=pg_temp.ride(); w uuid:=pg_temp.ride();
  a jsonb; b jsonb; c jsonb; old_generation text; s jsonb;
begin
  perform pg_temp.actor(u);
  perform public.register_hub(r,'camping',false,null,null); a:=pg_temp.intent(r); perform public.join_hub_bed_waitlist(r,a);
  old_generation:=a->>'expectedRegistration';
  b:=pg_temp.intent(w); perform public.join_hub_bed_waitlist(w,b);
  perform pg_temp.actor(v); c:=pg_temp.intent(r); perform public.join_hub_bed_waitlist(r,c);
  delete from public.members where id=any(array[u,v]);
  assert (select count(*) from private.hub_bed_requests where id in
    ((a->>'requestId')::uuid,(b->>'requestId')::uuid,(c->>'requestId')::uuid)
    and state='closed' and version=2 and reason='ineligible' and notes is null and share_with is null)=3;
  assert (select count(*) from auth.users where id=any(array[u,v]))=2;
  assert private.hub_bed_generation(r,u)::text<>old_generation;
  perform pg_temp.actor(u); s:=public.hub_bed_waitlist_state(r,(a->>'requestId')::uuid);
  assert s->'registration'='null'::jsonb and s->'capacity'='null'::jsonb and public.join_hub_bed_waitlist(r,a)=s->'request';
end $$;
rollback;
\echo HUB BED WAITLIST CHECKS PASSED
