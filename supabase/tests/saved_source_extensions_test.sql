-- Synthetic Saved extension checks; no fixture survives this transaction.
\set ON_ERROR_STOP 1
begin;
insert into auth.users(id,email,email_confirmed_at)
select ('00000000-0000-0000-0000-00000000d80'||n)::uuid,'saved-source-'||n||'@example.com',now() from generate_series(1,4)n;
insert into public.members(id,chapter_id,full_name,status,approval)
select ('00000000-0000-0000-0000-00000000d80'||n)::uuid,(select id from public.chapters where slug='north'),
  'Saved source fixture '||n,case when n=3 then 'family' else 'full' end::public.member_status,
  case when n=4 then 'pending' else 'approved' end::public.approval_state from generate_series(1,4)n;
insert into public.documents(id,kind,title) values('00000000-0000-0000-0000-00000000d810','policy','Private policy');
insert into public.document_versions(id,document_id,number,label,body,approving_body,approved_on,commences_on)
values('00000000-0000-0000-0000-00000000d811','00000000-0000-0000-0000-00000000d810',1,'v1','Old body','nec','2020-01-01','2020-01-01'),
('00000000-0000-0000-0000-00000000d812','00000000-0000-0000-0000-00000000d810',2,'v2','Current body','nec','2020-01-01','2020-01-01');
insert into public.messages(id,conversation_id,author_id,body)
select '00000000-0000-0000-0000-00000000d820',id,'00000000-0000-0000-0000-00000000d802','Private family caption'
from public.conversations where kind='family';
insert into public.message_media(id,message_id,conversation_id,kind,path,width,height,position)
select ('00000000-0000-0000-0000-00000000d82'||n)::uuid,'00000000-0000-0000-0000-00000000d820',id,'photo','saved-test/photo-'||n||'.jpg',800,600,n
from public.conversations cross join generate_series(1,2)n where kind='family';
insert into public.gallery_items(id,uploaded_by,kind,path,width,height,caption,website_ok)
values('00000000-0000-0000-0000-00000000d821','00000000-0000-0000-0000-00000000d802','video','gallery/saved-test.mp4',800,600,'Private gallery caption',true);
insert into public.listings(id,seller_id,kind,title,details,sold_at)
values('00000000-0000-0000-0000-00000000d830','00000000-0000-0000-0000-00000000d802','wanted','Rear wheel','Current listing details','2020-01-01');

create function pg_temp.sx(who uuid, stmt text) returns jsonb language plpgsql as $$
declare result jsonb;
begin
  perform set_config('request.jwt.claim.sub',coalesce(who::text,''),true); set local role authenticated;
  execute stmt into result; reset role; perform set_config('request.jwt.claim.sub','',true); return result;
end $$;
create function pg_temp.sx_try(who uuid, stmt text) returns text language plpgsql as $$
begin
  perform pg_temp.sx(who,stmt); return null;
exception when others then reset role; perform set_config('request.jwt.claim.sub','',true); return sqlerrm;
end $$;

do $$
declare
  me uuid := '00000000-0000-0000-0000-00000000d801'; other uuid := '00000000-0000-0000-0000-00000000d802';
  family uuid := '00000000-0000-0000-0000-00000000d803'; pending uuid := '00000000-0000-0000-0000-00000000d804';
  document_id uuid := '00000000-0000-0000-0000-00000000d810'; media_id uuid := '00000000-0000-0000-0000-00000000d821';
  listing_id uuid := '00000000-0000-0000-0000-00000000d830'; k text; target uuid; value jsonb; original timestamptz; problem text;
