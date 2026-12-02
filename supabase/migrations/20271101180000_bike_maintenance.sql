-- Owner-only journals. Normal writes: auth KEY SHARE -> bike -> book -> child/receipt.
-- Legacy bike deletion already owns bike, then archives book (never locks auth).
-- Auth BEFORE DELETE prelocks bikes then books before FK cascades to avoid inversion.
create table public.bike_maintenance_books (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id) on delete cascade,
 bike_id uuid unique references public.bikes(id) on delete set null,
 make text not null, model text not null, year integer, nickname text,
 archived_at timestamptz, odometer_km integer check(odometer_km between 0 and 2000000), odometer_on date,
 revision integer not null default 1 check(revision>0), created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 check((odometer_km is null)=(odometer_on is null)), check((bike_id is null)=(archived_at is not null))
);
create index bike_maintenance_books_owner on public.bike_maintenance_books(owner_id,id);
create table public.bike_maintenance_entries (
 id uuid primary key default gen_random_uuid(), book_id uuid not null references public.bike_maintenance_books(id) on delete cascade,
 performed_on date not null, kind text not null check(kind in ('service','repair','parts','inspection','other')),
 summary text not null check(char_length(summary) between 1 and 120), odometer_km integer check(odometer_km between 0 and 2000000),
 parts text not null default '' check(char_length(parts)<=1000), notes text not null default '' check(char_length(notes)<=2000),
 revision integer not null default 1 check(revision>0), created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp()
);
create index bike_maintenance_entries_page on public.bike_maintenance_entries(book_id,performed_on desc,id desc);
create table public.bike_maintenance_tasks (
 id uuid primary key default gen_random_uuid(), book_id uuid not null references public.bike_maintenance_books(id) on delete cascade,
 title text not null check(char_length(title) between 1 and 120), due_on date, due_km integer check(due_km between 0 and 2000000),
 completed_at timestamptz, revision integer not null default 1 check(revision>0),
 created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(), check(due_on is not null or due_km is not null)
);
create index bike_maintenance_tasks_page on public.bike_maintenance_tasks(book_id,created_at desc,id desc);
create table public.bike_maintenance_receipts (
 owner_id uuid not null references auth.users(id) on delete cascade, request_id uuid not null,
 operation text not null check(operation in ('work','task')), book_id uuid, payload_hash bytea,
 outcome text not null check(outcome in ('saved','removed')), entry_id uuid, task_id uuid,
 primary key(owner_id,request_id), check(outcome<>'removed' or (book_id is null and payload_hash is null and entry_id is null and task_id is null))
);
create index bike_maintenance_receipts_book on public.bike_maintenance_receipts(book_id);
alter table public.bike_maintenance_books enable row level security;
alter table public.bike_maintenance_entries enable row level security;
alter table public.bike_maintenance_tasks enable row level security;
alter table public.bike_maintenance_receipts enable row level security;
revoke all on public.bike_maintenance_books,public.bike_maintenance_entries,public.bike_maintenance_tasks,public.bike_maintenance_receipts from public,anon,authenticated;

create function private.maintenance_owner(p_write boolean default false,p_lock boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); found_id uuid;
begin
 if me is null then raise exception 'This service history is unavailable.'; end if;
 if p_lock then select id into found_id from auth.users where id=me for key share;
 else select id into found_id from auth.users where id=me; end if;
 if found_id is null or not exists(select 1 from public.members where id=me and account_deleted_on is null) then raise exception 'This service history is unavailable.'; end if;
 if p_write and not private.is_approved(me) then raise exception 'Only approved owners can add or change service history.'; end if;
 return me;
end $$;
create function private.maintenance_lock_erasure() returns trigger language plpgsql security definer set search_path='' as $$ begin
 perform id from public.bikes where member_id=old.id order by id for update;
 perform id from public.bike_maintenance_books where owner_id=old.id order by id for update;
 return old;
end $$;
create trigger maintenance_lock_account_erasure before delete on auth.users for each row execute function private.maintenance_lock_erasure();
create function private.maintenance_archive_bike() returns trigger language plpgsql security definer set search_path='' as $$ begin
 update public.bike_maintenance_books set bike_id=null,archived_at=clock_timestamp(),make=old.make,model=old.model,year=old.year,nickname=old.nickname,revision=revision+1,updated_at=clock_timestamp()
 where bike_id=old.id and owner_id=old.member_id;
 return old;
