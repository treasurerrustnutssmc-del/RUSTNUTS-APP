-- G03: one physical member-owned item/kit, explicit custody, private settlement and exact retries.
-- Writes: actor/request advisory lock -> sorted participant auth KEY SHARE -> item -> loans.
-- Auth erasure owns auth row, then sorted items/loans. Never lock auth after an item.
create table public.lending_items (
 id uuid primary key default gen_random_uuid(), owner_id uuid references auth.users(id) on delete set null,
 category text not null check(category in ('tools','trailer','radio','camping','other')),
 title text not null check(char_length(title) between 1 and 80), description text not null default '' check(char_length(description)<=1000),
 area text not null default '' check(char_length(area)<=60), audience_chapter_id uuid references public.chapters(id),
 state text not null default 'paused' check(state in ('listed','paused','archived')), taken_down_at timestamptz,
 revision integer not null default 1 check(revision>0), created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp()
);
create index lending_items_owner_page on public.lending_items(owner_id,created_at desc,id desc);
create index lending_items_audience_chapter on public.lending_items(audience_chapter_id);
create index lending_items_catalogue_page on public.lending_items(created_at desc,id desc) where state='listed' and taken_down_at is null;
create table public.lending_loans (
 id uuid primary key default gen_random_uuid(), item_id uuid not null references public.lending_items(id) on delete cascade,
 owner_id uuid references auth.users(id) on delete set null, borrower_id uuid references auth.users(id) on delete set null,
 state text not null check(state in ('requested','reserved','out','return_claimed','withdrawn','declined','cancelled','returned')),
 due_on date not null check(isfinite(due_on)), item_revision integer not null check(item_revision>0), revision integer not null default 1 check(revision>0), terms jsonb,
 accepted_condition text not null default '' check(char_length(accepted_condition)<=500), return_condition text not null default '' check(char_length(return_condition)<=500),
 receipt_condition text not null default '' check(char_length(receipt_condition)<=500), owner_visible boolean not null default true, borrower_visible boolean not null default true,
 accepted_at timestamptz, acknowledged_at timestamptz, handed_over_at timestamptz, return_claimed_at timestamptz, return_claim_withdrawn_at timestamptz,
 returned_at timestamptz, ended_at timestamptz, ended_reason text, created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 check(owner_id is null or borrower_id is null or owner_id<>borrower_id)
);
create unique index lending_one_custody_slot on public.lending_loans(item_id) where state in ('reserved','out','return_claimed');
create unique index lending_one_open_request on public.lending_loans(item_id,borrower_id) where state='requested';
create index lending_loans_owner_page on public.lending_loans(owner_id,created_at desc,id desc);
create index lending_loans_borrower_page on public.lending_loans(borrower_id,created_at desc,id desc);
create index lending_loans_item on public.lending_loans(item_id,id);
create table private.lending_receipts (
 actor_id uuid not null references auth.users(id) on delete cascade, request_id uuid not null, operation text not null,
 payload_hash bytea, item_id uuid, loan_id uuid, result jsonb, removed boolean not null default false,
 primary key(actor_id,request_id), check(not removed or (payload_hash is null and item_id is null and loan_id is null and result is null))
);
create index lending_receipts_loan on private.lending_receipts(loan_id,actor_id);
alter table public.lending_items enable row level security;
alter table public.lending_loans enable row level security;
alter table private.lending_receipts enable row level security;
revoke all on public.lending_items,public.lending_loans,private.lending_receipts from public,anon,authenticated;

create function private.lending_eligible(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join public.members m on m.id=u.id where u.id=p_id and m.approval='approved' and m.status<>'family' and m.account_deleted_on is null);
$$;
create function private.lending_actor() returns uuid language plpgsql security definer set search_path='' as $$ begin
 if not private.lending_eligible(auth.uid()) then raise exception 'Only approved members can do that.';end if;return auth.uid();end $$;
create function private.lending_keys(v jsonb,allowed text[]) returns boolean language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(v)='object' and not exists(select 1 from jsonb_object_keys(case when jsonb_typeof(v)='object' then v else '{}' end) k where not(k=any(allowed))),false);
$$;
create function private.lending_pair(i public.lending_items,l public.lending_loans) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(i.owner_id=l.owner_id and l.owner_id is not null and l.borrower_id is not null and i.state<>'archived' and i.taken_down_at is null
 and private.lending_eligible(l.owner_id) and private.lending_eligible(l.borrower_id)
 and(i.audience_chapter_id is null or exists(select 1 from public.members m where m.id=l.borrower_id and m.chapter_id=i.audience_chapter_id))
 and not exists(select 1 from public.member_blocks b where(b.blocker_id=l.owner_id and b.blocked_id=l.borrower_id)or(b.blocker_id=l.borrower_id and b.blocked_id=l.owner_id))
 and not exists(select 1 from public.content_reports r where r.kind='lending_item' and r.target_id=i.id and r.reporter_id in(l.owner_id,l.borrower_id) and r.resolved_at is null),false);
