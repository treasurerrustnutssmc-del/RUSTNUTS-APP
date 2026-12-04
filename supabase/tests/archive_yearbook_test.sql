\if :{?joint_seed}
-- These test-only rows keep their real owner and placement versions across the additive migration.
begin;
set local timezone='UTC';
create schema joint_fixture;
create table joint_fixture.seed(gallery_id uuid primary key, history_id uuid, owner_version uuid, placement_version uuid);
insert into auth.users(id) select ('a4000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid from generate_series(1,4) i;
insert into public.members(id,chapter_id,full_name,status,approval)
select ( 'a4000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
  (select id from public.chapters where (slug='west')=(i<>4) order by id limit 1),
  case i when 1 then 'Owner Fixture' when 2 then 'Keeper Fixture' else 'Alternate Fixture' end,
  'full',case when i in(3,4) then 'pending'::public.approval_state else 'approved' end from generate_series(1,4) i;
insert into public.positions(member_id,chapter_id,role,started_on,acting_until,acting_why)
select id,chapter_id,'secretary',private.club_date()-10,private.club_date(),'Synthetic acting term'
from public.members where id='a4000000-0000-4000-8000-000000000002';
insert into public.club_history(id,happened_on,precision,title,story,added_by)
values('a4000000-0000-4000-8000-000000000011','2021-03-01','month','Été','Original story','a4000000-0000-4000-8000-000000000002'),
('a4000000-0000-4000-8000-000000000012','2021-03-01','month','été','Second story',null);
insert into public.club_honours(id,year,member_id,name,honour,note)
values ('a4000000-0000-4000-8000-000000000021',2021,'a4000000-0000-4000-8000-000000000003','María · 道','Road|captain',E'Line.\n&');
do $seed$
declare g uuid; h uuid; own uuid:='a4000000-0000-4000-8000-000000000001'; keep uuid:='a4000000-0000-4000-8000-000000000002';p text;v uuid;pv uuid; cmd jsonb;
begin
 for i in 1..8 loop
   g:=('a4000000-0000-4000-8000-'||lpad((30+i)::text,12,'0'))::uuid;
   h:=('a4000000-0000-4000-8000-'||lpad((11+(i-1)%2)::text,12,'0'))::uuid;
   p:='gallery/'||own||'/'||g||'.jpg';
   insert into public.gallery_items(id,uploaded_by,kind,path,caption,created_at) values(g,own,'photo',p,'Joint photo '||i,'2021-03-01 04:05:06Z');
   cmd:=jsonb_build_object('op','write','affirmed','["history","pdf"]'::jsonb,
    'input',jsonb_build_object('date',null,'time',null,'photoCredit',null,'source',null,'accountKind','document','account','Family album',
      'narrator',null,'rideVisible',false,'order',null,'stop',null,'historyOffer',true,'pdfAllowed',true),
    'witness',jsonb_build_object('galleryId',g,'uploadedBy',own,'kind','photo','path',p,'postedAt','2021-03-01T04:05:06+00:00',
       'rideId',null,'rideTitle',null,'caption','Joint photo '||i,'objectKey',format('["live","%s",%s,"image/jpeg","version","one",null]',g,current_setting('test.joint_bytes')),'stop',null));
   perform set_config('request.jwt.claim.sub',own::text,true);set local role authenticated;
   v:=public.archive_save(g,null,gen_random_uuid(),cmd);
   perform set_config('request.jwt.claim.sub',keep::text,true);
   pv:=public.archive_place(g,v,null,gen_random_uuid(),h);
   reset role;
   insert into joint_fixture.seed values(g,h,v,pv);
 end loop;
end $seed$;
commit;
\elif :{?joint_catalog}
do $catalog$
declare f regprocedure:='public.archive_yearbook_check(jsonb)'::regprocedure; b text;
begin
  assert (select provolatile='s' and not prosecdef and array_to_string(proconfig,' ') like '%search_path=""%' from pg_proc where oid=f);
  assert has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute') and not has_function_privilege('service_role',f,'execute');
  assert not has_table_privilege('authenticated','private.archive_material','select') and not has_function_privilege('authenticated','private.archive_bytes(jsonb)','execute');
  assert has_function_privilege('authenticated','private.club_date(timestamp with time zone)','execute');
  assert not exists (
    select 1 from pg_proc where oid=any(array[
      'public.archive_check(integer,jsonb)'::regprocedure,'public.archive_detail(jsonb,jsonb)'::regprocedure,
      'private.club_date(timestamptz)'::regprocedure,'auth.uid()'::regprocedure,'private.is_any_board()'::regprocedure,
      'private.is_approved_member()'::regprocedure,'private.is_auditor()'::regprocedure,'private.sees_board_of(uuid)'::regprocedure,
      'private.gallery_removal_eligible()'::regprocedure,'private.can_read_gallery_item(uuid)'::regprocedure,
      'private.archive_source_matches(jsonb,public.gallery_items)'::regprocedure]) and provolatile='v');
  select pg_get_functiondef(f) into b;
  assert strpos(b,'if private.club_date() is distinct from private.club_date(pg_catalog.statement_timestamp()) then')>0;
  assert strpos(b,'return null;')<strpos(b,'allowed:=public.archive_check(');
  assert (select count(*)=8 from joint_fixture.seed s join private.archive_material m using(gallery_id)
    join private.archive_placement l using(gallery_id) where m.version=s.owner_version and l.version=s.placement_version and l.history_id=s.history_id);
end $catalog$;
begin;
insert into public.club_history(id,happened_on,title,story)
select ('a6000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,date '2020-03-01','T',repeat('x',1000)
from generate_series(1,2100) i;
insert into public.club_history(id,happened_on,title) values('a6ffffff-ffff-4fff-8fff-ffffffffffff','2020-03-01','Later unmeasured field');
create function pg_temp.measure_yearbook_field(value text) returns integer language plpgsql immutable as $probe$
begin
  if value='Later unmeasured field' then raise exception 'Measured a field after the 2 MiB overflow'; end if;
  return octet_length(value);
end $probe$;
create function pg_temp.unadmitted_hash(value bytea) returns bytea language plpgsql immutable as $probe$
begin
  raise exception 'Hashed a value before the annual edition passed size admission';
end $probe$;
do $clone$
declare original text; instrumented text;
begin
  select prosrc into strict original from pg_proc where oid='public.archive_yearbook_check(jsonb)'::regprocedure;
  instrumented:=replace(original,'octet_length(','pg_temp.measure_yearbook_field(');
  assert instrumented<>original and replace(instrumented,'pg_temp.measure_yearbook_field(','octet_length(')=original;
  instrumented:=replace(instrumented,'sha256(','pg_temp.unadmitted_hash(');
  assert strpos(instrumented,'pg_temp.unadmitted_hash(')>0;
  execute 'create function pg_temp.yearbook_size_probe(p_request jsonb) returns jsonb language plpgsql stable security invoker set search_path='''''||
    ' as '||quote_literal(instrumented);
end $clone$;
set local role authenticated;
set local request.jwt.claim.sub='a4000000-0000-4000-8000-000000000002';
do $observed$
begin
  assert pg_temp.yearbook_size_probe(jsonb_build_object('v',1,'year',2020,'edition',repeat('0',64),'selection',repeat('0',64),'pairs','[]'::jsonb)) is null;
end $observed$;
rollback;
\else
\set ON_ERROR_STOP on
begin;
set local timezone='UTC';
do $$ begin
  assert to_regprocedure('public.archive_save(uuid,uuid,uuid,jsonb)') is not null, 'archive save must exist';
  assert to_regprocedure('public.archive_detail(jsonb,jsonb)') is not null, 'archive exact detail must exist';
end $$;
create function pg_temp.cases() returns jsonb language sql stable as $$ select current_setting('test.archive_cases')::jsonb $$;
create function pg_temp.aid(k text) returns uuid language sql stable as $$ select (pg_temp.cases()#>>array['ids',k])::uuid $$;
insert into auth.users(id,email,email_confirmed_at)
select pg_temp.aid(c->>'role'),(c->>'role')||'@archive.example.invalid',now() from jsonb_array_elements(pg_temp.cases()->'scopeCases') c;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select pg_temp.aid(k),(select id from public.chapters where slug='west'),'Archive '||k,
  (case when k='family' then 'family' else 'full' end)::public.member_status,
  (case when k='pending' then 'pending' else 'approved' end)::public.approval_state,current_date
from (select c->>'role' k from jsonb_array_elements(pg_temp.cases()->'scopeCases') c) f;
delete from auth.users where id=pg_temp.aid('erased');
insert into public.positions(member_id,chapter_id,role,started_on,acting_until,acting_why)
select pg_temp.aid(k),(select id from public.chapters where slug='west'),r::public.position_role,private.club_date()-10,
  case when k='expired' then private.club_date()-1 end,case when k='expired' then 'Synthetic acting term' end
from (values('keeper','secretary'),('keeper2','treasurer'),('reported','sergeant_at_arms'),('editor','social_media_officer'),('expired','road_captain')) f(k,r);
insert into public.rides(id,title,category,starts_at) values(pg_temp.aid('ride'),'First ride','club','2021-03-01');
insert into public.gallery_items(id,uploaded_by,ride_id,kind,path,created_at,caption,website_ok)
values(pg_temp.aid('gallery'),pg_temp.aid('owner'),pg_temp.aid('ride'),'photo','gallery/'||pg_temp.aid('owner')||'/photo.jpg','2021-03-01T04:05:06.123456Z','Original',true);
insert into public.ride_plans(ride_id,stops,updated_at) values(pg_temp.aid('ride'),'[{"name":"Cafe","kind":"coffee","km":2}]','2021-03-01T04:05:06.654321Z');
insert into public.club_history(id,happened_on,title) values(pg_temp.aid('history'),'2021-03-01','First entry'),(pg_temp.aid('history2'),'2021-03-02','Later entry');
insert into public.member_blocks(blocker_id,blocked_id) values(pg_temp.aid('blocked'),pg_temp.aid('owner'));
insert into public.content_reports(kind,target_id,author_id,reporter_id,reason,gallery_request_key) values('gallery_media',pg_temp.aid('gallery'),pg_temp.aid('owner'),pg_temp.aid('reported'),'Review',gen_random_uuid());
create function pg_temp.as_role(who text,sql_text text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub',coalesce(pg_temp.aid(who)::text,''),true);
  if who='anon' then set local role anon;else set local role authenticated;end if;
  execute sql_text into result;reset role;return result;
end $$;
create function pg_temp.denied(who text,sql_text text) returns boolean language plpgsql as $$
begin
  perform pg_temp.as_role(who,sql_text);return false;
exception when insufficient_privilege or data_exception or raise_exception then return true;
end $$;
create function pg_temp.call_save(g uuid,prev uuid,cid uuid,cmd jsonb) returns text language sql as $$
  select format('select to_jsonb(public.archive_save(%L,%L,%L,%L))',g,prev,cid,cmd)
$$;
create function pg_temp.place(g uuid,ov uuid,prev uuid,cid uuid,h uuid) returns text language sql as $$
  select format('select to_jsonb(public.archive_place(%L,%L,%L,%L,%L))',g,ov,prev,cid,h)
$$;
create function pg_temp.detail(who text,ref jsonb,pending jsonb default null) returns jsonb language sql as $$
  select pg_temp.as_role(who,format('select public.archive_detail(%L,%L)',ref,pending))
$$;
create function pg_temp.page_for(who text,scope text,target uuid,yr integer) returns jsonb language sql as $$
  select pg_temp.as_role(who,format('select public.archive_page(%L,%L,%L,null,25)',scope,target,yr))
$$;
create function pg_temp.witness() returns jsonb language sql as $$
  select jsonb_build_object('galleryId',id,'uploadedBy',uploaded_by,'kind',kind,'path',path,'postedAt',created_at,'rideId',ride_id,
    'rideTitle','First ride','caption',caption,'objectKey','["live","synthetic",100,"image/jpeg","version","one",null]','stop',null)
  from public.gallery_items where id=pg_temp.aid('gallery')
$$;
\if :seed_only
commit;
\else
savepoint before_review;
do $review$
declare
  g uuid:=pg_temp.aid('gallery'); h uuid:=pg_temp.aid('history'); w jsonb:=pg_temp.witness();
  own jsonb:=jsonb_build_object('scope','own','galleryId',g); offer jsonb; req jsonb;
  cid uuid:=gen_random_uuid(); v uuid;pv uuid;cleared uuid; restored uuid; cmd jsonb; blank jsonb; f jsonb;
  owner_proof boolean;keeper_proof boolean;empty_refused boolean;
begin
  blank:=(pg_temp.cases()->'input')||'{"account":null,"accountKind":null,"historyOffer":true}';
  cmd:=jsonb_build_object('op','write','input',blank,'witness',w,'affirmed','["history"]'::jsonb);
  req:=jsonb_build_object('galleryId',upper(g::text),'expected',null,'change',upper(cid::text),'command',cmd);
  v:=(pg_temp.as_role('owner',format('select to_jsonb(public.archive_save(%L,null,%L,%L))',req->>'galleryId',req->>'change',req->'command'))#>>'{}')::uuid;
  assert pg_temp.as_role('owner',pg_temp.call_save(g,null,cid,cmd))=to_jsonb(v);
  owner_proof:=pg_temp.detail('owner',own,req)->'receipt'=jsonb_build_object('status','matched','version',v);
  cid:=gen_random_uuid();
  req:=jsonb_build_object('galleryId',upper(g::text),'ownerVersion',upper(v::text),'expected',null,'change',upper(cid::text),'historyId',upper(h::text));
  pv:=(pg_temp.as_role('keeper',format('select to_jsonb(public.archive_place(%L,%L,null,%L,%L))',
    req->>'galleryId',req->>'ownerVersion',req->>'change',req->>'historyId'))#>>'{}')::uuid;
  assert pg_temp.as_role('keeper',pg_temp.place(g,v,null,cid,h))=to_jsonb(pv);
  offer:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';
  keeper_proof:=pg_temp.detail('keeper',offer,req)->'receipt'=jsonb_build_object('status','matched','version',pv);
  assert pg_temp.detail('keeper2',offer,req)#>>'{receipt,status}'='unconfirmed';
  assert pg_temp.detail('keeper',offer,req||jsonb_build_object('historyId',pg_temp.aid('history2')) )#>>'{receipt,status}'='unconfirmed';
  cleared:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,gen_random_uuid(),'{"op":"clear"}'))#>>'{}')::uuid;
  empty_refused:=pg_temp.denied('owner',pg_temp.call_save(g,cleared,gen_random_uuid(),cmd));
  assert owner_proof and keeper_proof and empty_refused,
    format('Owner UUID receipt=%s, keeper UUID receipt=%s, blank-after-clear refused=%s',owner_proof,keeper_proof,empty_refused);
  for f in select value from jsonb_array_elements('[{"date":{"on":"1965-01-01","precision":"year"}},{"source":"  "}]') loop
    assert pg_temp.denied('owner',pg_temp.call_save(g,cleared,gen_random_uuid(),jsonb_set(cmd,'{input}',blank||f)));
  end loop;
  restored:=(pg_temp.as_role('owner',pg_temp.call_save(g,cleared,gen_random_uuid(),jsonb_set(cmd,'{input}',blank||'{"photoCredit":"New credit"}')) )#>>'{}')::uuid;
  assert restored<>cleared and pg_temp.detail('owner',own)#>>'{input,photoCredit}'='New credit';
end $review$;
rollback to before_review;
savepoint before_offer_gate;
do $offer$
declare
  g uuid:=pg_temp.aid('gallery');h uuid:=pg_temp.aid('history');v uuid;pv uuid;uv uuid;
  link_id uuid:=gen_random_uuid();unlink_id uuid:=gen_random_uuid();offer jsonb;pending jsonb;
  w jsonb:=pg_temp.witness();cmd jsonb;row_before jsonb;
begin
  cmd:=jsonb_build_object('op','write','input',(pg_temp.cases()->'input')||'{"historyOffer":true}',
    'witness',w,'affirmed','["history"]'::jsonb);
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,null,gen_random_uuid(),cmd))#>>'{}')::uuid;
  pv:=(pg_temp.as_role('keeper',pg_temp.place(g,v,null,link_id,h))#>>'{}')::uuid;
  offer:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';
  update public.gallery_items set caption='Changed source caption' where id=g;
  assert pg_temp.page_for('keeper','offers',null,null)->'rows'='[]';
  pending:=jsonb_build_object('galleryId',g,'ownerVersion',v,'expected',null,'change',link_id,'historyId',h);
  assert pg_temp.detail('keeper',offer,pending) is null;
  select to_jsonb(p) into row_before from private.archive_placement p where gallery_id=g;
  assert pg_temp.denied('keeper',pg_temp.place(g,v,null,link_id,h));
  assert pg_temp.denied('keeper',pg_temp.place(g,v,pv,unlink_id,null));
  assert (select to_jsonb(p)=row_before from private.archive_placement p where gallery_id=g);

  update public.gallery_items set caption=w->>'caption' where id=g;
  uv:=(pg_temp.as_role('keeper',pg_temp.place(g,v,pv,unlink_id,null))#>>'{}')::uuid;
  offer:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';
  pending:=jsonb_build_object('galleryId',upper(g::text),'ownerVersion',upper(v::text),'expected',upper(pv::text),'change',upper(unlink_id::text),'historyId',null);
  assert pg_temp.detail('keeper',offer,pending)->'receipt'=jsonb_build_object('status','matched','version',uv);
  update public.gallery_items set caption=null where id=g;
  assert pg_temp.detail('keeper',offer,pending) is null;
  assert pg_temp.denied('keeper',pg_temp.place(g,v,pv,unlink_id,null));
  assert (select version=uv and history_id is null from private.archive_placement where gallery_id=g);
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,gen_random_uuid(),'{"op":"reduce","remove":["history"]}'))#>>'{}')::uuid;
  perform pg_temp.as_role('owner',pg_temp.call_save(g,v,gen_random_uuid(),'{"op":"clear"}'));
  assert (select input is null and witness is null from private.archive_material where gallery_id=g);
end $offer$;
rollback to before_offer_gate;
savepoint before_object_replacement;
do $original$
declare
  sample jsonb:=pg_temp.cases()->'originalReplacement';object_id uuid:=(sample->>'objectId')::uuid;
  g uuid:=pg_temp.aid('gallery');h uuid:=pg_temp.aid('history');v uuid;pv uuid;off_version uuid;clear_version uuid;
  w jsonb:=pg_temp.witness();baseline jsonb;link_baseline jsonb;gallery_baseline jsonb;own jsonb:=jsonb_build_object('scope','own','galleryId',g);
  input jsonb:=(pg_temp.cases()->'input')||'{"rideVisible":true,"historyOffer":true,"pdfAllowed":true}';
  pair jsonb;cmd jsonb;original_key text;replacement_key text; rows_changed integer;owner_view jsonb;
begin
  insert into storage.objects(id,bucket_id,name,metadata) values(object_id,'chat-media',w->>'path',
    jsonb_build_object('size',sample->'bytes','mimetype',sample->'mime','version',sample->'initialRevision'));
  select format('["live",%s,%s,%s,"version",%s,null]',to_jsonb(o.id),o.metadata->'size',o.metadata->'mimetype',o.metadata->'version')
    into strict original_key from storage.objects o where o.id=object_id and o.bucket_id='chat-media' and o.name=w->>'path';
  w:=w||jsonb_build_object('objectKey',original_key);
  cmd:=jsonb_build_object('op','write','input',input,'witness',w,'affirmed','["ride","history","pdf"]'::jsonb);
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,null,gen_random_uuid(),cmd))#>>'{}')::uuid;
  pv:=(pg_temp.as_role('keeper',pg_temp.place(g,v,null,gen_random_uuid(),h))#>>'{}')::uuid;
  pair:=jsonb_build_object('galleryId',g,'ownerVersion',v,'placementVersion',pv,'historyId',h);
  select to_jsonb(m) into strict baseline from private.archive_material m where m.gallery_id=g;
  select to_jsonb(p) into strict link_baseline from private.archive_placement p where p.gallery_id=g;
  select to_jsonb(s) into strict gallery_baseline from public.gallery_items s where s.id=g;

  update storage.objects set metadata=jsonb_set(metadata,'{version}',sample->'replacementRevision')
    where id=object_id and bucket_id='chat-media' and name=w->>'path' and metadata->'version'=sample->'initialRevision'
    returning format('["live",%s,%s,%s,"version",%s,null]',to_jsonb(id),metadata->'size',metadata->'mimetype',metadata->'version') into replacement_key;
  get diagnostics rows_changed=row_count;
  assert rows_changed=1 and replacement_key<>original_key;
  assert replacement_key::jsonb->>5=sample->>'replacementRevision';
  assert (select to_jsonb(m)=baseline from private.archive_material m where m.gallery_id=g)
    and (select to_jsonb(p)=link_baseline from private.archive_placement p where p.gallery_id=g)
    and (select to_jsonb(s)=gallery_baseline from public.gallery_items s where s.id=g);
  assert pg_temp.detail('reader',pair||'{"scope":"entry"}')->>'account'=input->>'account';
  assert pg_temp.detail('reader',pair||'{"scope":"entry"}')->>'objectKey'=original_key;
  assert pg_temp.as_role('keeper',format('select public.archive_check(2021,%L)',jsonb_build_array(pair)))#>>'{0,objectKey}'=original_key;

  off_version:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,gen_random_uuid(),'{"op":"reduce","remove":["ride","history"]}'))#>>'{}')::uuid;
  owner_view:=pg_temp.detail('owner',own);
  assert owner_view->>'state'='bound' and owner_view->'controls'='{"rideVisible":false,"historyOffer":false,"pdfAllowed":false}'
    and owner_view->'witness'=w and owner_view->>'ownerVersion'=off_version::text;
  assert pg_temp.detail('reader',pair||'{"scope":"entry"}') is null;
  cmd:=jsonb_build_object('op','write','input',jsonb_set(pg_temp.cases()->'input','{account}',sample->'newText'),'witness',null,'affirmed','[]'::jsonb);
  assert pg_temp.denied('owner',pg_temp.call_save(g,off_version,gen_random_uuid(),cmd));
  clear_version:=(pg_temp.as_role('owner',pg_temp.call_save(g,off_version,gen_random_uuid(),'{"op":"clear"}'))#>>'{}')::uuid;
  assert pg_temp.detail('owner',own)->'input'='null' and pg_temp.detail('owner',own)->'witness'='null';
  perform pg_temp.as_role('owner',pg_temp.call_save(g,clear_version,gen_random_uuid(),cmd));
  owner_view:=pg_temp.detail('owner',own);
  assert owner_view->>'state'='unbound-private' and owner_view#>>'{input,account}'=sample->>'newText' and owner_view->'witness'='null';
end $original$;
rollback to before_object_replacement;
-- The same lifecycle expectations drive the pure state transitions.
do $cases$
declare f jsonb;g uuid:=pg_temp.aid('gallery');h uuid:=pg_temp.aid('history');ride uuid:=pg_temp.aid('ride');v uuid;
  flags jsonb; cmd jsonb; i jsonb; w jsonb:=pg_temp.witness();
begin
  f:=pg_temp.cases()->'commandVector';
  perform pg_temp.as_role('owner',pg_temp.call_save(g,null,(f->>'change')::uuid,f->'command'));
  assert (select encode(digest,'hex')=f->>'digest' from private.archive_material where gallery_id=g);
  delete from private.archive_material where gallery_id=g;
  for f in select value from jsonb_array_elements(pg_temp.cases()->'lifecycleCases') loop
    flags:=f->'enabled';
    i:=(pg_temp.cases()->'input')||jsonb_build_object('rideVisible',flags?'ride','historyOffer',flags?'history','pdfAllowed',flags?'pdf');
    cmd:=jsonb_build_object('op','write','input',i,'witness',case when flags<>'[]' then w end,'affirmed',flags);
    v:=(pg_temp.as_role('owner',pg_temp.call_save(g,null,gen_random_uuid(),cmd))#>>'{}')::uuid;
    if f->'place'='true' then perform pg_temp.as_role('keeper',pg_temp.place(g,v,null,gen_random_uuid(),h));end if;
    if f->'remove'<>'[]' then perform pg_temp.as_role('owner',pg_temp.call_save(g,v,gen_random_uuid(),jsonb_build_object('op','reduce','remove',f->'remove')));end if;
    assert (pg_temp.page_for('reader','ride',ride,null)->'rows'<>'[]')=(f->>'ride')::boolean,f->>'name';
    assert (pg_temp.page_for('keeper','offers',null,null)->'rows'<>'[]')=(f->>'offer')::boolean,f->>'name';
    assert (pg_temp.page_for('reader','entry',h,null)->'rows'<>'[]')=(f->>'entry')::boolean,f->>'name';
    assert (pg_temp.page_for('keeper','yearbook',null,2021)->'rows'<>'[]')=(f->>'pdf')::boolean,f->>'name';
    delete from private.archive_material where gallery_id=g;
  end loop;
end $cases$;
savepoint before_paging;
do $paging$
declare g uuid;v uuid;h uuid:=pg_temp.aid('history');ride uuid:=pg_temp.aid('ride');idx integer;f jsonb;first_page jsonb;tail jsonb;
  i jsonb:=pg_temp.cases()->'input'||'{"rideVisible":true,"historyOffer":true,"pdfAllowed":true,"order":7}'::jsonb;
  w jsonb:=pg_temp.witness();p jsonb;prev text:='';pairs jsonb:='[]';o uuid:=pg_temp.aid('owner');
begin
  for idx in 1..60 loop
    g:=('aa000000-0000-0000-0000-'||lpad(idx::text,12,'0'))::uuid;
    insert into public.gallery_items(id,uploaded_by,ride_id,kind,path,created_at,caption)
      values(g,o,ride,'photo',(w->>'path')||idx,'2021-03-01T04:05:06.123456Z','Original');
    if idx%2=0 then insert into public.content_reports(kind,target_id,author_id,reporter_id,reason,gallery_request_key)
      values('gallery_media',g,o,pg_temp.aid('reader'),'Synthetic',gen_random_uuid());end if;
    v:=(pg_temp.as_role('owner',pg_temp.call_save(g,null,gen_random_uuid(),jsonb_build_object('op','write','input',i,'affirmed','["ride","history","pdf"]'::jsonb,
      'witness',w||jsonb_build_object('galleryId',g,'path',(w->>'path')||idx)) ))#>>'{}')::uuid;
    insert into public.club_history(id,happened_on,title) values(g,'2021-03-01','Paged '||lpad(idx::text,2,'0'));
    if idx<=9 then
      p:=pg_temp.as_role('keeper',pg_temp.place(g,v,null,gen_random_uuid(),h));
      pairs:=pairs||jsonb_build_array(jsonb_build_object('galleryId',g,'ownerVersion',v,'placementVersion',p,'historyId',h));
    end if;
  end loop;
  first_page:=pg_temp.page_for('reader','ride',ride,null);
  assert jsonb_array_length(first_page->'rows')=25;
  tail:=pg_temp.as_role('reader',format('select public.archive_page(''ride'',%L,null,%L,25)',ride,first_page->'next'));
  assert jsonb_array_length(tail->'rows')=5 and tail->'next'='null';
  for f in select value from jsonb_array_elements((first_page->'rows')||(tail->'rows')) loop
    assert f#>>'{ref,galleryId}'>prev and right(f#>>'{ref,galleryId}',2)::integer%2=1;
    prev:=f#>>'{ref,galleryId}';
  end loop;
  assert pg_temp.denied('reader',format('select public.archive_page(''entry'',%L,null,%L,25)',h,first_page->'next'));
  assert pg_temp.denied('reader',format('select public.archive_page(''ride'',%L,null,null,26)',ride));
  assert pg_temp.as_role('keeper',format('select public.archive_check(2021,%L)',pairs)) is null;
  pairs:=pairs-8;
  assert jsonb_array_length(pg_temp.as_role('keeper',format('select public.archive_check(2021,%L)',pairs)))=8;
  assert pg_temp.as_role('keeper',format('select public.archive_check(2021,%L)',jsonb_build_array(pairs->1,pairs->0))) is null;
  assert pg_temp.as_role('keeper',format('select public.archive_check(2022,%L)',pairs)) is null;
  first_page:=pg_temp.as_role('keeper','select public.archive_targets(''Paged'',null,25)');
  tail:=pg_temp.as_role('keeper',format('select public.archive_targets(''Paged'',%L,25)',first_page->'next'));
  assert jsonb_array_length(first_page->'rows')=25 and jsonb_array_length(tail->'rows')=25;
  tail:=pg_temp.as_role('keeper',format('select public.archive_targets(''Paged'',%L,25)',tail->'next'));
  assert jsonb_array_length(tail->'rows')=10 and tail#>>'{rows,9,title}'='Paged 60';
  assert pg_temp.denied('keeper',format('select public.archive_targets(''different'',%L,25)',first_page->'next'));
  assert pg_temp.as_role('keeper','select public.archive_targets(''Paged 60'',null,25)')#>>'{rows,0,title}'='Paged 60';
end $paging$;
rollback to before_paging;
do $test$
declare f jsonb;cmd jsonb;i jsonb:=pg_temp.cases()->'input';w jsonb:=pg_temp.witness();s jsonb;bad jsonb;
  g uuid:=pg_temp.aid('gallery');h uuid:=pg_temp.aid('history');ride uuid:=pg_temp.aid('ride');
  v uuid;pv uuid;v2 uuid;pv2 uuid;c uuid:=gen_random_uuid();kc uuid:=gen_random_uuid();wrong uuid:=gen_random_uuid();
  own jsonb:=jsonb_build_object('scope','own','galleryId',g);r jsonb;e jsonb;o jsonb;pair jsonb;req jsonb;p jsonb;who text;
begin
  for f in select value from jsonb_array_elements(pg_temp.cases()->'vectors') loop
    assert encode(private.archive_bytes(f->'tuple'),'hex')=f->>'hex';
    assert encode(sha256(private.archive_bytes(f->'tuple')),'hex')=f->>'sha256';
  end loop;
  for f in select value from jsonb_array_elements(pg_temp.cases()->'dateCases') loop
    assert private.archive_input(i||jsonb_build_object('date',f->0),'2026-12-04',ride::text)->'date'=f->0;
  end loop;
  for f in select value from jsonb_array_elements(pg_temp.cases()->'invalid') union all select jsonb_build_object('account',repeat('🛵',1001)) loop
    cmd:=jsonb_build_object('op','write','input',i||f,'witness',null,'affirmed','[]'::jsonb);
    assert pg_temp.denied('owner',pg_temp.call_save(g,null,c,cmd)), 'invalid write accepted';
  end loop;
  for who in select unnest(array['anon','reader','keeper']) loop
    assert pg_temp.denied(who,'select input from private.archive_material');
    assert pg_temp.denied(who,'delete from private.archive_placement');
  end loop;
  assert pg_temp.denied('anon',format('select public.archive_detail(%L)',own));
  assert not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private'
    and left(p.proname,8)='archive_' and has_function_privilege('authenticated',p.oid,'execute'));
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
    and left(p.proname,8)='archive_' and p.proname in ('archive_save','archive_place','archive_detail','archive_page','archive_targets','archive_stops','archive_check')
    and has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('anon',p.oid,'execute'))=7;
  assert pg_temp.detail('owner',own)->>'state'='absent';
  cmd:=jsonb_build_object('op','write','input',i,'witness',null,'affirmed','[]'::jsonb);
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,null,c,cmd))#>>'{}')::uuid;
  assert v<>c and pg_temp.detail('owner',own)->'input'=i and pg_temp.detail('owner',own)->>'state'='unbound-private';
  for f in select value from jsonb_array_elements(pg_temp.cases()->'scopeCases') loop
    who:=f->>'role';
    assert (pg_temp.detail(who,own) is not null)=(f->>'own')::boolean;
    pair:=jsonb_build_object('galleryId',g,'ownerVersion',v,'placementVersion',wrong,'historyId',h);
    assert pg_temp.detail(who,pair||'{"scope":"entry"}') is null;
    assert pg_temp.detail(who,jsonb_build_object('scope','offer','galleryId',g,'ownerVersion',v,'placementVersion',null,'historyId',null)) is null;
    assert pg_temp.detail(who,jsonb_build_object('scope','ride','galleryId',g,'ownerVersion',v,'rideId',ride)) is null;
    assert pg_temp.as_role(who,format('select public.archive_check(2021,%L)',jsonb_build_array(pair))) is null;
    assert jsonb_array_length(pg_temp.page_for(who,'offers',null,null)->'rows')=0;
    assert jsonb_array_length(pg_temp.page_for(who,'ride',ride,null)->'rows')=0;
    assert jsonb_array_length(pg_temp.page_for(who,'entry',h,null)->'rows')=0;
    assert pg_temp.denied(who,pg_temp.call_save(g,null,c,cmd))=(who<>'owner');
  end loop;
  req:=jsonb_build_object('galleryId',g,'expected',null,'change',c,'command',cmd);
  assert pg_temp.detail('owner',own,req)#>>'{receipt,status}'='matched';
  assert pg_temp.detail('owner',own,req||jsonb_build_object('expected',v))#>>'{receipt,status}'='unconfirmed';
  assert pg_temp.denied('owner',pg_temp.call_save(g,v,c,cmd));
  cmd:=jsonb_set(cmd,'{input,account}','"Edited private memory"');
  assert pg_temp.denied('owner',pg_temp.call_save(g,null,c,cmd));
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,gen_random_uuid(),cmd))#>>'{}')::uuid;
  assert pg_temp.detail('owner',own)#>>'{input,account}'='Edited private memory';
  s:=pg_temp.as_role('owner',format('select public.archive_stops(%L)',g))->0;
  assert s->>'name'='Cafe' and s->>'planVersion'='2021-03-01T04:05:06.654321+00:00' and not (s ? 'km');
  assert pg_temp.as_role('keeper',format('select public.archive_stops(%L)',g))='[]';
  i:=i||jsonb_build_object('rideVisible',true,'historyOffer',true,'pdfAllowed',true,'stop',s-array['rideId','name','kind'],'order',7);
  w:=w||jsonb_build_object('stop',s);
  cmd:=jsonb_build_object('op','write','input',i,'witness',w,'affirmed','["ride","history","pdf"]'::jsonb);
  for bad in select value from jsonb_array_elements(jsonb_build_array('{"caption":null}'::jsonb,'{"rideId":null}'::jsonb,'{"rideTitle":"Wrong"}'::jsonb,
    jsonb_build_object('objectKey','["demo-bundled","photo",100,"image/jpeg","one"]'),'{"kind":"video"}'::jsonb,'{"path":"other"}'::jsonb,jsonb_build_object('uploadedBy',wrong),jsonb_build_object('stop',s||'{"name":"New"}'))) loop
    assert pg_temp.denied('owner',pg_temp.call_save(g,v,c,jsonb_set(cmd,'{witness}',w||bad))),'changed witness accepted';
  end loop;
  assert pg_temp.denied('owner',pg_temp.call_save(g,v,c,cmd||'{"affirmed":["history","pdf"]}'));
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,c,cmd))#>>'{}')::uuid;
  o:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';
  assert o->'placementVersion'='null' and o->'historyId'='null';
  pv:=(pg_temp.as_role('keeper',pg_temp.place(g,v,null,kc,h))#>>'{}')::uuid;
  assert pv<>kc and pg_temp.as_role('keeper',pg_temp.place(g,v,null,kc,h))=to_jsonb(pv);
  assert pg_temp.denied('keeper2',pg_temp.place(g,v,null,kc,h));
  pair:=jsonb_build_object('galleryId',g,'ownerVersion',v,'placementVersion',pv,'historyId',h);
  r:=jsonb_build_object('scope','ride','galleryId',g,'ownerVersion',v,'rideId',ride);
  e:=pair||'{"scope":"entry"}';o:=pair||'{"scope":"offer"}';
  req:=jsonb_build_object('galleryId',g,'ownerVersion',v,'expected',null,'change',kc,'historyId',h);
  assert pg_temp.detail('keeper',o,req)#>>'{receipt,status}'='matched' and pg_temp.detail('keeper2',o,req)#>>'{receipt,status}'='unconfirmed';
  for f in select value from jsonb_array_elements(pg_temp.cases()->'scopeCases') loop
    who:=f->>'role';
    assert (pg_temp.detail(who,r) is not null)=(f->>'ride')::boolean,who;
    assert (pg_temp.detail(who,e) is not null)=(f->>'entry')::boolean,who;
    assert (pg_temp.detail(who,o) is not null)=(f->>'offer')::boolean,who;
    assert (pg_temp.as_role(who,format('select public.archive_check(2021,%L)',jsonb_build_array(pair))) is not null)=(f->>'pdf')::boolean,who;
    assert (jsonb_array_length(pg_temp.page_for(who,'offers',null,null)->'rows')>0)=(f->>'offer')::boolean,who;
    assert (jsonb_array_length(pg_temp.page_for(who,'ride',ride,null)->'rows')>0)=(f->>'ride')::boolean,who;
    assert (jsonb_array_length(pg_temp.page_for(who,'entry',h,null)->'rows')>0)=(f->>'entry')::boolean,who;
    assert (jsonb_array_length(pg_temp.page_for(who,'yearbook',null,2021)->'rows')>0)=(f->>'pdf')::boolean,who;
  end loop;
  assert private.archive_keys(pg_temp.detail('reader',e),'scope galleryId ownerVersion placementVersion historyId caption objectKey date time photoCredit source accountKind account narrator');
  assert pg_temp.detail('reader',r||jsonb_build_object('rideId',wrong)) is null;
  assert pg_temp.detail('reader',e||jsonb_build_object('historyId',wrong)) is null;
  assert pg_temp.as_role('keeper',format('select public.archive_check(2021,%L)',jsonb_build_array(pair,pair))) is null;
  assert pg_temp.as_role('reader','select public.archive_check(2021,''[]'')') is null;
  assert pg_temp.as_role('keeper','select public.archive_check(2021,''[]'')')='[]';
  -- Move while the ride permission survives. Reuse the first link UUID only with the new predecessor.
  pv2:=(pg_temp.as_role('keeper',pg_temp.place(g,v,pv,gen_random_uuid(),pg_temp.aid('history2')))#>>'{}')::uuid;
  assert pg_temp.detail('reader',e) is null and pg_temp.detail('keeper',o) is null and pg_temp.detail('reader',r) is not null;
  assert pg_temp.as_role('keeper',format('select public.archive_check(2021,%L)',jsonb_build_array(pair))) is null;
  assert pg_temp.denied('keeper',pg_temp.place(g,v,null,kc,h));
  pv:=(pg_temp.as_role('keeper',pg_temp.place(g,v,pv2,kc,h))#>>'{}')::uuid;
  assert pg_temp.detail('reader',e) is null and pv::text<>pair->>'placementVersion';
  pair:=pair||jsonb_build_object('placementVersion',pv);e:=pair||'{"scope":"entry"}';o:=pair||'{"scope":"offer"}';
  update public.ride_plans set stops='[{"name":"New","kind":"coffee"}]',updated_at=clock_timestamp() where ride_id=ride;
  assert pg_temp.detail('reader',r)->'stop'='null';
  assert pg_temp.detail('owner',own)#>'{witness,stop}'='null';
  assert pg_temp.denied('keeper',pg_temp.place(g,v,pv,gen_random_uuid(),pg_temp.aid('history2')));
  v2:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,wrong,'{"op":"reduce","remove":["pdf"]}'))#>>'{}')::uuid;
  assert pg_temp.detail('reader',e) is null and pg_temp.detail('reader',r) is null and pg_temp.detail('keeper',o) is null;
  assert pg_temp.page_for('keeper','yearbook',null,2021)->'rows'='[]';
  p:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';pv2:=(p->>'placementVersion')::uuid;
  assert pv2<>pv and p->>'historyId'=h::text;
  assert pg_temp.detail('reader',p||'{"scope":"entry"}')->>'account'='A private memory';
  assert pg_temp.detail('keeper',p,req)#>>'{receipt,status}'='unconfirmed';
  assert (select kind='owner-carry' and change_id is null and expected=pv and octet_length(digest)=32 from private.archive_placement where gallery_id=g);
  assert pg_temp.denied('keeper',pg_temp.place(g,v2,pv,pv2,h));
  -- Independent ride withdrawal preserves the History link. Restore the reviewed plan only for a subsequent positive link.
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,v2,c,'{"op":"reduce","remove":["ride"]}'))#>>'{}')::uuid;
  assert pg_temp.page_for('reader','ride',ride,null)->'rows'='[]' and jsonb_array_length(pg_temp.page_for('reader','entry',h,null)->'rows')=1;
  p:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';pv:=(p->>'placementVersion')::uuid;
  pv2:=(pg_temp.as_role('keeper',pg_temp.place(g,v,pv,kc,null))#>>'{}')::uuid;
  assert pg_temp.as_role('keeper',pg_temp.place(g,v,pv,kc,null))=to_jsonb(pv2);
  p:=pg_temp.page_for('keeper','offers',null,null)#>'{rows,0,ref}';
  assert p->'historyId'='null' and p->>'placementVersion'=pv2::text;
  assert pg_temp.detail('keeper',p) is not null and pg_temp.page_for('reader','entry',h,null)->'rows'='[]';
  update public.ride_plans set stops='[{"name":"Cafe","kind":"coffee"}]',updated_at='2021-03-01T04:05:06.654321Z' where ride_id=ride;
  pv:=(pg_temp.as_role('keeper',pg_temp.place(g,v,pv2,gen_random_uuid(),pg_temp.aid('history2')))#>>'{}')::uuid;
  assert pg_temp.page_for('reader','entry',h,null)->'rows'='[]' and jsonb_array_length(pg_temp.page_for('reader','entry',pg_temp.aid('history2'),null)->'rows')=1;
  update public.club_history set archived_at=now() where id=pg_temp.aid('history2');
  assert pg_temp.page_for('reader','entry',pg_temp.aid('history2'),null)->'rows'='[]';
  delete from public.rides where id=ride;
  assert pg_temp.detail('owner',own)->'input'='null' and pg_temp.detail('owner',own)->'witness'='null'
    and pg_temp.detail('owner',own)#>'{controls,historyOffer}'='true';
  v2:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,kc,'{"op":"reduce","remove":["history"]}'))#>>'{}')::uuid;
  assert (select input->'historyOffer'='false' and input->'pdfAllowed'='false' and witness=w from private.archive_material where gallery_id=g);
  cmd:=jsonb_build_object('op','write','input',pg_temp.cases()->'input','witness',null,'affirmed','[]'::jsonb);
  assert pg_temp.denied('owner',pg_temp.call_save(g,v2,c,cmd));
  v:=(pg_temp.as_role('owner',pg_temp.call_save(g,v2,c,'{"op":"clear"}'))#>>'{}')::uuid;
  assert pg_temp.as_role('owner',pg_temp.call_save(g,v2,c,'{"op":"clear"}'))=to_jsonb(v);
  assert pg_temp.detail('owner',own)->>'state'='cleared' and (select input is null and witness is null from private.archive_material where gallery_id=g);
  assert pg_temp.denied('owner',pg_temp.call_save(g,null,kc,cmd));
  cmd:=jsonb_set(cmd,'{input,account}','"Only new words"');
  v2:=(pg_temp.as_role('owner',pg_temp.call_save(g,v,kc,cmd))#>>'{}')::uuid;
  assert pg_temp.detail('owner',own)#>>'{input,account}'='Only new words';
  assert pg_temp.detail('owner',own,req)#>>'{receipt,status}'='unconfirmed';
  assert pg_temp.detail('reader',r) is null;
  assert pg_temp.denied('owner',pg_temp.call_save(g,v2,kc,'{"op":"clear"}'));
  perform pg_temp.as_role('owner',format('select to_jsonb(public.remove_gallery_item(%L)::text)',g));
  assert pg_temp.detail('owner',own) is null;
  assert not exists(select 1 from private.archive_material where gallery_id=g) and not exists(select 1 from private.archive_placement where gallery_id=g);
end $test$;
rollback;
\endif
\endif
