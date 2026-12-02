begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d1800000-0000-4000-8000-000000000001','maintenance-owner@example.invalid',now()),
 ('d1800000-0000-4000-8000-000000000002','maintenance-other@example.invalid',now());
insert into public.members(id,chapter_id,full_name,status,approval)
 select id,(select id from public.chapters where slug='west'),'Synthetic maintenance owner','family','approved'
 from auth.users where id in ('d1800000-0000-4000-8000-000000000001','d1800000-0000-4000-8000-000000000002');
insert into public.bikes(id,member_id,make,model,year) values
 ('d1800000-0000-4000-8000-000000000010','d1800000-0000-4000-8000-000000000001','Honda','CB',2010);
create function pg_temp.ok(value boolean,label text) returns void language plpgsql as $$ begin if value is not true then raise exception 'FAIL: %',label; end if; end $$;
create function pg_temp.refuses(command text,expected text) returns void language plpgsql as $$ begin
 begin execute command; exception when others then if position(expected in sqlerrm)>0 then return; end if; raise; end;
 raise exception 'Expected refusal: %',expected;
end $$;
set local request.jwt.claim.sub='d1800000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.ok(public.bike_maintenance_books()='[]'::jsonb,'empty own history');
do $$ declare b jsonb; r jsonb; again jsonb; task jsonb; state jsonb; page1 jsonb; page2 jsonb; entry_id uuid; book_id uuid; begin
 b:=public.open_bike_maintenance('d1800000-0000-4000-8000-000000000010'); book_id:=(b->>'id')::uuid;
 perform pg_temp.ok(public.open_bike_maintenance('d1800000-0000-4000-8000-000000000010')->>'id'=b->>'id','open idempotent');
 r:=public.record_bike_maintenance(book_id,'d1800000-0000-4000-8000-000000000021','{"performed_on":"2026-01-01","kind":"service","summary":"Oil","odometer_km":38000,"parts":"Private filter","notes":"Private note"}');
 again:=public.record_bike_maintenance(book_id,'d1800000-0000-4000-8000-000000000021','{"performed_on":"2026-01-01","kind":"service","summary":"Oil","odometer_km":38000,"parts":"Private filter","notes":"Private note"}');
 perform pg_temp.ok(r=again,'identical receipt');entry_id:=(r->>'entry_id')::uuid;
 perform pg_temp.ok(jsonb_array_length(public.bike_maintenance_entries(book_id)->'items')=1,'one entry');
 -- These exact refusals occur before any receipt or work is written; clients may release their retry tuple.
 perform pg_temp.refuses(format('select public.record_bike_maintenance(%L,%L,%L,%L,1)',book_id,'d1800000-0000-4000-8000-000000000090','{"performed_on":"2026-01-01","kind":"service","summary":"Missing task","odometer_km":null,"parts":"","notes":""}','d1800000-0000-4000-8000-000000000099'),'This service history is unavailable.');
 perform pg_temp.refuses(format('select public.record_bike_maintenance(%L,%L,%L)','d1800000-0000-4000-8000-000000000099','d1800000-0000-4000-8000-000000000091','{"performed_on":"2026-01-01","kind":"service","summary":"Missing book","odometer_km":null,"parts":"","notes":""}'),'This service history is unavailable.');
 perform pg_temp.ok(jsonb_array_length(public.bike_maintenance_entries(book_id)->'items')=1,'missing source creates no work');
 perform pg_temp.refuses(format('select public.record_bike_maintenance(%L,%L,%L)',book_id,'d1800000-0000-4000-8000-000000000021','{"performed_on":"2026-01-01","kind":"service","summary":"Changed","odometer_km":38000,"parts":"Private filter","notes":"Private note"}'),'already used');
 state:=public.bike_maintenance_book(book_id);
 perform public.set_bike_maintenance_reading(book_id,(state->>'revision')::int,'{"odometer_km":44000,"observed_on":"2026-01-01","correction":false}');
 task:=public.create_bike_maintenance_task(book_id,'d1800000-0000-4000-8000-000000000022','{"title":"Oil next","due_on":null,"due_km":44000}');
 perform public.record_bike_maintenance(book_id,'d1800000-0000-4000-8000-000000000023','{"performed_on":"2026-01-01","kind":"service","summary":"Oil again","odometer_km":40000,"parts":"","notes":""}',(task->>'task_id')::uuid,1);
 perform pg_temp.ok(public.bike_maintenance_book(book_id)->>'odometer_km'='44000','historical work never rolls current reading back');
 perform pg_temp.ok(public.bike_maintenance_tasks(book_id)->'items'->0->>'completed_at' is not null,'task completed');
 perform pg_temp.refuses(format('select public.erase_bike_maintenance(%L,1)',book_id),'record changed');
 perform public.remove_bike_maintenance_entry(entry_id,1);
 r:=public.record_bike_maintenance(book_id,'d1800000-0000-4000-8000-000000000021','{"performed_on":"2026-01-01","kind":"service","summary":"Oil","odometer_km":38000,"parts":"Private filter","notes":"Private note"}');
 perform pg_temp.ok(r->>'outcome'='removed','consumed deleted request does not recreate work');
 perform set_config('maintenance.test_book',book_id::text,true);
 perform pg_temp.refuses(format('select public.create_bike_maintenance_task(%L,%L,%L)',book_id,gen_random_uuid(),'{"title":"Oil","due_on":null,"due_km":0.5}'),'whole kilometres');
 perform pg_temp.refuses(format('select public.record_bike_maintenance(%L,%L,%L)',book_id,gen_random_uuid(),'{"performed_on":"2026-02-30","kind":"service","summary":"Oil","odometer_km":null,"parts":"","notes":""}'),'work date');
 state:=public.bike_maintenance_book(book_id);
 perform pg_temp.refuses(format('select public.set_bike_maintenance_reading(%L,%s,%L)',book_id,state->>'revision','{"odometer_km":43000,"observed_on":"2026-01-01","correction":false}'),'correcting');
 perform public.set_bike_maintenance_reading(book_id,(state->>'revision')::int,'{"odometer_km":43000,"observed_on":"2026-01-01","correction":true}');
 for i in 1..32 loop perform public.record_bike_maintenance(book_id,gen_random_uuid(),jsonb_build_object('performed_on','2026-01-01','kind','parts','summary','Tied row '||i,'odometer_km',null,'parts','','notes',''));end loop;
 page1:=public.bike_maintenance_entries(book_id);page2:=public.bike_maintenance_entries(book_id,page1->>'next_cursor');
 perform pg_temp.ok(jsonb_array_length(page1->'items')=30 and jsonb_array_length(page2->'items')=3,'equal date paging');
 perform pg_temp.ok((select count(distinct item->>'id')=33 from jsonb_array_elements((page1->'items')||(page2->'items')) item),'pages have no duplicates');
 perform pg_temp.refuses(format('select public.bike_maintenance_entries(%L,%L)',book_id,'["2026-02-30","d1800000-0000-4000-8000-000000000021"]'),'page');
 perform public.create_bike_maintenance_task(book_id,gen_random_uuid(),'{"title":"Due at reading","due_on":null,"due_km":43000}');
 perform pg_temp.ok(public.bike_maintenance_book(book_id)->'task_summary'->>'due'='1','km equality due');
