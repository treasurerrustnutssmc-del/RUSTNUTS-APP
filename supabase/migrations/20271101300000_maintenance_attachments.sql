-- G01 private receipt files. Existing journal order: auth -> bike -> book -> entry -> file/request.
-- Storage objects are read-only here; the service API writes bytes and the existing purge worker removes them.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('maintenance-attachments','maintenance-attachments',false,10485760,array['image/jpeg','application/pdf']);

create table public.bike_maintenance_attachments(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,book_id uuid not null references public.bike_maintenance_books(id) on delete cascade,
 entry_id uuid not null references public.bike_maintenance_entries(id) on delete cascade,
 book_revision integer not null check(book_revision between 1 and 2147483646),
 entry_revision integer not null check(entry_revision between 1 and 2147483646),
 name text not null check(char_length(name) between 1 and 120),
 content_type text not null check(content_type in ('image/jpeg','application/pdf')),
 byte_size integer not null check(byte_size between 1 and 10485760),
 sha256 text not null check(sha256~'^[0-9a-f]{64}$'),intent_fingerprint text not null check(intent_fingerprint~'^[0-9a-f]{64}$'),
 object_path text not null unique,state text not null check(state in ('pending','saved')),
 created_at timestamptz not null default clock_timestamp(),expires_at timestamptz,published_at timestamptz,
 result_book_revision integer,result_entry_revision integer,
 unique(owner_id,request_id),
 check(object_path=id::text||case content_type when 'image/jpeg' then '.jpg' else '.pdf' end),
 constraint maintenance_attachments_lifecycle check((state='pending' and expires_at is not null and published_at is null and result_book_revision is null and result_entry_revision is null)
  or(state='saved' and expires_at is null and published_at is not null and result_book_revision is not null and result_entry_revision is not null
   and result_book_revision=book_revision+1 and result_entry_revision=entry_revision+1))
);
create index maintenance_attachments_entry on public.bike_maintenance_attachments(book_id,entry_id,id);
create index maintenance_attachments_entry_parent on public.bike_maintenance_attachments(entry_id);
create index maintenance_attachments_expiry on public.bike_maintenance_attachments(expires_at,owner_id,book_id,entry_id) where state='pending';
create table private.maintenance_attachment_requests(
 owner_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,
 intent_fingerprint text not null check(intent_fingerprint~'^[0-9a-f]{64}$'),
 state text not null check(state in ('pending','saved','removed')),attachment_id uuid,
 primary key(owner_id,request_id),
 check((state='removed' and attachment_id is null) or(state in ('pending','saved') and attachment_id is not null))
);
alter table public.bike_maintenance_attachments enable row level security;
alter table private.maintenance_attachment_requests enable row level security;
revoke all on public.bike_maintenance_attachments,private.maintenance_attachment_requests from public,anon,authenticated,service_role;
grant select on public.bike_maintenance_attachments to service_role;
-- Deliberately no client Storage policy or direct manifest write grant.

