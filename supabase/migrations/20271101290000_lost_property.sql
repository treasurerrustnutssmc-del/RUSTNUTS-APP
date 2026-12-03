-- Ride lost/found notices. RPC-only member access; no claims, custody or notifications.
create table public.lost_property_notices(
 id uuid primary key,ride_id uuid not null references public.rides(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('lost','found')),description text not null check(char_length(description) between 1 and 160),
 state text not null default 'open' check(state in ('open','resolved','withdrawn')),
 revision integer not null default 1 check(revision>0),created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 taken_down_at timestamptz,taken_down_by uuid references public.members(id) on delete set null
);
create index lost_property_ride_page on public.lost_property_notices(ride_id,created_at desc,id desc);
create index lost_property_owner_page on public.lost_property_notices(owner_id,created_at desc,id desc);
create index lost_property_taken_down_by on public.lost_property_notices(taken_down_by) where taken_down_by is not null;
create table public.lost_property_receipts(
 owner_id uuid not null references auth.users(id) on delete cascade,request_id uuid not null,
 notice_id uuid,payload_hash bytea,revision integer,state text,outcome text not null check(outcome in ('saved','removed')),
 primary key(owner_id,request_id),check(payload_hash is not null and ((outcome='saved' and notice_id is not null and revision>0 and state in ('open','resolved','withdrawn')) or (outcome='removed' and notice_id is null and revision is null and state is null)))
);
create index lost_property_receipts_notice on public.lost_property_receipts(notice_id);
alter table public.lost_property_notices enable row level security;alter table public.lost_property_receipts enable row level security;
revoke all on public.lost_property_notices,public.lost_property_receipts from public,anon,authenticated;
create trigger posting_rules_lost_property before insert or update of description on public.lost_property_notices for each row execute function private.refuse_unagreed_post('owner_id');
create function private.lost_property_actor() returns uuid language plpgsql security definer set search_path='' as $$declare who uuid:=auth.uid();m public.members;begin
 if who is null then raise exception 'This lost-property notice is unavailable.';end if;
 perform 1 from auth.users where id=who for key share;if not found then raise exception 'This lost-property notice is unavailable.';end if;
 select * into m from public.members where id=who for share;
 if not found or m.approval<>'approved' or m.status='family' then raise exception 'This lost-property notice is unavailable.';end if;return who;
end$$;
create function private.can_read_lost_property(p_id uuid,p_hide_reported boolean default true) returns boolean language sql stable security definer set search_path='' as $$
 select private.is_approved_member() and exists(select 1 from public.lost_property_notices n join public.members m on m.id=n.owner_id join public.rides r on r.id=n.ride_id
 where n.id=p_id and (n.owner_id=auth.uid() or (n.state='open' and n.taken_down_at is null and m.approval='approved' and m.status<>'family' and not private.blocked_between(auth.uid(),n.owner_id)))
 and (not p_hide_reported or not exists(select 1 from public.content_reports c where c.kind='lost_property' and c.target_id=n.id and c.reporter_id=auth.uid() and c.resolved_at is null)));
$$;
create function private.lost_property_json(n public.lost_property_notices) returns jsonb language sql immutable set search_path='' as $$select jsonb_build_object('id',n.id,'rideId',n.ride_id,'ownerId',n.owner_id,'kind',n.kind,'description',n.description,'state',n.state,'revision',n.revision,'createdAt',n.created_at,'updatedAt',n.updated_at,'takenDownAt',n.taken_down_at);$$;
create function private.lost_property_receipt_json(r public.lost_property_receipts) returns jsonb language sql immutable set search_path='' as $$select jsonb_build_object('requestId',r.request_id,'outcome',r.outcome,'id',r.notice_id,'revision',r.revision,'state',r.state);$$;
create function private.lost_property_tombstone() returns trigger language plpgsql security definer set search_path='' as $$begin
 update public.content_reports set snapshot='Notice no longer available' where kind='lost_property' and target_id=old.id;
 -- Keep only the opaque retry fingerprint; never retain the notice or its text.
 update public.lost_property_receipts set notice_id=null,revision=null,state=null,outcome='removed' where notice_id=old.id;return old;
