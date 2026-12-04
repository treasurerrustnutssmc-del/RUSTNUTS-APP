-- Personal filing over existing Saved references. The source resolver remains authoritative.
alter table public.member_saved_items add column instance_id uuid not null default gen_random_uuid();
create unique index member_saved_items_instance on public.member_saved_items(instance_id);

create function private.saved_collection_name_valid(p_name text)
returns boolean language sql immutable strict set search_path='' as $$
  select p_name collate "C" = private.trim_like_app(p_name)
    and char_length(p_name) between 1 and 60
    and p_name collate "C" !~ U&'[\0001-\001f\007f-\009f\2028\2029]';
$$;

create table private.saved_collections (
  owner_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  name text collate "C" not null check (private.saved_collection_name_valid(name)),
  revision integer not null default 1 check (revision >= 1),
  primary key(owner_id,id),
  unique(owner_id,name)
);
create table private.saved_collection_items (
  owner_id uuid not null,
  collection_id uuid not null,
  kind text not null,
  target_id uuid not null,
  primary key(owner_id,collection_id,kind,target_id),
  foreign key(owner_id,collection_id) references private.saved_collections(owner_id,id) on delete cascade,
  foreign key(owner_id,kind,target_id) references public.member_saved_items(member_id,kind,target_id) on delete cascade
);
create index saved_collection_items_bookmark on private.saved_collection_items(owner_id,kind,target_id);
create table private.saved_collection_receipts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  payload_hash bytea not null check (octet_length(payload_hash)=32),
  primary key(owner_id,request_id)
);
alter table private.saved_collections enable row level security;
alter table private.saved_collection_items enable row level security;
alter table private.saved_collection_receipts enable row level security;
revoke all on private.saved_collections,private.saved_collection_items,private.saved_collection_receipts
  from public,anon,authenticated,service_role;

-- The roster survives auth erasure. Existing FK cascades retire links when a base save is removed.
create function private.erase_saved_bookmarks() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.member_saved_items where member_id=new.id;
  return new;
end $$;
create trigger erase_saved_bookmarks after update of account_deleted_on on public.members
  for each row when (old.account_deleted_on is null and new.account_deleted_on is not null)
  execute function private.erase_saved_bookmarks();

delete from public.member_saved_items b using public.members m
where m.id=b.member_id and m.account_deleted_on is not null and not exists(select from auth.users u where u.id=m.id);

create or replace function public.set_member_bookmark(p_kind text,p_target uuid,p_saved boolean)
returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if p_kind is null or p_kind not in ('route','message','document','listing','gallery_media','chat_media') or p_target is null
    then raise exception 'Choose an item to save.'; end if;
  if p_saved is null then raise exception 'Choose whether to save this item.'; end if;
  if not p_saved then
    delete from public.member_saved_items where member_id=me and kind=p_kind and target_id=p_target;
    return;
  end if;

  perform 1 from auth.users where id=me and not is_anonymous for key share;
  if not found then raise exception 'Only approved members can do that.'; end if;
  perform 1 from public.members where id=me and account_deleted_on is null for share;
  if not found or not private.is_chat_user() then raise exception 'Only approved members can do that.'; end if;
  if private.bookmark_target(p_kind,p_target) is null then raise exception 'That item is unavailable.'; end if;
  insert into public.member_saved_items(member_id,kind,target_id) values(me,p_kind,p_target)
    on conflict(member_id,kind,target_id) do nothing;
end $$;

create or replace function public.member_bookmarks()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind',b.kind,'target_id',b.target_id,'saved_at',b.saved_at,
    'target',private.bookmark_target(b.kind,b.target_id),'instance_id',b.instance_id)
    order by b.saved_at desc,b.kind,b.target_id),'[]'::jsonb)
  from public.member_saved_items b where b.member_id=auth.uid() and private.is_chat_user();
$$;

