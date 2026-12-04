-- Existing ordinary gallery access, report visibility, erasure and keeper authority govern these records.
create table private.archive_material (
  gallery_id uuid primary key references public.gallery_items(id) on delete cascade,
  version uuid not null, kind text not null check (kind in ('write','reduce','clear')),
  change_id uuid not null, expected uuid, digest bytea not null check (octet_length(digest)=32),
  input jsonb, witness jsonb,
  check ((input is null) = (kind='clear')), check (input is not null or witness is null)
);
create table private.archive_placement (
  gallery_id uuid primary key references private.archive_material(gallery_id) on delete cascade,
  version uuid not null, owner_version uuid not null,
  kind text not null check (kind in ('link','unlink','owner-carry','owner-invalidate')),
  change_id uuid, expected uuid, digest bytea not null check (octet_length(digest)=32),
  history_id uuid references public.club_history(id) on delete cascade,
  check ((change_id is null) = (kind in ('owner-carry','owner-invalidate'))),
  check ((history_id is null) = (kind in ('unlink','owner-invalidate')))
);
create index archive_placement_history on private.archive_placement(history_id,gallery_id) where history_id is not null;
alter table private.archive_material enable row level security;
alter table private.archive_placement enable row level security;
revoke all on private.archive_material,private.archive_placement from public,anon,authenticated,service_role;
create function private.archive_takedown() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from private.archive_material where gallery_id=new.id;
  return null;
end $$;
create trigger archive_gallery_takedown after update of removed_at on public.gallery_items
for each row when (new.removed_at is not null) execute function private.archive_takedown();

create function private.archive_keys(v jsonb,keys text) returns boolean language sql immutable set search_path='' as $$
  select case when jsonb_typeof(v)='object' then
    (select array_agg(k order by k) from jsonb_object_keys(v) k) =
    (select array_agg(k order by k) from unnest(string_to_array(keys,' ')) k) else false end
$$;
create function private.archive_require(ok boolean) returns void language plpgsql immutable set search_path='' as $$
begin
  if ok is not true then raise exception 'Archive details are invalid or no longer available.' using errcode='22023'; end if;
