-- Optional actual AUD costs. No public garage, export, storage or notification coupling.
create table public.bike_maintenance_cost_values(
 entry_id uuid primary key references public.bike_maintenance_entries(id) on delete cascade,
 amount_cents integer not null check(amount_cents between 0 and 99999999)
);
create table public.bike_maintenance_cost_receipts(
 owner_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,
 book_id uuid,entry_id uuid,payload_hash bytea,revision integer,
 outcome text not null check(outcome in ('saved','removed')),primary key(owner_id,request_id),
 check((outcome='saved' and book_id is not null and entry_id is not null and payload_hash is not null and revision>0)
 or (outcome='removed' and book_id is null and entry_id is null and payload_hash is null and revision is null))
);
create index bike_maintenance_cost_receipts_entry on public.bike_maintenance_cost_receipts(entry_id);
alter table public.bike_maintenance_cost_values enable row level security;
alter table public.bike_maintenance_cost_receipts enable row level security;
revoke all on public.bike_maintenance_cost_values,public.bike_maintenance_cost_receipts from public,anon,authenticated;

create function private.maintenance_cost_tombstone() returns trigger language plpgsql security definer set search_path='' as $$begin
 update public.bike_maintenance_cost_receipts set outcome='removed',book_id=null,entry_id=null,payload_hash=null,revision=null where entry_id=old.id;
 return old;
end$$;
create trigger maintenance_cost_tombstone before delete on public.bike_maintenance_entries for each row execute function private.maintenance_cost_tombstone();
create function private.maintenance_cost_amount(raw jsonb) returns integer language plpgsql immutable set search_path='' as $$declare n numeric;begin
 if raw is null or raw='null'::jsonb then return null;end if;
 begin
  if jsonb_typeof(raw)<>'number' then raise exception 'invalid';end if;n:=(raw::text)::numeric;
  if n<0 or n>99999999 or trunc(n)<>n then raise exception 'invalid';end if;
 exception when others then raise exception 'Enter an AUD amount from 0 to 999999.99, with no more than two decimal places.';end;
 return n::integer;
end$$;
create function private.maintenance_cost_receipt(r public.bike_maintenance_cost_receipts) returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('request_id',r.request_id,'outcome',r.outcome,'entry_id',r.entry_id,'revision',r.revision);
$$;
create function public.set_bike_maintenance_cost(p_book uuid,p_entry uuid,p_revision integer,p_request uuid,p_amount jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.maintenance_owner(false,true);b public.bike_maintenance_books;e public.bike_maintenance_entries;r public.bike_maintenance_cost_receipts;amount integer;old_amount integer;fingerprint bytea;
begin
 if p_request is null then raise exception 'This request was already used. Check your service history.';end if;
 perform pg_advisory_xact_lock(hashtextextended(me::text||':'||p_request::text,280));
 select * into r from public.bike_maintenance_cost_receipts where owner_id=me and request_id=p_request;
 if found and r.outcome='removed' then return private.maintenance_cost_receipt(r);end if;
 amount:=private.maintenance_cost_amount(p_amount);
 fingerprint:=pg_catalog.sha256(convert_to(jsonb_build_object('book',p_book,'entry',p_entry,'revision',p_revision,'amount',amount)::text,'UTF8'));
 if r.request_id is not null then
  if r.payload_hash is distinct from fingerprint then raise exception 'This request was already used. Check your service history.';end if;
  return private.maintenance_cost_receipt(r);
 end if;
 b:=private.maintenance_lock_book(p_book,amount is not null);
 select * into e from public.bike_maintenance_entries where id=p_entry and book_id=b.id for update;
 if not found then raise exception 'This service history is unavailable.';end if;
 perform private.maintenance_revision(e.revision,p_revision);
 select amount_cents into old_amount from public.bike_maintenance_cost_values where entry_id=e.id;
 if old_amount is distinct from amount then
  if amount is null then delete from public.bike_maintenance_cost_values where entry_id=e.id;
  else insert into public.bike_maintenance_cost_values(entry_id,amount_cents) values(e.id,amount) on conflict(entry_id) do update set amount_cents=excluded.amount_cents;end if;
  update public.bike_maintenance_entries set revision=revision+1,updated_at=clock_timestamp() where id=e.id returning * into e;
  perform private.maintenance_bump(b.id);
 end if;
 insert into public.bike_maintenance_cost_receipts(owner_id,request_id,book_id,entry_id,payload_hash,revision,outcome) values(me,p_request,b.id,e.id,fingerprint,e.revision,'saved') returning * into r;
 return private.maintenance_cost_receipt(r);
end$$;
create function public.bike_maintenance_costs(p_book uuid,p_cursor text default null,p_revision integer default null,p_limit integer default 30) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.bike_maintenance_books;page jsonb;begin
 b:=private.maintenance_lock_book(p_book,false);
 if p_revision is not null then perform private.maintenance_revision(b.revision,p_revision);end if;
 page:=private.maintenance_page(b.id,'entries',p_cursor,p_limit);
 return page||jsonb_build_object('owner_id',b.owner_id,'book_revision',b.revision,'items',coalesce((
  select jsonb_agg(item||jsonb_build_object('amount_cents',c.amount_cents) order by ord)
  from jsonb_array_elements(page->'items') with ordinality s(item,ord)
  left join public.bike_maintenance_cost_values c on c.entry_id=(item->>'id')::uuid),'[]'::jsonb));
end$$;
revoke all on function private.maintenance_cost_tombstone(),private.maintenance_cost_amount(jsonb),private.maintenance_cost_receipt(public.bike_maintenance_cost_receipts) from public,anon,authenticated;
revoke all on function public.set_bike_maintenance_cost(uuid,uuid,integer,uuid,jsonb),public.bike_maintenance_costs(uuid,text,integer,integer) from public,anon;
grant execute on function public.set_bike_maintenance_cost(uuid,uuid,integer,uuid,jsonb),public.bike_maintenance_costs(uuid,text,integer,integer) to authenticated;