create function private.saved_collection_uuid(p_value jsonb)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(p_value)='string' and (p_value #>> '{}') collate "C" ~
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and length(p_value #>> '{}')=36,false);
$$;

-- Validate the exact wire variant before casting; D08/1 hashes framed UTF-8, independent of JSON spelling.
create function private.saved_collection_preimage(p_command jsonb)
returns bytea language plpgsql immutable set search_path='' as $$
declare
  op text:=p_command->>'op'; req text:=p_command->>'requestId'; coll text:=p_command->>'collectionId';
  keys text[]:=array['op','requestId','collectionId']; tokens text[]:=array['D08/1',op,req,coll];
  rev numeric; cleaned text; ref jsonb:=p_command->'ref'; present jsonb:=p_command->'present';
begin
  if jsonb_typeof(p_command) is distinct from 'object' or not private.saved_collection_uuid(p_command->'requestId')
     or not private.saved_collection_uuid(p_command->'collectionId') then raise exception 'D08_BAD_COMMAND'; end if;
  case op
    when 'create' then keys:=keys||array['name'];
    when 'rename' then keys:=keys||array['expectedRevision','name'];
    when 'delete' then keys:=keys||array['expectedRevision'];
    when 'setItem' then keys:=keys||array['expectedRevision','ref','present','instanceId'];
    else raise exception 'D08_BAD_COMMAND';
  end case;
  if not (p_command ?& keys) or (p_command-keys)<>'{}'::jsonb then raise exception 'D08_BAD_COMMAND'; end if;
  if op='create' then
    if req<>coll then raise exception 'D08_BAD_COMMAND'; end if;
  else
    if jsonb_typeof(p_command->'expectedRevision')<>'number' then raise exception 'D08_BAD_COMMAND'; end if;
    rev:=(p_command->>'expectedRevision')::numeric;
    if rev<>trunc(rev) or rev<1 or rev>2147483647 then raise exception 'D08_BAD_COMMAND'; end if;
    tokens:=array_append(tokens,rev::integer::text);
  end if;
  if op in ('create','rename') then
    if jsonb_typeof(p_command->'name')<>'string' then raise exception 'D08_BAD_COMMAND'; end if;
    cleaned:=private.trim_like_app(p_command->>'name');
    if not private.saved_collection_name_valid(cleaned) then raise exception 'D08_NAME'; end if;
    tokens:=array_append(tokens,cleaned);
  elsif op='setItem' then
    if jsonb_typeof(ref)<>'object' then raise exception 'D08_BAD_COMMAND'; end if;
    if not (ref ?& array['kind','targetId']) or (ref-array['kind','targetId'])<>'{}'::jsonb
      or jsonb_typeof(ref->'kind')<>'string' or ref->>'kind' not in ('route','message','document','listing','gallery_media','chat_media')
      or not private.saved_collection_uuid(ref->'targetId') or jsonb_typeof(present)<>'boolean'
      or (present='true'::jsonb and not private.saved_collection_uuid(p_command->'instanceId'))
      or (present='false'::jsonb and p_command->'instanceId'<>'null'::jsonb)
      then raise exception 'D08_BAD_COMMAND'; end if;
    tokens:=tokens||array[ref->>'kind',ref->>'targetId',case when present='true'::jsonb then '1' else '0' end,
      coalesce(p_command->>'instanceId','-')];
  end if;
  return (select string_agg(convert_to(octet_length(convert_to(token,'UTF8'))::text||':'||token||',','UTF8'),
    ''::bytea order by ord) from unnest(tokens) with ordinality t(token,ord));
end $$;

create function private.saved_collection_owner() returns uuid
language plpgsql stable set search_path='' as $$
declare me uuid:=auth.uid();
begin
  if not exists(select from auth.users u join public.members m on m.id=u.id where u.id=me and not u.is_anonymous
    and m.account_deleted_on is null) or not private.is_chat_user() then raise exception 'D08_ACCOUNT'; end if;
  return me;
end $$;

create function private.member_saved_collections() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=private.saved_collection_owner();
begin
  return (select jsonb_build_object(
    'collections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'revision',revision) order by name,id)
      from private.saved_collections where owner_id=me),'[]'::jsonb),
    'links',coalesce((select jsonb_agg(jsonb_build_object('collectionId',collection_id,'kind',kind,'targetId',target_id)
      order by collection_id,kind,target_id) from private.saved_collection_items where owner_id=me),'[]'::jsonb),
    'refs',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'targetId',target_id,'instanceId',instance_id)
      order by kind,target_id) from public.member_saved_items where member_id=me),'[]'::jsonb)));
end $$;

-- Returns historical acceptance. An absent receipt never inspects the current collection or source.
create function private.saved_collection_receipt(p_owner uuid,p_command jsonb,p_hash bytea) returns jsonb
language plpgsql stable set search_path='' as $$
declare stored bytea;
begin
  select payload_hash into stored from private.saved_collection_receipts
    where owner_id=p_owner and request_id=(p_command->>'requestId')::uuid;
  if found and stored<>p_hash then raise exception 'D08_KEY_REUSED'; end if;
  return jsonb_build_object('requestId',p_command->>'requestId','collectionId',p_command->>'collectionId',
    'outcome',case when found then 'applied' else 'unconfirmed' end);
