-- One authenticated statement observes the permitted annual edition and selected PDF grants.
create function public.archive_yearbook_check(p_request jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' set datestyle='ISO, YMD' as $$
declare
  club_day date;
  yr integer;
  allowed jsonb;
  edition_hash text;
  selection_hash text;
  history_ids uuid[];
  honour_ids uuid[];
  entry record;
  source_words text[];
  word text;
  recorder_id uuid;
  recipient_id uuid;
  needs_recipient boolean;
  name_ref record;
  name_bytes integer;
  printable_bytes integer := 0;
  uid_pattern constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  trim_chars constant text := U&' \0009\000A\000B\000C\000D\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
  if private.club_date() is distinct from private.club_date(pg_catalog.statement_timestamp()) then
    return null;
  end if;
  club_day:=private.club_date(pg_catalog.statement_timestamp());
  if jsonb_typeof(p_request) is distinct from 'object' or octet_length(p_request::text)>8192 then return null; end if;
  if not (p_request ?& array['v','year','edition','selection','pairs']) or
     p_request-array['v','year','edition','selection','pairs'] <> '{}'::jsonb or
     p_request->'v' <> '1'::jsonb or jsonb_typeof(p_request->'year') <> 'number'
     or jsonb_typeof(p_request->'edition') <> 'string' or p_request->>'edition' !~ '^[a-f0-9]{64}$'
     or jsonb_typeof(p_request->'selection') <> 'string' or p_request->>'selection' !~ '^[a-f0-9]{64}$'
     or jsonb_typeof(p_request->'pairs') <> 'array' then return null; end if;
  if (p_request->>'year')::numeric not between 2019 and extract(year from club_day)
     or trunc((p_request->>'year')::numeric) <> (p_request->>'year')::numeric
     or jsonb_array_length(p_request->'pairs')>8 then return null; end if;
  yr:=(p_request->>'year')::numeric::integer;
  if exists(select 1 from jsonb_array_elements(p_request->'pairs') e(p) where
    case when jsonb_typeof(p)<>'object' then true else
      not (p ?& array['galleryId','ownerVersion','placementVersion','historyId'])
      or p-array['galleryId','ownerVersion','placementVersion','historyId']<>'{}'::jsonb
      or exists(select 1 from jsonb_each(p) x where jsonb_typeof(x.value)<>'string' or (x.value#>>'{}')!~uid_pattern) end
  ) then return null; end if;
  allowed:=public.archive_check(yr,p_request->'pairs');
  if allowed is null then return null; end if;

  -- The digest distinguishes a declared null field from a missing or ill-typed private detail.
  if jsonb_typeof(allowed) <> 'array' then return null; end if;
  if exists (
    select 1 from jsonb_array_elements(allowed) x(r) where
      case when jsonb_typeof(r) <> 'object' then true else
        not (r ?& array['scope','galleryId','ownerVersion','placementVersion','historyId','caption','objectKey',
          'date','time','photoCredit','source','accountKind','account','narrator'])
        or (select count(*) from jsonb_object_keys(r)) <> 14 or r->>'scope' <> 'entry'
        or exists(select 1 from jsonb_each(r) f where
          case when f.key in ('scope','galleryId','ownerVersion','placementVersion','historyId','objectKey')
            then jsonb_typeof(f.value) <> 'string'
          when f.key='date' then
            case jsonb_typeof(f.value) when 'null' then false when 'object' then
              not (f.value ?& array['on','precision']) or f.value-array['on','precision'] <> '{}'::jsonb
              or jsonb_typeof(f.value->'on') <> 'string' or jsonb_typeof(f.value->'precision') <> 'string'
              else true end
          else jsonb_typeof(f.value) not in ('string','null') end)
      end
  ) then return null; end if;

  -- Only IDs enter the family cap and the admission order. All reads in this
  -- STABLE invocation share the caller's statement snapshot and RLS.
  history_ids:=array(select id from public.club_history where archived_at is null
    and happened_on>=make_date(yr,1,1) and happened_on<make_date(yr+1,1,1) limit 10001);
  honour_ids:=array(select id from public.club_honours where archived_at is null and year=yr limit 10001);
  if cardinality(history_ids)>10000 or cardinality(honour_ids)>10000 then return null; end if;

  if exists(select 1 from public.club_history where id=any(history_ids) and
      (happened_on>club_day or btrim(title,trim_chars)='' or char_length(title)>80 or char_length(story)>1000))
    or exists(select 1 from public.club_honours where id=any(honour_ids) and
      (btrim(honour,trim_chars)='' or char_length(honour)>60 or char_length(name)>80 or char_length(note)>300))
    or exists(
      with refs(id) as (
        select added_by from public.club_history where id=any(history_ids)
        union select added_by from public.club_honours where id=any(honour_ids)
        union select member_id from public.club_honours where id=any(honour_ids)
      )
      select 1 from refs join public.members m using(id) where (btrim(m.full_name,trim_chars)<>'') is not true
    ) then return null; end if;

  for entry in
    select id,false as is_honour from unnest(history_ids) ids(id)
    union all select id,true from unnest(honour_ids) ids(id) order by is_honour,id
  loop
    if entry.is_honour then
      select array[a.honour,a.note,a.name],a.added_by,a.member_id,nullif(a.name,'') is null
        into source_words,recorder_id,recipient_id,needs_recipient from public.club_honours a where a.id=entry.id;
    else
      select array[h.title,h.story],h.added_by,null::uuid,false
        into source_words,recorder_id,recipient_id,needs_recipient from public.club_history h where h.id=entry.id;
    end if;
    foreach word in array source_words loop
      printable_bytes:=least(2097153,printable_bytes+coalesce(octet_length(word),0));
      if printable_bytes=2097153 then return null; end if;
    end loop;
    -- Measure a directory value at its printed occurrence. Reading at most the
    -- remaining number of characters is sufficient for a UTF-8 first-name prefix.
    for name_ref in
      select recipient_id as id,true as recipient where needs_recipient
      union all select recorder_id,false where recorder_id is not null
    loop
      select coalesce(octet_length(m.road_name),
        octet_length(split_part(substr(m.full_name,1,2097153-printable_bytes),' ',1))) into name_bytes
        from public.members m where m.id=name_ref.id;
      if name_bytes is null or name_bytes=0 then
        name_bytes:=case when name_ref.recipient then octet_length('A former member') else 0 end;
      end if;
      printable_bytes:=least(2097153,printable_bytes+name_bytes);
      if printable_bytes=2097153 then return null; end if;
    end loop;
  end loop;

  -- Only admitted editions reach printable projection. Sort the fixed-width
  -- row hashes by UUID within annual families and by wire position for figures.
  with h as (
    select id,happened_on,precision,title,story,added_by from public.club_history where id=any(history_ids)
  ), a as (
    select id,year,member_id,name,honour,note,added_by from public.club_honours where id=any(honour_ids)
  ), printed_refs(id) as (
    select added_by from h union select added_by from a union select member_id from a where nullif(name,'') is null
  ), names as materialized (
    select m.id,nullif(coalesce(m.road_name,split_part(m.full_name,' ',1)),'') display
    from printed_refs join public.members m using(id)
  ), tuples(kind,id,ord,fields) as (
    select 'h',h.id,0,array[h.id::text,h.happened_on::text,h.precision::text,h.title,h.story,n.display]
      from h left join names n on n.id=h.added_by
    union all select 'a',a.id,0,array[a.id::text,a.year::text,coalesce(nullif(a.name,''),r.display,'A former member'),a.honour,a.note,n.display]
      from a left join names n on n.id=a.added_by left join names r on r.id=a.member_id
    union all select 's',null,i,array[r->>'scope',r->>'galleryId',r->>'ownerVersion',r->>'placementVersion',r->>'historyId',r->>'caption',
      r->>'objectKey',r#>>'{date,on}',r#>>'{date,precision}',r->>'time',r->>'photoCredit',r->>'source',r->>'accountKind',r->>'account',r->>'narrator']
      from jsonb_array_elements(allowed) with ordinality as x(r,i)
  ), row_hashes as materialized (
    select kind,id,ord,encode(sha256(convert_to((select string_agg(coalesce(encode(sha256(convert_to(f,'UTF8')),'hex'),'-'),'.' order by idx)
      from unnest(fields) with ordinality u(f,idx)),'UTF8')),'hex') digest from tuples
  ), families as (
    select kind,encode(sha256(convert_to(string_agg(digest,'' order by id,ord),'UTF8')),'hex') digest from row_hashes group by kind
  ), digests as (select encode(sha256(''::bytea),'hex') empty_digest)
  select encode(sha256(convert_to(concat_ws('|','rustnuts-yearbook-edition-v1',yr,cardinality(history_ids),coalesce(h.digest,empty_digest),
      cardinality(honour_ids),coalesce(a.digest,empty_digest)),'UTF8')),'hex'),
    encode(sha256(convert_to(concat_ws('|','rustnuts-yearbook-selection-v1',yr,jsonb_array_length(allowed),coalesce(s.digest,empty_digest)),'UTF8')),'hex')
    into edition_hash,selection_hash from digests
    left join families h on h.kind='h' left join families a on a.kind='a' left join families s on s.kind='s';
  if edition_hash is distinct from p_request->>'edition' or selection_hash is distinct from p_request->>'selection' then return null;end if;
  return jsonb_build_object('v',1,'year',yr,'edition',edition_hash,'selection',selection_hash);
end $$;
revoke all on function public.archive_yearbook_check(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.archive_yearbook_check(jsonb) to authenticated;
