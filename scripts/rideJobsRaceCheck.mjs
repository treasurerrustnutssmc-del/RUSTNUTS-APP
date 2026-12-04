// Local synthetic race check. Only accepts the explicitly disposable ride-jobs test database.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
const [psql, database] = process.argv.slice(2);
if (!psql || !/^rustnuts_ride_jobs(?:_[a-z0-9_]+)?$/.test(database ?? '')) throw new Error('Pass psql and a disposable rustnuts_ride_jobs database.');
const args = ['-X','-q','-v','ON_ERROR_STOP=1','-h',process.env.PGHOST ?? '127.0.0.1','-p',process.env.PGPORT ?? '54329','-U','postgres','-d',database];
const sql = text => {
 const result=spawnSync(psql,args,{input:text,encoding:'utf8'});
 if(result.status!==0)throw new Error(result.stderr);return result.stdout;
};
const actor='79000000-0000-0000-0000-000000000001',assignee='79000000-0000-0000-0000-000000000002';
const ride='79000000-0000-0000-0000-000000000003',job='79000000-0000-0000-0000-000000000004';
const writer=(version,description,member='null')=>`set role authenticated;select set_config('request.jwt.claim.sub','${actor}',false);select public.save_ride_job('${ride}','${job}',${version},'${description}',${member},null,'open');`;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function session(name,command){
 const child=spawn(psql,args,{stdio:['pipe','pipe','pipe']});let output='',errors='';
 child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{errors+=chunk;});
 const done=new Promise(resolve=>child.on('close',code=>resolve({code,output,errors})));
 child.stdin.write(`set application_name='${name}';\n${command}\n`);
 return {child,done,output:()=>output};
}
async function until(predicate){for(let i=0;i<150;i++){if(predicate())return;await sleep(20);}throw new Error('Race barrier timed out.');}
async function race(holderSql,writerSql,expected){
 const holder=session('ride_jobs_holder',`begin;${holderSql}\n\\echo JOBS_LOCKED`);
 let waiting;
 try{
  await until(()=>holder.output().includes('JOBS_LOCKED'));
  waiting=session('ride_jobs_waiter',writerSql);waiting.child.stdin.end();
  await until(()=>sql("select count(*) from pg_stat_activity where application_name='ride_jobs_waiter' and wait_event_type='Lock'").includes('1'));
  holder.child.stdin.end('commit;\n');assert.equal((await holder.done).code,0);
  const result=await waiting.done;assert.notEqual(result.code,0);assert.match(result.errors,expected);
 }finally{if(!holder.child.killed)holder.child.kill();if(waiting&&!waiting.child.killed)waiting.child.kill();}
}
try{
 sql(`insert into auth.users(id) values('${actor}'),('${assignee}');
 insert into public.members(id,chapter_id,full_name,status,approval) select u.id,c.id,'Synthetic jobs race','full','approved' from auth.users u cross join public.chapters c where u.id in ('${actor}','${assignee}') and c.slug='west';
 insert into public.positions(member_id,chapter_id,role) select '${actor}',id,'secretary' from public.chapters where slug='west';
 insert into public.rides(id,title,starts_at,category)values('${ride}','Synthetic jobs race',now(),'west');${writer(0,'Initial')}`);
 await race(writer(1,'First update'),writer(1,'Stale update'),/This job changed/);
 assert.match(sql(`select description from private.ride_jobs where id='${job}'`),/First update/);
 await race(`update public.positions set ended_on=private.club_date() where member_id='${actor}';`,writer(2,'Role revoked'),/managers/);
 sql(`update public.positions set ended_on=null where member_id='${actor}';`);
 await race(`update public.members set approval='suspended' where id='${actor}';`,writer(2,'Member suspended'),/unavailable/);
 sql(`update public.members set approval='approved' where id='${actor}';`);
 await race(`update public.members set approval='suspended' where id='${assignee}';`,writer(2,'Assignee suspended',`'${assignee}'`),/current approved member/);
 assert.match(sql(`select version from private.ride_jobs where id='${job}'`),/2/);
 console.log('Ride jobs races passed: CAS, role revocation, actor suspension, assignee suspension.');
}finally{
 sql(`delete from public.rides where id='${ride}';delete from public.positions where member_id='${actor}';delete from public.members where id in ('${actor}','${assignee}');delete from auth.users where id in ('${actor}','${assignee}');`);
}