$$;
create function private.can_read_lending_item(p_id uuid,p_hide_reported boolean default true) returns boolean language sql stable security definer set search_path='' as $$
 select private.lending_eligible(auth.uid()) and exists(select 1 from public.lending_items i where i.id=p_id
 and(not p_hide_reported or not exists(select 1 from public.content_reports r where r.kind='lending_item' and r.target_id=i.id and r.reporter_id=auth.uid() and r.resolved_at is null))
 and(i.owner_id=auth.uid() or(i.state='listed' and i.taken_down_at is null and private.lending_eligible(i.owner_id)
 and(i.audience_chapter_id is null or i.audience_chapter_id=(select chapter_id from public.members where id=auth.uid()))
 and not exists(select 1 from public.member_blocks b where(b.blocker_id=auth.uid() and b.blocked_id=i.owner_id)or(b.blocker_id=i.owner_id and b.blocked_id=auth.uid())))));
$$;
create function private.lending_item_json(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',i.id,'ownerId',i.owner_id,'category',i.category,'title',i.title,'description',i.description,'area',i.area,
 'audienceChapterId',i.audience_chapter_id,'state',i.state,'revision',i.revision,'createdAt',i.created_at,'updatedAt',i.updated_at,'takenDownAt',i.taken_down_at,
 'available',i.state='listed' and i.taken_down_at is null and private.lending_eligible(i.owner_id) and not exists(select 1 from public.lending_loans l where l.item_id=i.id and l.state in('reserved','out','return_claimed')))
 from public.lending_items i where i.id=p_id and private.can_read_lending_item(i.id);
$$;
create function private.lending_action_problem(i public.lending_items,l public.lending_loans,p_action text,p_input jsonb) returns text language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); is_owner boolean:=coalesce(l.owner_id=me,false); is_borrower boolean:=coalesce(l.borrower_id=me,false); note text; valid boolean:=false;
begin
 if not private.lending_eligible(me) then return 'Only approved members can do that.';end if;
 if l.item_id<>i.id or not(is_owner or is_borrower) or is_owner and not l.owner_visible or is_borrower and not l.borrower_visible then return 'This item or loan is unavailable.';end if;
 if p_action is null or p_action not in('withdraw','decline','accept','acknowledge','cancel','handover','claim_return','withdraw_return_claim','confirm_return','remove_my_history') then return 'Choose a loan action.';end if;
 if not private.lending_keys(p_input,case when p_action in('accept','claim_return','confirm_return') then array['conditionNote'] else '{}'::text[] end)
 or(p_input ? 'conditionNote' and jsonb_typeof(p_input->'conditionNote')<>'string') then return 'Check this loan action.';end if;
 note:=private.trim_like_app(coalesce(p_input->>'conditionNote',''));if char_length(note)>500 then return 'Keep the condition note to 500 characters at most.';end if;
 valid:=case p_action when 'withdraw' then is_borrower and l.state='requested' when 'decline' then is_owner and l.state='requested'
 when 'accept' then is_owner and l.state='requested' when 'acknowledge' then is_borrower and l.state='reserved' and l.acknowledged_at is null
 when 'cancel' then l.state='reserved' when 'handover' then is_owner and l.state='reserved' and l.acknowledged_at is not null
 when 'claim_return' then is_borrower and l.state='out' when 'withdraw_return_claim' then is_borrower and l.state='return_claimed'
 when 'confirm_return' then is_owner and l.state in('out','return_claimed')
 when 'remove_my_history' then l.state in('withdrawn','declined','cancelled','returned') or(is_borrower and l.owner_id is null and l.state in('out','return_claimed')) else false end;
 if not valid then return 'That action is not available for this loan.';end if;
 if p_action in('accept','acknowledge','handover') and not private.lending_pair(i,l) then return 'This arrangement is no longer available for collection. You can still settle an existing loan.';end if;
 if p_action='accept' then
  if i.state<>'listed' then return 'This item is paused.';end if;
  if i.revision<>l.item_revision then return 'This record changed. Refresh it before trying again.';end if;
  if l.due_on<private.club_date(clock_timestamp()) then return 'This request has expired. Ask for a new request.';end if;
  if exists(select 1 from public.lending_loans other where other.item_id=i.id and other.id<>l.id and other.state in('reserved','out','return_claimed')) then return 'This item already has an accepted or current loan.';end if;
 end if;
 if(note<>'' or p_action='accept') and not private.posting_rules_agreed(me) then return 'Agree to the club rules for chats and posts first.';end if;
 return null;
