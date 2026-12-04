\set ON_ERROR_STOP 1
\if :{?upgrade_seed}
-- These accounts exercise the original Save and auth erasure before the new migration.
insert into auth.users(id,email,email_confirmed_at)
select ('d0800000-0000-0000-0000-00000000000'||i)::uuid,'upgrade'||i||'@example.invalid',now()
from generate_series(1,5) i;
insert into public.members(id,full_name,chapter_id,status,approval)
select id,'Synthetic upgrade member',(select id from public.chapters where slug='west'),'full','approved'
from auth.users where id::text like 'd0800000-0000-0000-0000-00000000000_';
insert into public.routes(id,name,gpx) values ('d0800000-0000-0000-0000-000000000010','Upgrade route','<gpx/>');
set role authenticated;
do $$begin
  for i in 1..5 loop
    perform set_config('request.jwt.claim.sub','d0800000-0000-0000-0000-00000000000'||i,false);
    perform public.set_member_bookmark('route','d0800000-0000-0000-0000-000000000010',true);
  end loop;
end$$;
select set_config('request.jwt.claim.sub','d0800000-0000-0000-0000-000000000004',false);
select public.delete_my_account();
reset role;
update public.members set approval='pending' where id='d0800000-0000-0000-0000-000000000003';
-- Each half of the cleanup predicate, on its own, must preserve a legacy reference.
update public.members set account_deleted_on=current_date where id='d0800000-0000-0000-0000-000000000005';
insert into public.members(id,full_name,chapter_id,status,approval) values
  ('d0800000-0000-0000-0000-000000000006','Unclaimed synthetic member',
   (select id from public.chapters where slug='west'),'full','pending');
insert into public.member_saved_items(member_id,kind,target_id) values
  ('d0800000-0000-0000-0000-000000000006','route','d0800000-0000-0000-0000-000000000010');
update public.member_saved_items set saved_at='2020-01-02 03:04:05+00' where target_id='d0800000-0000-0000-0000-000000000010';
do $$begin
  assert (select count(*)=6 from public.member_saved_items where target_id='d0800000-0000-0000-0000-000000000010');
  assert exists(select from public.members where id='d0800000-0000-0000-0000-000000000004' and account_deleted_on is not null);
  assert not exists(select from auth.users where id='d0800000-0000-0000-0000-000000000004');
end$$;
\quit
\endif
\if :{?upgrade_check}
do $$declare r record; shown jsonb; idx jsonb;
begin
  assert (select count(*)=5 and count(distinct instance_id)=5 and bool_and(saved_at='2020-01-02 03:04:05+00')
    from public.member_saved_items where target_id='d0800000-0000-0000-0000-000000000010');
  assert not exists(select from public.member_saved_items where member_id='d0800000-0000-0000-0000-000000000004');
  assert exists(select from public.members where id='d0800000-0000-0000-0000-000000000004' and account_deleted_on is not null);
  assert exists(select from public.member_saved_items where member_id='d0800000-0000-0000-0000-000000000003');
  assert exists(select from public.member_saved_items b join auth.users u on u.id=b.member_id
    join public.members m on m.id=u.id where m.id='d0800000-0000-0000-0000-000000000005' and m.account_deleted_on is not null);
  assert exists(select from public.member_saved_items b join public.members m on m.id=b.member_id
    where m.id='d0800000-0000-0000-0000-000000000006' and m.account_deleted_on is null and not exists(select from auth.users u where u.id=m.id));
  assert not exists(select from private.saved_collections) and not exists(select from private.saved_collection_items);
  assert exists(select from public.routes where id='d0800000-0000-0000-0000-000000000010' and name='Upgrade route');
  for r in select * from public.member_saved_items where member_id in
    ('d0800000-0000-0000-0000-000000000001','d0800000-0000-0000-0000-000000000002') loop
    perform set_config('request.jwt.claim.sub',r.member_id::text,true); set local role authenticated;
    shown:=public.member_bookmarks(); idx:=public.member_saved_collections();
    assert jsonb_array_length(shown)=1 and shown->0->>'instance_id'=r.instance_id::text and
      (shown->0->>'saved_at')::timestamptz=r.saved_at and shown->0->'target'->>'title'='Upgrade route';
    assert idx=jsonb_build_object('collections','[]'::jsonb,'links','[]'::jsonb,'refs',jsonb_build_array(
      jsonb_build_object('kind','route','targetId',r.target_id,'instanceId',r.instance_id)));
    reset role;
  end loop;
  assert to_regprocedure('public.member_bookmark_target(text,uuid)') is not null and
    to_regprocedure('public.set_member_bookmark(text,uuid,boolean)') is not null and
    to_regprocedure('public.member_bookmark_content(text,uuid,uuid)') is not null and
    to_regprocedure('public.bookmark_source_media(text,uuid)') is not null;
