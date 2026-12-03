-- All custody and interval decisions serialize on the original lending_items row.
alter table public.lending_loans
 add column pickup_on date,
 drop constraint lending_loans_state_check,
 add constraint lending_loans_state_check check (state in
   ('requested','reserved','date_requested','date_held','out','return_claimed','withdrawn','declined','cancelled','returned')),
 add constraint lending_loans_pickup_check check (
   (pickup_on is null and state not in ('date_requested','date_held')) or
   (pickup_on is not null and isfinite(pickup_on) and pickup_on<=due_on and state not in ('requested','reserved')
    and (handed_over_at is not null)=(state in ('out','return_claimed','returned'))));
create unique index lending_one_open_date_request on public.lending_loans(item_id,borrower_id) where state='date_requested';
create index lending_date_holds_window on public.lending_loans(item_id,pickup_on,due_on) where state='date_held';

-- For immediate/collection the physical slot must be empty; future promises may start after its due date.
-- A late immediate collection has an unknown remaining interval and must respect any outstanding future hold.
create function private.lending_conflict(item uuid, pickup date, due date, day date, mode text, own uuid default null)
returns text language sql stable security definer set search_path='' as $$
 select case
 when exists(select from public.lending_loans where item_id=item and state in('reserved','out','return_claimed')
   and id is distinct from own and (mode<>'promise' or due_on<day or due_on>=pickup)) then 'physical_slot'
 when exists(select from public.lending_loans where item_id=item and state='date_held' and id is distinct from own
   and due_on>=pickup and (pickup_on<=due or mode='immediate' and due<day)) then 'overlap'
 end
$$;

create function private.lending_iso_date(value text) returns date language plpgsql immutable set search_path='' as $$
begin
 if value is null or length(value)<>10 or value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Choose real planned pickup and return-by dates.'; end if;
 return value::date;
exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Choose real planned pickup and return-by dates.';
end $$;

create function private.lending_visible_participant(l public.lending_loans) returns boolean language sql stable security definer set search_path='' as $$
 select private.lending_eligible(auth.uid()) and (coalesce(l.owner_id=auth.uid(),false) and l.owner_visible
    or coalesce(l.borrower_id=auth.uid(),false) and l.borrower_visible)
$$;

