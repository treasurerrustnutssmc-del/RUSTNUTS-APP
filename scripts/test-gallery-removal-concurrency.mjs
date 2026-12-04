// Synthetic local clones only. PSQL/PGHOST/PGPORT select the local test server.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const database = process.argv[2];
if (!database || !/^gallery_removal_[a-zA-Z0-9_]+$/.test(database)) throw new Error('Name an isolated gallery_removal_* clone.');
const args = ['-X','-qAt','-v','ON_ERROR_STOP=1','-h',process.env.PGHOST || '127.0.0.1','-p',process.env.PGPORT || '54329','-U','postgres','-d',database];
const psql = process.env.PSQL || 'psql';
const literal = value => "'" + String(value).replaceAll("'","''") + "'";
const sql = command => execFileSync(psql,[...args,'-c',command],{encoding:'utf8',windowsHide:true}).trim();
const clients = []; const actors = []; const targets = [];
function connection(owner = null) {
 const name = 'gr_' + randomUUID(); const child = spawn(psql,args,{stdio:['pipe','pipe','pipe'],windowsHide:true}); clients.push(child);
 let output = ''; let failure = ''; let waiting;
 child.stdout.on('data',chunk => {
  output += chunk;
  if (waiting && output.includes(waiting.marker)) {
   const task=waiting;waiting=undefined;clearTimeout(task.timer);const end=output.indexOf(task.marker);
   const result=output.slice(0,end).trim();output=output.slice(end+task.marker.length).trimStart();task.resolve(result);
  }
 });
 child.stderr.on('data',chunk=>{failure+=chunk;});
 child.on('exit',code=>{if(waiting){clearTimeout(waiting.timer);waiting.reject(new Error(name+': psql exited '+code+': '+failure));waiting=undefined;}});
 const query = command => new Promise((resolve,reject)=>{
  assert.equal(waiting,undefined);const marker='end_'+randomUUID();
  waiting={marker,resolve,reject,timer:setTimeout(()=>{child.kill();reject(new Error(name+': timed out: '+failure));},15000)};
  child.stdin.write(command+"; select '"+marker+"';\n");
 });
 const ready=query("set application_name="+literal(name)+"; set statement_timeout='12s'; set lock_timeout='10s'; "+
  "create function pg_temp.attempt(stmt text) returns jsonb language plpgsql as $$ declare r jsonb; begin execute stmt into r; return case when r is null or r='\"\"'::jsonb then '{\"ok\":true}'::jsonb else r end; exception when others then return jsonb_build_object('error',sqlerrm); end $$"+
  (owner ? "; set request.jwt.claim.sub="+literal(owner)+"; set role authenticated" : ''));
 return {name,query,ready,call: async expr => {await ready;return JSON.parse(await query('select pg_temp.attempt('+literal('select to_jsonb('+expr+')')+')'));}};
}
async function locked(client, event = null) {
 const deadline=Date.now()+8000;
 while(Date.now()<deadline) {
  if(sql("select count(*) from pg_stat_activity where application_name="+literal(client.name)+" and wait_event_type='Lock'"+(event ? " and wait_event="+literal(event) : ''))==='1')return;
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw new Error('Expected observed lock wait for '+client.name);
}
function actor(role = null) {
 const id=randomUUID();actors.push(id);
 sql("insert into auth.users(id,email,email_confirmed_at) values("+literal(id)+","+literal('gr-'+id+'@example.invalid')+",now());"+
 "insert into public.members(id,chapter_id,full_name,status,approval) values("+literal(id)+",(select id from public.chapters where slug='west'),'Synthetic gallery race','full','approved')"+
 (role ? "; insert into public.positions(member_id,chapter_id,role,started_on) values("+literal(id)+",(select id from public.chapters where slug='west'),"+literal(role)+",current_date)" : ''));
 return id;
}
function media(owner) {
 const id=randomUUID();targets.push(id);const path='gallery/'+owner+'/'+id+'.jpg';
 sql("insert into storage.objects(bucket_id,name,owner_id) values('chat-media',"+literal(path)+","+literal(owner)+");"+
 "insert into public.gallery_items(id,uploaded_by,kind,path,caption,website_ok) values("+literal(id)+","+literal(owner)+",'photo',"+literal(path)+",'Synthetic',true)");
 return id;
}
const request=(target,key,reason='Reason')=>'public.request_gallery_removal('+[target,reason,key].map(literal).join(',')+')';
const resolve=(report,remove)=>'public.resolve_content_report('+literal(report)+','+remove+')';
const takeDown=target=>'public.remove_gallery_item('+literal(target)+')';
const targetLock=target=>"select pg_advisory_xact_lock(hashtextextended('gallery-removal-target:"+target+"',0))";
async function hold(target) {const c=connection();await c.ready;await c.query('begin; '+targetLock(target));return c;}
async function run(name,fn) {await fn();console.log('PASS: '+name);}
const owner=actor(), reader=actor(), other=actor(), board=actor('secretary'), editor=actor('social_media_officer');
const a=connection(reader),b=connection(reader),boardA=connection(board),boardB=connection(board),own=connection(owner),edit=connection(editor),different=connection(other);
try {
 await Promise.all([a.ready,b.ready,boardA.ready,boardB.ready,own.ready,edit.ready,different.ready]);
 await run('overlapping exact requests return one receipt; lost reply after resolution returns settled status',async()=>{
  const g=media(owner),key=randomUUID();await a.query('begin');const first=await a.call(request(g,key));
  const pending=b.call(request(g,key));await locked(b,'advisory');await a.query('commit');assert.deepEqual(await pending,first);
  assert.equal(sql("select count(*) from public.content_reports where target_id="+literal(g)),'1');
  await boardA.call(resolve(first.id,false));const retry=await b.call(request(g,key));assert.equal(retry.id,first.id);assert.equal(retry.outcome,'dismissed');
 });
 for(const changed of ['key','reason'])await run('overlapping changed '+changed+' refuses without extra report',async()=>{
  const g=media(owner),key=randomUUID();await a.query('begin');await a.call(request(g,key));
  const pending=b.call(request(g,changed==='key'?randomUUID():key,changed==='reason'?'Changed':'Reason'));
  await locked(b,'advisory');await a.query('commit');
  assert.equal((await pending).error,changed==='key'?'You already have an open request for this item.':'That request was already used for different details.');
  assert.equal(sql("select count(*) from public.content_reports where target_id="+literal(g)),'1');
 });
 await run('independent reporters and simultaneous opposite sibling decisions serialize',async()=>{
  const g=media(owner),r=await a.call(request(g,randomUUID())),s=await different.call(request(g,randomUUID()));
  await boardA.query('begin');await boardA.call(resolve(r.id,false));const pending=boardB.call(resolve(s.id,true));
  await locked(boardB,'advisory');await boardA.query('commit');assert.equal((await pending).error,'That report was already dealt with.');
  assert.equal(sql("select count(*) from public.content_reports where target_id="+literal(g)+" and outcome='dismissed' and gallery_resolution_remove=false"),'2');
 });
 await run('owner removal before waiting request refuses and before waiting resolve preserves null intent',async()=>{
  const g=media(owner);await own.query('begin');await own.call(takeDown(g));const pending=a.call(request(g,randomUUID()));
  await locked(a,'advisory');await own.query('commit');assert.equal((await pending).error,'That photo or video is unavailable.');
  const h=media(owner),r=await a.call(request(h,randomUUID()));await own.query('begin');await own.call(takeDown(h));const decision=boardA.call(resolve(r.id,false));
  await locked(boardA,'advisory');await own.query('commit');assert.deepEqual(await decision,{ok:true});
  assert.equal(sql("select gallery_resolution_remove is null and outcome='removed' from public.content_reports where id="+literal(r.id)),'t');
 });
 await run('website approval before waiting removal cannot leave a public source or duplicate purge',async()=>{
  const g=media(owner),r=await a.call(request(g,randomUUID()));await edit.query('begin');
  assert.ok(await edit.call('to_jsonb(public.approve_gallery_for_site('+literal(g)+",''))"));
  const pending=boardA.call(resolve(r.id,true));await locked(boardA,'advisory');await edit.query('commit');assert.deepEqual(await pending,{ok:true});
  assert.equal(sql("select status from public.site_photos where gallery_id="+literal(g)),'removed');
  await boardA.call(resolve(r.id,true));assert.equal(sql("select count(*) from private.storage_purge where path=(select path from public.gallery_items where id="+literal(g)+")"),'1');
 });
 for(const revoke of ["approval='suspended'","status='family'"])await run('request rechecks '+revoke+' after target wait',async()=>{
  const g=media(owner),h=await hold(g),key=randomUUID();const pending=a.call(request(g,key));await locked(a,'advisory');
  sql('update public.members set '+revoke+' where id='+literal(reader));await h.query('commit');
  assert.equal((await pending).error,'Only approved members can do that.');sql("update public.members set approval='approved',status='full' where id="+literal(reader));
  assert.ok((await a.call(request(g,key))).id);
 });
 await run('board and editor authority revoked during target wait cannot mutate',async()=>{
  const g=media(owner),r=await a.call(request(g,randomUUID())),h=await hold(g);
  const pending=boardA.call(resolve(r.id,true));await locked(boardA,'advisory');
  sql('update public.positions set ended_on=current_date where member_id='+literal(board));await h.query('commit');
  assert.equal((await pending).error,'Only the board can do that.');sql('update public.positions set ended_on=null where member_id='+literal(board));
  const h2=await hold(g);const denied=edit.call(takeDown(g));await locked(edit,'advisory');
  sql('update public.positions set ended_on=current_date where member_id='+literal(editor));await h2.query('commit');
  assert.equal((await denied).error,'Only the member who added it or the website photo crew can take it down.');
  sql('update public.positions set ended_on=null where member_id='+literal(editor));
 });
 await run('submit first then real auth deletion waits and erases all request metadata',async()=>{
  const who=actor(),c=connection(who),del=connection(),g=media(owner);await Promise.all([c.ready,del.ready]);
  const old=await c.call(request(g,randomUUID()));await boardA.call(resolve(old.id,false));
  await c.query('begin');await c.call(request(g,randomUUID()));const pending=del.query('delete from auth.users where id='+literal(who));
  await locked(del);await c.query('commit');await pending;
  assert.equal(sql("select count(*) from public.content_reports where kind='gallery_media' and reporter_id="+literal(who)),'0');
  assert.equal(sql('select account_deleted_on is not null from public.members where id='+literal(who)),'t');
 });
 await run('real auth deletion first then waiting submission refuses orphan receipt',async()=>{
  const who=actor(),c=connection(who),del=connection(),g=media(owner);await Promise.all([c.ready,del.ready]);
  await c.call(request(g,randomUUID()));const h=await hold(g);
  const deleted=del.query('delete from auth.users where id='+literal(who));await locked(del,'advisory');
  const pending=c.call(request(g,randomUUID()));await locked(c);await h.query('commit');await deleted;
  assert.equal((await pending).error,'Sign in first.');
  assert.equal(sql("select count(*) from public.content_reports where reporter_id="+literal(who)),'0');
 });
 await run('uploader deletion versus request and board decision closes surviving status',async()=>{
  const who=actor(),g=media(who),r=await a.call(request(g,randomUUID())),h=await hold(g),del=connection();await del.ready;
  const deleted=del.query('delete from auth.users where id='+literal(who));await locked(del,'advisory');
  const pending=different.call(request(g,randomUUID()));await locked(different,'advisory');await h.query('commit');await deleted;
  assert.equal((await pending).error,'That photo or video is unavailable.');
  assert.deepEqual(await boardA.call(resolve(r.id,true)),{ok:true});
  assert.equal(sql("select outcome='removed' and gallery_resolution_remove is null from public.content_reports where id="+literal(r.id)),'t');
 });
 for(const method of ['add_gallery_items','submit_gallery_batch'])for(const first of ['publish','delete'])await run(method+' auth deletion ordering: '+first+' first',async()=>{
  const who=actor(),c=connection(who),del=connection();await Promise.all([c.ready,del.ready]);const g=media(who),id=randomUUID(),path='gallery/'+who+'/'+id+'.jpg';
  sql("insert into storage.objects(bucket_id,name,owner_id) values('chat-media',"+literal(path)+","+literal(who)+")");
  const payload=literal(JSON.stringify([{kind:'photo',path,poster_path:null,width:1,height:1,duration_ms:null}]))+'::jsonb';
  const expr=method==='add_gallery_items'?'to_jsonb(public.add_gallery_items(null,\'\',false,false,'+payload+'))':'public.submit_gallery_batch('+literal(id)+",null,'',false,false,"+payload+')';
  if(first==='publish') {
   await c.query('begin');const result=await c.call(expr);assert.deepEqual(result,method==='add_gallery_items'?1:{count:1});
   const pending=del.query('delete from auth.users where id='+literal(who));await locked(del);await c.query('commit');await pending;
  } else {
   const h=await hold(g),deleted=del.query('delete from auth.users where id='+literal(who));await locked(del,'advisory');
   const pending=c.call(expr);await locked(c);await h.query('commit');await deleted;assert.equal((await pending).error,'Sign in first.');
  }
  assert.equal(sql('select count(*) from public.gallery_items where uploaded_by='+literal(who)),'0');
  assert.equal(sql('select count(*) from private.gallery_submission_receipts where member_id='+literal(who)),'0');
 });
 await run('cross-reporter/uploader erasure uses sorted target union and preserves 180/190 cleanup',async()=>{
  const x=actor(),y=actor(),xc=connection(x),yc=connection(y),dx=connection(),dy=connection();await Promise.all([xc.ready,yc.ready,dx.ready,dy.ready]);
  const gx=media(x),gy=media(y);await xc.call(request(gy,randomUUID()));await yc.call(request(gx,randomUUID()));
  const bike=randomUUID(),book=randomUUID(),item=randomUUID();
  sql("insert into public.bikes(id,member_id,make,model,year) values("+literal(bike)+","+literal(x)+",'Honda','CB',2010);"+
   "insert into public.bike_maintenance_books(id,owner_id,bike_id,make,model) values("+[book,x,bike,'Honda','CB'].map(literal).join(',')+");"+
   "insert into public.lending_items(id,owner_id,category,title,description,area,state) values("+[item,x,'tools','Synthetic kit','Private item','Synthetic','listed'].map(literal).join(',')+")");
  const h=await hold([gx,gy].sort()[0]);const px=dx.query('delete from auth.users where id='+literal(x));await locked(dx,'advisory');
  const py=dy.query('delete from auth.users where id='+literal(y));await locked(dy,'advisory');await h.query('commit');await Promise.all([px,py]);
  assert.equal(sql('select count(*) from public.content_reports where target_id in('+[gx,gy].map(literal).join(',')+')'),'0');
  assert.equal(sql('select count(*) from public.bike_maintenance_books where id='+literal(book)),'0');
  assert.equal(sql('select count(*) from public.lending_items where id='+literal(item)),'0','190 prunes the erased empty item');
  sql('delete from public.lending_items where id='+literal(item));
 });
} catch (error) { console.error(error); throw error; } finally {
 for(const child of clients)child.kill();
 const ids=actors.map(literal).join(',');
 sql("delete from auth.users where id in("+ids+"); delete from public.content_reports where reporter_id in("+ids+") or author_id in("+ids+");"+
  "delete from public.site_photos where gallery_id in("+(targets.length?targets.map(literal).join(','):'null')+"); delete from public.gallery_items where uploaded_by in("+ids+");"+
  "delete from storage.objects where owner_id in("+ids+"); delete from private.storage_purge where member_id in("+ids+"); delete from public.members where id in("+ids+")");
}