end $$;
create trigger maintenance_archive_bike before delete on public.bikes for each row execute function private.maintenance_archive_bike();
create function private.maintenance_lock_book(p_id uuid,p_write boolean default false) returns public.bike_maintenance_books language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true); b public.bike_maintenance_books; linked uuid;
begin
 select * into b from public.bike_maintenance_books where id=p_id and owner_id=me;
 if not found then raise exception 'This service history is unavailable.'; end if;
 if b.bike_id is not null then select id into linked from public.bikes where id=b.bike_id and member_id=me for update; end if;
 select * into b from public.bike_maintenance_books where id=p_id and owner_id=me for update;
 if not found or b.bike_id is not null and linked is distinct from b.bike_id then raise exception 'This service history is unavailable.'; end if;
 if p_write then
  perform private.maintenance_owner(true,false);
  if b.archived_at is not null then raise exception 'This bike was removed. You can read or delete its history.'; end if;
 end if;
 return b;
end $$;
create function private.maintenance_bump(p_id uuid) returns void language sql security definer set search_path='' as $$
 update public.bike_maintenance_books set revision=revision+1,updated_at=clock_timestamp() where id=p_id;
$$;
create function private.maintenance_revision(actual integer,expected integer) returns void language plpgsql set search_path='' as $$ begin
 if expected is null or actual<>expected then raise exception 'This record changed. Refresh it and try again.'; end if;
end $$;
create function private.maintenance_trim(v text) returns text language sql immutable set search_path='' as $$
 select btrim(coalesce(v,''),E' \t\r\n'||chr(11)||chr(12)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279));
$$;
create function private.maintenance_day(v text,message text) returns date language plpgsql immutable set search_path='' as $$ declare d date; begin
 begin d:=v::date; if v is null or v!~'^\d{4}-\d{2}-\d{2}$' or not isfinite(d) or d::text<>v then raise exception 'invalid'; end if;
 exception when others then raise exception '%',message; end; return d;
end $$;
create function private.maintenance_km(v jsonb) returns integer language plpgsql immutable set search_path='' as $$ declare n numeric; begin
 if v is null or v='null'::jsonb then return null; end if;
 begin if jsonb_typeof(v)<>'number' then raise exception 'invalid'; end if;n:=(v::text)::numeric;if n<0 or n>2000000 or trunc(n)<>n then raise exception 'invalid';end if;
 exception when others then raise exception 'Enter whole kilometres from 0 to 2,000,000.';end;return n::integer;
