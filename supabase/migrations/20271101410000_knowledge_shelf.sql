-- G06 stores only the current contribution and a digest of each confirmed keyed attempt.
begin;
-- Fail the migration atomically if this server lacks the Unicode case mapping
-- required by the page reader. Both PG15 and PG17 provide this ICU root locale.
do $$ begin
  if not exists(select from pg_catalog.pg_collation where oid=to_regcollation('pg_catalog."und-x-icu"')
    and collprovider='i' and collisdeterministic) then
    raise exception 'Knowledge shelf search requires the deterministic ICU root collation';
  end if;
end $$;
create function private.ks_url(u text) returns boolean language plpgsql immutable strict set search_path='' as $urlfn$
declare parts text[]; label text;
begin
  if length(u)>2048 or u collate "C" ~ '[^!-~]' or strpos(regexp_replace(u,'%[0-9a-fA-F]{2}','','g'),'%')>0 then return false; end if;
  parts:=regexp_match(u collate "C",$url$^https://([A-Za-z0-9.-]+)(?::([0-9]{1,5}))?(?:[/?#][A-Za-z0-9._~!$&'()*+,;=:@/?#%-]*)?$$url$);
  if parts is null or length(parts[1])>253 or parts[1] collate "C" !~ '\.[A-Za-z]{2,63}$' then return false; end if;
  if parts[2] is not null and parts[2]::int not between 1 and 65535 then return false; end if;
  foreach label in array string_to_array(lower(parts[1]),'.') loop
    if label collate "C" !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$' or left(label,4)='xn--' then return false; end if;
  end loop;
  return true;
end $urlfn$;
create table private.knowledge_entries (
  id uuid primary key default gen_random_uuid(), author_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('tip','reference')), state text not null default 'active' check(state in ('active','withdrawn','removed')),
  revision integer not null default 1 check(revision>0), title text, note text, source_label text, source_url text, source_date date,
  shared_at timestamptz default now(), corrected_at timestamptz, explanation text,
  check (case when state='active' then shared_at is not null and title is not null and note is not null
    and char_length(title) between 1 and 100 and char_length(note)<=1000 and
    ((revision=1 and explanation is null and corrected_at is null) or
     (revision>1 and explanation is not null and char_length(explanation) between 1 and 240 and corrected_at is not null))
    and case when kind='tip' then note<>'' and source_label is null and source_url is null and source_date is null
      else source_label is not null and source_label<>'' and source_url is not null and private.ks_url(source_url) end
    else num_nonnulls(title,note,source_label,source_url,source_date,shared_at,corrected_at,explanation)=0 end)
);
create index knowledge_entries_author on private.knowledge_entries(author_id);
create function private.ks_immutable_entry() returns trigger language plpgsql set search_path='' as $$
begin
  if new.kind<>old.kind or new.author_id<>old.author_id or new.id<>old.id or old.state<>'active' then
    raise exception 'Invalid contribution transition';
  end if;
  return new;
end $$;
create trigger knowledge_entry_lifecycle before update on private.knowledge_entries for each row execute function private.ks_immutable_entry();
create table private.knowledge_receipts (
  actor_id uuid not null references auth.users(id) on delete cascade, request_id uuid not null,
  entry_id uuid not null references private.knowledge_entries(id) on delete cascade,
  digest bytea not null check(octet_length(digest)=32), primary key(actor_id,request_id)
);
create index knowledge_receipts_entry on private.knowledge_receipts(entry_id);
alter table private.knowledge_entries enable row level security;
alter table private.knowledge_receipts enable row level security;
revoke all on private.knowledge_entries,private.knowledge_receipts from public,anon,authenticated;
alter table public.content_reports drop constraint content_reports_kind_check,
  add constraint content_reports_kind_check check(kind in ('listing','build_update','nomination','mechanic','profile',
  'help_post','informal_plan','lending_item','gallery_media','lost_property','knowledge_entry')),
  add column knowledge_revision integer,
  add column knowledge_target uuid generated always as (case when kind='knowledge_entry' then target_id end) stored
    references private.knowledge_entries(id) on delete cascade,
  add column knowledge_reporter uuid generated always as (case when kind='knowledge_entry' then reporter_id end) stored
    references auth.users(id) on delete cascade,
  add constraint knowledge_report_shape check(case when kind='knowledge_entry' then knowledge_revision is not null and knowledge_revision>0
    and reason is not null and reason in ('Incorrect or out of date','Posting rules concern') and snapshot='' and author_id is null
    else knowledge_revision is null end);
create index knowledge_report_target on public.content_reports(knowledge_target) where knowledge_target is not null;
create index knowledge_report_reporter on public.content_reports(knowledge_reporter) where knowledge_reporter is not null;
create function private.ks_erase_resolver() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.content_reports set resolved_by=null where kind='knowledge_entry' and resolved_by=old.id;
  return old;
