-- V02: exact foreground gallery retries. Existing gallery/storage permissions remain authoritative.
create table private.gallery_submission_receipts (
 member_id uuid not null references public.members(id) on delete cascade,
 request_id uuid not null,
 payload jsonb not null,
 result jsonb not null,
 created_at timestamptz not null default now(),
 primary key(member_id,request_id)
);
alter table private.gallery_submission_receipts enable row level security;
revoke all on private.gallery_submission_receipts from public,anon,authenticated;

-- This is also reconciliation: a matching completed receipt returns the original result, never
-- republishes. Check current approved identity first, but a later deleted album cannot erase a receipt.
create function public.submit_gallery_batch(p_request uuid,p_ride uuid,p_caption text,p_website_ok boolean,p_consent boolean,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid:=auth.uid();
 caption text:=private.trim_like_app(coalesce(p_caption,''));
 payload jsonb;
 receipt private.gallery_submission_receipts%rowtype;
 result jsonb;
begin
 if me is null then raise exception 'Sign in first.'; end if;
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 if p_request is null then raise exception 'Open a new gallery batch before adding these files.'; end if;
 payload:=jsonb_build_object('rideId',p_ride,'caption',caption,'websiteOk',coalesce(p_website_ok,false),
   'consent',coalesce(p_consent,false),'items',p_items);
 perform pg_advisory_xact_lock(hashtextextended('gallery:'||me::text||':'||p_request::text,0));
 -- A request may have waited behind another transaction while membership changed.
 if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
 select * into receipt from private.gallery_submission_receipts where member_id=me and request_id=p_request;
 if found then
   if receipt.payload is distinct from payload then raise exception 'That upload request has changed. Open a new batch.'; end if;
   return receipt.result;
 end if;
 -- The existing atomic function checks ride existence, consent, media ownership/storage and all
 -- gallery rules. A refusal rolls this entire transaction back, including any receipt.
 result:=jsonb_build_object('count',public.add_gallery_items(p_ride,caption,coalesce(p_website_ok,false),coalesce(p_consent,false),p_items));
 insert into private.gallery_submission_receipts(member_id,request_id,payload,result) values(me,p_request,payload,result);
 return result;
end $$;
revoke all on function public.submit_gallery_batch(uuid,uuid,text,boolean,boolean,jsonb) from public,anon;
grant execute on function public.submit_gallery_batch(uuid,uuid,text,boolean,boolean,jsonb) to authenticated;