begin
  assert pg_temp.sx_try(me,format('select to_jsonb(public.set_member_bookmark(''document'',%L,true))',document_id)) is null,'document save';
  assert not has_function_privilege('anon','public.member_bookmark_content(text,uuid,uuid)','execute');
  assert not has_function_privilege('authenticated','private.bookmark_target(text,uuid)','execute');
  assert pg_temp.sx(other,format('select public.member_bookmark_content(''document'',%L)',document_id)) is null,'own reference required';
  value := pg_temp.sx(me,format('select public.member_bookmark_target(''document'',%L)',document_id));
  assert value->>'version_id'='00000000-0000-0000-0000-00000000d812','shown current version';
  assert strpos(value::text,'Current body')=0,'no copied body in metadata';
  value := pg_temp.sx(me,format('select public.member_bookmark_content(''document'',%L)',document_id));
  assert value->>'body'='Current body','fresh current document body';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''document'',%L,%L)',document_id,media_id)) is null,'foreign version denied';
  assert pg_temp.sx_try(family,format('select to_jsonb(public.set_member_bookmark(''document'',%L,true))',document_id))='That item is unavailable.';
  assert pg_temp.sx_try(pending,format('select to_jsonb(public.set_member_bookmark(''document'',%L,true))',document_id))='Only approved members can do that.';
  foreach k in array array['gallery_media','chat_media','listing'] loop
    target := case when k='listing' then listing_id else media_id end;
    problem := pg_temp.sx_try(me,format('select to_jsonb(public.set_member_bookmark(%L,%L,true))',k,target));
    assert problem is null,k||' save: '||problem;
    select saved_at into original from public.member_saved_items where member_id=me and kind=k and target_id=target;
    perform pg_temp.sx(me,format('select to_jsonb(public.set_member_bookmark(%L,%L,true))',k,target));
    assert (select count(*)=1 and min(saved_at)=original from public.member_saved_items where member_id=me and kind=k and target_id=target),'idempotent save';
  end loop;
  assert pg_temp.sx_try(family,format('select to_jsonb(public.set_member_bookmark(''chat_media'',%L,true))',media_id)) is null,'Family exact attachment';
  assert pg_temp.sx_try(family,format('select to_jsonb(public.set_member_bookmark(''gallery_media'',%L,true))',media_id))='That item is unavailable.','website consent does not expand Family access';
  assert pg_temp.sx_try(family,format('select to_jsonb(public.set_member_bookmark(''listing'',%L,true))',listing_id))='That item is unavailable.';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''gallery_media'',%L)',media_id))->'media'->>'kind'='video','gallery collision origin';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''chat_media'',%L)',media_id))->'media'->>'path'='saved-test/photo-1.jpg','exact chat attachment';
  assert pg_temp.sx(me,format('select public.member_bookmark_target(''listing'',%L)',listing_id))->>'status'='Found','old found listing still readable';
  update public.listings set details='Edited listing details' where id=listing_id;
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''listing'',%L)',listing_id))->'listing'->>'details'='Edited listing details';
  insert into public.content_reports(kind,target_id,author_id,reporter_id) values('listing',listing_id,other,me);
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''listing'',%L)',listing_id)) is null,'own unresolved listing report';
  assert pg_temp.sx(me,format('select public.member_bookmark_target(''listing'',%L)',listing_id)) is null,'report hides all metadata';
  delete from public.content_reports where reporter_id=me and target_id=listing_id;
  insert into public.message_reports(message_id,reporter_id) values('00000000-0000-0000-0000-00000000d820',me);
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''chat_media'',%L)',media_id)) is null,'own unresolved parent report';
  assert pg_temp.sx(family,format('select public.member_bookmark_content(''chat_media'',%L)',media_id)) is not null,'another viewer report does not hide Family attachment';
  delete from public.message_reports where reporter_id=me;
  insert into public.document_versions(id,document_id,number,label,body,approving_body,approved_on,commences_on)
  values('00000000-0000-0000-0000-00000000d813',document_id,3,'v3','Upcoming body','nec',private.club_date(),private.club_date()+1);
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''document'',%L)',document_id))->>'body'='Current body','upcoming version is not current';
  update public.document_versions set commences_on=private.club_date() where id='00000000-0000-0000-0000-00000000d813';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''document'',%L)',document_id))->>'body'='Upcoming body','new current version';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''document'',%L,%L)',document_id,'00000000-0000-0000-0000-00000000d811'))->>'body'='Old body','explicit historical version stays current-authorised';
  insert into public.member_blocks(blocker_id,blocked_id) values(other,me);
  assert pg_temp.sx(me,format('select public.member_bookmark_target(''listing'',%L)',listing_id)) is null,'seller block';
  delete from public.member_blocks where blocker_id=other and blocked_id=me;
  insert into public.member_blocks(blocker_id,blocked_id) values(me,other);
  foreach k in array array['gallery_media','chat_media','listing'] loop
    target := case when k='listing' then listing_id else media_id end;
    assert pg_temp.sx(me,format('select public.member_bookmark_content(%L,%L)',k,target)) is null,k||' viewer block';
  end loop;
  delete from public.member_blocks where blocker_id=me and blocked_id=other;
  update public.members set status='family' where id=me;
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''document'',%L)',document_id)) is null,'document permission revoked';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''gallery_media'',%L)',media_id)) is null,'gallery permission revoked';
  assert pg_temp.sx_try(me,format('select to_jsonb(public.set_member_bookmark(''document'',%L,false))',document_id)) is null,'revoked owner removes document reference';
  update public.members set status='full' where id=me;
  update public.members set approval='pending' where id=other;
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''listing'',%L)',listing_id)) is null,'seller suspension';
  update public.members set approval='approved' where id=other;
  delete from public.message_media where id=media_id;
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''chat_media'',%L)',media_id)) is null,'deleted exact attachment';
  assert pg_temp.sx(me,format('select public.member_bookmark_content(''gallery_media'',%L)',media_id)) is not null,'other origin remains';
  update public.gallery_items set removed_at=now() where id=media_id;
  update public.listings set taken_down_at=now() where id=listing_id;
  foreach k in array array['gallery_media','chat_media','listing'] loop
    target := case when k='listing' then listing_id else media_id end;
    assert pg_temp.sx(me,format('select public.member_bookmark_target(%L,%L)',k,target)) is null,k||' unavailable';
    assert pg_temp.sx_try(me,format('select to_jsonb(public.set_member_bookmark(%L,%L,false))',k,target)) is null,'remove unavailable';
    assert pg_temp.sx_try(me,format('select to_jsonb(public.set_member_bookmark(%L,%L,false))',k,target)) is null,'remove again';
  end loop;
end $$;
rollback;