end $$;
create trigger knowledge_erase_resolver before delete on auth.users for each row execute function private.ks_erase_resolver();

create function private.ks_uuid(raw text) returns uuid language sql immutable strict set search_path='' as $$
  select case when raw collate "C" ~ '^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$' then raw::uuid end
$$;
create function private.ks_claims(out actor uuid,out session_id uuid) language plpgsql stable set search_path='' as $$
declare claims jsonb;
begin
  claims:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
  actor:=private.ks_uuid(claims->>'sub');
  session_id:=private.ks_uuid(claims->>'session_id');
  if actor is null or session_id is null or actor is distinct from auth.uid() then actor:=null; session_id:=null; end if;
-- Only claim decoding and auth.uid() conversion take place in this block.
exception when data_exception then actor:=null; session_id:=null;
end $$;
create function private.ks_eligible(who uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from auth.users u join public.members m using(id) where u.id=who and not u.is_anonymous
    and m.approval='approved' and m.status<>'family' and m.account_deleted_on is null)
$$;
create function private.ks_lock_actor(participants uuid[] default '{}') returns uuid language plpgsql volatile set search_path='' as $$
declare c record; people uuid[];
begin
  select * into c from private.ks_claims();
  if c.actor is null then return null; end if;
  people:=array_append(participants,c.actor);
  perform u.id from auth.users u where u.id=any(people) order by u.id for share;
  perform s.id from auth.sessions s where s.id=c.session_id and s.user_id=c.actor for share;
  if not found then return null; end if;
  perform m.id from public.members m where m.id=any(people) order by m.id for share;
  if private.ks_eligible(c.actor) and exists(select from auth.sessions s where s.id=c.session_id and s.user_id=c.actor) then return c.actor; end if;
  return null;
end $$;
create function private.ks_day() returns boolean language sql volatile set search_path='' as $$
  select private.club_date()=private.club_date(clock_timestamp())