create function private.maintenance_attachment_intent(raw jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare n text;ct text;br numeric;er numeric;bs numeric;k text;begin
 begin
  if raw is null or jsonb_typeof(raw)<>'object' or (select count(*) from jsonb_object_keys(raw))<>9
   or not raw?&array['request_id','book_id','entry_id','book_revision','entry_revision','name','content_type','byte_size','sha256'] then raise exception 'invalid';end if;
  foreach k in array array['request_id','book_id','entry_id'] loop
   if jsonb_typeof(raw->k)<>'string' or raw->>k!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid';end if;
  end loop;
  foreach k in array array['book_revision','entry_revision','byte_size'] loop
   if jsonb_typeof(raw->k)<>'number' then raise exception 'invalid';end if;
  end loop;
  br:=(raw->>'book_revision')::numeric;er:=(raw->>'entry_revision')::numeric;bs:=(raw->>'byte_size')::numeric;
  if br<1 or br>2147483646 or trunc(br)<>br or er<1 or er>2147483646 or trunc(er)<>er or bs<1 or bs>10485760 or trunc(bs)<>bs then raise exception 'invalid';end if;
  n:=raw->>'name';ct:=raw->>'content_type';
  if jsonb_typeof(raw->'name')<>'string' or char_length(n) not between 1 and 120 or n<>private.maintenance_trim(n)
   or n in('.','..') or position('/' in n)>0 or position(chr(92) in n)>0
   or exists(select 1 from generate_series(1,char_length(n)) x where ascii(substr(n,x,1)) between 0 and 31 or ascii(substr(n,x,1)) between 127 and 159)
   or jsonb_typeof(raw->'content_type')<>'string' or ct not in('image/jpeg','application/pdf')
   or jsonb_typeof(raw->'sha256')<>'string' or raw->>'sha256'!~'^[0-9a-f]{64}$' then raise exception 'invalid';end if;
 exception when others then raise exception 'Choose a JPEG photo or PDF receipt up to 10 MiB.';end;
 return raw||jsonb_build_object('book_revision',br::integer,'entry_revision',er::integer,'byte_size',bs::integer);
end$$;
create function private.maintenance_attachment_fingerprint(i jsonb) returns text language sql immutable set search_path='' as $$
 select encode(pg_catalog.sha256(convert_to('['||string_agg(v::text,',' order by ord)||']','UTF8')),'hex')
 from jsonb_array_elements(jsonb_build_array(i->'request_id',i->'book_id',i->'entry_id',i->'book_revision',i->'entry_revision',i->'name',i->'content_type',i->'byte_size',i->'sha256')) with ordinality x(v,ord);
$$;
create function private.maintenance_attachment_intent_json(a public.bike_maintenance_attachments) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('request_id',a.request_id,'book_id',a.book_id,'entry_id',a.entry_id,'book_revision',a.book_revision,'entry_revision',a.entry_revision,
  'name',a.name,'content_type',a.content_type,'byte_size',a.byte_size,'sha256',a.sha256);
$$;
create function private.maintenance_attachment_file_json(a public.bike_maintenance_attachments) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',a.id,'book_id',a.book_id,'entry_id',a.entry_id,'name',a.name,'content_type',a.content_type,'byte_size',a.byte_size,
  'created_at',to_char(a.published_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
$$;
create function private.maintenance_attachment_queue(p_path text,p_owner uuid) returns void language sql security definer set search_path='' as $$
 insert into private.storage_purge(bucket,path,member_id)
 select 'maintenance-attachments',p_path,p_owner
 where not exists(select 1 from private.storage_purge where bucket='maintenance-attachments' and path=p_path and done_at is null);
$$;
create function private.maintenance_attachment_deleted() returns trigger language plpgsql security definer set search_path='' as $$begin
 update private.maintenance_attachment_requests set state='removed',attachment_id=null where owner_id=old.owner_id and request_id=old.request_id;
 perform private.maintenance_attachment_queue(old.object_path,old.owner_id);return old;
end$$;
create trigger maintenance_attachment_deleted after delete on public.bike_maintenance_attachments for each row execute function private.maintenance_attachment_deleted();

create function private.maintenance_attachment_lock(p_book uuid,p_entry uuid,p_write boolean default false) returns public.bike_maintenance_entries
 language plpgsql security definer set search_path='' as $$declare b public.bike_maintenance_books;e public.bike_maintenance_entries;begin
 b:=private.maintenance_lock_book(p_book,p_write);
 select * into e from public.bike_maintenance_entries where id=p_entry and book_id=b.id for update;
 if not found then raise exception 'This service history is unavailable.';end if;return e;
end$$;
-- Call only after holding the owning book/entry locks. Invalidated reservations never revive.
create function private.maintenance_attachment_expire(p_book uuid,p_entry uuid) returns integer language plpgsql security definer set search_path='' as $$declare n integer;begin
 delete from public.bike_maintenance_attachments a using public.bike_maintenance_books b,public.bike_maintenance_entries e
 where a.book_id=p_book and a.entry_id=p_entry and b.id=a.book_id and e.id=a.entry_id and a.state='pending'
  and(a.expires_at<=clock_timestamp() or a.book_revision<>b.revision or a.entry_revision<>e.revision or b.archived_at is not null);
 get diagnostics n=row_count;return n;
end$$;
create function private.maintenance_attachment_result(p_owner uuid,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r private.maintenance_attachment_requests;a public.bike_maintenance_attachments;begin
 select * into r from private.maintenance_attachment_requests where owner_id=p_owner and request_id=p_request;
 if not found then return jsonb_build_object('owner_id',p_owner,'request_id',p_request,'state','absent');end if;
 if r.state='removed' then return jsonb_build_object('owner_id',p_owner,'request_id',p_request,'state','removed');end if;
 select * into a from public.bike_maintenance_attachments where id=r.attachment_id and owner_id=p_owner;
 if not found then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 if r.state='pending' then return jsonb_build_object('owner_id',p_owner,'request_id',p_request,'state','pending','intent',private.maintenance_attachment_intent_json(a));end if;
 return jsonb_build_object('owner_id',p_owner,'request_id',p_request,'state','saved','attachment',private.maintenance_attachment_file_json(a),
  'book_revision',a.result_book_revision,'entry_revision',a.result_entry_revision);
end$$;
create function private.maintenance_attachment_object_ok(a public.bike_maintenance_attachments) returns boolean language plpgsql security definer set search_path='' as $$begin
 perform 1 from storage.objects o where o.bucket_id='maintenance-attachments' and o.name=a.object_path
  and o.metadata->'size'=to_jsonb(a.byte_size) and o.metadata->>'mimetype'=a.content_type
  and o.user_metadata=jsonb_build_object('attachment_id',a.id::text,'request_id',a.request_id::text,'owner_id',a.owner_id::text,'sha256',a.sha256,'intent_fingerprint',a.intent_fingerprint)
 for share;
 return found;
end$$;

create function public.reserve_bike_maintenance_attachment(p_intent jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);i jsonb:=private.maintenance_attachment_intent(p_intent);fingerprint text;
 r private.maintenance_attachment_requests;b public.bike_maintenance_books;e public.bike_maintenance_entries;a public.bike_maintenance_attachments;aid uuid:=gen_random_uuid();begin
 fingerprint:=private.maintenance_attachment_fingerprint(i);
 perform pg_advisory_xact_lock(hashtextextended(me::text||':'||(i->>'request_id'),300));
 select * into r from private.maintenance_attachment_requests where owner_id=me and request_id=(i->>'request_id')::uuid;
 if found and r.intent_fingerprint<>fingerprint then raise exception 'This request was already used. Check your service history.';end if;
 if r.state='removed' then return private.maintenance_attachment_result(me,r.request_id);end if;
 begin e:=private.maintenance_attachment_lock((i->>'book_id')::uuid,(i->>'entry_id')::uuid,false);
 exception when raise_exception then
  if exists(select 1 from private.maintenance_attachment_requests where owner_id=me and request_id=(i->>'request_id')::uuid and state='removed') then return private.maintenance_attachment_result(me,(i->>'request_id')::uuid);end if;raise;
 end;
 perform private.maintenance_attachment_expire(e.book_id,e.id);
 select * into r from private.maintenance_attachment_requests where owner_id=me and request_id=(i->>'request_id')::uuid for update;
 if found then return private.maintenance_attachment_result(me,r.request_id);end if;
 perform private.maintenance_owner(true,false);
 select * into b from public.bike_maintenance_books where id=e.book_id;
 if b.archived_at is not null then raise exception 'This bike was removed. You can read or delete its history.';end if;
 perform private.maintenance_revision(b.revision,(i->>'book_revision')::integer);perform private.maintenance_revision(e.revision,(i->>'entry_revision')::integer);
 if (select count(*) from public.bike_maintenance_attachments where entry_id=e.id)>=3 then raise exception 'This service entry already has three receipts or pending uploads.';end if;
 insert into public.bike_maintenance_attachments(id,owner_id,request_id,book_id,entry_id,book_revision,entry_revision,name,content_type,byte_size,sha256,intent_fingerprint,object_path,state,expires_at)
 values(aid,me,(i->>'request_id')::uuid,b.id,e.id,b.revision,e.revision,i->>'name',i->>'content_type',(i->>'byte_size')::integer,i->>'sha256',fingerprint,
  aid::text||case i->>'content_type' when 'image/jpeg' then '.jpg' else '.pdf' end,'pending',clock_timestamp()+interval '24 hours') returning * into a;
 insert into private.maintenance_attachment_requests(owner_id,request_id,intent_fingerprint,state,attachment_id) values(me,a.request_id,fingerprint,'pending',a.id);
 return private.maintenance_attachment_result(me,a.request_id);
end$$;

create function public.finalize_bike_maintenance_attachment(p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);r private.maintenance_attachment_requests;a public.bike_maintenance_attachments;b public.bike_maintenance_books;e public.bike_maintenance_entries;begin
 perform pg_advisory_xact_lock(hashtextextended(me::text||':'||p_request::text,300));
 select * into r from private.maintenance_attachment_requests where owner_id=me and request_id=p_request;
 if not found then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 if r.state='removed' then return private.maintenance_attachment_result(me,p_request);end if;
 select * into a from public.bike_maintenance_attachments where id=r.attachment_id and owner_id=me;
 if not found then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 begin e:=private.maintenance_attachment_lock(a.book_id,a.entry_id,false);
 exception when raise_exception then
  if exists(select 1 from private.maintenance_attachment_requests where owner_id=me and request_id=p_request and state='removed') then return private.maintenance_attachment_result(me,p_request);end if;raise;
 end;
 perform private.maintenance_attachment_expire(e.book_id,e.id);
 select * into r from private.maintenance_attachment_requests where owner_id=me and request_id=p_request for update;
 if r.state='removed' then return private.maintenance_attachment_result(me,p_request);end if;
 select * into a from public.bike_maintenance_attachments where id=r.attachment_id for update;
 if not found then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 if not private.maintenance_attachment_object_ok(a) then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 if r.state='saved' then return private.maintenance_attachment_result(me,p_request);end if;
 perform private.maintenance_owner(true,false);
 select * into b from public.bike_maintenance_books where id=e.book_id;
 perform private.maintenance_revision(b.revision,a.book_revision);perform private.maintenance_revision(e.revision,a.entry_revision);
 if b.archived_at is not null then raise exception 'This bike was removed. You can read or delete its history.';end if;
 if a.expires_at<=clock_timestamp() then delete from public.bike_maintenance_attachments where id=a.id;return private.maintenance_attachment_result(me,p_request);end if;
 update public.bike_maintenance_attachments set state='saved',expires_at=null,published_at=clock_timestamp(),result_book_revision=b.revision+1,result_entry_revision=e.revision+1 where id=a.id;
 update private.maintenance_attachment_requests set state='saved' where owner_id=me and request_id=p_request;
 update public.bike_maintenance_entries set revision=revision+1,updated_at=clock_timestamp() where id=e.id;
 perform private.maintenance_bump(b.id);
 return private.maintenance_attachment_result(me,p_request);
end$$;

create function public.bike_maintenance_attachments(p_book uuid,p_entry uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);e public.bike_maintenance_entries;b public.bike_maintenance_books;items jsonb;pending integer;begin
 e:=private.maintenance_attachment_lock(p_book,p_entry,false);perform private.maintenance_attachment_expire(p_book,p_entry);
 select * into b from public.bike_maintenance_books where id=p_book;
 select coalesce(jsonb_agg(private.maintenance_attachment_file_json(a) order by a.published_at,a.id),'[]'::jsonb) into items from public.bike_maintenance_attachments a where a.entry_id=p_entry and a.state='saved';
 select count(*) into pending from public.bike_maintenance_attachments where entry_id=p_entry and state='pending';
 return jsonb_build_object('owner_id',me,'book_id',p_book,'entry_id',p_entry,'book_revision',b.revision,'entry_revision',e.revision,'pending_count',pending,'items',items);
end$$;
create function public.bike_maintenance_attachment_request(p_book uuid,p_entry uuid,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);r private.maintenance_attachment_requests;a public.bike_maintenance_attachments;begin
 if p_request is null then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 perform pg_advisory_xact_lock(hashtextextended(me::text||':'||p_request::text,300));
 select * into r from private.maintenance_attachment_requests where owner_id=me and request_id=p_request;
 if not found or r.state='removed' then return private.maintenance_attachment_result(me,p_request);end if;
 select * into a from public.bike_maintenance_attachments where id=r.attachment_id;
 if not found or a.book_id<>p_book or a.entry_id<>p_entry then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 begin perform private.maintenance_attachment_lock(p_book,p_entry,false);
 exception when raise_exception then
  if exists(select 1 from private.maintenance_attachment_requests where owner_id=me and request_id=p_request and state='removed') then return private.maintenance_attachment_result(me,p_request);end if;raise;
 end;
 perform private.maintenance_attachment_expire(p_book,p_entry);return private.maintenance_attachment_result(me,p_request);
end$$;
create function public.bike_maintenance_attachment(p_book uuid,p_entry uuid,p_attachment uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);a public.bike_maintenance_attachments;begin
 perform private.maintenance_attachment_lock(p_book,p_entry,false);
 select * into a from public.bike_maintenance_attachments where id=p_attachment and owner_id=me and book_id=p_book and entry_id=p_entry and state='saved';
 if not found or not private.maintenance_attachment_object_ok(a) then raise exception 'This receipt is unavailable. Refresh the service entry.';end if;
 perform private.maintenance_owner(false,false);
 return jsonb_build_object('owner_id',me,'attachment',private.maintenance_attachment_file_json(a));
end$$;
create function public.remove_bike_maintenance_attachment(p_book uuid,p_entry uuid,p_attachment uuid,p_book_revision integer,p_revision integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);b public.bike_maintenance_books;e public.bike_maintenance_entries;a public.bike_maintenance_attachments;changed boolean:=false;begin
 if p_book_revision is null or p_revision is null or p_book_revision not between 1 and 2147483646 or p_revision not between 1 and 2147483646 then raise exception 'This record changed. Refresh it and try again.';end if;
 select * into b from public.bike_maintenance_books where id=p_book;
 if found and b.owner_id<>me then raise exception 'This service history is unavailable.';end if;
 if not found or not exists(select 1 from public.bike_maintenance_entries where id=p_entry and book_id=p_book) then
  return jsonb_build_object('owner_id',me,'book_id',p_book,'entry_id',p_entry,'attachment_id',p_attachment,'state','removed','changed',false,'book_revision',null,'entry_revision',null);end if;
 begin e:=private.maintenance_attachment_lock(p_book,p_entry,false);
 exception when raise_exception then
  if not exists(select 1 from public.bike_maintenance_books where id=p_book and owner_id=me)
   or not exists(select 1 from public.bike_maintenance_entries where id=p_entry and book_id=p_book) then
   return jsonb_build_object('owner_id',me,'book_id',p_book,'entry_id',p_entry,'attachment_id',p_attachment,'state','removed','changed',false,'book_revision',null,'entry_revision',null);end if;raise;
 end;
 select * into b from public.bike_maintenance_books where id=p_book;
 select * into a from public.bike_maintenance_attachments where id=p_attachment and owner_id=me and book_id=p_book and entry_id=p_entry for update;
 if found then
  perform private.maintenance_revision(b.revision,p_book_revision);perform private.maintenance_revision(e.revision,p_revision);
  delete from public.bike_maintenance_attachments where id=a.id;
  update public.bike_maintenance_entries set revision=revision+1,updated_at=clock_timestamp() where id=e.id returning * into e;
  perform private.maintenance_bump(b.id);b.revision:=b.revision+1;changed:=true;
 elsif b.revision<p_book_revision or e.revision<p_revision then raise exception 'This record changed. Refresh it and try again.';end if;
 return jsonb_build_object('owner_id',me,'book_id',p_book,'entry_id',p_entry,'attachment_id',p_attachment,'state','removed','changed',changed,'book_revision',b.revision,'entry_revision',e.revision);
end$$;

-- Cleanup takes the same parent order and skips active user transactions rather than locking a file first.
create function private.maintenance_attachment_sweep_entry(p_owner uuid,p_book uuid,p_entry uuid) returns integer language plpgsql security definer set search_path='' as $$
declare b public.bike_maintenance_books;begin
 perform 1 from auth.users where id=p_owner for key share skip locked;if not found then return 0;end if;
 select * into b from public.bike_maintenance_books where id=p_book and owner_id=p_owner;if not found then return 0;end if;
 if b.bike_id is not null then perform 1 from public.bikes where id=b.bike_id and member_id=p_owner for update skip locked;if not found then return 0;end if;end if;
 perform 1 from public.bike_maintenance_books where id=p_book and owner_id=p_owner for update skip locked;if not found then return 0;end if;
 perform 1 from public.bike_maintenance_entries where id=p_entry and book_id=p_book for update skip locked;if not found then return 0;end if;
 return private.maintenance_attachment_expire(p_book,p_entry);
end$$;
create function public.sweep_maintenance_attachments() returns jsonb language plpgsql security definer set search_path='' as $$
declare item record;expired integer:=0;queued integer:=0;begin
 if not pg_try_advisory_xact_lock(hashtextextended('maintenance-attachments-sweep',300)) then return jsonb_build_object('expired',0,'queued',0);end if;
 for item in select distinct a.owner_id,a.book_id,a.entry_id from public.bike_maintenance_attachments a
  join public.bike_maintenance_books b on b.id=a.book_id join public.bike_maintenance_entries e on e.id=a.entry_id
  where a.state='pending' and(a.expires_at<=clock_timestamp() or a.book_revision<>b.revision or a.entry_revision<>e.revision or b.archived_at is not null)
  order by a.owner_id,a.book_id,a.entry_id limit 500 loop
  expired:=expired+private.maintenance_attachment_sweep_entry(item.owner_id,item.book_id,item.entry_id);
 end loop;
 -- The shared worker tries five times per batch. Rearm only this bucket's released or expired leases.
 -- Keep the last error for diagnostics and never interfere with a worker's active fifth attempt.
 with retryable as (
  select id from private.storage_purge where bucket='maintenance-attachments' and done_at is null and attempts>=5
   and(taken_at is null or taken_at<clock_timestamp()-interval '10 minutes')
  order by id limit 1000 for update skip locked
 ) update private.storage_purge q set attempts=0,taken_at=null from retryable r where q.id=r.id;
 -- Completed earlier purge rows do not hide a newly arrived object. Only a currently pending row suppresses another queue item.
 insert into private.storage_purge(bucket,path,member_id)
 select 'maintenance-attachments',o.name,
  case when o.user_metadata->>'owner_id'~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (o.user_metadata->>'owner_id')::uuid end
 from storage.objects o where o.bucket_id='maintenance-attachments'
  and not exists(select 1 from public.bike_maintenance_attachments a where a.object_path=o.name)
  and not exists(select 1 from private.storage_purge q where q.bucket='maintenance-attachments' and q.path=o.name and q.done_at is null)
 order by o.name limit 1000;
 get diagnostics queued=row_count;return jsonb_build_object('expired',expired,'queued',queued);
end$$;

do $$declare f record;begin
 for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname like 'maintenance_attachment_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 end loop;
end$$;
revoke all on function public.reserve_bike_maintenance_attachment(jsonb),public.finalize_bike_maintenance_attachment(uuid),
 public.bike_maintenance_attachments(uuid,uuid),public.bike_maintenance_attachment_request(uuid,uuid,uuid),
 public.bike_maintenance_attachment(uuid,uuid,uuid),public.remove_bike_maintenance_attachment(uuid,uuid,uuid,integer,integer),
 public.sweep_maintenance_attachments() from public,anon,authenticated,service_role;
grant execute on function public.reserve_bike_maintenance_attachment(jsonb),public.finalize_bike_maintenance_attachment(uuid),
 public.bike_maintenance_attachments(uuid,uuid),public.bike_maintenance_attachment_request(uuid,uuid,uuid),
 public.bike_maintenance_attachment(uuid,uuid,uuid),public.remove_bike_maintenance_attachment(uuid,uuid,uuid,integer,integer) to authenticated;
grant execute on function public.sweep_maintenance_attachments() to service_role;