end $$;
create function private.lending_loan_json(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare l public.lending_loans;i public.lending_items;is_owner boolean;full_access boolean;counterparty jsonb;actions jsonb;
begin
 if not private.lending_eligible(auth.uid()) then return null;end if;
 select * into l from public.lending_loans where id=p_id;if not found then return null;end if;
 is_owner:=coalesce(l.owner_id=auth.uid(),false);
 if not(is_owner and l.owner_visible or coalesce(l.borrower_id=auth.uid(),false) and l.borrower_visible) then return null;end if;
 select * into i from public.lending_items where id=l.item_id;if not found then return null;end if;full_access:=private.lending_pair(i,l);
 if full_access then select jsonb_build_object('id',m.id,'name',coalesce(m.road_name,m.full_name)) into counterparty from public.members m where m.id=case when is_owner then l.borrower_id else l.owner_id end;end if;
 select coalesce(jsonb_agg(action),'[]') into actions from unnest(array['withdraw','decline','accept','acknowledge','cancel','handover','claim_return','withdraw_return_claim','confirm_return','remove_my_history']) action
 where private.lending_action_problem(i,l,action,'{}') is null;
 return jsonb_build_object('id',l.id,'itemId',l.item_id,'revision',l.revision,'state',l.state,'dueOn',l.due_on,'role',case when is_owner then 'owner' else 'borrower' end,
 'visibility',case when full_access then 'participant' else 'settlement' end,'itemTitle',case when full_access or is_owner then i.title else 'Item no longer listed' end,
 'counterparty',counterparty,'terms',case when full_access then l.terms end,'acceptedCondition',case when full_access or is_owner then l.accepted_condition else '' end,
 'returnCondition',case when full_access or not is_owner then l.return_condition else '' end,'receiptCondition',case when full_access or is_owner then l.receipt_condition else '' end,
 'acknowledgedAt',l.acknowledged_at,'handedOverAt',l.handed_over_at,'returnClaimedAt',l.return_claimed_at,'returnedAt',l.returned_at,'endedAt',l.ended_at,'endedReason',l.ended_reason,
 'createdAt',l.created_at,'updatedAt',l.updated_at,'timing',case when l.state in('withdrawn','declined','cancelled','returned') then 'ended'
 when l.due_on<private.club_date(clock_timestamp()) then case when l.state='requested' then 'expired' else 'overdue' end else 'current' end,'actions',actions);
end $$;
create function public.lending_item(p_item uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin perform private.lending_actor();return private.lending_item_json(p_item);end $$;
create function public.lending_loan(p_loan uuid) returns jsonb language plpgsql security definer set search_path='' as $$ begin perform private.lending_actor();return private.lending_loan_json(p_loan);end $$;

create function private.lending_page(p_kind text,p_scope text,p_item uuid,p_cursor text,p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare at_id uuid;at_time timestamptz;c jsonb;rows jsonb;items jsonb;last_row jsonb;lim integer:=greatest(1,least(coalesce(p_limit,30),100));begin
 perform private.lending_actor();
 if p_kind='items' and coalesce(p_scope,'') not in('available','mine') then raise exception 'Choose Available or My items.';end if;
 if p_kind='loans' and p_scope is not null and p_scope not in('current','history') then raise exception 'Choose Current loans or History.';end if;
 if p_cursor is not null then begin c:=p_cursor::jsonb;at_id:=(c->>'id')::uuid;at_time:=(c->>'createdAt')::timestamptz;
  if not private.lending_keys(c,array['id','createdAt']) or at_id is null or at_time is null or not isfinite(at_time) then raise exception 'bad';end if;
 exception when others then raise exception 'That page is no longer valid. Refresh the list.';end;end if;
 if p_kind='items' then
  select coalesce(jsonb_agg(v order by created_at desc,id desc),'[]') into rows from(
   select i.id,i.created_at,private.lending_item_json(i.id) v from public.lending_items i where(at_id is null or(i.created_at,i.id)<(at_time,at_id))
   and(p_scope<>'mine' or i.owner_id=auth.uid()) and private.can_read_lending_item(i.id)
   and(p_scope='mine' or i.state='listed' and i.taken_down_at is null and not exists(select 1 from public.lending_loans l where l.item_id=i.id and l.state in('reserved','out','return_claimed')))
   order by i.created_at desc,i.id desc limit lim+1) s;
 else
  select coalesce(jsonb_agg(v order by created_at desc,id desc),'[]') into rows from(
   select l.id,l.created_at,private.lending_loan_json(l.id) v from public.lending_loans l where(at_id is null or(l.created_at,l.id)<(at_time,at_id))
   and(p_item is null or l.item_id=p_item) and(l.owner_id=auth.uid() and l.owner_visible or l.borrower_id=auth.uid() and l.borrower_visible)
   and(p_scope is null or(p_scope='history')=(l.state in('withdrawn','declined','cancelled','returned'))) order by l.created_at desc,l.id desc limit lim+1) s;
 end if;
 select coalesce(jsonb_agg(value order by n),'[]') into items from jsonb_array_elements(rows) with ordinality a(value,n) where n<=lim;
 last_row:=items->(jsonb_array_length(items)-1);
 return jsonb_build_object('items',items,'nextCursor',case when jsonb_array_length(rows)>lim then jsonb_build_object('createdAt',last_row->>'createdAt','id',last_row->>'id')::text end);
end $$;
create function public.lending_items_page(p_scope text default 'available',p_cursor text default null,p_limit integer default 30) returns jsonb language sql security definer set search_path='' as $$ select private.lending_page('items',p_scope,null,p_cursor,p_limit);$$;
create function public.my_loans_page(p_scope text default null,p_item uuid default null,p_cursor text default null,p_limit integer default 30) returns jsonb language sql security definer set search_path='' as $$ select private.lending_page('loans',p_scope,p_item,p_cursor,p_limit);$$;

create function private.lending_item_input(raw jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare title text;description text;area text;chapter uuid;begin
 if not private.lending_keys(raw,array['category','title','description','area','audienceChapterId','state']) or not(raw ?& array['category','title','description','area','audienceChapterId','state'])
 or jsonb_typeof(raw->'title')<>'string' or jsonb_typeof(raw->'description')<>'string' or jsonb_typeof(raw->'area')<>'string'
 or coalesce(raw->>'category','') not in('tools','trailer','radio','camping','other') or coalesce(raw->>'state','') not in('listed','paused','archived')
 or jsonb_typeof(raw->'audienceChapterId') not in('string','null') then raise exception 'Check the item details.';end if;
 title:=private.trim_like_app(raw->>'title');description:=private.trim_like_app(raw->>'description');area:=private.trim_like_app(raw->>'area');
 if char_length(title) not between 1 and 80 then raise exception 'Name the item in 1 to 80 characters.';end if;
 if char_length(description)>1000 then raise exception 'Keep the description to 1,000 characters at most.';end if;
 if char_length(area)>60 then raise exception 'Keep the area to 60 characters at most.';end if;
 begin chapter:=(raw->>'audienceChapterId')::uuid;exception when others then raise exception 'Choose your chapter or the whole club.';end;
 if chapter is not null and chapter is distinct from(select chapter_id from public.members where id=auth.uid()) then raise exception 'Choose your chapter or the whole club.';end if;
 if not private.posting_rules_agreed(auth.uid()) then raise exception 'Agree to the club rules for chats and posts first.';end if;
 return jsonb_build_object('title',title,'description',description,'area',area,'category',raw->>'category','state',raw->>'state','audienceChapterId',chapter);
end $$;
create function private.lending_due(raw text) returns date language plpgsql stable set search_path='' as $$ declare day date;begin
 begin day:=raw::date;if raw is null or raw!~'^\d{4}-\d{2}-\d{2}$' or not isfinite(day) or day::text<>raw or day<private.club_date(clock_timestamp()) then raise exception 'bad';end if;
 exception when others then raise exception 'Choose today or a future real date.';end;return day;end $$;
create function private.lending_consume(p_actor uuid,p_loan uuid) returns void language sql security definer set search_path='' as $$
 update private.lending_receipts set removed=true,payload_hash=null,item_id=null,loan_id=null,result=null where actor_id=p_actor and loan_id=p_loan;
$$;
create function private.lending_prune(p_item uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 update private.lending_receipts r set removed=true,payload_hash=null,item_id=null,loan_id=null,result=null where r.loan_id in
 (select id from public.lending_loans where item_id=p_item and(owner_id is null or not owner_visible) and(borrower_id is null or not borrower_visible));
 delete from public.lending_loans where item_id=p_item and(owner_id is null or not owner_visible) and(borrower_id is null or not borrower_visible);
 delete from public.lending_items i where i.id=p_item and i.owner_id is null and not exists(select 1 from public.lending_loans l where l.item_id=i.id);
end $$;
create function private.lending_cancel_uncollected(p_item uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$ begin
 perform id from public.lending_loans where item_id=p_item order by id for update;
 update public.lending_loans set state='cancelled',ended_at=clock_timestamp(),ended_reason=p_reason,revision=revision+1,updated_at=clock_timestamp()
 where item_id=p_item and state in('requested','reserved');
end $$;

create function private.lending_write(p_operation text,p_request uuid,p_item uuid,p_loan uuid,p_revision integer,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();i public.lending_items;l public.lending_loans;r private.lending_receipts;source uuid;owner uuid;borrower uuid;fingerprint bytea;
 body jsonb;problem text;note text;due date;result jsonb;next_state text;
begin
 if me is null then raise exception 'Only approved members can do that.';end if;
 if p_request is null then raise exception 'This action needs its original request key.';end if;
 perform pg_advisory_xact_lock(hashtextextended('lending:'||me::text||':'||p_request::text,0));
 -- Discover only the auth rows to lock, then re-read the source after item/loan waits.
 if p_loan is not null then select item_id,owner_id,borrower_id into source,owner,borrower from public.lending_loans where id=p_loan;
 else source:=p_item;select owner_id into owner from public.lending_items where id=source;end if;
 perform u.id from auth.users u where u.id=any(array[me,owner,borrower]) order by u.id for key share;
 perform private.lending_actor();
 select * into r from private.lending_receipts where actor_id=me and request_id=p_request;
 if found and r.removed then return '{"removed":true}';end if;
 fingerprint:=pg_catalog.sha256(convert_to(jsonb_build_object('operation',p_operation,'item',p_item,'loan',p_loan,'revision',p_revision,'input',p_input)::text,'UTF8'));
 if r.request_id is not null then
  if r.operation is distinct from p_operation or r.payload_hash is distinct from fingerprint then raise exception 'This request key was used for a different action.';end if;
  if(r.loan_id is not null and private.lending_loan_json(r.loan_id) is null) or(r.loan_id is null and private.lending_item_json(r.item_id) is null) then return '{"removed":true}';end if;
  return r.result;
 end if;
 -- A refusal from this subtransaction proves this initially unseen key had no effect. Auth
 -- refusals above never make that claim; clients preserve uncertainty from an earlier attempt.
 begin
  if p_operation='create_item' then
   body:=private.lending_item_input(p_input);if body->>'state'='archived' then raise exception 'Choose Available or Paused for a new item.';end if;
   insert into public.lending_items(owner_id,category,title,description,area,audience_chapter_id,state)
   values(me,body->>'category',body->>'title',body->>'description',body->>'area',(body->>'audienceChapterId')::uuid,body->>'state') returning * into i;
  else
   select * into i from public.lending_items where id=source for update;
   perform private.lending_actor();if i.id is null then raise exception 'This item or loan is unavailable.';end if;
   if p_operation in('update_item','set_item_state') then
    if i.owner_id is distinct from me then raise exception 'This item or loan is unavailable.';end if;
    if p_revision is distinct from i.revision then raise exception 'This record changed. Refresh it before trying again.';end if;
    if i.state='archived' or i.taken_down_at is not null then raise exception 'This item is archived or removed.';end if;
    if p_operation='update_item' then
     if exists(select 1 from public.lending_loans where item_id=i.id and state in('reserved','out','return_claimed')) then raise exception 'Settle the current loan before changing the item’s description.';end if;
     body:=private.lending_item_input(p_input);if body->>'state'<>i.state then raise exception 'Use the item’s availability controls to change its state.';end if;
     update public.lending_items set title=body->>'title',description=body->>'description',area=body->>'area',category=body->>'category',audience_chapter_id=(body->>'audienceChapterId')::uuid,revision=revision+1,updated_at=clock_timestamp() where id=i.id returning * into i;
    else
     if not private.lending_keys(p_input,array['state']) or coalesce(p_input->>'state','') not in('listed','paused','archived') then raise exception 'Choose an item state.';end if;
     next_state:=p_input->>'state';
     if next_state='listed' and exists(select 1 from public.lending_loans where item_id=i.id and state in('reserved','out','return_claimed')) then raise exception 'This item already has an accepted or current loan.';end if;
     if next_state='listed' and not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.';end if;
     if next_state='archived' then perform private.lending_cancel_uncollected(i.id,'Item archived');end if;
     update public.lending_items set state=next_state,revision=revision+1,updated_at=clock_timestamp() where id=i.id returning * into i;
    end if;
   elsif p_operation='request_loan' then
    if not private.can_read_lending_item(i.id) or i.state<>'listed' or i.taken_down_at is not null then raise exception 'This item or loan is unavailable.';end if;
    if i.owner_id=me then raise exception 'You cannot borrow your own item.';end if;
    if not private.lending_keys(p_input,array['dueOn','expectedItemRevision']) then raise exception 'Check the borrowing request.';end if;
    if p_input->'expectedItemRevision' is distinct from to_jsonb(i.revision) then raise exception 'This record changed. Refresh it before trying again.';end if;
    if jsonb_typeof(p_input->'dueOn') is distinct from 'string' then raise exception 'Choose today or a future real date.';end if;due:=private.lending_due(p_input->>'dueOn');
    if exists(select 1 from public.lending_loans where item_id=i.id and state in('reserved','out','return_claimed')) then raise exception 'This item already has an accepted or current loan.';end if;
    if exists(select 1 from public.lending_loans where item_id=i.id and borrower_id=me and state='requested') then raise exception 'You already have an open request for this item.';end if;
    if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.';end if;
    insert into public.lending_loans(item_id,owner_id,borrower_id,state,due_on,item_revision) values(i.id,i.owner_id,me,'requested',due,i.revision) returning * into l;
   else
    select * into l from public.lending_loans where id=p_loan and item_id=i.id for update;
    perform private.lending_actor();if l.id is null then raise exception 'This item or loan is unavailable.';end if;
    if not(coalesce(l.owner_id=me,false) and l.owner_visible or coalesce(l.borrower_id=me,false) and l.borrower_visible) then raise exception 'This item or loan is unavailable.';end if;
    if p_revision is distinct from l.revision then raise exception 'This record changed. Refresh it before trying again.';end if;
    problem:=private.lending_action_problem(i,l,p_operation,p_input);if problem is not null then raise exception '%',problem;end if;
    note:=private.trim_like_app(coalesce(p_input->>'conditionNote',''));
    if p_operation='accept' then
     update public.lending_loans set state='reserved',accepted_at=clock_timestamp(),accepted_condition=note,
     terms=jsonb_build_object('title',i.title,'description',i.description,'category',i.category,'area',i.area) where id=l.id;
    elsif p_operation='acknowledge' then update public.lending_loans set acknowledged_at=clock_timestamp() where id=l.id;
    elsif p_operation='handover' then update public.lending_loans set state='out',handed_over_at=clock_timestamp() where id=l.id;
    elsif p_operation='claim_return' then update public.lending_loans set state='return_claimed',return_claimed_at=clock_timestamp(),return_condition=note where id=l.id;
    elsif p_operation='withdraw_return_claim' then update public.lending_loans set state='out',return_claimed_at=null,return_condition='',return_claim_withdrawn_at=clock_timestamp() where id=l.id;
    elsif p_operation='confirm_return' then
     update public.lending_loans set state='returned',returned_at=clock_timestamp(),ended_at=clock_timestamp(),receipt_condition=note where id=l.id;
     update public.lending_items set state=case when state='archived' then 'archived' else 'paused' end,revision=revision+1,updated_at=clock_timestamp() where id=i.id returning * into i;
    elsif p_operation='remove_my_history' then
     if l.owner_id=me then update public.lending_loans set owner_visible=false,accepted_condition='',receipt_condition='' where id=l.id;
     else update public.lending_loans set borrower_visible=false,return_condition='' where id=l.id;end if;
    else
     next_state:=case p_operation when 'withdraw' then 'withdrawn' when 'decline' then 'declined' else 'cancelled' end;
     update public.lending_loans set state=next_state,ended_at=clock_timestamp() where id=l.id;
    end if;
    update public.lending_loans set revision=revision+1,updated_at=clock_timestamp() where id=l.id returning * into l;
   end if;
  end if;
  result:=case when l.id is not null then jsonb_build_object('itemId',i.id,'loanId',l.id,'revision',l.revision,'state',l.state)
  else jsonb_build_object('itemId',i.id,'revision',i.revision,'state',i.state) end;
  insert into private.lending_receipts(actor_id,request_id,operation,payload_hash,item_id,loan_id,result) values(me,p_request,p_operation,fingerprint,i.id,l.id,result);
  if p_operation='remove_my_history' then perform private.lending_consume(me,l.id);perform private.lending_prune(i.id);return '{"removed":true}';end if;
  return result;
 exception when sqlstate 'P0001' then return jsonb_build_object('refused',sqlerrm);end;
end $$;
create function public.create_lending_item(p_request uuid,p_input jsonb) returns jsonb language sql security definer set search_path='' as $$ select private.lending_write('create_item',p_request,null,null,null,p_input);$$;
create function public.update_lending_item(p_request uuid,p_item uuid,p_revision integer,p_input jsonb) returns jsonb language sql security definer set search_path='' as $$ select private.lending_write('update_item',p_request,p_item,null,p_revision,p_input);$$;
create function public.set_lending_item_state(p_request uuid,p_item uuid,p_revision integer,p_input jsonb) returns jsonb language sql security definer set search_path='' as $$ select private.lending_write('set_item_state',p_request,p_item,null,p_revision,p_input);$$;
create function public.request_lending_loan(p_request uuid,p_item uuid,p_input jsonb) returns jsonb language sql security definer set search_path='' as $$ select private.lending_write('request_loan',p_request,p_item,null,null,p_input);$$;
create function public.act_on_lending_loan(p_request uuid,p_loan uuid,p_revision integer,p_action text,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$ begin
 if p_action is null or p_action not in('withdraw','decline','accept','acknowledge','cancel','handover','claim_return','withdraw_return_claim','confirm_return','remove_my_history') then raise exception 'Choose a loan action.';end if;
 return private.lending_write(p_action,p_request,null,p_loan,p_revision,p_input);end $$;

create function private.lending_scrub_account() returns trigger language plpgsql security definer set search_path='' as $$ declare item uuid;affected uuid[];begin
 -- Normal commands have taken these auth KEY SHARE locks before any item. No FK identity is
 -- erased until its authored fields and uncollected commitments have been dealt with.
 select array_agg(i.id order by i.id) into affected from public.lending_items i where i.owner_id=old.id or exists(select 1 from public.lending_loans l where l.item_id=i.id and(l.owner_id=old.id or l.borrower_id=old.id));
 perform i.id from public.lending_items i where i.id=any(affected) order by i.id for update;
 perform l.id from public.lending_loans l where l.owner_id=old.id or l.borrower_id=old.id order by l.id for update;
 delete from private.lending_receipts where actor_id=old.id;
 update public.lending_loans set state=case when state in('requested','reserved') then 'cancelled' else state end,
 ended_at=case when state in('requested','reserved') then clock_timestamp() else ended_at end,
 ended_reason=case when state in('requested','reserved') then 'Account no longer available' else ended_reason end,
 accepted_condition=case when owner_id=old.id then '' else accepted_condition end,receipt_condition=case when owner_id=old.id then '' else receipt_condition end,
 return_condition=case when borrower_id=old.id then '' else return_condition end,terms=case when owner_id=old.id then null else terms end,
 owner_visible=case when owner_id=old.id then false else owner_visible end,borrower_visible=case when borrower_id=old.id then false else borrower_visible end,
 owner_id=case when owner_id=old.id then null else owner_id end,borrower_id=case when borrower_id=old.id then null else borrower_id end,
 revision=revision+1,updated_at=clock_timestamp() where owner_id=old.id or borrower_id=old.id;
 -- Catalogue-only moderation snapshots must not keep the erased owner's authored description.
 update public.content_reports set snapshot='Item no longer listed' where kind='lending_item' and target_id in(select id from public.lending_items where owner_id=old.id);
 update public.lending_items set owner_id=null,title='Item no longer listed',description='',area='',audience_chapter_id=null,state='archived',revision=revision+1,updated_at=clock_timestamp() where owner_id=old.id;
 for item in select unnest(affected) order by 1 loop perform private.lending_prune(item);end loop;
 return old;
end $$;
create trigger lending_scrub_account before delete on auth.users for each row execute function private.lending_scrub_account();

-- Lending moderation observes the same auth -> item -> report order as account erasure.
create function private.lending_moderation_lock(p_item uuid) returns void language plpgsql security definer set search_path='' as $$ declare owner uuid;begin
 select owner_id into owner from public.lending_items where id=p_item;
 perform id from auth.users where id=any(array[auth.uid(),owner]) order by id for key share;
 perform id from public.lending_items where id=p_item for update;perform private.lending_actor();
end $$;

do $$ declare r record;begin
 for r in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and(p.proname like 'lending_%' or p.proname='can_read_lending_item') loop
  execute format('revoke all on function %s from public,anon,authenticated',r.signature);
 end loop;
 for r in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in('lending_item','lending_loan','lending_items_page','my_loans_page','create_lending_item','update_lending_item','set_lending_item_state','request_lending_loan','act_on_lending_loan') loop
  execute format('revoke all on function %s from public,anon,authenticated',r.signature);execute format('grant execute on function %s to authenticated',r.signature);
 end loop;
end $$;

-- Preserve every migration170 content kind while adding catalogue-only lending reports.
alter table public.content_reports drop constraint content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check check(kind in ('listing','build_update','nomination','mechanic','profile','help_post','informal_plan','lending_item'));
create or replace function private.content_report_target(p_kind text, p_target uuid, out present boolean, out author uuid, out gone boolean, out snapshot text)
language plpgsql stable security definer set search_path = '' as $$
begin
  present := false; gone := false; snapshot := '';
  if p_kind = 'listing' then
    select true, l.seller_id, l.taken_down_at is not null, l.title || coalesce(E'\n' || l.details, '')
      into present, author, gone, snapshot from public.listings l where l.id = p_target;
  elsif p_kind = 'build_update' then
    select true, u.author_id, u.taken_down_at is not null, coalesce(u.body, '')
      into present, author, gone, snapshot from public.build_updates u where u.id = p_target;
  elsif p_kind = 'nomination' then
    select true, n.nominated_by, n.withdrawn_at is not null,
           concat_ws(E'\n', n.title, n.story, case when n.reason is not null then '“' || n.reason || '”' end)
      into present, author, gone, snapshot from public.brag_nominations n where n.id = p_target;
  elsif p_kind = 'mechanic' then
    select true, m.added_by, m.archived_at is not null, concat_ws(E'\n', m.name, m.speciality, m.notes)
      into present, author, gone, snapshot from public.mechanics m where m.id = p_target;
  elsif p_kind = 'lending_item' then
    select true,i.owner_id,i.taken_down_at is not null or i.state='archived',concat_ws(E'\n',i.title,i.description,i.area)
    into present,author,gone,snapshot from public.lending_items i where i.id=p_target and private.can_read_lending_item(i.id,false);
  elsif p_kind = 'informal_plan' then
    select true,p.owner_id,p.taken_down_at is not null,concat_ws(E'\n',p.title,p.details,p.place)
    into present,author,gone,snapshot from public.informal_plans p where p.id=p_target and private.can_read_informal_plan(p.id,false);
  elsif p_kind = 'help_post' then
    select true, p.owner_id, p.taken_down_at is not null, concat_ws(E'\n', p.title, p.details, p.area)
      into present, author, gone, snapshot from public.help_posts p
      where p.id=p_target and private.can_read_help_post(p.id,false);
  elsif p_kind = 'profile' then
    select true, m.id, m.approval <> 'approved', concat_ws(E'\n', m.full_name, m.road_name, m.bio)
      into present, author, gone, snapshot from public.members m where m.id = p_target;
  end if;
  present := coalesce(present, false);
  gone := coalesce(gone, false);
  snapshot := coalesce(snapshot, '');
end;
$$;

create or replace function public.report_content(p_kind text, p_target uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  t record;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  out uuid;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  if p_kind is null or p_kind not in ('listing', 'build_update', 'nomination', 'mechanic', 'profile', 'help_post', 'informal_plan', 'lending_item') then
    raise exception 'Pick what you’re reporting.';
  end if;
  if p_kind='lending_item' then perform private.lending_moderation_lock(p_target);end if;
  select * into t from private.content_report_target(p_kind, p_target);
  if not t.present then
    raise exception '%', case p_kind
      when 'lending_item' then 'This item or loan is unavailable.' when 'informal_plan' then 'That catch-up is unavailable.' when 'help_post' then 'That post is no longer available.' when 'listing' then 'No such listing.' when 'build_update' then 'No such update.'
      when 'nomination' then 'No such nomination.' when 'mechanic' then 'No such workshop.'
      else 'That member no longer exists.' end;
  end if;
  if t.gone then
    raise exception '%', case p_kind
      when 'lending_item' then 'This item or loan is unavailable.' when 'informal_plan' then 'That catch-up is unavailable.' when 'help_post' then 'That post has been taken down.' when 'listing' then 'That listing has been taken down.' when 'build_update' then 'That update has been taken down.'
      when 'nomination' then 'That nomination has been withdrawn.' when 'mechanic' then 'That workshop is off the list.'
      else 'They’re not an approved member.' end;
  end if;
  if t.author = me then
    raise exception '%', case p_kind
      when 'lending_item' then 'You cannot report your own item.' when 'informal_plan' then 'You can’t report your own catch-up.' when 'help_post' then 'You can’t report your own post.' when 'listing' then 'You can’t report your own listing.' when 'build_update' then 'You can’t report your own update.'
      when 'nomination' then 'You can’t report your own nomination.' when 'mechanic' then 'You can’t report your own workshop.'
      else 'You can’t report your own profile.' end;
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'Keep the reason under 500 characters.'; end if;

  insert into public.content_reports (kind, target_id, author_id, reporter_id, reason, snapshot)
  values (p_kind, p_target, t.author, me, reason, t.snapshot)
  -- Reporting again changes the reason of an open report.
  on conflict (kind, target_id, reporter_id) where resolved_at is null do update
    set reason = excluded.reason, snapshot = excluded.snapshot, author_id = excluded.author_id
  returning id into out;
  return out;
end;
$$;

create or replace function public.resolve_content_report(p_report uuid, p_remove boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.content_reports%rowtype;
begin
  if me is null then raise exception 'Sign in first.'; end if;
  if not private.is_approved_member() then raise exception 'Only approved members can do that.'; end if;
  select * into r from public.content_reports where id=p_report;
  if r.kind='lending_item' then perform private.lending_moderation_lock(r.target_id);end if;
  select * into r from public.content_reports where id = p_report for update;
  if not found then raise exception 'No such report.'; end if;
  if not private.can_act_on_content_report(p_report) then
    raise exception '%', case when r.kind = 'profile' then 'Only that member’s chapter board can do that.' else 'Only the board can do that.' end;
  end if;
  if r.resolved_at is not null then raise exception 'That report was already dealt with.'; end if;
  if p_remove then
    if r.kind = 'lending_item' then
      perform private.lending_cancel_uncollected(r.target_id,'Item removed');
      update public.lending_items set taken_down_at=coalesce(taken_down_at,clock_timestamp()),revision=revision+1,updated_at=clock_timestamp() where id=r.target_id;
    elsif r.kind = 'informal_plan' then
      update public.informal_plans set taken_down_at=now(),updated_at=now(),revision=revision+1 where id=r.target_id and taken_down_at is null;
    elsif r.kind = 'help_post' then
      update public.help_posts set taken_down_at=now(),taken_down_by=me,updated_at=now() where id=r.target_id and taken_down_at is null;
    elsif r.kind = 'listing' then
      update public.listings set taken_down_at = now(), taken_down_by = me, updated_at = now() where id = r.target_id and taken_down_at is null;
    elsif r.kind = 'build_update' then
      update public.build_updates set taken_down_at = now(), taken_down_by = me where id = r.target_id and taken_down_at is null;
    elsif r.kind = 'nomination' then
      update public.brag_nominations set withdrawn_at = now(), withdrawn_by = me where id = r.target_id and withdrawn_at is null;
    elsif r.kind = 'mechanic' then
      update public.mechanics set archived_at = now(), archived_by = me, updated_at = now() where id = r.target_id and archived_at is null;
    elsif r.kind = 'profile' then
      update public.members set bio = null, updated_at = now() where id = r.target_id and bio is not null;
    end if;
  end if;
  update public.content_reports set resolved_at = now(), resolved_by = me, outcome = case when p_remove then 'removed' else 'dismissed' end::public.report_outcome
  where kind = r.kind and target_id = r.target_id and resolved_at is null;
end;
$$;