create function private.lending_reservation_json(p_loan uuid, day date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare l public.lending_loans; i public.lending_items; is_owner boolean; full_access boolean; other jsonb;
 timing text; blocked boolean:=false; actions text[]:='{}';
begin
 select * into l from public.lending_loans where id=p_loan and pickup_on is not null;
 if not found or not private.lending_visible_participant(l) then return null; end if;
 if l.handed_over_at is not null then
   return jsonb_build_object('kind','loan','loanId',l.id,'pickupOn',l.pickup_on,'dueOn',l.due_on);
 end if;
 select * into strict i from public.lending_items where id=l.item_id;
 is_owner:=coalesce(l.owner_id=auth.uid(),false); full_access:=private.lending_pair(i,l);
 if full_access then select jsonb_build_object('id',m.id,'name',coalesce(m.road_name,m.full_name)) into other from public.members m
   where m.id=case when is_owner then l.borrower_id else l.owner_id end;
 end if;
 timing:=case when l.state not in ('date_requested','date_held') then 'ended' when day>l.due_on then 'window_ended'
   when day=l.pickup_on then 'pickup_day' when day<l.pickup_on then 'upcoming' else 'after_planned_pickup' end;
 if l.state='date_requested' then
   if is_owner and full_access and i.state='listed' and i.revision=l.item_revision and day<=l.due_on
      and private.posting_rules_agreed(auth.uid()) and private.lending_conflict(i.id,l.pickup_on,l.due_on,day,'promise',l.id) is null then
     actions:=array_append(actions,'accept_dates');
   end if;
   actions:=array_append(actions,case when is_owner then 'decline_dates' else 'withdraw_dates' end);
 elsif l.state='date_held' then
   if full_access and day<=l.due_on then
     if l.acknowledged_at is null and not is_owner then actions:=array_append(actions,'agree_dates'); end if;
     if l.acknowledged_at is not null and day>=l.pickup_on then
       blocked:=private.lending_conflict(i.id,l.pickup_on,l.due_on,day,'collection',l.id) is not null;
       if not blocked and is_owner then actions:=array_append(actions,'handover_dates'); end if;
     end if;
   end if;
   actions:=array_append(actions,'cancel_dates');
 else actions:=array_append(actions,'remove_date_history');
 end if;
 return jsonb_build_object('kind','reservation','id',l.id,'itemId',l.item_id,'revision',l.revision,'state',l.state,
   'pickupOn',l.pickup_on,'dueOn',l.due_on,'role',case when is_owner then 'owner' else 'borrower' end,
   'visibility',case when full_access then 'participant' else 'settlement' end,
   'itemTitle',case when full_access or is_owner then i.title else 'Item no longer listed' end,
   'counterparty',other,'terms',case when full_access then l.terms end,'acceptedCondition',case when full_access or is_owner then l.accepted_condition else '' end,
   'acknowledgedAt',l.acknowledged_at,'timing',timing,'pickupBlocked',blocked,'actions',actions,'createdAt',l.created_at,'updatedAt',l.updated_at,'endedReason',l.ended_reason);
end $$;

create function private.lending_date_page(search boolean, p_pickup text,p_due text,p_item uuid,p_scope text,p_cursor text,p_limit integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=private.lending_actor(); day date:=private.club_date(clock_timestamp()); pickup date; due date;
 c jsonb; at_id uuid; at_time timestamptz; stamp text; zone text; lim int:=greatest(1,least(coalesce(p_limit,30),100)); rows jsonb; last_row jsonb; next_cursor text;
begin
 if search then
   pickup:=private.lending_iso_date(p_pickup); due:=private.lending_iso_date(p_due);
   if pickup<=day then raise exception 'Choose a planned pickup date after today.';end if;
   if due<pickup then raise exception 'Choose a return-by date on or after planned pickup.';end if;
 elsif p_scope is null or p_scope not in('current','history') then raise exception 'Choose Current or History.';end if;
 if p_cursor is not null then
   begin
     if length(p_cursor)>1000 then raise exception 'bad';end if;
     c:=p_cursor::jsonb;
     if not private.lending_keys(c,array['id','createdAt']) or not(c ?& array['id','createdAt'])
       or jsonb_typeof(c->'id')<>'string' or jsonb_typeof(c->'createdAt')<>'string'
       or c->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or c->>'createdAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{1,6})?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$'
       then raise exception 'bad';end if;
     at_id:=(c->>'id')::uuid; stamp:=c->>'createdAt';
     -- Parse the validated numeric offset separately. RFC 3339 allows offsets beyond PostgreSQL's 15:59 input limit.
     zone:=substring(stamp from '(Z|[+-][0-9]{2}:[0-9]{2})$');
     at_time:=(left(stamp,length(stamp)-length(zone))::timestamp at time zone 'UTC');
     if zone<>'Z' then at_time:=at_time-case left(zone,1) when '-' then -1 else 1 end
       * make_interval(hours=>substr(zone,2,2)::int,mins=>right(zone,2)::int);end if;
   exception when others then raise exception 'That page is no longer valid. Refresh the list.';end;
 end if;
 if search then
   select coalesce(jsonb_agg(v order by created_at desc,id desc),'[]') into rows from (
     select i.created_at,i.id,jsonb_build_object('id',i.id,'title',i.title,'category',i.category,'area',i.area,'revision',i.revision,'createdAt',i.created_at) v
     from public.lending_items i where (p_item is null or i.id=p_item) and i.owner_id<>me and i.state='listed' and i.taken_down_at is null
       and (at_id is null or (i.created_at,i.id)<(at_time,at_id)) and private.can_read_lending_item(i.id)
       and private.lending_conflict(i.id,pickup,due,day,'promise') is null order by i.created_at desc,i.id desc limit lim+1
   ) hits;
 else
   select coalesce(jsonb_agg(v order by created_at desc,id desc),'[]') into rows from (
     select l.created_at,l.id,private.lending_reservation_json(l.id,day) v from public.lending_loans l where l.pickup_on is not null
       and l.handed_over_at is null and (l.owner_id=me or l.borrower_id=me) and private.lending_visible_participant(l)
       and (p_scope='current')=(l.state in('date_requested','date_held'))
       and (at_id is null or (l.created_at,l.id)<(at_time,at_id)) order by l.created_at desc,l.id desc limit lim+1
   ) hits;
 end if;
 if jsonb_array_length(rows)>lim then
   rows:=rows-lim; last_row:=rows->(lim-1); next_cursor:=jsonb_build_object('id',last_row->'id','createdAt',last_row->'createdAt')::text;
 end if;
 return jsonb_build_object('items',rows,'nextCursor',next_cursor);
end $$;

-- Only these deliberate business decisions use LR001. Unavailable targets, malformed
-- commands and unexpected errors cannot consume a previously unseen key.
create function private.lending_date_failure(code text,op text default null) returns void language plpgsql set search_path='' as $$
declare reason text;
begin
 reason:=case code
   when 'stale_day' then 'The Melbourne date changed. Refresh and review this action.'
   when 'stale_revision' then 'This record changed. Refresh it before trying again.'
   when 'overlap' then 'This item has a collection reserved within those dates.'
   when 'physical_slot' then 'This item already has an accepted or current loan.'
   when 'window_closed' then 'The collection window has ended. Close this arrangement to request new dates.'
   when 'window_early' then 'Collection opens on the planned pickup date.'
   when 'duplicate_request' then 'You already have an open date request for this item.'
   when 'state_changed' then 'That action is not available for this reservation.' end;
 if op='handover_dates' and code in ('overlap','physical_slot') then reason:='Collection can’t go ahead yet. The owner needs to check the item.';end if;
 if op='request_dates' and code='window_closed' then reason:='Choose a planned pickup date after today.';end if;
 if reason is null then raise exception 'Unknown reservation decision.';end if;
 raise exception using errcode='LR001',message=reason,detail=code;
end $$;

-- Called only after the common item and target locks. No further application locks are acquired.
create function private.lending_apply_dates(op text,i public.lending_items,l public.lending_loans,rev integer,body jsonb,decision_at timestamptz)
returns public.lending_loans language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();day date:=private.club_date(decision_at);pickup date;due date;expected date;
 allowed text[];needed text[]; note text; conflict text; valid boolean;is_request boolean:=op='request_dates';item_revision numeric;
 is_owner boolean:=coalesce(me=l.owner_id,false);is_borrower boolean:=coalesce(me=l.borrower_id,false);
begin
 if is_request then
   allowed:=array['pickupOn','dueOn','expectedItemRevision','expectedDay'];needed:=allowed;
 elsif op in('accept_dates','agree_dates','handover_dates') then
   needed:=array['expectedDay'];allowed:=case when op='accept_dates' then needed||array['conditionNote'] else needed end;
 elsif op in('withdraw_dates','decline_dates','cancel_dates','remove_date_history') then allowed:='{}';needed:='{}';
 else raise exception 'Choose a reservation action.';end if;
 -- Resolve current source and role before inspecting the payload of an unseen command.
 if is_request then
   if i.owner_id=me or i.state<>'listed' or not private.can_read_lending_item(i.id) then raise exception 'This item or loan is unavailable.';end if;
 else
   if l.id is null or l.pickup_on is null or l.handed_over_at is not null or not private.lending_visible_participant(l)
     or (op in('accept_dates','decline_dates','handover_dates') and not is_owner)
     or (op in('agree_dates','withdraw_dates') and not is_borrower) then raise exception 'This item or loan is unavailable.';end if;
   if op in('accept_dates','agree_dates','handover_dates') and (not private.lending_pair(i,l) or op='accept_dates' and i.state<>'listed') then
     raise exception 'This item or loan is unavailable.'; end if;
 end if;
 if op in ('request_dates','accept_dates') and not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.';end if;
 if not private.lending_keys(body,allowed) or not(body ?& needed) or
   (not is_request and (rev is null or rev<1)) or
   (is_request and jsonb_typeof(body->'expectedItemRevision') is distinct from 'number')
   or (body ? 'conditionNote' and jsonb_typeof(body->'conditionNote')<>'string') then raise exception 'Check this reservation action.';end if;
 note:=private.trim_like_app(coalesce(body->>'conditionNote',''));
 if char_length(note)>500 then raise exception 'Keep the condition note to 500 characters at most.';end if;
 if body ? 'expectedDay' then expected:=private.lending_iso_date(body->>'expectedDay');end if;
 if is_request then
   item_revision:=(body->'expectedItemRevision')::numeric;
   if item_revision<>trunc(item_revision) or item_revision not between 1 and 9007199254740991 then raise exception 'Check this reservation action.';end if;
   pickup:=private.lending_iso_date(body->>'pickupOn');due:=private.lending_iso_date(body->>'dueOn');
   if due<pickup then raise exception 'Choose a return-by date on or after planned pickup.';end if;
 else
   pickup:=l.pickup_on;due:=l.due_on;
 end if;
 if expected is not null and expected<>day then perform private.lending_date_failure('stale_day');end if;
 if is_request then
   if item_revision<>i.revision then perform private.lending_date_failure('stale_revision');end if;
   if pickup<=day then perform private.lending_date_failure('window_closed',op);end if;
 else
   if l.revision<>rev then perform private.lending_date_failure('stale_revision');end if;
   valid:=case when op in ('accept_dates','decline_dates','withdraw_dates') then l.state='date_requested'
     when op='agree_dates' then l.state='date_held' and l.acknowledged_at is null
     when op='handover_dates' then l.state='date_held' and l.acknowledged_at is not null
     when op='cancel_dates' then l.state='date_held'
     when op='remove_date_history' then l.state in ('withdrawn','declined','cancelled') end;
   if not valid then perform private.lending_date_failure('state_changed');end if;
   if op='accept_dates' and i.revision<>l.item_revision then perform private.lending_date_failure('stale_revision');end if;
   if op in('accept_dates','agree_dates','handover_dates') and day>due then perform private.lending_date_failure('window_closed');end if;
   if op='handover_dates' and day<pickup then perform private.lending_date_failure('window_early');end if;
 end if;
 if op in('request_dates','accept_dates','handover_dates') then
   conflict:=private.lending_conflict(i.id,pickup,due,day,case when op='handover_dates' then 'collection' else 'promise' end,l.id);
   if conflict is not null then perform private.lending_date_failure(conflict,op);end if;
 end if;
 if is_request then
   if exists(select from public.lending_loans where item_id=i.id and borrower_id=me and state='date_requested') then
     perform private.lending_date_failure('duplicate_request');end if;
   insert into public.lending_loans(item_id,owner_id,borrower_id,state,pickup_on,due_on,item_revision,created_at,updated_at)
     values(i.id,i.owner_id,me,'date_requested',pickup,due,i.revision,decision_at,decision_at) returning * into l;
   return l;
 end if;
 case op
   when 'accept_dates' then update public.lending_loans set state='date_held',accepted_at=decision_at,accepted_condition=note,
     terms=jsonb_build_object('title',i.title,'description',i.description,'category',i.category,'area',i.area) where id=l.id;
   when 'agree_dates' then update public.lending_loans set acknowledged_at=decision_at where id=l.id;
   when 'handover_dates' then update public.lending_loans set state='out',handed_over_at=decision_at where id=l.id;
   when 'remove_date_history' then
     if is_owner then update public.lending_loans set owner_visible=false,accepted_condition='',receipt_condition='' where id=l.id;
     else update public.lending_loans set borrower_visible=false,return_condition='' where id=l.id; end if;
   else update public.lending_loans set state=case op when 'decline_dates' then 'declined' when 'withdraw_dates' then 'withdrawn' else 'cancelled' end,
     ended_at=decision_at where id=l.id;
 end case;
 update public.lending_loans set revision=revision+1,updated_at=decision_at where id=l.id returning * into l;
 return l;
end $$;
create or replace function private.lending_item_json(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',i.id,'ownerId',i.owner_id,'category',i.category,'title',i.title,'description',i.description,'area',i.area,
 'audienceChapterId',i.audience_chapter_id,'state',i.state,'revision',i.revision,'createdAt',i.created_at,'updatedAt',i.updated_at,'takenDownAt',i.taken_down_at,
 'available',i.state='listed' and i.taken_down_at is null and private.lending_eligible(i.owner_id) and private.lending_conflict(i.id,private.club_date(statement_timestamp()),private.club_date(statement_timestamp()),private.club_date(statement_timestamp()),'immediate') is null)
 from public.lending_items i where i.id=p_id and private.can_read_lending_item(i.id);
$$;

create or replace function private.lending_action_problem(i public.lending_items,l public.lending_loans,p_action text,p_input jsonb) returns text language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); is_owner boolean:=coalesce(l.owner_id=me,false); is_borrower boolean:=coalesce(l.borrower_id=me,false); note text; valid boolean:=false; day date:=private.club_date(clock_timestamp()); conflict text;
begin
 if not private.lending_eligible(me) then return 'Only approved members can do that.';end if;
 if l.pickup_on is not null and l.handed_over_at is null or l.item_id<>i.id or not(is_owner or is_borrower) or is_owner and not l.owner_visible or is_borrower and not l.borrower_visible then return 'This item or loan is unavailable.';end if;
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
  if l.due_on<day then return 'This request has expired. Ask for a new request.';end if;
  if exists(select 1 from public.lending_loans other where other.item_id=i.id and other.id<>l.id and other.state in('reserved','out','return_claimed')) then return 'This item already has an accepted or current loan.';end if;
 end if;
 if p_action in('accept','acknowledge','handover') then
  conflict:=private.lending_conflict(i.id,day,l.due_on,day,'immediate',l.id);
  if conflict='overlap' then return case when l.due_on<day then 'This item has a later collection reserved. Cancel this reservation and make a fresh request.'
    else 'This item has a collection reserved within those dates.' end; end if;
 end if;
 if(note<>'' or p_action='accept') and not private.posting_rules_agreed(me) then return 'Agree to the club rules for chats and posts first.';end if;
 return null;
end $$;

create or replace function private.lending_loan_json(p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare l public.lending_loans;i public.lending_items;is_owner boolean;full_access boolean;counterparty jsonb;actions jsonb;
begin
 if not private.lending_eligible(auth.uid()) then return null;end if;
 select * into l from public.lending_loans where id=p_id and (pickup_on is null or handed_over_at is not null);if not found then return null;end if;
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

create or replace function private.lending_page(p_kind text,p_scope text,p_item uuid,p_cursor text,p_limit integer) returns jsonb language plpgsql security definer set search_path='' as $$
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
   and(p_scope='mine' or i.state='listed' and i.taken_down_at is null and private.lending_conflict(i.id,private.club_date(statement_timestamp()),private.club_date(statement_timestamp()),private.club_date(statement_timestamp()),'immediate') is null)
   order by i.created_at desc,i.id desc limit lim+1) s;
 else
  select coalesce(jsonb_agg(v order by created_at desc,id desc),'[]') into rows from(
   select l.id,l.created_at,private.lending_loan_json(l.id) v from public.lending_loans l where(at_id is null or(l.created_at,l.id)<(at_time,at_id))
   and(l.pickup_on is null or l.handed_over_at is not null) and(p_item is null or l.item_id=p_item) and(l.owner_id=auth.uid() and l.owner_visible or l.borrower_id=auth.uid() and l.borrower_visible)
   and(p_scope is null or(p_scope='history')=(l.state in('withdrawn','declined','cancelled','returned'))) order by l.created_at desc,l.id desc limit lim+1) s;
 end if;
 select coalesce(jsonb_agg(value order by n),'[]') into items from jsonb_array_elements(rows) with ordinality a(value,n) where n<=lim;
 last_row:=items->(jsonb_array_length(items)-1);
 return jsonb_build_object('items',items,'nextCursor',case when jsonb_array_length(rows)>lim then jsonb_build_object('createdAt',last_row->>'createdAt','id',last_row->>'id')::text end);
end $$;

create or replace function private.lending_cancel_uncollected(p_item uuid,p_reason text) returns void language plpgsql security definer set search_path='' as $$ declare decision_at timestamptz;begin
 perform id from public.lending_loans where item_id=p_item order by id for update;
 decision_at:=clock_timestamp();
 update public.lending_loans set state='cancelled',ended_at=decision_at,ended_reason=p_reason,revision=revision+1,updated_at=decision_at
 where item_id=p_item and state in('requested','reserved','date_requested','date_held');
end $$;

create or replace function private.lending_scrub_account() returns trigger language plpgsql security definer set search_path='' as $$ declare item uuid;affected uuid[];decision_at timestamptz;begin
 -- Normal commands have taken these auth KEY SHARE locks before any item. No FK identity is
 -- erased until its authored fields and uncollected commitments have been dealt with.
 select array_agg(i.id order by i.id) into affected from public.lending_items i where i.owner_id=old.id or exists(select 1 from public.lending_loans l where l.item_id=i.id and(l.owner_id=old.id or l.borrower_id=old.id));
 perform i.id from public.lending_items i where i.id=any(affected) order by i.id for update;
 perform l.id from public.lending_loans l where l.owner_id=old.id or l.borrower_id=old.id order by l.id for update;
 decision_at:=clock_timestamp();
 delete from private.lending_receipts where actor_id=old.id;
 update public.lending_loans set state=case when state in('requested','reserved','date_requested','date_held') then 'cancelled' else state end,
 ended_at=case when state in('requested','reserved','date_requested','date_held') then decision_at else ended_at end,
 ended_reason=case when state in('requested','reserved','date_requested','date_held') then 'Account no longer available' else ended_reason end,
 accepted_condition=case when owner_id=old.id then '' else accepted_condition end,receipt_condition=case when owner_id=old.id then '' else receipt_condition end,
 return_condition=case when borrower_id=old.id then '' else return_condition end,terms=case when owner_id=old.id then null else terms end,
 owner_visible=case when owner_id=old.id then false else owner_visible end,borrower_visible=case when borrower_id=old.id then false else borrower_visible end,
 owner_id=case when owner_id=old.id then null else owner_id end,borrower_id=case when borrower_id=old.id then null else borrower_id end,
 revision=revision+1,updated_at=decision_at where owner_id=old.id or borrower_id=old.id;
 -- Catalogue-only moderation snapshots must not keep the erased owner's authored description.
 update public.content_reports set snapshot='Item no longer listed' where kind='lending_item' and target_id in(select id from public.lending_items where owner_id=old.id);
 update public.lending_items set owner_id=null,title='Item no longer listed',description='',area='',audience_chapter_id=null,state='archived',revision=revision+1,updated_at=decision_at where owner_id=old.id;
 for item in select unnest(affected) order by 1 loop perform private.lending_prune(item);end loop;
 return old;
end $$;

create or replace function private.lending_write(p_operation text,p_request uuid,p_item uuid,p_loan uuid,p_revision integer,p_input jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid();i public.lending_items;l public.lending_loans;r private.lending_receipts;source uuid;owner uuid;borrower uuid;fingerprint bytea;
 body jsonb;problem text;note text;due date;result jsonb;next_state text; dated boolean:=p_operation in('request_dates','accept_dates','agree_dates','handover_dates','withdraw_dates','decline_dates','cancel_dates','remove_date_history');
 decision_at timestamptz; day date; failure_code text; target_loan uuid;
begin
 if me is null then raise exception 'Only approved members can do that.';end if;
 if p_request is null then raise exception 'This action needs its original request key.';end if;
 perform pg_advisory_xact_lock(hashtextextended('lending:'||me::text||':'||p_request::text,0));
 -- Resolve stored create/request targets on replay, so visibility is checked after their locks too.
 select * into r from private.lending_receipts where actor_id=me and request_id=p_request;
 if r.removed is not true then
  target_loan:=coalesce(r.loan_id,p_loan);source:=coalesce(r.item_id,p_item);
  if target_loan is not null then select item_id,owner_id,borrower_id into source,owner,borrower from public.lending_loans where id=target_loan;
  else select owner_id into owner from public.lending_items where id=source;end if;
 end if;
 perform u.id from auth.users u where u.id=any(array[me,owner,borrower]) order by u.id for key share;
 perform private.lending_actor();
 select * into r from private.lending_receipts where actor_id=me and request_id=p_request;
 if found and r.removed then return '{"removed":true}';end if;
 fingerprint:=pg_catalog.sha256(convert_to(jsonb_build_object('operation',p_operation,'item',p_item,'loan',p_loan,'revision',p_revision,'input',p_input)::text,'UTF8'));
 if r.request_id is not null then
  if r.operation is distinct from p_operation or r.payload_hash is distinct from fingerprint then raise exception 'This request key was used for a different action.';end if;
 end if;
 -- A replay or unseen command must see current identity and visibility after the item/loan wait.
 if source is not null then select * into i from public.lending_items where id=source for update;end if;
 if target_loan is not null then select * into l from public.lending_loans where id=target_loan and item_id=i.id for update;end if;
 if r.request_id is not null then
   perform private.lending_actor();
   select * into r from private.lending_receipts where actor_id=me and request_id=p_request;
   if r.removed then return '{"removed":true}';end if;
   if r.loan_id is not null then
     if not exists(select from public.lending_loans x where x.id=r.loan_id and private.lending_visible_participant(x)
       and (dated and x.pickup_on is not null or not dated and (x.pickup_on is null or x.handed_over_at is not null))) then return '{"removed":true}'; end if;
   elsif private.lending_item_json(r.item_id) is null then return '{"removed":true}';end if;
   return r.result;
 end if;
 begin
  perform private.lending_actor();
  if p_operation<>'create_item' and i.id is null then raise exception 'This item or loan is unavailable.';end if;
  decision_at := clock_timestamp(); day:=private.club_date(decision_at);
  if dated then
   l:=private.lending_apply_dates(p_operation,i,l,p_revision,p_input,decision_at);
  elsif p_operation='create_item' then
   body:=private.lending_item_input(p_input);if body->>'state'='archived' then raise exception 'Choose Available or Paused for a new item.';end if;
   insert into public.lending_items(owner_id,category,title,description,area,audience_chapter_id,state)
   values(me,body->>'category',body->>'title',body->>'description',body->>'area',(body->>'audienceChapterId')::uuid,body->>'state') returning * into i;
  else
   if p_operation in('update_item','set_item_state') then
    if i.owner_id is distinct from me then raise exception 'This item or loan is unavailable.';end if;
    if p_revision is distinct from i.revision then raise exception 'This record changed. Refresh it before trying again.';end if;
    if i.state='archived' or i.taken_down_at is not null then raise exception 'This item is archived or removed.';end if;
    if p_operation='update_item' then
     if exists(select 1 from public.lending_loans where item_id=i.id and state in('reserved','out','return_claimed')) then raise exception 'Settle the current loan before changing the item’s description.';end if;
     if exists(select 1 from public.lending_loans where item_id=i.id and state='date_held') then raise exception 'Close the planned collection before changing the item’s details.';end if;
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
    if private.lending_conflict(i.id,day,due,day,'immediate')='overlap' then raise exception 'This item has a collection reserved within those dates.';end if;
    if exists(select 1 from public.lending_loans where item_id=i.id and borrower_id=me and state='requested') then raise exception 'You already have an open request for this item.';end if;
    if not private.posting_rules_agreed(me) then raise exception 'Agree to the club rules for chats and posts first.';end if;
    insert into public.lending_loans(item_id,owner_id,borrower_id,state,due_on,item_revision) values(i.id,i.owner_id,me,'requested',due,i.revision) returning * into l;
   else
    if l.id is null or l.pickup_on is not null and l.handed_over_at is null then raise exception 'This item or loan is unavailable.';end if;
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
  result:=case when dated then jsonb_build_object('reservationId',l.id,'itemId',i.id,'revision',l.revision,'state',l.state)
  when l.id is not null then jsonb_build_object('itemId',i.id,'loanId',l.id,'revision',l.revision,'state',l.state)
  else jsonb_build_object('itemId',i.id,'revision',i.revision,'state',i.state) end;
  insert into private.lending_receipts(actor_id,request_id,operation,payload_hash,item_id,loan_id,result) values(me,p_request,p_operation,fingerprint,i.id,l.id,result);
  if p_operation in('remove_my_history','remove_date_history') then perform private.lending_consume(me,l.id);perform private.lending_prune(i.id);return '{"removed":true}';end if;
  return result;
 exception when sqlstate 'LR001' then
   get stacked diagnostics failure_code=pg_exception_detail;
   if not dated or failure_code is null or failure_code not in ('stale_day','stale_revision','overlap','physical_slot','window_closed','window_early','duplicate_request','state_changed') then raise;end if;
   insert into private.lending_receipts(actor_id,request_id,operation,removed) values(me,p_request,p_operation,true);
   return jsonb_build_object('refused',sqlerrm,'final',true);
 when sqlstate 'P0001' then return jsonb_build_object('refused',sqlerrm);end;
end $$;

create function public.lending_date_items_page(p_pickup_on text,p_due_on text,p_item uuid default null,p_cursor text default null,p_limit integer default 30)
returns jsonb language sql security definer set search_path='' as $$select private.lending_date_page(true,p_pickup_on,p_due_on,p_item,null,p_cursor,p_limit)$$;
create function public.my_lending_reservations_page(p_scope text,p_cursor text default null,p_limit integer default 30)
returns jsonb language sql security definer set search_path='' as $$select private.lending_date_page(false,null,null,null,p_scope,p_cursor,p_limit)$$;
create function public.lending_reservation(p_loan uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform private.lending_actor();return private.lending_reservation_json(p_loan,private.club_date(clock_timestamp()));end $$;
create function public.request_lending_dates(p_request uuid,p_item uuid,p_input jsonb) returns jsonb language sql security definer set search_path='' as $$
 select private.lending_write('request_dates',p_request,p_item,null,null,p_input)
$$;
create function public.act_on_lending_dates(p_request uuid,p_loan uuid,p_revision integer,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_action is null or p_action not in ('accept_dates','agree_dates','handover_dates','withdraw_dates','decline_dates','cancel_dates','remove_date_history') then
   raise exception 'Choose a reservation action.';end if;
 return private.lending_write(p_action,p_request,null,p_loan,p_revision,p_input);
end $$;

do $$ declare r regprocedure;begin
 foreach r in array array[
 'private.lending_conflict(uuid,date,date,date,text,uuid)'::regprocedure,
 'private.lending_iso_date(text)'::regprocedure,
 'private.lending_visible_participant(public.lending_loans)'::regprocedure,
 'private.lending_reservation_json(uuid,date)'::regprocedure,
 'private.lending_date_page(boolean,text,text,uuid,text,text,integer)'::regprocedure,
 'private.lending_date_failure(text,text)'::regprocedure,
 'private.lending_apply_dates(text,public.lending_items,public.lending_loans,integer,jsonb,timestamptz)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',r);
 end loop;
 foreach r in array array[
 'public.lending_date_items_page(text,text,uuid,text,integer)'::regprocedure,
 'public.my_lending_reservations_page(text,text,integer)'::regprocedure,
 'public.lending_reservation(uuid)'::regprocedure,
 'public.request_lending_dates(uuid,uuid,jsonb)'::regprocedure,
 'public.act_on_lending_dates(uuid,uuid,integer,text,jsonb)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',r);
 execute format('grant execute on function %s to authenticated',r);
 end loop;
end $$;