end$$;
create trigger lost_property_tombstone before delete on public.lost_property_notices for each row execute function private.lost_property_tombstone();
create function public.lost_property_notice(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$declare result jsonb;begin
 perform private.lost_property_actor();select private.lost_property_json(n) into result from public.lost_property_notices n where n.id=p_id and private.can_read_lost_property(n.id);return result;
end$$;
create function public.lost_property_page(p_ride uuid,p_scope text default 'open',p_cursor jsonb default null,p_limit integer default 20) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.lost_property_actor();stamp timestamptz;last_id uuid;result jsonb;begin
 if not exists(select 1 from public.rides where id=p_ride) then raise exception 'This lost-property notice is unavailable.';end if;
 if p_scope is null or p_scope not in ('open','mine') or p_limit is null or p_limit<1 or p_limit>50 then raise exception 'Refresh this notice list.';end if;
 if p_cursor is not null and p_cursor<>'null'::jsonb then begin
  if jsonb_typeof(p_cursor)<>'object' or not(p_cursor?'createdAt' and p_cursor?'id') then raise exception 'bad';end if;
  stamp:=(p_cursor->>'createdAt')::timestamptz;last_id:=(p_cursor->>'id')::uuid;if stamp is null or not isfinite(stamp) or last_id is null then raise exception 'bad';end if;
 exception when others then raise exception 'Refresh this notice list.';end;end if;
 with visible as(select n.* from public.lost_property_notices n where n.ride_id=p_ride and private.can_read_lost_property(n.id)
  and case when p_scope='mine' then n.owner_id=me else n.state='open' and n.taken_down_at is null end
  and (stamp is null or (n.created_at,n.id)<(stamp,last_id)) order by n.created_at desc,n.id desc limit p_limit+1),
 page as(select * from visible order by created_at desc,id desc limit p_limit)
 select jsonb_build_object('items',coalesce((select jsonb_agg(private.lost_property_json(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb),
 'nextCursor',case when (select count(*) from visible)>p_limit then (select jsonb_build_object('createdAt',created_at,'id',id) from page order by created_at,id limit 1) else null end) into result;return result;
end$$;
create function public.lost_property_receipt(p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$declare me uuid:=private.lost_property_actor();r public.lost_property_receipts;begin
 select * into r from public.lost_property_receipts where owner_id=me and request_id=p_request;if not found then return null;end if;return private.lost_property_receipt_json(r);
end$$;
create function public.lost_property_change(p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
<<change_request>>
declare me uuid:=private.lost_property_actor();request_id uuid;notice_id uuid;ride_id uuid;expected integer;action text;kind text;description text;fingerprint bytea;r public.lost_property_receipts;n public.lost_property_notices;begin
 begin request_id:=(p_input->>'requestId')::uuid;notice_id:=(p_input->>'id')::uuid;ride_id:=(p_input->>'rideId')::uuid;expected:=(p_input->>'revision')::integer;action:=p_input->>'action';
 if request_id is null or notice_id is null or ride_id is null or expected is null or expected<0 or action is null or action not in ('post','resolve','withdraw') then raise exception 'bad';end if;
 exception when others then raise exception 'Choose Lost or Found and a description of 1–160 characters without line breaks.';end;
 perform pg_advisory_xact_lock(hashtextextended(me::text||':'||request_id::text,290));
 perform 1 from public.rides where id=ride_id for key share;if not found then raise exception 'This lost-property notice is unavailable.';end if;
 kind:=case when action='post' then p_input->>'kind' end;description:=case when action='post' then private.trim_like_app(p_input->>'description') end;
 fingerprint:=pg_catalog.sha256(convert_to(jsonb_build_object('id',notice_id,'ride',ride_id,'revision',expected,'action',action,'kind',kind,'description',description)::text,'UTF8'));
 select * into r from public.lost_property_receipts where owner_id=me and lost_property_receipts.request_id=change_request.request_id;
 if found then if r.payload_hash is distinct from fingerprint then raise exception 'This request was already used. Check the original request.';end if;return private.lost_property_receipt_json(r);end if;
 select * into n from public.lost_property_notices where id=notice_id for update;
 if action='post' then
  if found or expected<>0 then raise exception 'This notice changed. Refresh before trying again.';end if;
  if kind is null or kind not in ('lost','found') or description is null or char_length(description) not between 1 and 160 or p_input->>'description' ~ '[[:cntrl:]]' then raise exception 'Choose Lost or Found and a description of 1–160 characters without line breaks.';end if;
  if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.';end if;
  insert into public.lost_property_notices(id,ride_id,owner_id,kind,description) values(notice_id,ride_id,me,kind,description) returning * into n;
 else
  if not found or n.owner_id<>me or n.ride_id<>ride_id or n.taken_down_at is not null then raise exception 'This lost-property notice is unavailable.';end if;
  if n.revision<>expected or n.state='withdrawn' or (action='resolve' and n.state<>'open') then raise exception 'This notice changed. Refresh before trying again.';end if;
  update public.lost_property_notices set state=case when action='resolve' then 'resolved' else 'withdrawn' end,revision=revision+1,updated_at=clock_timestamp() where id=n.id returning * into n;
 end if;
 insert into public.lost_property_receipts(owner_id,request_id,notice_id,payload_hash,revision,state,outcome) values(me,request_id,n.id,fingerprint,n.revision,n.state,'saved') returning * into r;return private.lost_property_receipt_json(r);
end$$;

-- Extend the existing moderation queue, delegating every existing kind unchanged.
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check(kind in ('listing','build_update','nomination','mechanic','profile','help_post','informal_plan','lending_item','gallery_media','lost_property'));
alter function private.content_report_target(text,uuid) rename to content_report_target_before_lost_property;
create function private.content_report_target(p_kind text,p_target uuid,out present boolean,out author uuid,out gone boolean,out snapshot text) language plpgsql stable security definer set search_path='' as $$begin
 if p_kind<>'lost_property' then select * into present,author,gone,snapshot from private.content_report_target_before_lost_property(p_kind,p_target);return;end if;
 select true,n.owner_id,n.taken_down_at is not null or n.state<>'open',concat_ws(E'\n',n.kind,n.description,'Ride: '||r.title) into present,author,gone,snapshot
 from public.lost_property_notices n join public.rides r on r.id=n.ride_id where n.id=p_target and private.can_read_lost_property(n.id,false);
 present:=coalesce(present,false);gone:=coalesce(gone,false);snapshot:=coalesce(snapshot,'');
end$$;
alter function public.report_content(text,uuid,text) rename to report_content_before_lost_property;
create function public.report_content(p_kind text,p_target uuid,p_reason text) returns uuid language plpgsql security definer set search_path='' as $$declare me uuid;t record;result uuid;begin
 if p_kind is distinct from 'lost_property' then return public.report_content_before_lost_property(p_kind,p_target,p_reason);end if;
 me:=private.lost_property_actor();
 -- A source deletion scrubs report evidence. Hold its notice until the snapshot/upsert commits,
 -- and re-read visibility after a competing deletion or moderation finishes.
 perform 1 from public.lost_property_notices where id=p_target for share;
 select * into t from private.content_report_target(p_kind,p_target);
 if not t.present or t.gone then raise exception 'This lost-property notice is unavailable.';end if;
 if t.author=me then raise exception 'You cannot report your own notice.';end if;
 if char_length(coalesce(p_reason,''))>500 then raise exception 'Keep the reason under 500 characters.';end if;
 insert into public.content_reports(kind,target_id,author_id,reporter_id,reason,snapshot) values(p_kind,p_target,t.author,me,nullif(btrim(p_reason),''),t.snapshot)
 on conflict(kind,target_id,reporter_id) where resolved_at is null do update set reason=excluded.reason,snapshot=excluded.snapshot,author_id=excluded.author_id returning id into result;return result;
end$$;
alter function public.resolve_content_report(uuid,boolean) rename to resolve_content_report_before_lost_property;
create function public.resolve_content_report(p_report uuid,p_remove boolean) returns void language plpgsql security definer set search_path='' as $$declare me uuid;r public.content_reports;begin
 select * into r from public.content_reports where id=p_report;
 if r.kind is distinct from 'lost_property' then perform public.resolve_content_report_before_lost_property(p_report,p_remove);return;end if;
 me:=private.lost_property_actor();
 -- One target order, including already-deleted targets: notice before report, as the scrub trigger.
 perform pg_advisory_xact_lock(hashtextextended('lost-property-report:'||r.target_id::text,290));
 perform 1 from public.lost_property_notices where id=r.target_id for update;
 select * into r from public.content_reports where id=p_report for update;
 -- Account erasure scrubs notice/report before closing held positions. Take the
 -- authority lock in that same order, then check the current board authority.
 lock table private.held_positions in share mode;
 if not private.can_act_on_content_report(p_report) then raise exception 'Only the board can do that.';end if;
 if r.resolved_at is not null then raise exception 'That report was already dealt with.';end if;
 if p_remove then update public.lost_property_notices set taken_down_at=clock_timestamp(),taken_down_by=me,revision=revision+1,updated_at=clock_timestamp() where id=r.target_id and taken_down_at is null;end if;
 update public.content_reports set resolved_at=clock_timestamp(),resolved_by=me,outcome=case when p_remove then 'removed' else 'dismissed' end::public.report_outcome where kind='lost_property' and target_id=r.target_id and resolved_at is null;
end$$;
revoke all on function private.lost_property_actor(),private.can_read_lost_property(uuid,boolean),private.lost_property_json(public.lost_property_notices),private.lost_property_receipt_json(public.lost_property_receipts),private.lost_property_tombstone(),private.content_report_target(text,uuid),private.content_report_target_before_lost_property(text,uuid) from public,anon,authenticated;
revoke all on function public.report_content_before_lost_property(text,uuid,text),public.resolve_content_report_before_lost_property(uuid,boolean) from public,anon,authenticated;
revoke all on function public.lost_property_notice(uuid),public.lost_property_page(uuid,text,jsonb,integer),public.lost_property_receipt(uuid),public.lost_property_change(jsonb),public.report_content(text,uuid,text),public.resolve_content_report(uuid,boolean) from public,anon,authenticated;
grant execute on function public.lost_property_notice(uuid),public.lost_property_page(uuid,text,jsonb,integer),public.lost_property_receipt(uuid),public.lost_property_change(jsonb),public.report_content(text,uuid,text),public.resolve_content_report(uuid,boolean) to authenticated;