$$;
create function private.ks_stamp(t timestamptz) returns text language sql immutable strict set search_path='' as $$
  select case when extract(year from t at time zone 'UTC') between 1 and 9999 then
    to_char(t at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end
$$;
create function private.ks_visible(e private.knowledge_entries, actor uuid) returns boolean language sql stable set search_path='' as $$
  select e.state='active' and private.ks_eligible(e.author_id) and not private.blocked_between(actor,e.author_id)
    and not exists(select from public.content_reports r where r.kind='knowledge_entry' and r.target_id=e.id and r.reporter_id=actor and r.resolved_at is null)
$$;
create function private.ks_entry_words(e private.knowledge_entries) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('kind',e.kind,'entryId',e.id,'revision',e.revision,'title',e.title,'note',e.note,
    'sharedAt',private.ks_stamp(e.shared_at),'correctedAt',private.ks_stamp(e.corrected_at),'latestExplanation',e.explanation,
    'authorLabel',coalesce(m.road_name,split_part(m.full_name,' ',1))) ||
    case when e.kind='reference' then jsonb_build_object('sourceLabel',e.source_label,'url',e.source_url,'sourceDate',e.source_date)
      else '{}'::jsonb end from public.members m where m.id=e.author_id
$$;
create function private.ks_status(value text) returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('status',value)
$$;
create function private.ks_ready(value jsonb) returns jsonb language sql immutable set search_path='' as $$
  select case when value is null then private.ks_status('unavailable') else jsonb_build_object('status','ready','value',value) end
$$;
create function private.ks_folder(chapter uuid,role_name text) returns text language sql stable set search_path='' as $$
  select case when role_name is null then 'Club info' when role_name='nec_chair' then 'National Chairman'
    when role_name='nec_secretary' then 'National Secretary'
    else (select c.name from public.chapters c where c.id=chapter)||' '||
      case when role_name='sergeant_at_arms' then 'Sergeant at Arms' else initcap(replace(role_name,'_',' ')) end end
$$;
create function private.ks_review(rid uuid) returns jsonb language sql stable set search_path='' as $$
  select case when private.ks_eligible(e.author_id) then jsonb_build_object('reportId',r.id,'state','active',
    'reportedRevision',r.knowledge_revision,'currentRevision',e.revision,'entry',private.ks_entry_words(e),'actions',jsonb_build_array('dismiss','remove'))
    else jsonb_build_object('reportId',r.id,'state','entry_unavailable','actions',jsonb_build_array('dismiss')) end
  from public.content_reports r join private.knowledge_entries e on e.id=r.knowledge_target
  where r.id=rid and r.resolved_at is null and e.state='active' and private.is_any_board() and private.can_act_on_content_report(r.id)
$$;

create function private.ks_version_state(v public.document_versions,current_number int) returns text
language sql immutable set search_path='' as $$
  select case when v.number<current_number then 'superseded' when v.number=current_number then 'in_force'
    when v.approved_on is null then 'awaiting' else 'upcoming' end
$$;
create function private.ks_version_meta(v public.document_versions) returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('id',v.id,'number',v.number,'label',v.label,'publishedAt',private.ks_stamp(v.published_at),
    'approvingBody',v.approving_body,'approvedOn',v.approved_on,'commencesOn',v.commences_on)
$$;
create function private.ks_document(doc_id uuid,version_id uuid,actor uuid,day date) returns jsonb language sql stable set search_path='' as $$
 with source as materialized (
   select d as doc,v as viewing,cur as current_v,private.runs_scope(d.chapter_id) as publisher,
    c.name chapter_label,case when v.published_by is null then null when u.id is not null and
     (m.id=actor or m.approval='approved' or private.reviews_chapter(m.chapter_id))
     then coalesce(m.road_name,split_part(m.full_name,' ',1)) else 'A former member' end publisher_label
   from public.documents d join public.document_versions v on v.document_id=d.id and v.id=version_id
   left join public.document_versions cur on cur.id=private.document_in_force(d.id,day)
   left join public.chapters c on c.id=d.chapter_id left join public.members m on m.id=v.published_by
   left join auth.users u on u.id=m.id
   where d.id=doc_id and v.body is not null and private.reads_document(d.kind)
 ), versions as materialized (
   select v,private.ks_version_state(v,(s.current_v).number) as state from source s join public.document_versions v on v.document_id=(s.doc).id
 ), facts as (
   select s.*, private.ks_version_state(s.viewing,(s.current_v).number) as state,
     (select max((v).number) from versions where (v).number<=(s.current_v).number and ((v).fresh_sign_off or (v).number=1)) as baseline,
     case when (s.current_v).id is not null then (greatest((s.doc).reviewed_on,(s.current_v).commences_on)
       + make_interval(months=>(s.doc).review_months))::date end as due,
     (select jsonb_agg(private.ks_version_meta(v)||jsonb_build_object('state',state) order by (v).number desc) from versions) as siblings
   from source s
 ), audience as materialized (
   select m.id from facts f join public.members m on (f.doc).asks_sign_off and m.approval='approved' and m.status not in ('family','legacy')
    and ((f.doc).chapter_id is null or (f.doc).chapter_id=m.chapter_id) where f.publisher or m.id=actor
 ), counted as materialized (
   select so.member_id,max(so.signed_at) as at from facts f join versions x on (x.v).number>=f.baseline
   join public.document_signoffs so on so.version_id=(x.v).id where so.member_id=actor or f.publisher group by so.member_id
 )
 select jsonb_build_object('clubDay',day,'documentId',doc_id,'documentKind',(doc).kind,'title',(doc).title,'chapterLabel',chapter_label,
  'asksSignOff',(doc).asks_sign_off,'reviewMonths',(doc).review_months,'reviewedOn',(doc).reviewed_on,
  'selected',private.ks_version_meta(viewing)||jsonb_build_object('body',(viewing).body,'whatChanged',(viewing).what_changed,
    'freshSignOff',(viewing).fresh_sign_off,'publisherLabel',publisher_label),'versions',siblings,'state',state,'inForceId',(current_v).id,
  'banner',case when state='superseded' then jsonb_build_object('kind','superseded','targetId',(current_v).id,'state','in_force')
    else (select jsonb_build_object('kind','newer','targetId',(v).id,'state',x.state) from versions x
      where (v).number>(viewing).number order by (v).number desc limit 1) end,
  'signStatus',case when baseline is null or not exists(select from audience where id=actor) then 'none'
     when exists(select from counted where member_id=actor) then 'signed' else 'unsigned' end,
  'signedAt',(select private.ks_stamp(at) from counted where member_id=actor),'canSave',true,
  'canSign',(current_v).id is not distinct from version_id and exists(select from audience where id=actor),
  'publisher',case when publisher then jsonb_build_object('currentVersionId',(current_v).id,'reviewDueOn',due,
    'reviewStatus',case when due is null then null when due<day then 'overdue' when due<=day+30 then 'due_soon' else 'ok' end,
    'asked',(select count(*) from audience),'signed',(select count(*) from audience a join counted c on c.member_id=a.id),
    'canPublish',true,'canRecordApproval',(viewing).approved_on is null and state<>'superseded',
    'canReview',(doc).review_months is not null and (current_v).id is not null,'canShowSignoffs',(doc).asks_sign_off) end)
 from facts
$$;

create function private.ks_integer(j jsonb) returns int language plpgsql immutable strict set search_path='' as $$
declare n numeric;
begin
  if jsonb_typeof(j)<>'number' then return null; end if;
  n:=j::numeric;
  if n=trunc(n) and n between 1 and 2147483647 then return n::int; end if;
  return null;
end $$;
create function private.ks_words(j jsonb,min_len int,max_len int default null) returns text language sql immutable set search_path='' as $$
  select case when jsonb_typeof(j)='string' and length(s)>=min_len and (max_len is null or length(s)<=max_len) then s end
  from (select private.trim_like_app(j#>>'{}') as s) x
$$;
create function private.ks_page(req jsonb,actor uuid,day date) returns jsonb language plpgsql stable set search_path='' as $$
<<ks_page>>
declare
  q text:=private.ks_words(req->'query',0,80); scope text:=req->>'scope'; kind text:=req->>'kind';
  lim int:=case when req?'limit' then private.ks_integer(req->'limit') else 20 end;
  digest text; cursor_parts text[]; after_time timestamptz; after_rank int; after_id uuid; zone text; offset_minutes int;
  board boolean:=private.is_any_board(); result jsonb;
begin
  if jsonb_typeof(req) is distinct from 'object' then return null; end if;
  if req-array['scope','kind','query','cursor','limit']<>'{}' or scope is null or scope not in ('shelf','mine') or
    kind is null or kind not in ('all','tip','reference','document','board_file') or q is null or length(q)=1 or
    lim is null or lim>40 or (scope='mine' and kind not in ('all','tip','reference')) then return null; end if;
  select encode(sha256(convert_to(string_agg(octet_length(f)::text||':'||f,'' order by ord),'UTF8')),'hex') into digest
    from unnest(array['ks1',actor::text,scope,q,kind]) with ordinality t(f,ord);
  if req->>'cursor' is not null then
    if jsonb_typeof(req->'cursor')<>'string' or length(req->>'cursor')>260 then return null; end if;
    cursor_parts:=string_to_array(req->>'cursor','|');
    if cardinality(cursor_parts)<>5 or cursor_parts[1]<>'ks1' or cursor_parts[2]<>digest or
      cursor_parts[3] !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,6})?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$' or
      cursor_parts[4] not in ('0','1','2','3') or cursor_parts[5] !~ '^[0-9a-f]{72}$' then return null; end if;
    begin
      -- The app grammar permits offsets through 23:59. PostgreSQL's timestamptz
      -- text parser caps the zone sooner. Convert the validated local calendar
      -- value with integer minutes, preserving the complete six-digit fraction.
      zone:=case when right(cursor_parts[3],1)='Z' then 'Z' else right(cursor_parts[3],6) end;
      offset_minutes:=case when zone='Z' then 0 else
        (case left(zone,1) when '-' then -1 else 1 end)*(substr(zone,2,2)::int*60+right(zone,2)::int) end;
      after_time:=(left(cursor_parts[3],-length(zone))::timestamp at time zone 'UTC')-make_interval(mins=>offset_minutes);
      after_rank:=cursor_parts[4]::int;
      after_id:=private.ks_uuid(convert_from(decode(cursor_parts[5],'hex'),'UTF8'));
    exception when data_exception then return null; end;
    if private.ks_stamp(after_time) is null or after_id is null then return null; end if;
  end if;
  with sources as materialized (
    select 0 rank,v.id,v.published_at at,array[d.title,v.label,v.what_changed] words,
      jsonb_build_object('kind','document','documentKind',d.kind,'documentId',d.id,'versionId',v.id,'title',d.title,'label',v.label,
        'publishedAt',private.ks_stamp(v.published_at),'state',st.val,'stateCommencesOn',case when st.val='upcoming' then v.commences_on end) item
    from public.documents d join public.document_versions v on v.document_id=d.id
    left join public.document_versions cur on cur.id=private.document_in_force(d.id,day)
    cross join lateral (select private.ks_version_state(v,cur.number) val) st
    where scope='shelf' and ks_page.kind in ('all','document') and private.reads_document(d.kind)
    union all
    select 1,f.id,f.added_at,array[f.name],jsonb_build_object('kind','board_file','fileId',f.id,'title',f.name,
      'folder',private.ks_folder(f.chapter_id,f.role::text),'addedAt',private.ks_stamp(f.added_at))
    from public.board_files f where board and scope='shelf' and kind in ('all','board_file') and private.is_board_folder(f.chapter_id,f.role::text)
    union all
    select case e.kind when 'tip' then 2 else 3 end,e.id,coalesce(e.corrected_at,e.shared_at),array[e.title,e.note,e.source_label],
      jsonb_build_object('kind',e.kind,'entryId',e.id,'revision',e.revision,'title',e.title,'authorLabel',coalesce(m.road_name,split_part(m.full_name,' ',1)),
        'sharedAt',private.ks_stamp(e.shared_at),'correctedAt',private.ks_stamp(e.corrected_at))
    from private.knowledge_entries e join public.members m on m.id=e.author_id where (ks_page.kind='all' or e.kind=ks_page.kind)
      and (scope='shelf' or e.author_id=actor) and private.ks_visible(e,actor)
  ), matches as materialized (
    select * from sources where exists(select from unnest(words) f where
      strpos(lower(f collate pg_catalog."und-x-icu") collate pg_catalog."C",
             lower(q collate pg_catalog."und-x-icu") collate pg_catalog."C")>0)
  ), selected as (
    select * from matches where after_id is null or at<after_time or (at=after_time and (rank,id)>(after_rank,after_id))
    order by at desc,rank,id limit lim+1
  ), page as (select * from selected order by at desc,rank,id limit lim)
  select case when exists(select from matches where private.ks_stamp(at) is null) then null else jsonb_build_object(
    'scope',scope,'kind',kind,'query',q,'clubDay',day,'canReadBoardFiles',board,
    'rows',coalesce((select jsonb_agg(item order by at desc,rank,id) from page),'[]'::jsonb),
    'nextCursor',case when (select count(*) from selected)>lim then (select concat_ws('|','ks1',digest,private.ks_stamp(at),rank,
      encode(convert_to(id::text,'UTF8'),'hex')) from page order by at,rank desc,id desc limit 1) end) end into result;
  return result;
end $$;
create function private.ks_read(endpoint text,id uuid,version_id uuid,revision int,req jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare actor uuid; day date; result jsonb;
begin
  actor:=private.ks_lock_actor();
  if actor is null then return private.ks_status('unavailable'); end if;
  day:=private.club_date();
  if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
  case endpoint
    when 'page' then result:=private.ks_ready(private.ks_page(req,actor,day));
    when 'document' then result:=private.ks_ready(private.ks_document(id,version_id,actor,day));
    when 'review' then result:=private.ks_ready(private.ks_review(id));
    when 'file' then
      select private.ks_ready(jsonb_build_object('fileId',f.id,'folder',private.ks_folder(f.chapter_id,f.role::text),
        'name',f.name,'addedAt',private.ks_stamp(f.added_at),'path',f.path)) into result
      from public.board_files f where f.id=ks_read.id and private.is_any_board() and private.is_board_folder(f.chapter_id,f.role::text);
    when 'entry' then
      select case when ks_read.revision<=0 then private.ks_status('unavailable')
        when ks_read.revision<>e.revision then private.ks_status('changed') else
        private.ks_ready(private.ks_entry_words(e)||jsonb_build_object('actions',jsonb_build_object(
          'canCorrect',actor=e.author_id and private.posting_rules_agreed(actor),'canWithdraw',actor=e.author_id,'canReport',actor<>e.author_id))) end
        into result from private.knowledge_entries e where e.id=ks_read.id and private.ks_visible(e,actor);
  end case;
  if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
  return coalesce(result,private.ks_status('unavailable'));
end $$;

create function public.knowledge_shelf_page(p_request jsonb) returns jsonb language sql volatile security definer set search_path='' as $$
  select private.ks_read('page',null,null,null,p_request)
$$;
create function public.knowledge_shelf_document(p_document uuid,p_version uuid) returns jsonb language sql volatile security definer set search_path='' as $$
  select private.ks_read('document',p_document,p_version,null,null)
$$;
create function public.knowledge_shelf_file(p_file uuid) returns jsonb language sql volatile security definer set search_path='' as $$
  select private.ks_read('file',p_file,null,null,null)
$$;
create function public.knowledge_shelf_entry(p_entry uuid,p_revision integer) returns jsonb language sql volatile security definer set search_path='' as $$
  select private.ks_read('entry',p_entry,null,p_revision,null)
$$;
create function public.knowledge_shelf_review_report(p_report uuid) returns jsonb language sql volatile security definer set search_path='' as $$
  select private.ks_read('review',p_report,null,null,null)
$$;
-- Preserve each established list's source predicates, ordering, columns and authenticated grant.
create or replace function public.content_reports() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(x order by x->>'created_at' desc),'[]'::jsonb)
  from (select jsonb_build_object('id',r.id,'kind',r.kind,'target_id',r.target_id,'author_id',r.author_id,'reporter_id',r.reporter_id,
    'reason',r.reason,'snapshot',r.snapshot,'created_at',r.created_at) as x from public.content_reports r
    where r.kind<>'knowledge_entry' and r.resolved_at is null and private.is_approved_member() and private.can_act_on_content_report(r.id)) reports
$$;
create or replace function public.my_open_reports() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(x),'[]'::jsonb) from (
    select jsonb_build_object('kind','message','target_id',r.message_id) as x
      from public.message_reports r where r.reporter_id=auth.uid() and r.resolved_at is null
    union all select jsonb_build_object('kind',r.kind,'target_id',r.target_id)
      from public.content_reports r where r.kind<>'knowledge_entry' and r.reporter_id=auth.uid() and r.resolved_at is null) mine
