\set ON_ERROR_STOP 1
begin;
create function pg_temp.lp_id(k text) returns uuid language sql immutable as $$select md5('lost-property:'||k)::uuid$$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.lp_id(k),k||'@lostproperty.example',now() from unnest(array['owner','reader','board','family','pending'])k;
insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) select pg_temp.lp_id(k),(select id from public.chapters where slug='west'),k,
case when k='family' then 'family' else 'full' end::public.member_status,case when k='pending' then 'pending' else 'approved' end::public.approval_state,current_date from unnest(array['owner','reader','board','family','pending'])k;
insert into public.positions(member_id,chapter_id,role,started_on) values(pg_temp.lp_id('board'),(select id from public.chapters where slug='west'),'secretary',current_date-1);
insert into public.rides(id,source,title,starts_at,all_day,category) values(pg_temp.lp_id('ride'),'app','Old lost-property ride',now()-interval '20 days',false,'club');
create function pg_temp.lp_as(who text,stmt text) returns jsonb language plpgsql as $$declare result jsonb;begin
 perform set_config('request.jwt.claim.sub',case when who is null then '' else pg_temp.lp_id(who)::text end,true);set local role authenticated;execute stmt into result;reset role;perform set_config('request.jwt.claim.sub','',true);return result;end$$;