end $$;
-- Typed tuple framing (schema 1). Numbers are canonical base-ten integers.
create function private.archive_bytes(v jsonb) returns bytea language plpgsql immutable strict set search_path='' as $$
declare tag text; payload bytea;
begin
  case jsonb_typeof(v)
    when 'null' then tag:='N';payload:=''::bytea;
    when 'boolean' then tag:='B';payload:=decode(case when v='true' then '01' else '00' end,'hex');
    when 'number' then tag:='I';payload:=convert_to(trim_scale((v#>>'{}')::numeric)::text,'UTF8');
    when 'string' then tag:='S';payload:=convert_to(v#>>'{}','UTF8');
    when 'array' then tag:='A';
      select coalesce(string_agg(private.archive_bytes(e),''::bytea order by n),''::bytea) into payload
      from jsonb_array_elements(v) with ordinality x(e,n);
    else raise exception 'Invalid archive proof tuple.';
  end case;
  return convert_to(tag,'UTF8') || int4send(octet_length(payload)) || payload;
end $$;
create function private.archive_digest(actor uuid,g uuid,ov uuid,k text,c uuid,prev uuid,args jsonb)
returns bytea language sql immutable set search_path='' as $$
  select sha256(private.archive_bytes(jsonb_build_array(1,actor,g,ov,k,c,prev,args)))
$$;
create function private.archive_literal(v jsonb,size_limit integer) returns text language plpgsql immutable set search_path='' as $$
declare t text:=v#>>'{}';
begin
  perform private.archive_require(jsonb_typeof(v) in ('string','null'));
  if t is null then return null; end if;
  perform private.archive_require(t !~ ('['||chr(1)||'-'||chr(31)||chr(127)||'-'||chr(159)||chr(8234)||'-'||chr(8238)||chr(8294)||'-'||chr(8297)||']'));
  t:=nullif(private.trim_like_app(t),'');
  perform private.archive_require(t is null or char_length(t)<=size_limit);
  return t;
end $$;
create function private.archive_scopes(v jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare sorted jsonb;
begin
  perform private.archive_require(jsonb_typeof(v)='array');
  select coalesce(jsonb_agg(s order by n),'[]') into sorted
    from unnest(array['ride','history','pdf']) with ordinality x(s,n) where v @> jsonb_build_array(s);
  perform private.archive_require(jsonb_array_length(sorted)=jsonb_array_length(v));
  return sorted;
end $$;
create function private.archive_instant(v jsonb) returns boolean language sql immutable set search_path='' as $$
  select jsonb_typeof(v)='string' and (v#>>'{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$'
$$;
create function private.archive_index(v jsonb,lo integer,hi integer) returns boolean language sql immutable set search_path='' as $$
  select case when jsonb_typeof(v)='number' then (v#>>'{}')::numeric between lo and hi and trunc((v#>>'{}')::numeric)=(v#>>'{}')::numeric else false end
$$;
create function private.archive_input(i jsonb,today date,ride text) returns jsonb language plpgsql stable set search_path='' as $$
declare d jsonb:=i->'date';s jsonb:=i->'stop';k text:=i->>'accountKind';a text;n text;on_day date;
begin
  perform private.archive_require(private.archive_keys(i,'date time photoCredit source accountKind account narrator rideVisible order stop historyOffer pdfAllowed'));
  if d<>'null' then
    perform private.archive_require(private.archive_keys(d,'on precision') and d->>'on' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
    on_day:=(d->>'on')::date;
    perform private.archive_require(on_day<=today and (d->>'precision'='day' or d->>'precision'='month' and extract(day from on_day)=1
      or d->>'precision'='year' and to_char(on_day,'MMDD')='0101'));
  end if;
  perform private.archive_require(i->'time'='null' or (jsonb_typeof(i->'time')='string' and i->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and d->>'precision'='day'));
  perform private.archive_require(jsonb_typeof(i->'rideVisible')='boolean' and jsonb_typeof(i->'historyOffer')='boolean' and jsonb_typeof(i->'pdfAllowed')='boolean'
    and (i->'rideVisible'='false' or ride is not null) and (i->'pdfAllowed'='false' or i->'historyOffer'='true'));
  perform private.archive_require(i->'order'='null' or (i->'rideVisible'='true' and private.archive_index(i->'order',1,999)));
  perform private.archive_require(s='null' or (i->'rideVisible'='true' and private.archive_keys(s,'planVersion index') and private.archive_instant(s->'planVersion') and private.archive_index(s->'index',0,14)));
  a:=private.archive_literal(i->'account',1000); n:=private.archive_literal(i->'narrator',80);
  perform private.archive_require((k is null or k in ('document','recollection')) and (a is null or k is not null and (n is null or k='recollection')));
  return i || jsonb_build_object('account',a,'accountKind',case when a is not null then k end,'narrator',case when a is not null then n end,
    'source',private.archive_literal(i->'source',160),'photoCredit',private.archive_literal(i->'photoCredit',80));
end $$;
create function private.archive_object_key(v jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare k jsonb;typ text;
begin
  if jsonb_typeof(v)<>'string' or char_length(v#>>'{}') not between 1 and 1024 then return false; end if;
  k:=(v#>>'{}')::jsonb;typ:=k->>0;
  if typ is distinct from 'live' then return false;end if;
  if jsonb_typeof(k)<>'array' then return false; end if;
  return (select '['||string_agg(elem::text,',' order by n)||']' from jsonb_array_elements(k) with ordinality x(elem,n))=v#>>'{}'
    and jsonb_typeof(k->1)='string' and length(k->>1)>0 and jsonb_typeof(k->2)='number' and (k->>2)::numeric between 1 and 9007199254740991
    and trunc((k->>2)::numeric)=(k->>2)::numeric and (k->3='null' or jsonb_typeof(k->3)='string' and lower(k->>3)=k->>3)
    and not exists(select 1 from jsonb_array_elements_text(k) x where x ~* '(https?|blob|file|content|data):')
    and jsonb_array_length(k)=7 and ((k->>4='version' and jsonb_typeof(k->5)='string' and k->>5 ~ '^[A-Za-z0-9_.-]+$' and
       (k->6='null' or jsonb_typeof(k->6)='string' and k->>6 ~ '^"[!#-~]+"$')) or
       (k->>4='strong-etag' and k->5='null' and jsonb_typeof(k->6)='string' and k->>6 ~ '^"[!#-~]+"$'));
exception when invalid_text_representation then return false;
end $$;
create function private.archive_command(c jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare k text:=c->>'op';i jsonb;w jsonb:=c->'witness';s jsonb:=w->'stop';sc jsonb;
begin
  if k='clear' then perform private.archive_require(private.archive_keys(c,'op'));return c; end if;
  if k='reduce' then
    perform private.archive_require(private.archive_keys(c,'op remove'));
    sc:=private.archive_scopes(c->'remove');perform private.archive_require(sc<>'[]');
    return c||jsonb_build_object('remove',sc);
  end if;
  perform private.archive_require(k='write' and private.archive_keys(c,'op input witness affirmed'));
  if w<>'null' then
    perform private.archive_require(private.archive_keys(w,'galleryId uploadedBy kind path postedAt rideId rideTitle caption objectKey stop')
      and w->>'kind'='photo' and jsonb_typeof(w->'galleryId')='string' and jsonb_typeof(w->'uploadedBy')='string' and jsonb_typeof(w->'path')='string'
      and jsonb_typeof(w->'rideId') in ('string','null') and jsonb_typeof(w->'rideTitle') in ('string','null')
      and jsonb_typeof(w->'caption') in ('string','null') and private.archive_instant(w->'postedAt') and private.archive_object_key(w->'objectKey'));
    perform private.archive_require(s='null' or (private.archive_keys(s,'rideId planVersion index name kind') and s->'rideId'=w->'rideId'
      and private.archive_instant(s->'planVersion') and private.archive_index(s->'index',0,14) and jsonb_typeof(s->'name')='string'
      and length(s->>'name')>0 and s->>'kind' in ('fuel','coffee','lunch','regroup','other')));
  end if;
  i:=private.archive_input(c->'input',private.club_date(),w->>'rideId');
  sc:=private.archive_scopes(c->'affirmed');
  perform private.archive_require((sc ? 'ride')=(i->'rideVisible'='true') and (sc ? 'history')=(i->'historyOffer'='true') and (sc ? 'pdf')=(i->'pdfAllowed'='true')
    and (sc='[]' or w<>'null') and (sc='[]' and i->'stop'='null' or i->'stop'=coalesce(nullif(s,'null')-array['rideId','name','kind'],'null'::jsonb)));
  return c||jsonb_build_object('input',i,'affirmed',sc);
end $$;
create function private.archive_operands(c jsonb) returns jsonb language sql immutable set search_path='' as $$
  select case c->>'op' when 'clear' then '[]'::jsonb when 'reduce' then jsonb_build_array(c->'remove') else jsonb_build_array(
    jsonb_build_array(case when i->'date'<>'null' then jsonb_build_array(i#>'{date,on}',i#>'{date,precision}') end,i->'time',i->'photoCredit',
      i->'source',i->'accountKind',i->'account',i->'narrator',i->'rideVisible',i->'order',
      case when i->'stop'<>'null' then jsonb_build_array(i#>'{stop,planVersion}',i#>'{stop,index}') end,i->'historyOffer',i->'pdfAllowed'),
    case when w<>'null' then jsonb_build_array(w->'galleryId',w->'uploadedBy',w->'kind',w->'path',w->'postedAt',w->'rideId',w->'rideTitle',
      w->'caption',w->'objectKey',case when s<>'null' then jsonb_build_array(s->'rideId',s->'planVersion',s->'index',s->'name',s->'kind') end) end,c->'affirmed') end
  from (select c->'input' i,c->'witness' w,c#>'{witness,stop}' s) x
$$;
create function private.archive_source_matches(w jsonb,g public.gallery_items) returns boolean language sql stable set search_path='' set timezone='UTC' as $$
  select w - array['objectKey','stop'] = jsonb_build_object('galleryId',g.id,'uploadedBy',g.uploaded_by,'kind',g.kind,'path',g.path,
    'postedAt',g.created_at,'rideId',g.ride_id,'rideTitle',(select r.title from public.rides r where r.id=g.ride_id),'caption',g.caption)
$$;
create function private.archive_stop_list(ride uuid) returns jsonb language sql stable set search_path='' set timezone='UTC' as $$
  select coalesce(jsonb_agg(jsonb_build_object('rideId',r.ride_id,'planVersion',r.updated_at,'index',n-1,
    'name',s->'name','kind',s->'kind') order by n),'[]')
  from public.ride_plans r cross join lateral jsonb_array_elements(r.stops) with ordinality x(s,n) where r.ride_id=ride
$$;
create function private.archive_stop_matches(w jsonb,g public.gallery_items) returns boolean language sql stable set search_path='' as $$
  select w->'stop'='null' or private.archive_stop_list(g.ride_id) @> jsonb_build_array(w->'stop')
$$;
create function private.archive_lock_source(id uuid,owner_only boolean) returns public.gallery_items language plpgsql set search_path='' as $$
declare actor uuid:=private.gallery_removal_actor(true);g public.gallery_items;
begin
  perform private.gallery_removal_target_lock(id);
  select * into g from public.gallery_items where gallery_items.id=archive_lock_source.id for update;
  perform private.archive_require(g.id is not null and g.kind='photo' and private.can_read_gallery_item(id)
    and (not owner_only or g.uploaded_by=actor));
  return g;
end $$;
create function private.archive_lock_ride(ride uuid,lock_plan boolean) returns void language plpgsql set search_path='' as $$
begin
  -- A concurrent FK SET NULL may already own the ride before taking the gallery lock.
  -- Refuse that review without waiting on the reverse lock order.
  perform 1 from public.rides where id=ride for share nowait;
  if lock_plan then perform 1 from public.ride_plans where ride_id=ride for share nowait;end if;
end $$;

create function public.archive_save(p_gallery uuid,p_expected uuid,p_change uuid,p_command jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare g public.gallery_items:=private.archive_lock_source(p_gallery,true);m private.archive_material;l private.archive_placement;
  c jsonb:=private.archive_command(p_command); k text:=c->>'op';i jsonb;w jsonb;mask jsonb;d bytea;
  issued uuid:=gen_random_uuid();target uuid;auto_kind text;
begin
  perform private.archive_require(p_change is not null);
  select * into m from private.archive_material where gallery_id=p_gallery;
  d:=private.archive_digest(auth.uid(),p_gallery,null,k,p_change,p_expected,private.archive_operands(c));
  if m.change_id=p_change then
    perform private.archive_require(m.kind=k and m.expected is not distinct from p_expected and m.digest=d);
    return m.version;
  end if;
  perform private.archive_require(m.version is not distinct from p_expected);
  if k='write' then
    i:=c->'input';w:=nullif(c->'witness','null');
    perform private.archive_require(coalesce(i->>'account',i->>'photoCredit',i->>'source') is not null
      or (m.kind is distinct from 'clear' and (c->'affirmed'<>'[]' or i->'date'<>'null')));
    if w is null then perform private.archive_require(m.witness is null);
    else
      perform private.archive_lock_ride(g.ride_id,w->'stop'<>'null');
      perform private.archive_require(private.archive_source_matches(w,g) and private.archive_stop_matches(w,g));
      if c->'affirmed'='[]' then
        perform private.archive_require(m.witness=w);
      end if;
    end if;
  elsif k='reduce' then
    perform private.archive_require(m.input is not null);
    i:=m.input;w:=m.witness;mask:=c->'remove';
    if mask ? 'ride' then i:=i||'{"rideVisible":false}';end if;
    if mask ? 'history' then i:=i||'{"historyOffer":false}';end if;
    if mask ? 'pdf' then i:=i||'{"pdfAllowed":false}';end if;
    if private.archive_source_matches(w,g) is not true then i:=i||'{"rideVisible":false,"historyOffer":false}';end if;
    if i->'rideVisible'='false' then i:=i||'{"order":null,"stop":null}';end if;
    if i->'historyOffer'='false' then i:=i||'{"pdfAllowed":false}';end if;
  else perform private.archive_require(m.input is not null);
  end if;
  perform private.archive_require(private.can_read_gallery_item(p_gallery));
  insert into private.archive_material(gallery_id,version,kind,change_id,expected,digest,input,witness)
    values(p_gallery,issued,k,p_change,p_expected,d,i,w)
    on conflict(gallery_id) do update set version=excluded.version,kind=excluded.kind,change_id=excluded.change_id,
      expected=excluded.expected,digest=excluded.digest,input=excluded.input,witness=excluded.witness;
  select * into l from private.archive_placement where gallery_id=p_gallery;
  if l.history_id is not null then
    if k='reduce' and i->'historyOffer'='true' then
      select id into target from public.club_history where id=l.history_id and archived_at is null for share;
    end if;
    auto_kind:=case when target is null then 'owner-invalidate' else 'owner-carry' end;
    update private.archive_placement set version=gen_random_uuid(),owner_version=issued,kind=auto_kind,change_id=null,expected=l.version,
      history_id=target,digest=private.archive_digest(auth.uid(),p_gallery,issued,auto_kind,null,l.version,jsonb_build_array(target))
      where gallery_id=p_gallery;
  end if;
  return issued;
end $$;
create function public.archive_place(p_gallery uuid,p_owner_version uuid,p_expected uuid,p_change uuid,p_history uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare g public.gallery_items:=private.archive_lock_source(p_gallery,false);m private.archive_material;l private.archive_placement;
  k text:=case when p_history is null then 'unlink' else 'link' end;d bytea;issued uuid:=gen_random_uuid();
begin
  select * into m from private.archive_material where gallery_id=p_gallery;
  perform private.archive_require(private.is_any_board() and p_change is not null and m.version=p_owner_version and m.input->'historyOffer'='true');
  select * into l from private.archive_placement where gallery_id=p_gallery;
  -- All keeper actions, including idempotent ones, require a currently readable offer.
  -- Only a new positive link reviews the plan. A changed plan cannot prevent unlinking.
  perform private.archive_lock_ride(g.ride_id,p_history is not null and l.change_id is distinct from p_change and m.witness->'stop'<>'null');
  perform private.archive_require(private.archive_source_matches(m.witness,g));
  d:=private.archive_digest(auth.uid(),p_gallery,p_owner_version,k,p_change,p_expected,jsonb_build_array(p_history));
  if l.change_id=p_change then
    perform private.archive_require(l.kind=k and l.expected is not distinct from p_expected and l.digest=d and
      (p_history is null or exists(select 1 from public.club_history where id=p_history and archived_at is null)));
    return l.version;
  end if;
  perform private.archive_require(l.version is not distinct from p_expected);
  if p_history is not null then
    perform private.archive_require(private.archive_stop_matches(m.witness,g));
    perform 1 from public.club_history where id=p_history and archived_at is null for share;
    perform private.archive_require(found);
  else perform private.archive_require(l.history_id is not null);
  end if;
  perform private.archive_require(private.can_read_gallery_item(p_gallery) and private.is_any_board());
  insert into private.archive_placement(gallery_id,version,owner_version,kind,change_id,expected,digest,history_id)
    values(p_gallery,issued,p_owner_version,k,p_change,p_expected,d,p_history) on conflict(gallery_id) do update set
      version=excluded.version,owner_version=excluded.owner_version,kind=excluded.kind,change_id=excluded.change_id,
      expected=excluded.expected,digest=excluded.digest,history_id=excluded.history_id;
  return issued;
end $$;
create function public.archive_stops(p_gallery uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((select private.archive_stop_list(g.ride_id) from public.gallery_items g where g.id=p_gallery
    and g.kind='photo' and g.uploaded_by=auth.uid() and private.can_read_gallery_item(g.id)),'[]')
$$;

create function public.archive_detail(p_ref jsonb,p_pending jsonb default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare id uuid;scope text:=p_ref->>'scope';g public.gallery_items;m private.archive_material;l private.archive_placement;
  target uuid;result jsonb;shared jsonb;exact_ref jsonb;issued uuid;c jsonb;k text;prev uuid;change uuid;d bytea;
begin
  if jsonb_typeof(p_ref->'galleryId')<>'string' then return null;end if;
  begin id:=(p_ref->>'galleryId')::uuid;exception when invalid_text_representation then return null;end;
  select * into g from public.gallery_items where gallery_items.id=(p_ref->>'galleryId')::uuid and kind='photo' and private.can_read_gallery_item(gallery_items.id);
  if g.id is null then return null;end if;
  select * into m from private.archive_material where gallery_id=id;
  if scope='own' then
    if g.uploaded_by is distinct from auth.uid() or p_ref<>jsonb_build_object('scope','own','galleryId',id) then return null;end if;
    result:=p_ref||jsonb_build_object('ownerVersion',m.version,'state',case when m.version is null then 'absent'
      when m.input is null then 'cleared' when m.witness is null then 'unbound-private' else 'bound' end,
      'controls',case when m.input is not null then jsonb_build_object('rideVisible',m.input->'rideVisible','historyOffer',m.input->'historyOffer','pdfAllowed',m.input->'pdfAllowed') end,
      'input',case when m.witness is null or private.archive_source_matches(m.witness,g) then m.input end,
      'witness',case when private.archive_source_matches(m.witness,g) then m.witness || jsonb_build_object('stop',case when private.archive_stop_matches(m.witness,g) then m.witness->'stop' end) end);
  else
    if m.input is null or private.archive_source_matches(m.witness,g) is not true then return null;end if;
    shared:=(m.input-array['rideVisible','order','stop','historyOffer','pdfAllowed'])||jsonb_build_object('caption',m.witness->'caption','objectKey',m.witness->'objectKey');
    exact_ref:=jsonb_build_object('scope',scope,'galleryId',id,'ownerVersion',m.version);
    if scope='ride' then
      if m.input->'rideVisible'<>'true' or g.ride_id is null or p_ref<>exact_ref||jsonb_build_object('rideId',g.ride_id) then return null;end if;
      result:=p_ref||shared||jsonb_build_object('rideTitle',m.witness->'rideTitle','order',m.input->'order','stop',
        case when m.input->'stop'<>'null' and private.archive_stop_matches(m.witness,g) then m.witness->'stop' end);
    elsif scope in ('offer','entry') then
      select * into l from private.archive_placement where gallery_id=id;
      select h.id into target from public.club_history h where h.id=l.history_id and h.archived_at is null;
      if m.input->'historyOffer'<>'true' or p_ref<>exact_ref||jsonb_build_object('placementVersion',l.version,'historyId',target)
        or (scope='offer' and not private.is_any_board()) or (scope='entry' and (target is null or l.owner_version<>m.version)) then return null;end if;
      result:=p_ref||shared;
    else return null;
    end if;
  end if;
  if p_pending is null then return result;end if;
  if scope not in ('own','offer') then return null;end if;
  begin
    perform private.archive_require(jsonb_typeof(p_pending->'galleryId')='string' and (p_pending->>'galleryId')::uuid=id
      and jsonb_typeof(p_pending->'change')='string' and jsonb_typeof(p_pending->'expected') in ('string','null'));
    change:=(p_pending->>'change')::uuid;prev:=(p_pending->>'expected')::uuid;
    if scope='own' then
      perform private.archive_require(private.archive_keys(p_pending,'galleryId expected change command'));
      c:=private.archive_command(p_pending->'command');k:=c->>'op';
      d:=private.archive_digest(auth.uid(),id,null,k,change,prev,private.archive_operands(c));
      if m.change_id=change and m.kind=k and m.expected is not distinct from prev and m.digest=d then issued:=m.version;end if;
    else
      perform private.archive_require(private.archive_keys(p_pending,'galleryId ownerVersion expected change historyId')
        and jsonb_typeof(p_pending->'ownerVersion')='string' and (p_pending->>'ownerVersion')::uuid=m.version
        and jsonb_typeof(p_pending->'historyId') in ('string','null') and (p_pending->>'historyId')::uuid is not distinct from target);
      k:=case when target is null then 'unlink' else 'link' end;
      d:=private.archive_digest(auth.uid(),id,m.version,k,change,prev,jsonb_build_array(target));
      if l.change_id=change and l.kind=k and l.expected is not distinct from prev and l.digest=d then issued:=l.version;end if;
    end if;
  exception when data_exception then issued:=null;
  end;
  return jsonb_build_object('detail',result,'receipt',jsonb_build_object('status',case when issued is null then 'unconfirmed' else 'matched' end,'version',issued));
end $$;
-- All keys have fixed arity and element types within their scope. ISO date/time, UUID and
-- upper-bound missing-value sentinels preserve product ordering under PostgreSQL's JSONB comparator.
create function private.archive_cursor(scope text,target uuid,yr integer,q text,k jsonb) returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('scope',scope,'target',target,'year',yr,'query',q,'key',k)
$$;
create function private.archive_sort(k jsonb) returns text[] language sql immutable strict set search_path='' as $$
  select array_agg(case when jsonb_typeof(value)='number' then lpad(trim_scale((value#>>'{}')::numeric)::text,4,'0') else value#>>'{}' end order by n)
  from jsonb_array_elements(k) with ordinality x(value,n)
$$;
create function private.archive_after(scope text,target uuid,yr integer,q text,c jsonb,lim integer) returns jsonb
language plpgsql immutable set search_path='' as $$
declare k jsonb:=c->'key'; n integer:=case scope when 'ride' then 4 when 'yearbook' then 3 when 'targets' then 2 else 1 end;
begin
  perform private.archive_require(lim between 1 and 25);
  if c is null then return null;end if;
  perform private.archive_require(c=private.archive_cursor(scope,target,yr,q,k) and jsonb_typeof(k)='array' and jsonb_array_length(k)=n
    and not exists(select 1 from jsonb_array_elements(k) with ordinality x(v,i) where jsonb_typeof(v)<>case when scope='ride' and i=1 then 'number' else 'string' end));
  return k;
end $$;
create function private.archive_window(rows jsonb,scope text,target uuid,yr integer,q text,lim integer) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('rows',case when jsonb_array_length(rows)>lim then rows-lim else rows end,
    'next',case when jsonb_array_length(rows)>lim then private.archive_cursor(scope,target,yr,q,rows->(lim-1)->'key') end)
$$;
create function public.archive_targets(p_query text,p_after jsonb,p_limit integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare q text:=lower(private.trim_like_app(p_query));after_key jsonb:=private.archive_after('targets',null,null,q,p_after,p_limit);rows jsonb;
begin
  perform private.archive_require(p_query is not null and char_length(p_query)<=80);
  select coalesce(jsonb_agg(row_data order by private.archive_sort(k) collate "C"),'[]') into rows from (
    select jsonb_build_object('id',h.id,'title',h.title,'happenedOn',h.happened_on,'key',k) row_data,k
    from public.club_history h cross join lateral (select jsonb_build_array(h.happened_on,h.id) k) sort_key
    where private.gallery_removal_eligible() and private.is_any_board() and h.archived_at is null and strpos(lower(h.title),q)>0
      and (after_key is null or (private.archive_sort(k) collate "C")>private.archive_sort(after_key))
    order by private.archive_sort(k) collate "C" limit p_limit+1
  ) page;
  return private.archive_window(rows,'targets',null,null,q,p_limit);
end $$;
create function public.archive_page(p_scope text,p_target uuid,p_year integer,p_after jsonb,p_limit integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare after_key jsonb:=private.archive_after(p_scope,p_target,p_year,null,p_after,p_limit); rows jsonb;
begin
  perform private.archive_require(p_scope='offers' and p_target is null and p_year is null
    or p_scope in ('ride','entry') and p_target is not null and p_year is null
    or p_scope='yearbook' and p_target is null and p_year between 2019 and extract(year from private.club_date()));
  select coalesce(jsonb_agg(jsonb_build_object('ref',ref,'key',k) order by private.archive_sort(k) collate "C"),'[]') into rows from (
    select ref,k from private.archive_material m join public.gallery_items g on g.id=m.gallery_id
    left join private.archive_placement l on l.gallery_id=m.gallery_id
    left join public.club_history h on h.id=l.history_id and h.archived_at is null
    cross join lateral (select case p_scope when 'ride' then
       jsonb_build_object('scope','ride','galleryId',g.id,'ownerVersion',m.version,'rideId',g.ride_id)
      else jsonb_build_object('scope',case when p_scope='offers' then 'offer' else 'entry' end,'galleryId',g.id,'ownerVersion',m.version,
        'placementVersion',l.version,'historyId',h.id) end ref,
      case p_scope when 'ride' then jsonb_build_array(coalesce((m.input->>'order')::numeric::integer,1000),coalesce(m.input#>>'{date,on}','9999-12-32'),coalesce(m.input->>'time','99:99'),g.id)
       when 'yearbook' then jsonb_build_array(h.happened_on,h.id,g.id) else jsonb_build_array(g.id) end k) sort_key
    where g.kind='photo' and private.can_read_gallery_item(g.id) and private.archive_source_matches(m.witness,g)
      and case p_scope when 'ride' then g.ride_id=p_target and m.input->'rideVisible'='true'
        when 'offers' then private.is_any_board() and m.input->'historyOffer'='true'
        when 'entry' then h.id=p_target and l.owner_version=m.version and m.input->'historyOffer'='true'
        else private.is_any_board() and l.owner_version=m.version and m.input->'historyOffer'='true' and m.input->'pdfAllowed'='true'
          and extract(year from h.happened_on)=p_year end
      and (after_key is null or (private.archive_sort(k) collate "C")>private.archive_sort(after_key))
    order by private.archive_sort(k) collate "C" limit p_limit+1
  ) page;
  return private.archive_window(rows,p_scope,p_target,p_year,null,p_limit);
end $$;
create function public.archive_check(p_year integer,p_pairs jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pair jsonb;g uuid;h uuid;day date;prev jsonb;k jsonb;row_data jsonb;rows jsonb:='[]';seen uuid[]:='{}';
begin
  if not private.gallery_removal_eligible() or not private.is_any_board() or p_year is null or p_year not between 2019 and extract(year from private.club_date())
     or jsonb_typeof(p_pairs) is distinct from 'array' then return null;end if;
  if jsonb_array_length(p_pairs)>8 then return null;end if;
  for pair in select value from jsonb_array_elements(p_pairs) loop
    if not private.archive_keys(pair,'galleryId ownerVersion placementVersion historyId') then return null;end if;
    row_data:=public.archive_detail(pair||'{"scope":"entry"}'::jsonb);
    if row_data is null then return null;end if;
    g:=(pair->>'galleryId')::uuid;h:=(pair->>'historyId')::uuid;
    select happened_on into day from public.club_history where id=h and archived_at is null;
    k:=jsonb_build_array(day,h,g);
    if g=any(seen) or (private.archive_sort(k) collate "C")<=private.archive_sort(prev) or extract(year from day)<>p_year
      or not exists(select 1 from private.archive_material m where m.gallery_id=g and m.input->'pdfAllowed'='true') then return null;end if;
    prev:=k;seen:=array_append(seen,g);rows:=rows||jsonb_build_array(row_data);
  end loop;
  return rows;
end $$;

-- Only the guarded public ABI is callable by client roles. Other gallery policies stay unchanged.
do $permissions$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and left(p.proname,8)='archive_' and p.proname in
    ('archive_takedown','archive_keys','archive_require','archive_bytes','archive_digest','archive_literal','archive_scopes','archive_instant',
     'archive_index','archive_input','archive_object_key','archive_command','archive_operands','archive_source_matches','archive_stop_list',
     'archive_stop_matches','archive_lock_source','archive_lock_ride','archive_cursor','archive_sort','archive_after','archive_window')
  loop execute format('revoke all on function %s from public, anon, authenticated, service_role',f);end loop;
  foreach f in array array['public.archive_detail(jsonb,jsonb)'::regprocedure,'public.archive_page(text,uuid,integer,jsonb,integer)'::regprocedure,
    'public.archive_targets(text,jsonb,integer)'::regprocedure,'public.archive_stops(uuid)'::regprocedure,'public.archive_check(integer,jsonb)'::regprocedure,
    'public.archive_save(uuid,uuid,uuid,jsonb)'::regprocedure,'public.archive_place(uuid,uuid,uuid,uuid,uuid)'::regprocedure] loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $permissions$;