$$;
create function public.content_reports_v2() returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare ordinary jsonb; rows jsonb:='[]'; state text:='unavailable'; actor uuid;
begin
  -- The installed legacy reader uses auth.uid(). Bound its identity conversion
  -- separately so a data error in ordinary rows still propagates to the caller.
  begin perform auth.uid();
  exception when data_exception then
    return jsonb_build_object('ordinary','[]'::jsonb,'knowledge',jsonb_build_object('status',state,'rows',rows));
  end;
  ordinary:=public.content_reports();
  actor:=private.ks_lock_actor();
  if actor is not null then
    if private.ks_day() then
      select case when private.is_any_board() then 'ready' else 'unavailable' end,
        coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'reportedRevision',r.knowledge_revision,
          'concern',r.reason,'createdAt',private.ks_stamp(r.created_at)) order by r.created_at desc,r.id)
          from public.content_reports r join private.knowledge_entries e on e.id=r.knowledge_target
          where private.is_any_board() and e.state='active' and r.resolved_at is null and private.can_act_on_content_report(r.id)),'[]'::jsonb)
        into state,rows;
    end if;
    if not private.ks_day() then state:='club_day_changed';rows:='[]'; end if;
  end if;
  return jsonb_build_object('ordinary',ordinary,'knowledge',jsonb_build_object('status',state,'rows',rows));