end$$;
\echo SAVED COLLECTIONS POPULATED UPGRADE PASSED
\quit
\endif

begin;
set local plpgsql.check_asserts=on;
insert into auth.users(id,email,email_confirmed_at) values ('d0810000-0000-0000-0000-000000000001','saved@example.invalid',now());
insert into public.members(id,chapter_id,full_name,status,approval) values
  ('d0810000-0000-0000-0000-000000000001',(select id from public.chapters where slug='west'),'Collection owner','full','approved');
insert into public.routes(id,name,gpx) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Saved source','<gpx/>');
set local role authenticated;
set local request.jwt.claim.sub='d0810000-0000-0000-0000-000000000001';
select public.set_member_bookmark('route','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
do $$begin
  assert public.member_bookmarks()->0 ? 'instance_id', 'ordinary Saved must supply its immutable instance';
  assert public.member_saved_collections()->'refs'->0->>'instanceId'=public.member_bookmarks()->0->>'instance_id';
end$$;
reset role;

-- These helpers invoke the real RPC as the caller. Preserve the raw SQLSTATE and message.
create function pg_temp.error_pair(stmt text) returns text language plpgsql as $$
begin
  execute stmt; return null;
exception when others then return sqlstate||'/'||sqlerrm;
end$$;
create function pg_temp.command(base jsonb, fields jsonb) returns jsonb language sql as $$
  select base||jsonb_build_object('requestId',gen_random_uuid())||fields;
$$;

do $$declare rel text; perm text; role_name text; sig text; ns text; stmt text;
begin
  foreach role_name in array array['anon','authenticated'] loop
    foreach rel in array array['private.saved_collections','private.saved_collection_items','private.saved_collection_receipts'] loop
      assert (select relrowsecurity from pg_class where oid=rel::regclass);
      assert not exists(select from pg_policy where polrelid=rel::regclass);
      foreach perm in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
        assert not has_table_privilege(role_name,rel,perm),role_name||' '||rel||' '||perm;
      end loop;
      execute format('set local role %I',role_name);
      foreach stmt in array array['select * from '||rel,'insert into '||rel||' default values',
        'update '||rel||' set owner_id=owner_id','delete from '||rel] loop
        assert pg_temp.error_pair(stmt) like '42501/%',stmt;
      end loop;
      reset role;
    end loop;
    foreach sig in array array['saved_collection_owner()','erase_saved_bookmarks()','saved_collection_name_valid(text)',
       'saved_collection_preimage(jsonb)','saved_collection_uuid(jsonb)','saved_collection_receipt(uuid,jsonb,bytea)'] loop
      assert not has_function_privilege(role_name,'private.'||sig,'EXECUTE');
    end loop;
    execute format('set local role %I',role_name);
    assert pg_temp.error_pair('select private.saved_collection_preimage(null)') like '42501/%';
    reset role;
    assert not has_any_column_privilege(role_name,'public.member_saved_items','SELECT,INSERT,UPDATE,REFERENCES');
  end loop;
  foreach sig in array array['member_saved_collections()','apply_saved_collection(jsonb)','check_saved_collection(jsonb)'] loop
    foreach ns in array array['private','public'] loop
      assert has_function_privilege('authenticated',ns||'.'||sig,'EXECUTE');
      assert not has_function_privilege('anon',ns||'.'||sig,'EXECUTE');
      assert not has_function_privilege('service_role',ns||'.'||sig,'EXECUTE');
      assert (select prosecdef=(ns='private') and 'search_path=""'=any(proconfig)
        from pg_proc where oid=(ns||'.'||sig)::regprocedure);
      stmt:='select '||ns||'.'||replace(sig,'jsonb','''{}''::jsonb');
      set local role anon;
      assert pg_temp.error_pair(stmt) like '42501/%';
      reset role;
      set local role authenticated;
      perform set_config('request.jwt.claim.sub','',true);
      assert pg_temp.error_pair(stmt)='P0001/D08_ACCOUNT',stmt;
      reset role;
    end loop;
  end loop;
end$$;

insert into auth.users(id,email,email_confirmed_at) values ('d0810000-0000-0000-0000-000000000002','peer@example.invalid',now());
insert into public.members(id,chapter_id,full_name,status,approval) values
  ('d0810000-0000-0000-0000-000000000002',(select id from public.chapters where slug='west'),'Collection peer','full','approved');
-- Filing another member's media can never change its uploader, caption, consent, path or Storage access.
insert into public.gallery_items(id,uploaded_by,kind,path,width,height,caption,website_ok)
values('d0810000-0000-0000-0000-000000000010','d0810000-0000-0000-0000-000000000002',
  'photo','gallery/saved-collection-fixture.jpg',800,600,'Private gallery caption',false);
do $$declare
  owner uuid:='d0810000-0000-0000-0000-000000000001'; media uuid:='d0810000-0000-0000-0000-000000000010';
  coll uuid:=gen_random_uuid(); src jsonb; original_target jsonb; allowed_before boolean; token uuid; state jsonb;
begin
  select to_jsonb(g) into src from public.gallery_items g where id=media;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  allowed_before:=private.can_read_gallery_file(src->>'path',src->>'uploaded_by');
  perform public.set_member_bookmark('gallery_media',media,true);
  original_target:=public.member_bookmark_target('gallery_media',media);
  assert original_target->>'excerpt'='Private gallery caption';
  select (r->>'instanceId')::uuid into strict token from jsonb_array_elements(public.member_saved_collections()->'refs') r
    where r->>'kind'='gallery_media' and r->>'targetId'=media::text;
  perform public.apply_saved_collection(jsonb_build_object('op','create','requestId',coll,'collectionId',coll,'name','Media'));
  perform public.apply_saved_collection(jsonb_build_object('op','setItem','requestId',gen_random_uuid(),'collectionId',coll,
    'expectedRevision',1,'ref',jsonb_build_object('kind','gallery_media','targetId',media),'present',true,'instanceId',token));
  state:=public.member_saved_collections();
  assert state->'links'=jsonb_build_array(jsonb_build_object('kind','gallery_media','targetId',media,'collectionId',coll));
  assert position('Private gallery caption' in state::text)=0 and position(src->>'path' in state::text)=0;
  assert public.member_bookmark_target('gallery_media',media)=original_target;
  assert private.can_read_gallery_file(src->>'path',src->>'uploaded_by') is not distinct from allowed_before;
  perform public.apply_saved_collection(jsonb_build_object('op','delete','requestId',gen_random_uuid(),'collectionId',coll,'expectedRevision',2));
  assert public.member_bookmark_target('gallery_media',media)=original_target;
  perform public.set_member_bookmark('gallery_media',media,false);
  reset role;
  assert (select to_jsonb(g)=src from public.gallery_items g where id=media);
end$$;

do $$declare
  owner uuid:='d0810000-0000-0000-0000-000000000001'; peer uuid:='d0810000-0000-0000-0000-000000000002';
  target uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; coll uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid();
  create_cmd jsonb:=jsonb_build_object('op','create','collectionId',coll,'requestId',coll,'name','Road');
  second_create jsonb:=create_cmd||jsonb_build_object('collectionId',second_id,'requestId',second_id,'name','road');
  ref jsonb:=jsonb_build_object('kind','route','targetId',target); add_cmd jsonb; cmd jsonb; remove_cmd jsonb;
  del jsonb; old_instance uuid; new_instance uuid; old_time timestamptz; peer_state jsonb; peer_source jsonb; idx jsonb;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform public.set_member_bookmark('route',target,true);
  perform public.apply_saved_collection(create_cmd);
  peer_state:=public.member_saved_collections(); peer_source:=public.member_bookmarks();
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform public.apply_saved_collection(create_cmd);
  perform public.apply_saved_collection(second_create);
  cmd:=jsonb_build_object('op','create','requestId',gen_random_uuid(),'name','  Road  ');
  cmd:=cmd||jsonb_build_object('collectionId',cmd->'requestId');
  assert pg_temp.error_pair(format('select public.apply_saved_collection(%L)',cmd))='P0001/D08_NAME_TAKEN';
  assert public.check_saved_collection(cmd)->>'outcome'='unconfirmed';
  -- Distinct Unicode spellings remain distinct; SQL C order compares scalar sequences.
  foreach cmd in array array[to_jsonb(U&'\00E9'::text),to_jsonb(U&'e\0301'::text),to_jsonb(U&'\E000'::text),to_jsonb(U&'\+010000'::text)] loop
    del:=jsonb_build_object('op','create','requestId',gen_random_uuid(),'name',cmd);
    perform public.apply_saved_collection(del||jsonb_build_object('collectionId',del->'requestId'));
  end loop;
  idx:=public.member_saved_collections();
  assert (select array_agg(x->>'name' order by ord) from jsonb_array_elements(idx->'collections') with ordinality t(x,ord))
    =array['Road',U&'e\0301','road',U&'\00E9',U&'\E000',U&'\+010000'];
  for cmd in select x from jsonb_array_elements(idx->'collections') x where x->>'id' not in (coll::text,second_id::text) loop
    perform public.apply_saved_collection(jsonb_build_object('op','delete','requestId',gen_random_uuid(),'collectionId',cmd->'id','expectedRevision',1));
  end loop;
  old_instance:=(public.member_bookmarks()->0->>'instance_id')::uuid;
  old_time:=(public.member_bookmarks()->0->>'saved_at')::timestamptz;
  perform public.set_member_bookmark('route',target,true);
  assert (public.member_bookmarks()->0->>'instance_id')::uuid=old_instance
    and (public.member_bookmarks()->0->>'saved_at')::timestamptz=old_time;
  add_cmd:=pg_temp.command('{}',jsonb_build_object('op','setItem','collectionId',coll,'expectedRevision',1,
    'ref',ref,'present',true,'instanceId',old_instance));
  perform public.apply_saved_collection(add_cmd);
  perform public.apply_saved_collection(pg_temp.command(add_cmd,jsonb_build_object('collectionId',second_id)));
  idx:=public.member_saved_collections();
  assert jsonb_array_length(idx->'links')=2 and jsonb_array_length(idx->'refs')=1;
  assert idx->'collections'->0->>'name'='Road' and idx->'collections'->1->>'name'='road';
  perform public.set_member_bookmark('route',target,false);
  perform public.set_member_bookmark('route',target,true);
  reset role;
  update public.member_saved_items set saved_at=old_time where member_id=owner and target_id=target;
  set local role authenticated;
  new_instance:=(public.member_bookmarks()->0->>'instance_id')::uuid;
  assert old_instance<>new_instance and (public.member_bookmarks()->0->>'saved_at')::timestamptz=old_time;
  assert public.apply_saved_collection(add_cmd)->>'outcome'='applied';
  assert public.member_saved_collections()->'links'='[]'::jsonb;
  cmd:=pg_temp.command(add_cmd,'{"expectedRevision":2}');
  assert pg_temp.error_pair(format('select public.apply_saved_collection(%L)',cmd))='P0001/D08_NO_ITEM';
  assert public.check_saved_collection(cmd)->>'outcome'='unconfirmed';

  -- A real increment may reach INT_MAX. At the ceiling every satisfied desired state is accepted.
  reset role;
  update private.saved_collections set revision=2147483646 where owner_id=owner and id=coll;
  set local role authenticated;
  cmd:=pg_temp.command(add_cmd,jsonb_build_object('expectedRevision',2147483646,'instanceId',new_instance));
  perform public.apply_saved_collection(cmd);
  cmd:=pg_temp.command(cmd,'{"expectedRevision":2147483647}');
  perform public.apply_saved_collection(cmd);
  assert public.check_saved_collection(cmd)->>'outcome'='applied';
  cmd:=pg_temp.command('{}',jsonb_build_object('op','rename','collectionId',coll,'expectedRevision',2147483647,'name','Road'));
  perform public.apply_saved_collection(cmd);
  assert public.check_saved_collection(cmd)->>'outcome'='applied';
  remove_cmd:=pg_temp.command(add_cmd,'{"present":false,"instanceId":null,"expectedRevision":2147483647}');
  cmd:=pg_temp.command(cmd,'{"name":"Changed"}');
  foreach cmd in array array[cmd,remove_cmd] loop
    assert pg_temp.error_pair(format('select public.apply_saved_collection(%L)',cmd))='P0001/D08_REV_LIMIT';
    assert public.check_saved_collection(cmd)->>'outcome'='unconfirmed';
  end loop;
  assert jsonb_array_length(public.member_saved_collections()->'links')=1;
  cmd:=pg_temp.command(remove_cmd,jsonb_build_object('ref',jsonb_build_object('kind','route','targetId',gen_random_uuid())));
  perform public.apply_saved_collection(cmd);
  assert public.check_saved_collection(cmd)->>'outcome'='applied';
  assert public.member_saved_collections()->'collections'->0->>'revision'='2147483647';

  -- Also try adding the current instance with no link at the ceiling.
  reset role;
  update private.saved_collections set revision=2147483647 where owner_id=owner and id=second_id;
  set local role authenticated;
  cmd:=pg_temp.command(add_cmd,jsonb_build_object('expectedRevision',2147483647,'collectionId',second_id,'instanceId',new_instance));
  assert pg_temp.error_pair(format('select public.apply_saved_collection(%L)',cmd))='P0001/D08_REV_LIMIT';
  assert public.check_saved_collection(cmd)->>'outcome'='unconfirmed';
  del:=pg_temp.command('{}',jsonb_build_object('op','delete','collectionId',coll,'expectedRevision',2147483647));
  perform public.apply_saved_collection(del);
  assert public.check_saved_collection(del)->>'outcome'='applied';
  assert jsonb_array_length(public.member_bookmarks())=1 and public.member_saved_collections()->'links'='[]'::jsonb;
  assert public.apply_saved_collection(create_cmd)->>'outcome'='applied';
  assert jsonb_array_length(public.member_saved_collections()->'collections')=1;

  -- The index/receipts are private even when owner and peer use identical IDs and labels.
  perform set_config('request.jwt.claim.sub','',true);
  assert pg_temp.error_pair('select public.member_saved_collections()')='P0001/D08_ACCOUNT';
  perform set_config('request.jwt.claim.sub',peer::text,true);
  assert public.member_saved_collections()=peer_state and public.member_bookmarks()=peer_source;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  reset role;
  update auth.users set is_anonymous=true where id=owner;
  set local role authenticated;
  assert pg_temp.error_pair('select public.member_saved_collections()')='P0001/D08_ACCOUNT';
  assert pg_temp.error_pair(format('select public.check_saved_collection(%L)',create_cmd))='P0001/D08_ACCOUNT';
  assert pg_temp.error_pair(format('select public.apply_saved_collection(%L)',create_cmd))='P0001/D08_ACCOUNT';
  reset role;
  update auth.users set is_anonymous=false where id=owner;
  update private.saved_collections set revision=3 where owner_id=owner and id=second_id;
  set local role authenticated;
  perform public.apply_saved_collection(pg_temp.command(add_cmd,jsonb_build_object('expectedRevision',3,'collectionId',second_id,'instanceId',new_instance)));
  perform public.delete_my_account();
  reset role;
  assert not exists(select from auth.users where id=owner) and exists(select from public.members where id=owner and account_deleted_on is not null);
  assert not exists(select from public.member_saved_items where member_id=owner)
    and not exists(select from private.saved_collections where owner_id=owner)
    and not exists(select from private.saved_collection_items where owner_id=owner)
    and not exists(select from private.saved_collection_receipts where owner_id=owner);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',peer::text,true);
  assert public.member_saved_collections()=peer_state and public.member_bookmarks()=peer_source;
  reset role;
end$$;
rollback;
\echo SAVED COLLECTIONS SQL PASSED
