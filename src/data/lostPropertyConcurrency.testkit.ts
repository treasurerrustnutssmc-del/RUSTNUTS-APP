// Standalone local synthetic PostgreSQL overlap probe. Not imported by the app.
import assert from 'node:assert/strict';import {execFileSync,spawn} from 'node:child_process';import {randomUUID} from 'node:crypto';
const database=process.argv[2];if(!/^lostproperty_[a-z0-9_]+$/.test(database??''))throw Error('Use a distinct local lostproperty_ database.');
const psql=process.env.PSQL||'psql';const host=process.env.PGHOST||'127.0.0.1';if(!['127.0.0.1','localhost','::1'].includes(host)&&!host.startsWith('/'))throw Error('Local loopback or Unix socket only.');
const args=['-X','-qAt','-v','ON_ERROR_STOP=1','-h',host,'-p',process.env.PGPORT||'54329','-U','postgres','-d',database];
const sql=(text:string)=>execFileSync(psql,[...args,'-c',text],{encoding:'utf8',windowsHide:true}).trim(),q=(v:string)=>`'${v.replace(/'/g,"''")}'`;
const owner=randomUUID(),reader=randomUUID(),erasedOwner=randomUUID(),ride=randomUUID(),waiter=`lost_${owner}`,eraserName=`lost_erase_${owner}`,clients:ReturnType<typeof spawn>[]=[];const as=(id:string)=>`set request.jwt.claim.sub='${id}';set role authenticated;`;const who=as(owner);
function connection(){const child=spawn(psql,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});clients.push(child);let output='',failure='';let waiting:{marker:string;resolve:(s:string)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|undefined;
 child.stdout.on('data',chunk=>{output+=chunk;if(waiting&&output.includes(waiting.marker)){const w=waiting;waiting=undefined;clearTimeout(w.timer);const at=output.indexOf(w.marker);const text=output.slice(0,at).trim();output=output.slice(at+w.marker.length).trimStart();w.resolve(text);}});child.stderr.on('data',chunk=>{failure+=chunk;});child.on('exit',code=>{if(waiting){clearTimeout(waiting.timer);waiting.reject(Error(`psql ${code}: ${failure}`));waiting=undefined;}});
 return{query:(command:string)=>new Promise<string>((resolve,reject)=>{assert.equal(waiting,undefined);const marker=`end_${randomUUID()}`;waiting={marker,resolve,reject,timer:setTimeout(()=>{child.kill();reject(Error(`Timeout: ${failure}`));},15000)};child.stdin.write(`${command};select '${marker}';\n`);})};
}
async function lockWait(){const end=Date.now()+10000;while(Date.now()<end){if(sql(`select count(*) from pg_stat_activity where application_name='${waiter}' and wait_event_type='Lock'`)==='1')return;await new Promise(r=>setTimeout(r,25));}throw Error('Actual lock overlap was not observed.');}
const change=(id:string,requestId:string,revision=0,action='post')=>`select public.lost_property_change(${q(JSON.stringify({id,requestId,rideId:ride,revision,action,kind:'found',description:'Synthetic glove'}))}::jsonb)`;
async function main(){try{
 sql(`insert into auth.users(id,email,email_confirmed_at) values('${owner}','${owner}@example.invalid',now());insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) values('${owner}',(select id from public.chapters where slug='west'),'Synthetic lost property','full','approved',current_date);insert into public.rides(id,source,title,starts_at,all_day,category) values('${ride}','app','Synthetic old ride',now()-interval '20 days',false,'club');`);
 sql(`insert into auth.users(id,email,email_confirmed_at) values('${reader}','${reader}@example.invalid',now());insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) values('${reader}',(select id from public.chapters where slug='west'),'Synthetic reporter','full','approved',current_date);`);
 const tryCommand=`create function pg_temp.lp_try(command text) returns jsonb language plpgsql as $$declare result jsonb;begin execute command into result;return jsonb_build_object('ok',result);exception when others then return jsonb_build_object('error',sqlerrm,'code',sqlstate);end$$`;
 const first=connection(),second=connection();await second.query(`set application_name='${waiter}';${tryCommand}`);
 async function overlap(initial:string,following:string,actor=owner){const saved=await first.query(`begin;${who}${initial}`);await second.query(as(actor));const pending=second.query(`select pg_temp.lp_try(${q(following)})`);await lockWait();await first.query('commit');return{saved:JSON.parse(saved),following:JSON.parse(await pending)};}
 const notice=randomUUID(),request=randomUUID();let result=await overlap(change(notice,request),change(notice,request));assert.deepEqual(result.following.ok,result.saved);assert.equal(sql(`select revision from public.lost_property_notices where id='${notice}'`),'1');assert.equal(sql(`select count(*) from public.lost_property_receipts where owner_id='${owner}'`),'1');console.log('PASS overlapping same request creates one notice and receipt.');
 result=await overlap(change(notice,randomUUID(),1,'resolve'),change(notice,randomUUID(),1,'withdraw'));assert.equal(result.following.error,'This notice changed. Refresh before trying again.');assert.equal(sql(`select state from public.lost_property_notices where id='${notice}'`),'resolved');console.log('PASS competing resolve/withdraw has one CAS winner.');
 const reported=randomUUID();sql(`${who}${change(reported,randomUUID())};`);const reportCall=`select to_jsonb(public.report_content('lost_property','${reported}','Synthetic evidence'))`;sql(`${as(reader)}${reportCall};`);
 result=await overlap(`reset role;delete from public.lost_property_notices where id='${reported}';select 'null'::jsonb`,reportCall,reader);assert.equal(result.following.error,'This lost-property notice is unavailable.');assert.equal(sql(`select snapshot from public.content_reports where kind='lost_property' and target_id='${reported}'`),'Notice no longer available');console.log('PASS deletion racing report cannot restore scrubbed snapshot.');
 // Hold only the target advisory lock so moderation reaches its real lock boundary.
 // Erasure must be able to scrub the notice/report and close the owner's position
 // without a positions -> notice / notice -> positions deadlock.
 const erasedNotice=randomUUID();
 sql(`insert into auth.users(id,email,email_confirmed_at) values('${erasedOwner}','${erasedOwner}@example.invalid',now());insert into public.members(id,chapter_id,full_name,status,approval,posting_rules_accepted_on) values('${erasedOwner}',(select id from public.chapters where slug='west'),'Synthetic erased notice owner','full','approved',current_date);insert into public.positions(member_id,chapter_id,role,started_on) values('${reader}',(select id from public.chapters where slug='west'),'secretary',current_date),('${erasedOwner}',(select id from public.chapters where slug='west'),'road_captain',current_date);insert into public.lost_property_notices(id,ride_id,owner_id,kind,description) values('${erasedNotice}','${ride}','${erasedOwner}','lost','Synthetic erased notice');${as(reader)}select public.report_content('lost_property','${erasedNotice}','Synthetic erased evidence');`);
 const reportId=sql(`select id from public.content_reports where kind='lost_property' and target_id='${erasedNotice}'`);
 const eraser=connection();await eraser.query(`set application_name='${eraserName}';${tryCommand}`);
 await first.query(`reset role;begin;select pg_advisory_xact_lock(hashtextextended('lost-property-report:${erasedNotice}',290))`);
 await second.query(as(reader));
 const moderation=second.query(`select pg_temp.lp_try(${q(`select 'null'::jsonb from public.resolve_content_report('${reportId}',true)`)})`);
 await lockWait();
 assert.equal(sql(`select wait_event from pg_stat_activity where application_name='${waiter}'`),'advisory');
 let erasureFinished=false;
 const erasure=eraser.query(`select pg_temp.lp_try(${q(`delete from auth.users where id='${erasedOwner}' returning to_jsonb(id)`)})`).then(value=>{erasureFinished=true;return value;});
 let overlapObserved=false;const until=Date.now()+10000;
 while(Date.now()<until){
  if(erasureFinished||sql(`select count(*) from pg_locks l join pg_stat_activity a on a.pid=l.pid where a.application_name='${eraserName}' and not l.granted and l.relation in('private.held_positions'::regclass,'public.positions'::regclass)`)!=='0'){overlapObserved=true;break;}
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 await first.query('commit');
 const [moderated,erased]=await Promise.all([moderation,erasure]);
 assert.equal(overlapObserved,true,'Erasure did not finish or reach the positions lock boundary.');
 assert.equal(JSON.parse(erased).error,undefined,`Owner erasure failed: ${erased}`);
 assert.equal(JSON.parse(moderated).error,undefined,`Moderation failed: ${moderated}`);
 assert.equal(sql(`select count(*) from auth.users where id='${erasedOwner}'`),'0');
 assert.equal(sql(`select count(*) from public.lost_property_notices where id='${erasedNotice}'`),'0');
 assert.equal(sql(`select snapshot from public.content_reports where id='${reportId}'`),'Notice no longer available');
 console.log('PASS moderation racing owner erasure finishes without deadlock or restoring notice text.');
 result=await overlap(`reset role;delete from auth.users where id='${owner}';select 'null'::jsonb`,change(randomUUID(),randomUUID()));assert.equal(result.following.error,'This lost-property notice is unavailable.');assert.equal(sql(`select count(*) from public.lost_property_receipts where owner_id='${owner}'`),'0');assert.equal(sql(`select count(*) from public.lost_property_notices where owner_id='${owner}'`),'0');console.log('PASS owner erasure blocks waiting creation and erases receipts.');
 }finally{for(const child of clients)child.kill();sql(`delete from auth.users where id in ('${owner}','${reader}','${erasedOwner}');delete from public.rides where id='${ride}';`);}}
void main().catch(e=>{console.error(e);process.exitCode=1;});