end $$;
alter function public.report_content(text,uuid,text) rename to ks_ordinary_submit;
alter function public.ks_ordinary_submit(text,uuid,text) set schema private;
alter function public.resolve_content_report(uuid,boolean) rename to ks_ordinary_resolve;
alter function public.ks_ordinary_resolve(uuid,boolean) set schema private;
revoke all on function private.ks_ordinary_submit(text,uuid,text),private.ks_ordinary_resolve(uuid,boolean) from public,anon,authenticated;
create function public.report_content(p_kind text,p_target uuid,p_reason text) returns uuid
language plpgsql volatile security definer set search_path='' as $$
begin
  if p_kind='knowledge_entry' then raise exception 'Use the current contribution to report it.'; end if;
  return private.ks_ordinary_submit(p_kind,p_target,p_reason);
end $$;
create function public.resolve_content_report(p_report uuid,p_remove boolean) returns void
language plpgsql volatile security definer set search_path='' as $$
declare ordinary_report uuid;
begin
  -- An absent or G06 ID takes the canonical missing-target path. NULL cannot name
  -- a report, and the original delegate still supplies its own authority refusal.
  select r.id into ordinary_report from public.content_reports r where r.id=p_report and r.kind<>'knowledge_entry';
  perform private.ks_ordinary_resolve(ordinary_report,p_remove);