end $$;
create function private.maintenance_input(kind text,raw jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare title text; parts text; notes text; day date; km integer; begin
 if kind='work' then
  day:=private.maintenance_day(raw->>'performed_on','Choose a work date today or earlier.');
  if day>private.club_date(clock_timestamp()) then raise exception 'Choose a work date today or earlier.';end if;
  if coalesce(raw->>'kind','') not in ('service','repair','parts','inspection','other') then raise exception 'Choose a kind of work.';end if;
  title:=private.maintenance_trim(raw->>'summary');if char_length(title) not between 1 and 120 then raise exception 'Describe the work in 1 to 120 characters.';end if;
  km:=private.maintenance_km(raw->'odometer_km');parts:=private.maintenance_trim(raw->>'parts');notes:=private.maintenance_trim(raw->>'notes');
  if char_length(parts)>1000 then raise exception 'Keep the parts to 1,000 characters at most.';end if;
  if char_length(notes)>2000 then raise exception 'Keep the notes to 2,000 characters at most.';end if;
  return jsonb_build_object('performed_on',day,'kind',raw->>'kind','summary',title,'odometer_km',km,'parts',parts,'notes',notes);
 end if;
 title:=private.maintenance_trim(raw->>'title');if char_length(title) not between 1 and 120 then raise exception 'Name the task in 1 to 120 characters.';end if;
 if raw->>'due_on' is null and raw->>'due_km' is null then raise exception 'Choose a due date, kilometres, or both.';end if;
 if raw->>'due_on' is not null then day:=private.maintenance_day(raw->>'due_on','Choose a real due date.');end if;
 km:=private.maintenance_km(raw->'due_km');return jsonb_build_object('title',title,'due_on',day,'due_km',km);
end $$;
create function private.maintenance_book_json(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(b)||coalesce((select jsonb_build_object('make',v.make,'model',v.model,'year',v.year,'nickname',v.nickname) from public.bikes v where v.id=b.bike_id and v.member_id=b.owner_id),'{}')||
 jsonb_build_object('task_summary',(select jsonb_build_object('open',count(*),
 'due',count(*) filter(where b.archived_at is null and (t.due_on<=private.club_date(clock_timestamp()) or t.due_km<=b.odometer_km)),
 'reading_needed',count(*) filter(where b.archived_at is null and b.odometer_km is null and t.due_km is not null and (t.due_on is null or t.due_on>private.club_date(clock_timestamp()))))
 from public.bike_maintenance_tasks t where t.book_id=b.id and t.completed_at is null))
 from public.bike_maintenance_books b where b.id=p_id and b.owner_id=auth.uid()
 and (b.bike_id is null or exists(select 1 from public.bikes v where v.id=b.bike_id and v.member_id=b.owner_id));
$$;
create function public.bike_maintenance_books() returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform private.maintenance_owner();return coalesce((select jsonb_agg(item order by (item->>'archived_at') is not null,coalesce(item->>'nickname',(item->>'make')||' '||(item->>'model')),item->>'id') from
 (select private.maintenance_book_json(id) item from public.bike_maintenance_books where owner_id=auth.uid()) s where item is not null),'[]');
end $$;
create function public.bike_maintenance_book(p_book uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 perform private.maintenance_owner();return private.maintenance_book_json(p_book);
end $$;
create function public.open_bike_maintenance(p_bike uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(true,true); v public.bikes; book uuid;
begin
 select * into v from public.bikes where id=p_bike and member_id=me for update;if not found then raise exception 'This service history is unavailable.';end if;
 perform private.maintenance_owner(true,false); -- approval may change while the bike lock waits
 insert into public.bike_maintenance_books(owner_id,bike_id,make,model,year,nickname) values(me,v.id,v.make,v.model,v.year,v.nickname) on conflict(bike_id) do nothing;
 select id into book from public.bike_maintenance_books where bike_id=v.id and owner_id=me;if book is null then raise exception 'This service history is unavailable.';end if;
 return private.maintenance_book_json(book);
end $$;
create function private.maintenance_page(p_book uuid,p_kind text,p_cursor text,p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer:=greatest(1,least(coalesce(p_limit,30),100)); at_id uuid; at_day date; at_time timestamptz; c jsonb; result jsonb;
begin
 perform private.maintenance_owner();if private.maintenance_book_json(p_book) is null then raise exception 'This service history is unavailable.';end if;
 if p_cursor is not null then begin
  c:=p_cursor::jsonb;if jsonb_typeof(c)<>'array' or jsonb_array_length(c)<>2 or jsonb_typeof(c->0)<>'string' or jsonb_typeof(c->1)<>'string' then raise exception 'invalid';end if;
  at_id:=(c->>1)::uuid;if at_id is null then raise exception 'invalid';end if;
  if p_kind='entries' then at_day:=private.maintenance_day(c->>0,'invalid');else at_time:=(c->>0)::timestamptz;if not isfinite(at_time) then raise exception 'invalid';end if;end if;
 exception when others then raise exception 'That page is no longer valid. Refresh the list.';end;end if;
 if p_kind='entries' then
  with rows as(select e.* from public.bike_maintenance_entries e where book_id=p_book and(at_id is null or(performed_on,id)<(at_day,at_id)) order by performed_on desc,id desc limit n+1), page as(select * from rows order by performed_on desc,id desc limit n)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by performed_on desc,id desc) from page),'[]'),'next_cursor',case when(select count(*) from rows)>n then(select jsonb_build_array(performed_on,id)::text from page order by performed_on,id limit 1)end) into result;
 else
  with rows as(select t.* from public.bike_maintenance_tasks t where book_id=p_book and(at_id is null or(created_at,id)<(at_time,at_id)) order by created_at desc,id desc limit n+1), page as(select * from rows order by created_at desc,id desc limit n)
  select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'),'next_cursor',case when(select count(*) from rows)>n then(select jsonb_build_array(created_at,id)::text from page order by created_at,id limit 1)end) into result;
 end if;return result;
end $$;
create function public.bike_maintenance_entries(p_book uuid,p_cursor text default null,p_limit integer default 30) returns jsonb language sql security definer set search_path='' as $$ select private.maintenance_page(p_book,'entries',p_cursor,p_limit); $$;
create function public.bike_maintenance_tasks(p_book uuid,p_cursor text default null,p_limit integer default 30) returns jsonb language sql security definer set search_path='' as $$ select private.maintenance_page(p_book,'tasks',p_cursor,p_limit); $$;
create function private.maintenance_receipt_json(r public.bike_maintenance_receipts) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('request_id',r.request_id,'outcome',r.outcome,'entry_id',r.entry_id,'task_id',r.task_id);
$$;
create function private.maintenance_create(p_kind text,p_book uuid,p_request uuid,p_input jsonb,p_complete_task uuid default null,p_task_revision integer default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true); r public.bike_maintenance_receipts; b public.bike_maintenance_books; t public.bike_maintenance_tasks; i jsonb; fingerprint bytea; entry uuid; task uuid;
begin
 if p_request is null then raise exception 'This request was already used. Check your service history.';end if;
 perform pg_advisory_xact_lock(hashtextextended(me::text||':'||p_request::text,180));
 select * into r from public.bike_maintenance_receipts where owner_id=me and request_id=p_request;
 if found and r.outcome='removed' then return private.maintenance_receipt_json(r);end if;
 i:=private.maintenance_input(p_kind,p_input);
 if (p_complete_task is null)<>(p_task_revision is null) then raise exception 'This record changed. Refresh it and try again.';end if;
 fingerprint:=pg_catalog.sha256(convert_to(jsonb_build_object('operation',p_kind,'book',p_book,'input',i,'task',p_complete_task,'revision',p_task_revision)::text,'UTF8'));
 if r.request_id is not null then
  if r.operation<>p_kind or r.payload_hash is distinct from fingerprint then raise exception 'This request was already used. Check your service history.';end if;return private.maintenance_receipt_json(r);
 end if;
 b:=private.maintenance_lock_book(p_book,true);
 if p_kind='work' then
  if p_complete_task is not null then select * into t from public.bike_maintenance_tasks where id=p_complete_task and book_id=b.id for update;
   if not found then raise exception 'This service history is unavailable.';end if;
   if t.completed_at is not null then raise exception 'This task is already completed.';end if;perform private.maintenance_revision(t.revision,p_task_revision);
  end if;
  insert into public.bike_maintenance_entries(book_id,performed_on,kind,summary,odometer_km,parts,notes) values(b.id,(i->>'performed_on')::date,i->>'kind',i->>'summary',(i->>'odometer_km')::int,i->>'parts',i->>'notes') returning id into entry;
  if p_complete_task is not null then update public.bike_maintenance_tasks set completed_at=clock_timestamp(),revision=revision+1,updated_at=clock_timestamp() where id=t.id;task:=t.id;end if;
 else insert into public.bike_maintenance_tasks(book_id,title,due_on,due_km) values(b.id,i->>'title',(i->>'due_on')::date,(i->>'due_km')::int) returning id into task;
 end if;
 insert into public.bike_maintenance_receipts(owner_id,request_id,operation,book_id,payload_hash,outcome,entry_id,task_id) values(me,p_request,p_kind,b.id,fingerprint,'saved',entry,task) returning * into r;
 perform private.maintenance_bump(b.id);return private.maintenance_receipt_json(r);
end $$;
create function public.record_bike_maintenance(p_book uuid,p_request uuid,p_input jsonb,p_complete_task uuid default null,p_task_revision integer default null) returns jsonb language sql security definer set search_path='' as $$ select private.maintenance_create('work',p_book,p_request,p_input,p_complete_task,p_task_revision); $$;
create function public.create_bike_maintenance_task(p_book uuid,p_request uuid,p_input jsonb) returns jsonb language sql security definer set search_path='' as $$ select private.maintenance_create('task',p_book,p_request,p_input); $$;
create function public.edit_bike_maintenance_entry(p_entry uuid,p_revision integer,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare book uuid; b public.bike_maintenance_books; e public.bike_maintenance_entries; i jsonb;
begin
 perform private.maintenance_owner(false,true);select book_id into book from public.bike_maintenance_entries where id=p_entry;
 b:=private.maintenance_lock_book(book,true);select * into e from public.bike_maintenance_entries where id=p_entry for update;if not found then raise exception 'This service history is unavailable.';end if;
 perform private.maintenance_revision(e.revision,p_revision);i:=private.maintenance_input('work',p_input);
 update public.bike_maintenance_entries set performed_on=(i->>'performed_on')::date,kind=i->>'kind',summary=i->>'summary',odometer_km=(i->>'odometer_km')::int,parts=i->>'parts',notes=i->>'notes',revision=revision+1,updated_at=clock_timestamp() where id=e.id returning * into e;
 perform private.maintenance_bump(b.id);return to_jsonb(e);
end $$;
create function public.edit_bike_maintenance_task(p_task uuid,p_revision integer,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare book uuid; b public.bike_maintenance_books; t public.bike_maintenance_tasks; i jsonb;
begin
 perform private.maintenance_owner(false,true);select book_id into book from public.bike_maintenance_tasks where id=p_task;
 b:=private.maintenance_lock_book(book,true);select * into t from public.bike_maintenance_tasks where id=p_task for update;if not found then raise exception 'This service history is unavailable.';end if;
 perform private.maintenance_revision(t.revision,p_revision);if t.completed_at is not null then raise exception 'This task is already completed.';end if;i:=private.maintenance_input('task',p_input);
 update public.bike_maintenance_tasks set title=i->>'title',due_on=(i->>'due_on')::date,due_km=(i->>'due_km')::int,revision=revision+1,updated_at=clock_timestamp() where id=t.id returning * into t;
 perform private.maintenance_bump(b.id);return to_jsonb(t);
end $$;
create function public.set_bike_maintenance_reading(p_book uuid,p_revision integer,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bike_maintenance_books:=private.maintenance_lock_book(p_book,true); km integer; day date;
begin
 perform private.maintenance_revision(b.revision,p_revision);km:=private.maintenance_km(p_input->'odometer_km');if km is null then raise exception 'Enter whole kilometres from 0 to 2,000,000.';end if;
 day:=private.maintenance_day(p_input->>'observed_on','Choose a reading date today or earlier.');if day>private.club_date(clock_timestamp()) then raise exception 'Choose a reading date today or earlier.';end if;
 if coalesce(p_input->'correction','false'::jsonb)<>'true'::jsonb and(km<b.odometer_km or day<b.odometer_on) then raise exception 'Confirm that you are correcting the current reading.';end if;
 update public.bike_maintenance_books set odometer_km=km,odometer_on=day,revision=revision+1,updated_at=clock_timestamp() where id=b.id;return private.maintenance_book_json(b.id);
end $$;
create function private.maintenance_remove(p_kind text,p_id uuid,p_revision integer) returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true); book uuid; b public.bike_maintenance_books; rev integer;
begin
 if p_kind='book' then select id into book from public.bike_maintenance_books where id=p_id and owner_id=me;
 elsif p_kind='entry' then select e.book_id into book from public.bike_maintenance_entries e join public.bike_maintenance_books n on n.id=e.book_id where e.id=p_id and n.owner_id=me;
 else select t.book_id into book from public.bike_maintenance_tasks t join public.bike_maintenance_books n on n.id=t.book_id where t.id=p_id and n.owner_id=me;end if;
 if book is null then return;end if;b:=private.maintenance_lock_book(book,false);
 if p_kind='book' then perform private.maintenance_revision(b.revision,p_revision);
 else
  if p_kind='entry' then select revision into rev from public.bike_maintenance_entries where id=p_id for update;
  else select revision into rev from public.bike_maintenance_tasks where id=p_id for update;end if;
  if not found then return;end if;perform private.maintenance_revision(rev,p_revision);
 end if;
 update public.bike_maintenance_receipts set outcome='removed',book_id=null,payload_hash=null,entry_id=null,task_id=null
 where owner_id=me and case p_kind when 'book' then book_id=p_id when 'entry' then entry_id=p_id else task_id=p_id end;
 if p_kind='book' then delete from public.bike_maintenance_books where id=p_id;
 elsif p_kind='entry' then delete from public.bike_maintenance_entries where id=p_id;perform private.maintenance_bump(book);
 else delete from public.bike_maintenance_tasks where id=p_id;perform private.maintenance_bump(book);end if;
end $$;
create function public.remove_bike_maintenance_entry(p_entry uuid,p_revision integer) returns void language sql security definer set search_path='' as $$ select private.maintenance_remove('entry',p_entry,p_revision); $$;
create function public.remove_bike_maintenance_task(p_task uuid,p_revision integer) returns void language sql security definer set search_path='' as $$ select private.maintenance_remove('task',p_task,p_revision); $$;
create function public.erase_bike_maintenance(p_book uuid,p_revision integer) returns void language sql security definer set search_path='' as $$ select private.maintenance_remove('book',p_book,p_revision); $$;

do $$ declare r record;begin
 for r in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname like 'maintenance_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',r.signature);
 end loop;
 for r in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like '%bike_maintenance%' loop
  execute format('revoke all on function %s from public,anon,authenticated',r.signature);
  execute format('grant execute on function %s to authenticated',r.signature);
 end loop;
end $$;