end $$;

create function private.check_saved_collection(p_command jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=private.saved_collection_owner();
begin
  return private.saved_collection_receipt(me,p_command,sha256(private.saved_collection_preimage(p_command)));
end $$;

create function private.apply_saved_collection(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid(); payload bytea; reply jsonb; coll uuid; current_row private.saved_collections%rowtype;
  op text:=p_command->>'op'; cleaned text; item_kind text:=p_command#>>'{ref,kind}'; target uuid; changed boolean:=false;
begin
  perform 1 from auth.users where id=me and not is_anonymous for key share;
  if not found then raise exception 'D08_ACCOUNT'; end if;
  perform 1 from public.members where id=me and account_deleted_on is null for no key update;
  if not found or not private.is_chat_user() then raise exception 'D08_ACCOUNT'; end if;

  payload:=sha256(private.saved_collection_preimage(p_command));
  reply:=private.saved_collection_receipt(me,p_command,payload);
  if reply->>'outcome'='applied' then return reply; end if;
  coll:=(p_command->>'collectionId')::uuid;
  cleaned:=private.trim_like_app(p_command->>'name');
  if op<>'create' then
    select * into current_row from private.saved_collections where owner_id=me and id=coll for update;
    if not found then raise exception 'D08_NO_COLLECTION'; end if;
    if current_row.revision<>(p_command->>'expectedRevision')::numeric then raise exception 'D08_STALE'; end if;
  end if;
  if op in ('create','rename') and exists(select from private.saved_collections
     where owner_id=me and name=cleaned and id<>coll) then raise exception 'D08_NAME_TAKEN'; end if;
  case op
    when 'create' then
      insert into private.saved_collections(owner_id,id,name) values(me,coll,cleaned);
    when 'delete' then
      delete from private.saved_collections where owner_id=me and id=coll;
    when 'rename' then
      changed:=current_row.name collate "C" <> cleaned;
    when 'setItem' then
      target:=(p_command#>>'{ref,targetId}')::uuid;
      if (p_command->>'present')::boolean then
        perform 1 from public.member_saved_items where member_id=me and kind=item_kind and target_id=target
          and instance_id=(p_command->>'instanceId')::uuid for key share;
        if not found or private.bookmark_target(item_kind,target) is null then raise exception 'D08_NO_ITEM'; end if;
        insert into private.saved_collection_items(owner_id,collection_id,kind,target_id) values(me,coll,item_kind,target)
          on conflict do nothing;
      else
        delete from private.saved_collection_items where owner_id=me and collection_id=coll and kind=item_kind and target_id=target;
      end if;
      changed:=found;
  end case;
  if changed then
    if current_row.revision=2147483647 then raise exception 'D08_REV_LIMIT'; end if;
    update private.saved_collections set name=coalesce(cleaned,name),revision=revision+1 where owner_id=me and id=coll;
  end if;
  insert into private.saved_collection_receipts(owner_id,request_id,payload_hash)
    values(me,(p_command->>'requestId')::uuid,payload);
  return reply||jsonb_build_object('outcome','applied');
end $$;

create function public.member_saved_collections() returns jsonb language sql stable security invoker set search_path='' as $$
  select private.member_saved_collections();
$$;
create function public.check_saved_collection(p_command jsonb) returns jsonb language sql stable security invoker set search_path='' as $$
  select private.check_saved_collection(p_command);
$$;
create function public.apply_saved_collection(p_command jsonb) returns jsonb language sql security invoker set search_path='' as $$
  select private.apply_saved_collection(p_command);
$$;
revoke all on function private.erase_saved_bookmarks(),private.saved_collection_name_valid(text),
  private.saved_collection_uuid(jsonb),private.saved_collection_preimage(jsonb),private.saved_collection_owner(),
  private.saved_collection_receipt(uuid,jsonb,bytea),
  private.member_saved_collections(),private.apply_saved_collection(jsonb),private.check_saved_collection(jsonb),
  public.member_saved_collections(),public.apply_saved_collection(jsonb),public.check_saved_collection(jsonb)
  from public,anon,authenticated,service_role;
grant execute on function private.member_saved_collections(),private.apply_saved_collection(jsonb),private.check_saved_collection(jsonb),
  public.member_saved_collections(),public.apply_saved_collection(jsonb),public.check_saved_collection(jsonb) to authenticated;