create function pg_temp.lp_try(who text,stmt text) returns text language plpgsql as $$begin perform pg_temp.lp_as(who,stmt);return 'ok';exception when others then return sqlerrm;end$$;
do $$declare a jsonb;b jsonb;receipt jsonb;page jsonb;next_page jsonb;rpt uuid;who text;begin
 a:=jsonb_build_object('requestId',pg_temp.lp_id('req'),'id',pg_temp.lp_id('notice'),'rideId',pg_temp.lp_id('ride'),'revision',0,'action','post','kind','found','description','A black glove');
 receipt:=pg_temp.lp_as('owner',format('select public.lost_property_change(%L)',a));
 assert receipt->>'revision'='1';assert pg_temp.lp_as('owner',format('select public.lost_property_change(%L)',a))=receipt;
 assert pg_temp.lp_try('owner',format('select public.lost_property_change(%L)',a||'{"description":"Helmet"}'))='This request was already used. Check the original request.';
 page:=pg_temp.lp_as('reader',format('select public.lost_property_page(%L)',pg_temp.lp_id('ride')));assert jsonb_array_length(page->'items')=1;
 for who in select unnest(array['family','pending',null]) loop assert pg_temp.lp_try(who,format('select public.lost_property_page(%L)',pg_temp.lp_id('ride')))='This lost-property notice is unavailable.';end loop;
 insert into public.member_blocks(blocker_id,blocked_id) values(pg_temp.lp_id('owner'),pg_temp.lp_id('reader'));
 assert pg_temp.lp_as('reader',format('select public.lost_property_page(%L)',pg_temp.lp_id('ride')))->'items'='[]'::jsonb;
 delete from public.member_blocks where blocker_id=pg_temp.lp_id('owner');
 assert pg_temp.lp_try('reader',format('select public.lost_property_change(%L)',a||jsonb_build_object('requestId',pg_temp.lp_id('other'),'action','resolve','revision',1)))='This lost-property notice is unavailable.';
 assert pg_temp.lp_try('owner',format('select public.lost_property_change(%L)',a||jsonb_build_object('requestId',pg_temp.lp_id('stale'),'action','resolve','revision',9)))='This notice changed. Refresh before trying again.';
 rpt:=(pg_temp.lp_as('reader',format('select to_jsonb(public.report_content(''lost_property'',%L,''Offending notice''))',pg_temp.lp_id('notice')))#>>'{}')::uuid;
 assert pg_temp.lp_as('reader',format('select public.lost_property_page(%L)',pg_temp.lp_id('ride')))->'items'='[]'::jsonb;
 assert exists(select 1 from public.content_reports where id=rpt and snapshot like '%A black glove%');
 assert pg_temp.lp_try('reader',format('select to_jsonb(public.resolve_content_report(%L,true))',rpt))='Only the board can do that.';
 perform pg_temp.lp_as('board',format('select to_jsonb(public.resolve_content_report(%L,true))',rpt));
 assert (select taken_down_at is not null from public.lost_property_notices where id=pg_temp.lp_id('notice'));
 assert pg_temp.lp_as('reader',format('select public.lost_property_notice(%L)',pg_temp.lp_id('notice'))) is null;
 assert pg_temp.lp_try('owner',format('select public.lost_property_change(%L)',a||jsonb_build_object('requestId',pg_temp.lp_id('aftermod'),'action','withdraw','revision',2)))='This lost-property notice is unavailable.';
 b:=a||jsonb_build_object('id',pg_temp.lp_id('second'),'requestId',pg_temp.lp_id('second-create'));
 perform pg_temp.lp_as('owner',format('select public.lost_property_change(%L)',b));
 assert pg_temp.lp_as('reader',format('select public.lost_property_receipt(%L)',pg_temp.lp_id('second-create'))) is null;
 receipt:=pg_temp.lp_as('owner',format('select public.lost_property_change(%L)',b||jsonb_build_object('requestId',pg_temp.lp_id('resolve'),'action','resolve','revision',1)));
 assert receipt->>'revision'='2' and receipt->>'state'='resolved';
 assert pg_temp.lp_as('reader',format('select public.lost_property_notice(%L)',pg_temp.lp_id('second'))) is null;
 receipt:=pg_temp.lp_as('owner',format('select public.lost_property_change(%L)',b||jsonb_build_object('requestId',pg_temp.lp_id('withdraw'),'action','withdraw','revision',2)));
 assert receipt->>'revision'='3' and receipt->>'state'='withdrawn';
 page:=pg_temp.lp_as('owner',format('select public.lost_property_page(%L,''mine'',null,1)',pg_temp.lp_id('ride')));
 assert jsonb_array_length(page->'items')=1 and page->'nextCursor'<>'null'::jsonb;
 next_page:=pg_temp.lp_as('owner',format('select public.lost_property_page(%L,''mine'',%L,1)',pg_temp.lp_id('ride'),page->'nextCursor'));
 assert jsonb_array_length(next_page->'items')=1 and page->'items'->0->>'id'<>next_page->'items'->0->>'id';
 update public.members set posting_rules_accepted_on=null where id=pg_temp.lp_id('reader');
 assert pg_temp.lp_try('reader',format('select public.lost_property_change(%L)',a||jsonb_build_object('id',pg_temp.lp_id('rules'),'requestId',pg_temp.lp_id('rules'))))='Agree to the club rules for chats and posts first.';
 -- Existing report kinds still delegate through the earlier wrapper chain.
 rpt:=(pg_temp.lp_as('reader',format('select to_jsonb(public.report_content(''profile'',%L,''Existing queue''))',pg_temp.lp_id('owner')))#>>'{}')::uuid;
 perform pg_temp.lp_as('board',format('select to_jsonb(public.resolve_content_report(%L,false))',rpt));
 assert (select outcome='dismissed' from public.content_reports where id=rpt);
 delete from public.rides where id=pg_temp.lp_id('ride');
 assert not exists(select 1 from public.content_reports where kind='lost_property' and snapshot<>'Notice no longer available');
 assert pg_temp.lp_as('owner',format('select public.lost_property_receipt(%L)',pg_temp.lp_id('req')))->>'outcome'='removed';
 assert pg_temp.lp_try('owner',format('select public.lost_property_change(%L)',a))='This lost-property notice is unavailable.';
 insert into public.rides(id,source,title,starts_at,all_day,category) values(pg_temp.lp_id('another-ride'),'app','Another fictional ride',now(),false,'club');
 assert pg_temp.lp_try('owner',format('select public.lost_property_change(%L)',a||jsonb_build_object('rideId',pg_temp.lp_id('another-ride'))))='This request was already used. Check the original request.','A tombstoned request cannot be reassigned to a different ride';
 -- A removed source still accepts only its exact old attempt after that ride identity returns.
 insert into public.rides(id,source,title,starts_at,all_day,category) values(pg_temp.lp_id('ride'),'app','Restored fictional ride',now(),false,'club');
 assert pg_temp.lp_as('owner',format('select public.lost_property_change(%L)',a))->>'outcome'='removed';
 assert pg_temp.lp_try('owner',format('select public.lost_property_change(%L)',a||'{"description":"Helmet"}'))='This request was already used. Check the original request.';
 assert not exists(select 1 from public.lost_property_notices where id=pg_temp.lp_id('notice'));
 assert not has_table_privilege('authenticated','public.lost_property_notices','SELECT');
 assert not has_function_privilege('anon','public.lost_property_change(jsonb)','EXECUTE');
 assert not has_function_privilege('authenticated','public.report_content_before_lost_property(text,uuid,text)','EXECUTE');
 delete from auth.users where id=pg_temp.lp_id('owner');assert not exists(select 1 from public.lost_property_receipts where owner_id=pg_temp.lp_id('owner'));
end$$;
rollback;
