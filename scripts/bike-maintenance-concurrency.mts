// Only a disposable local maintenance_* database. No hosted credentials or real fixtures.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const database=process.argv[2];
if(!database||!/^maintenance_[a-zA-Z0-9_]+$/.test(database)&&database!=='rustnuts_bike_maintenance')throw new Error('Name an isolated local maintenance_* database.');
const psql=process.env.PSQL||'psql';
const host=process.env.PGHOST||'127.0.0.1';
if(!['127.0.0.1','localhost','::1'].includes(host)&&!host.startsWith('/'))throw new Error('Only loopback or a local Unix socket is allowed.');
const args=['-X','-qAt','-v','ON_ERROR_STOP=1','-h',host,'-p',process.env.PGPORT||'54329','-U','postgres','-d',database];
const sql=(text:string)=>execFileSync(psql,[...args,'-c',text],{encoding:'utf8',windowsHide:true}).trim();
const quoted=(value:string)=>`'${value.replace(/'/g,"''")}'`;
const owners=[randomUUID(),randomUUID()];const clients:ReturnType<typeof spawn>[]=[];
const who=(id:string)=>`set request.jwt.claim.sub='${id}';set role authenticated;`;
const work=JSON.stringify({performed_on:'2026-01-01',kind:'service',summary:'Synthetic oil change',odometer_km:100,parts:'',notes:''});
function connection(name:string){
 const child=spawn(psql,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});clients.push(child);
 let output='';let failure='';let waiting:{marker:string;resolve:(s:string)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|undefined;
 child.stdout.on('data',chunk=>{output+=chunk;if(waiting&&output.includes(waiting.marker)){const task=waiting;waiting=undefined;clearTimeout(task.timer);const at=output.indexOf(task.marker);const result=output.slice(0,at).trim();output=output.slice(at+task.marker.length).trimStart();task.resolve(result);}});
 child.stderr.on('data',chunk=>{failure+=chunk;});
 child.on('exit',code=>{if(waiting){clearTimeout(waiting.timer);waiting.reject(new Error(`${name} exited ${code}: ${failure}`));waiting=undefined;}});
 return{query:(command:string)=>new Promise<string>((resolve,reject)=>{assert.equal(waiting,undefined);const marker=`end_${randomUUID()}`;waiting={marker,resolve,reject,timer:setTimeout(()=>{child.kill();reject(new Error(`${name} timed out: ${failure}`));},15000)};child.stdin.write(`${command};select '${marker}';\n`);})};
}
const waiter=`maintenance_wait_${owners[0]}`;
async function lockWait(){const until=Date.now()+10000;while(Date.now()<until){if(sql(`select count(*) from pg_stat_activity where application_name='${waiter}' and wait_event_type='Lock'`)==='1')return;await new Promise(r=>setTimeout(r,25));}throw new Error('No actual overlapping lock wait was observed.');}
function book(owner=owners[0]){const bike=randomUUID();sql(`insert into public.bikes(id,member_id,make,model) values('${bike}','${owner}','Synthetic','Concurrency');`);const row=JSON.parse(sql(`${who(owner)} select public.open_bike_maintenance('${bike}');`));return{bike,id:row.id as string};}
const record=(id:string,key=randomUUID(),task?:string)=>`select public.record_bike_maintenance('${id}','${key}',${quoted(work)}::jsonb${task?`, '${task}',1`:''})`;
try{
 for(const owner of owners)sql(`insert into auth.users(id,email,email_confirmed_at) values('${owner}','maintenance-${owner}@example.invalid',now());insert into public.members(id,chapter_id,full_name,status,approval) values('${owner}',(select id from public.chapters where slug='west'),'Synthetic maintenance owner','family','approved');`);
 const first=connection('first');const second=connection('second');
 await second.query(`set application_name='${waiter}';create function pg_temp.try_maintenance(command text) returns jsonb language plpgsql as $$ declare result jsonb;begin execute command into result;return jsonb_build_object('ok',true,'result',result);exception when others then return jsonb_build_object('error',sqlerrm);end $$`);
 async function overlap(firstActor:string,firstCommand:string,secondActor:string,secondCommand:string){
  const initial=await first.query(`begin;${who(firstActor)}${firstCommand}`);await second.query(who(secondActor));
  const pending=second.query(`select pg_temp.try_maintenance(${quoted(secondCommand)})`);await lockWait();await first.query('commit');return{initial,result:JSON.parse(await pending)};
 }
 let b=book();const key=randomUUID();let result=await overlap(owners[0],record(b.id,key),owners[0],record(b.id,key));
 assert.deepEqual(result.result,{ok:true,result:JSON.parse(result.initial)});assert.equal(sql(`select count(*) from public.bike_maintenance_entries where book_id='${b.id}'`),'1');console.log('PASS identical concurrent work returns one receipt/entry.');
 b=book();const t=JSON.parse(sql(`${who(owners[0])}select public.create_bike_maintenance_task('${b.id}','${randomUUID()}','{"title":"Oil","due_km":100,"due_on":null}');`));
 result=await overlap(owners[0],record(b.id,randomUUID(),t.task_id),owners[0],record(b.id,randomUUID(),t.task_id));
 assert.deepEqual(result.result,{error:'This task is already completed.'});assert.equal(sql(`select count(*) from public.bike_maintenance_entries where book_id='${b.id}'`),'1');console.log('PASS competing completions create one work entry.');
 const waitingBike=randomUUID();sql(`insert into public.bikes(id,member_id,make,model) values('${waitingBike}','${owners[0]}','Synthetic','Approval wait');`);
 result=await overlap(owners[0],`select id from public.bikes where id='${waitingBike}' for update;reset role;update public.members set approval='suspended' where id='${owners[0]}'`,owners[0],`select public.open_bike_maintenance('${waitingBike}')`);
 assert.deepEqual(result.result,{error:'Only approved owners can add or change service history.'});assert.equal(sql(`select count(*) from public.bike_maintenance_books where bike_id='${waitingBike}'`),'0');
 sql(`update public.members set approval='approved' where id='${owners[0]}'`);console.log('PASS Family notebook opening rechecks approval after the bike lock wait.');
 b=book();result=await overlap(owners[0],`select public.remove_bike('${b.bike}')`,owners[0],record(b.id));
 assert.deepEqual(result.result,{error:'This bike was removed. You can read or delete its history.'});assert.equal(sql(`select count(*) from public.bike_maintenance_entries where book_id='${b.id}'`),'0');console.log('PASS queued work cannot write after legacy bike removal.');
 b=book(owners[1]);result=await overlap(owners[1],`select public.delete_my_account()`,owners[1],record(b.id));
 assert.deepEqual(result.result,{error:'This service history is unavailable.'});assert.equal(sql(`select count(*) from public.bike_maintenance_books where owner_id='${owners[1]}'`),'0');console.log('PASS queued work cannot survive account erasure.');
 // Existing bike-first deletion and auth-first cascade overlap without book/bike inversion.
 b=book();result=await overlap(owners[0],`select public.remove_bike('${b.bike}')`,owners[0],'select to_jsonb(public.delete_my_account()::text)');
 assert.equal(result.result.ok,true,JSON.stringify(result.result));assert.equal(sql(`select count(*) from public.bike_maintenance_books where owner_id='${owners[0]}'`),'0');assert.equal(sql(`select count(*) from public.bike_maintenance_receipts where owner_id='${owners[0]}'`),'0');console.log('PASS bike removal and account erasure finish without deadlock or retained receipt.');
}finally{
 for(const child of clients)child.kill();
 sql(`delete from auth.users where id in (${owners.map(quoted).join(',')});`);
}
