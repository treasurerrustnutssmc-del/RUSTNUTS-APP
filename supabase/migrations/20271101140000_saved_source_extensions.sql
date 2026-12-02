-- Extend the existing private reference store. Never persist source content here.
alter table public.member_saved_items drop constraint member_saved_items_kind_check;
alter table public.member_saved_items add constraint member_saved_items_kind_check
  check(kind in ('route','message','document','listing','gallery_media','chat_media'));

create or replace function private.bookmark_target(p_kind text,p_target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  r public.routes%rowtype; m public.messages%rowtype; c public.conversations%rowtype; other public.members%rowtype;
  d public.documents%rowtype; v public.document_versions%rowtype; l public.listings%rowtype;
  g public.gallery_items%rowtype; mm public.message_media%rowtype; title text; excerpt text; base jsonb;
begin
  if auth.uid() is null or not private.is_chat_user() then return null; end if;
  base := jsonb_build_object('excerpt',null,'conversation_id',null,'archived',false);
  if p_kind='route' then
    if not private.is_approved_member() then return null; end if;
    select * into r from public.routes where id=p_target;
    if not found then return null; end if;
    return base||jsonb_build_object('title',r.name,'archived',r.archived_at is not null);
  elsif p_kind='document' then
    if not private.is_approved_member() then return null; end if;
    select * into d from public.documents where id=p_target and private.reads_document(kind);
    if not found then return null; end if;
    select * into v from public.document_versions where document_id=d.id
      order by (approved_on is not null and commences_on<=private.club_date()) desc,number desc limit 1;
    return base||jsonb_build_object('title',d.title,'excerpt',coalesce(v.label,'No version yet'),'version_id',v.id);
  elsif p_kind='listing' then
    if not private.is_approved_member() then return null; end if;
    select * into l from public.listings where id=p_target and taken_down_at is null;
    if not found or not exists(select 1 from public.members where id=l.seller_id and approval='approved')
      or exists(select 1 from public.member_blocks where (blocker_id=auth.uid() and blocked_id=l.seller_id) or (blocker_id=l.seller_id and blocked_id=auth.uid()))
      or exists(select 1 from public.content_reports where reporter_id=auth.uid() and kind='listing' and target_id=l.id and resolved_at is null)
      then return null; end if;
    return base||jsonb_build_object('title',l.title,'excerpt',case l.kind when 'sell' then '$'||to_char(l.price_dollars,'FM999,999,999')
      when 'wanted' then 'Wanted' when 'free' then 'Free' else 'Swap' end,
      'status',case when l.sold_at is null then null when l.kind='wanted' then 'Found' else 'Sold' end);
  elsif p_kind='gallery_media' then
    if not private.is_approved_member() then return null; end if;
    select * into g from public.gallery_items where id=p_target and removed_at is null;
    if not found or exists(select 1 from public.member_blocks where blocker_id=auth.uid() and blocked_id=g.uploaded_by) then return null; end if;
    return base||jsonb_build_object('title',coalesce((select ride.title from public.rides ride where ride.id=g.ride_id),'Club life'),
      'excerpt',g.caption,'media_kind',g.kind);
  elsif p_kind='chat_media' then
    select * into mm from public.message_media where id=p_target and kind in ('photo','video');
    if not found then return null; end if;
    base := private.bookmark_target('message',mm.message_id);
    if base is null then return null; end if;
    return base||jsonb_build_object('media_kind',mm.kind,'message_id',mm.message_id);
  elsif p_kind='message' then
    select * into m from public.messages where id=p_target;
    if not found or m.removed_at is not null or not private.can_read_chat(m.conversation_id) then return null; end if;
    if exists(select 1 from public.member_blocks where blocker_id=auth.uid() and blocked_id=m.author_id)
      or exists(select 1 from public.message_reports where reporter_id=auth.uid() and message_id=m.id and resolved_at is null) then return null; end if;
    select * into c from public.conversations where id=m.conversation_id;
    if c.kind='direct' then
      select person.* into other from public.members person join public.conversation_members cm on cm.member_id=person.id
        where cm.conversation_id=c.id and cm.member_id<>auth.uid() order by person.id limit 1;
      title := coalesce(private.short_name(other),'Private chat');
    elsif c.kind='topic' then title := coalesce(c.name,'Topic');
    else title := private.chat_push_title(c,null); end if;
    excerpt := private.trim_like_app(coalesce(nullif(m.body,''),(select question from public.message_polls where message_id=m.id),''));
    if excerpt='' then
      excerpt := case when exists(select 1 from public.message_media where message_id=m.id and kind='voice') then 'Voice note'
        when exists(select 1 from public.message_media where message_id=m.id) then 'Photo or video' else 'Message' end;
    end if;
    return base||jsonb_build_object('title',title,'excerpt',left(excerpt,180),'conversation_id',c.id);
  end if;
  return null;
end $$;
revoke all on function private.bookmark_target(text,uuid) from public,anon,authenticated;

create or replace function public.set_member_bookmark(p_kind text,p_target uuid,p_saved boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if p_kind is null or p_kind not in ('route','message','document','listing','gallery_media','chat_media') or p_target is null
    then raise exception 'Choose an item to save.'; end if;
  if p_saved is null then raise exception 'Choose whether to save this item.'; end if;
  if not p_saved then
    delete from public.member_saved_items where member_id=auth.uid() and kind=p_kind and target_id=p_target; return;
  end if;
  if not private.is_chat_user() then raise exception 'Only approved members can do that.'; end if;
  if private.bookmark_target(p_kind,p_target) is null then raise exception 'That item is unavailable.'; end if;
  insert into public.member_saved_items(member_id,kind,target_id) values(auth.uid(),p_kind,p_target)
    on conflict(member_id,kind,target_id) do nothing;
end $$;

-- Exact source lookup for the existing viewer and demo/live chat adapter. Not a Saved entitlement.
create or replace function public.bookmark_source_media(p_kind text,p_target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if p_kind not in ('chat_media','gallery_media') or private.bookmark_target(p_kind,p_target) is null then return null; end if;
  if p_kind='gallery_media' then return (select private.gallery_json(g) from public.gallery_items g where id=p_target); end if;
  return (select private.media_json(mm,m) from public.message_media mm join public.messages m on m.id=mm.message_id where mm.id=p_target);
end $$;

-- Focused, current detail data. The caller must own the reference, and all reads use the same resolver.
create or replace function public.member_bookmark_content(p_kind text,p_target uuid,p_version uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare target jsonb; library jsonb; chosen uuid;
begin
  if not exists(select 1 from public.member_saved_items where member_id=auth.uid() and kind=p_kind and target_id=p_target) then return null; end if;
  target := private.bookmark_target(p_kind,p_target);
  if target is null then return null; end if;
  if p_kind in ('gallery_media','chat_media') then
    return jsonb_build_object('kind',p_kind,'target_id',p_target,'target',target,'media',public.bookmark_source_media(p_kind,p_target));
  elsif p_kind='listing' then
    return jsonb_build_object('kind',p_kind,'target_id',p_target,'target',target,'listing',(select to_jsonb(l) from public.listings l where id=p_target));
  elsif p_kind='document' then
    chosen := coalesce(p_version,(target->>'version_id')::uuid);
    if chosen is not null and not exists(select 1 from public.document_versions where id=chosen and document_id=p_target) then return null; end if;
    library := public.club_documents();
    return jsonb_build_object('kind',p_kind,'target_id',p_target,'target',target,'version_id',chosen,'body',public.document_body(chosen),
      'library',jsonb_build_object(
        'documents',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(library->'documents')x where x->>'id'=p_target::text),
        'versions',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(library->'versions')x where x->>'document_id'=p_target::text),
        'signoffs',(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(library->'signoffs')x where x->>'document_id'=p_target::text)));
  end if;
  return null;
end $$;
revoke all on function public.set_member_bookmark(text,uuid,boolean),public.bookmark_source_media(text,uuid),
  public.member_bookmark_content(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_member_bookmark(text,uuid,boolean),public.bookmark_source_media(text,uuid),
  public.member_bookmark_content(text,uuid,uuid) to authenticated;
