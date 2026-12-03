-- Voluntary short-lived availability. RPC-only, with no public/guest projection.
create table public.member_availability (
 owner_id uuid primary key references public.members(id) on delete cascade references auth.users(id) on delete cascade,
 kind text not null check(kind in ('ride','help','social')),
 note text not null check(char_length(note) between 1 and 160),
 audience_chapter_id uuid references public.chapters(id),
 started_at timestamptz not null,
 expires_at timestamptz not null,
 ended_at timestamptz,
 revision integer not null check(revision>0),
 check(isfinite(started_at) and isfinite(expires_at) and expires_at>started_at and expires_at<=started_at+interval '24 hours'),
 check(ended_at is null or isfinite(ended_at))
);
create index member_availability_audience on public.member_availability(audience_chapter_id);
alter table public.member_availability enable row level security;
revoke all on public.member_availability from public,anon,authenticated;
create trigger posting_rules_member_availability before insert or update of note on public.member_availability
 for each row execute function private.refuse_unagreed_post('owner_id');

-- Lock the actual auth/member rows for mutations, serializing one owner's publications and
-- protecting approval/chapter/account erasure checks from a concurrent write.
create function private.availability_member(p_lock boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); found_id uuid;
begin
 if me is null then if p_lock then raise exception 'Sign in first.';else return null;end if;end if;
 if p_lock then
  select id into found_id from auth.users where id=me and not is_anonymous for key share;
  if found_id is not null then
   select id into found_id from public.members where id=me and approval='approved' and status<>'family' and account_deleted_on is null for update;
  end if;
 else
  select m.id into found_id from public.members m join auth.users u on u.id=m.id
   where m.id=me and m.approval='approved' and m.status<>'family' and m.account_deleted_on is null and not u.is_anonymous;
 end if;
 if found_id is null and p_lock then raise exception 'Only approved members can do that.';end if;
 return found_id;
end$$;
revoke all on function private.availability_member(boolean) from public,anon,authenticated;

create function public.member_availability_list() returns jsonb
language sql stable security definer set search_path='' as $$
 with viewer as materialized(select private.availability_member(false) as id,clock_timestamp() as instant)
 select coalesce(jsonb_agg(to_jsonb(a) order by a.started_at desc,a.owner_id),'[]'::jsonb)
 from public.member_availability a join public.members owner on owner.id=a.owner_id
 join auth.users u on u.id=owner.id cross join viewer v
 where v.id is not null and (a.owner_id=v.id or (
  owner.approval='approved' and owner.status<>'family' and owner.account_deleted_on is null and not u.is_anonymous
  and a.ended_at is null and a.started_at<=v.instant and a.expires_at>v.instant
  and (a.audience_chapter_id is null or (a.audience_chapter_id=private.chapter_of(v.id) and a.audience_chapter_id=owner.chapter_id))
  and not private.blocked_between(v.id,a.owner_id)));
$$;

create function public.member_availability_save(p_input jsonb,p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=private.availability_member(true); old public.member_availability%rowtype; saved public.member_availability%rowtype;
 k text; words text; chapter uuid; hours integer; instant timestamptz:=clock_timestamp();
begin
 if p_input is null or jsonb_typeof(p_input)<>'object' then raise exception 'Choose what you are available for.';end if;
 k:=p_input->>'kind';if k is null or k not in ('ride','help','social') then raise exception 'Choose what you are available for.';end if;
 if jsonb_typeof(p_input->'note') is distinct from 'string' then raise exception 'Add a short availability note.';end if;
 words:=btrim(p_input->>'note',E' \t\r\n');if words='' then raise exception 'Add a short availability note.';end if;
 if char_length(words)>160 then raise exception 'Keep the note to 160 characters at most.';end if;
 if not p_input?'audience_chapter_id' or jsonb_typeof(p_input->'audience_chapter_id') not in ('null','string') then raise exception 'Choose your chapter or the whole club.';end if;
 begin chapter:=(p_input->>'audience_chapter_id')::uuid;exception when invalid_text_representation then raise exception 'Choose your chapter or the whole club.';end;
 if chapter is not null and chapter<>private.chapter_of(me) then raise exception 'Choose your chapter or the whole club.';end if;
 if jsonb_typeof(p_input->'duration_hours') is distinct from 'number' or p_input->'duration_hours' not in ('1'::jsonb,'4'::jsonb,'24'::jsonb) then raise exception 'Choose 1, 4 or 24 hours.';end if;
 hours:=(p_input->>'duration_hours')::integer;
 if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.';end if;
 select * into old from public.member_availability where owner_id=me for update;
 if p_expected_revision is null or p_expected_revision<>coalesce(old.revision,0) then raise exception 'Your availability changed. Refresh before trying again.';end if;
 if old.ended_at is null and old.expires_at>instant then raise exception 'End your current availability before posting another note.';end if;
 insert into public.member_availability(owner_id,kind,note,audience_chapter_id,started_at,expires_at,ended_at,revision)
 values(me,k,words,chapter,instant,instant+make_interval(hours=>hours),null,p_expected_revision+1)
 on conflict(owner_id) do update set kind=excluded.kind,note=excluded.note,audience_chapter_id=excluded.audience_chapter_id,
 started_at=excluded.started_at,expires_at=excluded.expires_at,ended_at=null,revision=excluded.revision returning * into saved;
 return to_jsonb(saved);
end$$;

create function public.member_availability_end(p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=private.availability_member(true);old public.member_availability%rowtype;saved public.member_availability%rowtype;
begin
 select * into old from public.member_availability where owner_id=me for update;
 if old.owner_id is null or p_expected_revision is null or p_expected_revision<>old.revision then raise exception 'Your availability changed. Refresh before trying again.';end if;
 update public.member_availability set ended_at=coalesce(ended_at,clock_timestamp()),revision=revision+1 where owner_id=me returning * into saved;
 return to_jsonb(saved);
end$$;
revoke all on function public.member_availability_list(),public.member_availability_save(jsonb,integer),public.member_availability_end(integer) from public,anon,authenticated;
grant execute on function public.member_availability_list(),public.member_availability_save(jsonb,integer),public.member_availability_end(integer) to authenticated;