end $$;
create function private.ks_draft(d jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare title text; note text; label text; url text; source_day text;
begin
  if jsonb_typeof(d) is distinct from 'object' then return null; end if;
  title:=private.ks_words(d->'title',1,100);
  if title is null then return null; end if;
  if d->>'kind'='tip' then
    note:=private.ks_words(d->'note',1,1000);
    if d-array['kind','title','note']<>'{}' or note is null then return null; end if;
    return jsonb_build_object('kind','tip','title',title,'note',note);
  end if;
  if d->>'kind' is distinct from 'reference' or d-array['kind','title','sourceLabel','sourceDate','url','note']<>'{}' then return null; end if;
  label:=private.ks_words(d->'sourceLabel',1);
  note:=case when d?'note' then private.ks_words(d->'note',0,1000) else '' end;
  url:=d->>'url'; source_day:=d->>'sourceDate';
  if label is null or note is null or private.ks_url(url) is not true then return null; end if;
  if source_day is not null then
    if source_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null; end if;
    begin if (source_day::date)::text<>source_day then return null; end if; exception when data_exception then return null; end;
  end if;
  return jsonb_build_object('kind','reference','title',title,'note',note,'url',url,'sourceLabel',label,'sourceDate',source_day);
end $$;

create function private.ks_apply(req jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
<<ks_apply>>
declare op text:=req->>'operation'; actor uuid; claimed uuid; request_key uuid:=private.ks_uuid(req->>'requestId');
  entry_id uuid:=private.ks_uuid(req->>'entryId'); rid uuid:=private.ks_uuid(req->>'reportId'); expected int:=private.ks_integer(req->'expectedRevision');
  doc_id uuid:=private.ks_uuid(req->>'documentId'); ver_id uuid:=private.ks_uuid(req->>'versionId');
  author uuid; reporter uuid; participants uuid[]; open_reporters uuid[]; current_reporters uuid[]; target private.knowledge_entries;
  rec private.knowledge_receipts; r public.content_reports; draft jsonb; explanation text; concern text:=req->>'concern';
  allowed text[]; keyed boolean:=op in ('create','correct','withdraw'); digest bytea; projection jsonb; reason text; asked boolean;
begin
  select c.actor into claimed from private.ks_claims() c;
  if claimed is null then return private.ks_status('unavailable'); end if;
  if keyed and request_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('ks:request:'||claimed||':'||request_key,0));
    select * into rec from private.knowledge_receipts t where t.actor_id=claimed and t.request_id=request_key;
    if op='create' then entry_id:=rec.entry_id; end if;
  end if;
  if rid is not null and op in ('dismiss','remove') then
    select cr.target_id,cr.reporter_id into entry_id,reporter from public.content_reports cr where cr.id=rid and cr.kind='knowledge_entry';
  end if;
  select e.author_id into author from private.knowledge_entries e where e.id=entry_id;
  participants:=array[author,reporter];
  if op in ('dismiss','remove','withdraw') and entry_id is not null then
    select array_agg(distinct cr.reporter_id order by cr.reporter_id) into open_reporters
      from public.content_reports cr where cr.knowledge_target=entry_id and cr.resolved_at is null;
    participants:=participants||coalesce(open_reporters,'{}');
  end if;
  actor:=private.ks_lock_actor(participants);
  if actor is null then return private.ks_status('unavailable'); end if;
  if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
  if jsonb_typeof(req) is distinct from 'object' then return private.ks_status('invalid'); end if;
  case op
    when 'create' then allowed:=array['requestId','draft'];
    when 'correct' then allowed:=array['requestId','entryId','expectedRevision','draft','explanation'];
    when 'withdraw' then allowed:=array['requestId','entryId','expectedRevision'];
    when 'report' then allowed:=array['entryId','expectedRevision','concern'];
    when 'dismiss' then allowed:=array['reportId'];
    when 'remove' then allowed:=array['reportId','expectedRevision'];
    when 'sign','review' then allowed:=array['documentId','versionId'];
    else return private.ks_status('invalid');
  end case;
  if req-(allowed||array['operation'])<>'{}' or not req?&allowed or
    ('entryId'=any(allowed) and private.ks_uuid(req->>'entryId') is null) or (keyed and request_key is null) or
    ('expectedRevision'=any(allowed) and expected is null) or ('reportId'=any(allowed) and rid is null) then return private.ks_status('invalid'); end if;
  if op in ('sign','review') then
    if doc_id is null or ver_id is null then return private.ks_status('invalid'); end if;
    perform d.id from public.documents d where d.id=doc_id for update;
    perform v.id from public.document_versions v where v.document_id=doc_id and v.id=ver_id for share;
    if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
    projection:=private.ks_document(doc_id,ver_id,actor,private.club_date());
    if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
    if projection is null then return private.ks_status('unavailable'); end if;
    if op='review' and coalesce((projection#>>'{publisher,canReview}')::boolean,false) is false then
      reason:=case when projection->'publisher'='null' then case when projection->>'chapterLabel' is null then 'Only the NEC can do that.' else 'Only that chapter’s board can do that.' end
        when projection->>'reviewMonths' is null then 'This document has no review cycle.' else 'Nothing is in force yet, so there’s nothing to review.' end;
    elsif op='sign' and (projection->>'canSign')::boolean is false then
      select m.status not in ('family','legacy') and (d.chapter_id is null or d.chapter_id=m.chapter_id) into asked
        from public.members m,public.documents d where m.id=actor and d.id=doc_id;
      reason:=case when not (projection->>'asksSignOff')::boolean then 'This document doesn’t ask for sign-off.'
        when not asked then 'You’re not asked to sign this document.' else 'That version isn’t the one in force. Open the document again, then sign.' end;
    end if;
    if reason is not null then return jsonb_build_object('status','refused','reason',reason); end if;
    -- Both canonical functions check their own rules again at the point of mutation.
    if op='sign' then perform public.sign_document(ver_id); else perform public.mark_document_reviewed(doc_id); end if;
    return private.ks_status('applied');
  end if;
  if op in ('create','correct') then
    draft:=private.ks_draft(req->'draft');
    if draft is null then return private.ks_status('invalid'); end if;
    req:=jsonb_set(req,'{draft}',draft);
    if op='correct' then
      explanation:=private.ks_words(req->'explanation',1,240);
      if explanation is null then return private.ks_status('invalid'); end if;
      req:=jsonb_set(req,'{explanation}',to_jsonb(explanation));
    end if;
  end if;
  if op='report' and (concern is null or concern not in ('Incorrect or out of date','Posting rules concern')) then return private.ks_status('invalid'); end if;
  if keyed then
    -- Canonicalise wire UUID and numeric representations before hashing.
    req:=req-'requestId';
    if req?'entryId' then req:=req||jsonb_build_object('entryId',entry_id,'expectedRevision',expected); end if;
    digest:=sha256(convert_to(req::text,'UTF8'));
    if rec.request_id is not null and rec.digest<>digest then return private.ks_status('conflict'); end if;
  end if;
  if entry_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('ks:entry:'||entry_id,0));
    select * into target from private.knowledge_entries e where e.id=entry_id for update;
    if target.author_id is distinct from author then return private.ks_status('unavailable'); end if;
    perform cr.id from public.content_reports cr where cr.knowledge_target=entry_id order by cr.id for update;
    if op in ('dismiss','remove','withdraw') then
      select array_agg(distinct cr.reporter_id order by cr.reporter_id) into current_reporters
        from public.content_reports cr where cr.knowledge_target=entry_id and cr.resolved_at is null;
      if current_reporters is distinct from open_reporters then
        raise exception using errcode='KS002',message='Report participants changed';
      end if;
    end if;
  end if;
  if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
  if rec.request_id is not null then
    if target.author_id=actor and (target.state='active' or op='withdraw' and target.state='withdrawn') then return private.ks_status('applied'); end if;
    return private.ks_status('unavailable');
  end if;
  if op='create' then
    if not private.posting_rules_agreed(actor) then return jsonb_build_object('status','refused','reason','Agree to the club rules for chats and posts first.'); end if;
    insert into private.knowledge_entries(author_id,kind,title,note,source_label,source_url,source_date)
      values(actor,draft->>'kind',draft->>'title',draft->>'note',draft->>'sourceLabel',draft->>'url',(draft->>'sourceDate')::date)
      returning id into entry_id;
  else
    if target.id is null or target.state<>'active' then return private.ks_status('unavailable'); end if;
    if op in ('dismiss','remove') then
      select * into r from public.content_reports cr where cr.id=rid and cr.knowledge_target=entry_id and cr.reporter_id=reporter and cr.resolved_at is null;
      if r.id is null or not private.is_any_board() or not private.can_act_on_content_report(rid) then return private.ks_status('unavailable'); end if;
      if op='remove' and not private.ks_eligible(author) then return private.ks_status('unavailable'); end if;
    else
      if not private.ks_visible(target,actor) or ((op='report')=(actor=author)) then return private.ks_status('unavailable'); end if;
    end if;
    if expected<>target.revision then return private.ks_status('conflict'); end if;
    case op
      when 'report' then
        insert into public.content_reports(kind,target_id,reporter_id,knowledge_revision,reason,snapshot)
          values('knowledge_entry',entry_id,actor,expected,concern,'');
      when 'correct' then
        if not private.posting_rules_agreed(actor) then return jsonb_build_object('status','refused','reason','Agree to the club rules for chats and posts first.'); end if;
        if target.kind<>draft->>'kind' then return private.ks_status('invalid'); end if;
        if target.revision=2147483647 then return private.ks_status('conflict'); end if;
        update private.knowledge_entries e set title=draft->>'title',note=draft->>'note',source_label=draft->>'sourceLabel',source_url=draft->>'url',
          source_date=(draft->>'sourceDate')::date,explanation=ks_apply.explanation,corrected_at=clock_timestamp(),revision=e.revision+1 where e.id=entry_id;
      when 'withdraw','remove','dismiss' then
        if op<>'dismiss' then
          update private.knowledge_entries e set state=case op when 'withdraw' then 'withdrawn' else 'removed' end,
            title=null,note=null,source_label=null,source_url=null,source_date=null,explanation=null,shared_at=null,corrected_at=null,
            revision=least(e.revision::bigint+1,2147483647)::int where e.id=entry_id;
        end if;
        update public.content_reports cr set resolved_at=clock_timestamp(),resolved_by=actor,
          outcome=(case when op='dismiss' then 'dismissed' else 'removed' end)::public.report_outcome where cr.knowledge_target=entry_id and cr.resolved_at is null;
    end case;
  end if;
  if keyed then insert into private.knowledge_receipts(actor_id,request_id,entry_id,digest) values(actor,request_key,entry_id,digest); end if;
  return private.ks_status('applied');
end $$;
create function public.knowledge_shelf_command(p_request jsonb) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare result jsonb; attempt int;
begin
  for attempt in 1..2 loop
  begin
    result:=private.ks_apply(p_request);
    if not private.ks_day() then raise exception using errcode='KS001',message='Club day changed'; end if;
    return result;
  exception when sqlstate 'KS001' then return private.ks_status('club_day_changed');
    when sqlstate 'KS002' then
      -- The subtransaction has released its identity and subject locks. Rediscover once.
      if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
      if attempt=2 then return private.ks_status('conflict'); end if;
    when raise_exception then
      if not private.ks_day() then return private.ks_status('club_day_changed'); end if;
      if sqlerrm=any(array['Sign in first.','Only approved members can do that.','That document isn’t in the library.',
        'That version isn’t in the library.','Only the NEC can do that.','Only that chapter’s board can do that.',
        'This document has no review cycle.','Nothing is in force yet, so there’s nothing to review.',
        'This document doesn’t ask for sign-off.','You’re not asked to sign this document.',
        'That version isn’t the one in force. Open the document again, then sign.']) then
        return jsonb_build_object('status','refused','reason',sqlerrm);
      end if;
      raise;
  end;
  end loop;
end $$;

-- Keep every helper and original dispatch alias private, including defaults in test/host schemas.
do $$ declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace='private'::regnamespace and left(proname,3)='ks_' loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
  end loop;
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and
    (left(proname,16)='knowledge_shelf_' or proname in ('content_reports_v2','report_content','resolve_content_report')) loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;
commit;