end $$;
select pg_temp.refuses('select * from public.bike_maintenance_books','permission denied');
select pg_temp.refuses('select * from public.bike_maintenance_entries','permission denied');
select pg_temp.refuses('select * from public.bike_maintenance_tasks','permission denied');
select pg_temp.refuses('select * from public.bike_maintenance_receipts','permission denied');
select pg_temp.refuses(format('select private.maintenance_book_json(%L)',current_setting('maintenance.test_book')),'permission denied');
reset role;
select pg_temp.ok(not exists(select 1 from public.bike_maintenance_receipts where request_id in ('d1800000-0000-4000-8000-000000000090','d1800000-0000-4000-8000-000000000091')),'missing sources create no receipt');
update public.members set approval='suspended' where id='d1800000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.bike_maintenance_books())=1,'suspended owner reads existing own history');
select pg_temp.refuses(format('select public.create_bike_maintenance_task(%L,%L,%L)',current_setting('maintenance.test_book'),gen_random_uuid(),'{"title":"Oil","due_on":null,"due_km":44000}'),'approved owners');
reset role;
update public.members set approval='approved' where id='d1800000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub='d1800000-0000-4000-8000-000000000002';
select pg_temp.ok(public.bike_maintenance_books()='[]'::jsonb,'other owner sees nothing');
select pg_temp.ok(public.bike_maintenance_book(current_setting('maintenance.test_book')::uuid) is null,'guessed foreign book is null');
select pg_temp.refuses($q$select public.open_bike_maintenance('d1800000-0000-4000-8000-000000000010')$q$,'unavailable');
reset role;
update public.bikes set nickname='Final name' where id='d1800000-0000-4000-8000-000000000010';
set local request.jwt.claim.sub='d1800000-0000-4000-8000-000000000001';
set local role authenticated;
select public.remove_bike('d1800000-0000-4000-8000-000000000010');
select pg_temp.ok(public.bike_maintenance_books()->0->>'nickname'='Final name','final label frozen');
select pg_temp.ok(public.bike_maintenance_books()->0->>'archived_at' is not null,'old bike RPC archives history');
select pg_temp.ok(public.bike_maintenance_books()->0->'task_summary'->>'due'='0','archive pauses tasks');
select pg_temp.refuses(format('select public.create_bike_maintenance_task(%L,%L,%L)',current_setting('maintenance.test_book'),gen_random_uuid(),'{"title":"Oil","due_on":null,"due_km":44000}'),'bike was removed');
set local role anon;
select pg_temp.refuses('select public.bike_maintenance_books()','permission denied');
reset role;
delete from auth.users where id='d1800000-0000-4000-8000-000000000001';
select pg_temp.ok(not exists(select 1 from public.bike_maintenance_books),'auth cascade erases books');
select pg_temp.ok(not exists(select 1 from public.bike_maintenance_receipts),'auth cascade erases receipts');
set local role authenticated;
select pg_temp.refuses('select public.bike_maintenance_books()','unavailable');
rollback;
\echo 'Bike maintenance: owner, atomic receipt, archive and erasure checks passed'
