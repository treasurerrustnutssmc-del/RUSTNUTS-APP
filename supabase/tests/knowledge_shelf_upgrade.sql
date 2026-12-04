\set ON_ERROR_STOP on
begin;
create schema ks_fixture;
revoke all on schema ks_fixture from public, anon, authenticated;
create table ks_fixture.dates as select private.club_date() as seeded_day;
grant select on ks_fixture.dates to authenticated;
create function ks_fixture.id(k text) returns uuid language sql immutable as $$
  select coalesce((jsonb_build_object('reader','00000000-0000-4000-8000-000000000001',
    'owner','00000000-0000-4000-8000-000000000002','officer','00000000-0000-4000-8000-000000000003',
    'policy','00000000-0000-4000-8000-000000000006','procedure','00000000-0000-4000-8000-000000000007',
    'P2','00000000-0000-4000-8000-000000000008','R1','00000000-0000-4000-8000-000000000009',
    'file','00000000-0000-4000-8000-000000000012')->>k)::uuid,md5('G06 synthetic ' || k)::uuid)
$$;
insert into auth.users(id)
select ks_fixture.id(k) from unnest(array['owner','reader','officer','reporter','other']) k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on)
select ks_fixture.id(k),(select id from public.chapters where slug='west'),'Synthetic '||k,'full','approved',private.club_date()
from unnest(array['owner','reader','officer','reporter','other']) k;
update public.members set road_name=initcap(k) from unnest(array['owner','reader','officer','reporter','other']) k
where id=ks_fixture.id(k);
insert into auth.sessions(id,user_id) select ks_fixture.id('session-'||k),ks_fixture.id(k)
from unnest(array['owner','reader','officer','reporter','other']) k;
insert into auth.sessions(id,user_id) values(ks_fixture.id('S2'),ks_fixture.id('owner'));
grant usage on schema ks_fixture to authenticated;
create function ks_fixture.login(k text,s text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub',ks_fixture.id(k)::text,false);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ks_fixture.id(k),'session_id',ks_fixture.id(coalesce(s,'session-'||k)))::text,false);
end $$;
insert into public.positions(member_id,chapter_id,role,started_on)
select ks_fixture.id('officer'),chapter_id,'treasurer',private.club_date()-1 from public.members where id=ks_fixture.id('officer');

insert into public.documents(id,chapter_id,kind,title,asks_sign_off,review_months)
select ks_fixture.id(k),chapter_id,k,'The '||k,true,12 from public.members,unnest(array['policy','procedure']) k
where id=ks_fixture.id('owner');
insert into public.document_versions(id,document_id,number,label,body,what_changed,approving_body,approved_on,commences_on,published_at)
select ks_fixture.id(label),ks_fixture.id(kind),n,label,body,case when label='P1' then 'Earlier change' else 'changenotebronze' end,'chapter_board',private.club_date()-30,
  case when label='R1' then private.club_date()+11 else private.club_date()-20+n end,'2026-12-01T10:00:00.000123Z'
from (values ('policy',1,'P1','Sibling body'),('policy',2,'P2','bodyonlycobalt'),('procedure',1,'R1','Other source')) v(kind,n,label,body);
insert into public.board_files(id,name,path,added_at) values (ks_fixture.id('file'),'Sample.pdf','club/info/sample','2026-12-01T10:00:00.000123Z');
insert into public.content_reports(id,kind,target_id,author_id,reporter_id,reason,snapshot,created_at)
select ks_fixture.id('report-'||k),'profile',ks_fixture.id(k),ks_fixture.id(k),ks_fixture.id('reader'),'Reason '||k,'Snapshot '||k,
  '2026-12-01T10:00:00Z'::timestamptz + n*interval '1 second' from (values ('owner',1),('other',2)) v(k,n);
insert into public.conversations(kind) values('club') on conflict do nothing;
insert into public.messages(id,conversation_id,author_id,body)
select ks_fixture.id('ordinary-message'),id,ks_fixture.id('owner'),'Ordinary message' from public.conversations where kind='club';
insert into public.message_reports(id,message_id,reporter_id,body,reason)
values(ks_fixture.id('chat-report'),ks_fixture.id('ordinary-message'),ks_fixture.id('reader'),'Ordinary message','Ordinary concern');
commit;
