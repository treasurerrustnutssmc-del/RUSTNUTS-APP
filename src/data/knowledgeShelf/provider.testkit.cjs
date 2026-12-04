// Local provider/SDK boundaries. The API, Club and Social components, SQL bridge and storage signer are production code.
require('tsx/cjs');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Buffer } = require('node:buffer');
const { createLiveSessionIdentity } = require('../liveSessionIdentity');
const { buildDemoData } = require('../demoData');
const vectors = require('../../../supabase/tests/knowledge_shelf_cases.json').document_result_display;
const at = '2026-12-04T01:00:00.000Z';
const q = {scope:'shelf',query:'',kind:'all',cursor:null,limit:20};
const ready = value => ({status:'ready',value});
const ok = {status:'applied'}, missing = {status:'unavailable'}, dayChanged = {status:'club_day_changed'};
const page = (rows=[], search=q) => ready({scope:search.scope,kind:search.kind,query:search.query,clubDay:'2026-12-04',canReadBoardFiles:true,rows,nextCursor:null});
const next = () => new Promise(resolve=>setImmediate(resolve));
const hold = () => { let release;const wait=new Promise(r=>{release=r;});return {wait,release}; };
const jwt = (owner,session) => 'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:owner,session_id:session})).toString('base64url')+'.eA';
const newId = randomUUID;
function sdkFixture(handler) {
  const {createLiveKnowledge}=require('./live');
  const identity=createLiveSessionIdentity();
  const owner=newId(),session=newId(), token=jwt(owner,session);
  identity.observe(owner,session);
  const state={owner,token,trusted:true,generation:1,gate:null};
  let expectedToken=token;
  function replaceSession(actor,sessionId){
    expectedToken=jwt(actor,sessionId);
    state.owner=actor;state.token=expectedToken;identity.observe(actor,sessionId);
  }
  const calls=[];
  const source=createLiveKnowledge({identity, owner:()=>state.owner, token:()=>state.token,
    trusted:()=>state.trusted,generation:()=>state.generation,modeCurrent:()=>true,
    url:'https://fixture.invalid',key:'synthetic-publishable',
    getSession:async()=>{if(state.gate)await state.gate;return {data:{session:{user:{id:state.owner},access_token:state.token}},error:null};},
    fetcher:(input,init)=>{
      const url=new URL(input), headers=new Headers(init.headers), args=JSON.parse(init.body??'{}');
      const name=url.pathname.split('/').at(-1);
      const call={url,name,args,method:init.method,auth:headers.get('authorization')};calls.push(call);
      assert.equal(call.auth,'Bearer '+expectedToken);assert.equal(call.method,'POST');
      assert.equal(headers.get('apikey'),'synthetic-publishable');
      return Promise.resolve(handler(call)).then(data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}}));
    }});
  return {state,source,calls,identity,session,owner,token,replaceSession,begin:(current=()=>true)=>source.begin(current)};
}

function exactReads(){
  const {decodeFile,decodeEntry,decodeReport,decodeDocument,decodeCommand}=require('./api');
  const fileId=newId(),docId=newId(),vId=newId(),eId=newId(),reportId=newId();
  const file={fileId,path:'club/info/sample',folder:'Club info',name:'sample.pdf',addedAt:at};
  assert.deepEqual(decodeFile(ready(file),fileId),ready(file));
  for(const extra of [{fileId:newId()},{path:'https://other.invalid'},{path:'club/info/..'},{path:'club/info/%2e%2e'},{folder:'National Chairman'}])
    assert.throws(()=>decodeFile(ready({...file,...extra}),fileId));
  const words={kind:'tip',entryId:eId,revision:1,title:'Check',note:'Tyres',authorLabel:'Reader',sharedAt:at,correctedAt:null,latestExplanation:null};
  const entry={...words,actions:{canCorrect:true,canWithdraw:true,canReport:false}};
  assert.deepEqual(decodeEntry(ready(entry),eId,1),ready(entry));
  assert.throws(()=>decodeEntry(ready(entry),eId,2));
  assert.throws(()=>decodeEntry(ready({...entry,actions:{...entry.actions,canReport:true}}),eId,1));
  const review={state:'active',reportId,reportedRevision:1,currentRevision:1,entry:words,actions:['dismiss','remove']};
  assert.deepEqual(decodeReport(ready(review),reportId),ready(review));
  for(const extra of [{currentRevision:2},{reportedRevision:2},{entry:{...words,actions:{}}}])
    assert.throws(()=>decodeReport(ready({...review,...extra}),reportId));
  const v={id:vId,number:1,label:'1',publishedAt:at,approvingBody:'nec',approvedOn:'2026-12-03',commencesOn:'2026-12-04'};
  const doc={clubDay:'2026-12-04',documentId:docId,documentKind:'policy',title:'Original',chapterLabel:null,asksSignOff:true,reviewMonths:null,reviewedOn:null,
    selected:{...v,body:'Selected only',whatChanged:'',freshSignOff:true,publisherLabel:'Officer'},versions:[{...v,state:'in_force'}],
    state:'in_force',inForceId:vId,banner:null,signStatus:'unsigned',signedAt:null,canSave:true,canSign:true,publisher:null};
  assert.deepEqual(decodeDocument(ready(doc),docId,vId),ready(doc));
  for(const extra of [{inForceId:newId()},{state:'awaiting'},{versions:[{...v,state:'in_force',body:'forbidden'}]},
    {banner:{kind:'superseded',targetId:vId,state:'in_force'}},{signStatus:'signed'}, {selected:{...doc.selected,id:newId()}}])
    assert.throws(()=>decodeDocument(ready({...doc,...extra}),docId,vId));
  for(const invalid of [null,{status:'unconfirmed'},{status:'applied',note:'hidden'},{status:'refused',reason:'unknown'}])assert.throws(()=>decodeCommand(invalid,'create'));
}
async function sdkCalls(){
  const fileId=newId(), eId=newId(), reportId=newId(), docId=newId(), versionId=newId();
  const path='club/info/sample',sheet={fileId,path,folder:'Club info',name:'sample.pdf',addedAt:at};
  let signedPath=path;
  const f=sdkFixture(c=>{
    if(c.url.pathname.startsWith('/storage/'))return {signedURL:'/object/sign/board-files/'+signedPath+'?token=local'};
    if(c.name==='knowledge_shelf_file')return ready(sheet);
    if(c.name==='knowledge_shelf_page')return page([],c.args.p_request);
    if(c.name==='content_reports_v2')return {ordinary:[],knowledge:{status:'ready',rows:[]}};
    if(c.name==='knowledge_shelf_command')return ok;
    return missing;
  });
  const api=f.begin();
  assert.deepEqual(await api.searchKnowledge(q),page());
  await api.openKnowledgeDocument(docId,versionId);await api.openKnowledgeEntry(eId,null);await api.reviewKnowledgeReport(reportId);
  await api.readKnowledgeQueue();
  const command={operation:'report',entryId:eId,expectedRevision:1,concern:'Incorrect or out of date'};
  await api.runKnowledgeCommand(command);
  const fileApi=f.begin();
  await assert.rejects(()=>fileApi.signBoardPath(path));
  assert.deepEqual((await fileApi.readFilePresentation(fileId)).value,{fileId,folder:sheet.folder,name:sheet.name,addedAt:at});
  await assert.rejects(()=>fileApi.signBoardPath(path));
  const url=await fileApi.openBoardFile(fileId);
  assert.equal(new URL(url).pathname,'/storage/v1/object/sign/board-files/'+path);
  assert.deepEqual(f.calls.slice(-3).map(c=>c.name),['knowledge_shelf_file','sample','knowledge_shelf_file']);
  assert.deepEqual(f.calls.at(-2).args,{expiresIn:600});
  signedPath='club/info/other';await assert.rejects(()=>fileApi.openBoardFile(fileId));
  const expected=[['knowledge_shelf_page',{p_request:q}],['knowledge_shelf_document',{p_document:docId,p_version:versionId}],
    ['knowledge_shelf_entry',{p_entry:eId,p_revision:null}],['knowledge_shelf_review_report',{p_report:reportId}],['content_reports_v2',{}],['knowledge_shelf_command',{p_request:command}]];
  assert.deepEqual(f.calls.slice(0,6).map(c=>[c.name,c.args]),expected);
}

async function delays(){
  let pending=[],reply=page(), writes=0;
  const f=sdkFixture(async c=>{
    if(c.name==='knowledge_shelf_command'){writes++;if(writes===1)throw Error('lost after dispatch');return dayChanged;}
    if(c.name==='knowledge_shelf_entry')return missing;
    return pending.length?await pending.shift():reply;
  });
  const api=f.begin();pending=[dayChanged,page()];assert.deepEqual(await api.searchKnowledge(q),page());
  pending=[dayChanged,dayChanged];assert.deepEqual(await api.searchKnowledge(q),dayChanged);
  assert.equal(f.calls.length,4);
  const delayed=hold();pending=[delayed.wait];const slow=api.searchKnowledge(q);await next();
  assert.deepEqual(await api.searchKnowledge(q),page());delayed.release(page());await assert.rejects(slow);
  const query={operation:'withdraw',entryId:newId(),requestId:newId(),expectedRevision:1};
  assert.equal((await api.runKnowledgeCommand(query)).status,'unconfirmed');assert.equal(writes,1);
  assert.equal((await api.runKnowledgeCommand(query)).status,'club_day_changed');assert.equal(writes,2);
  const stalled=hold();f.state.gate=stalled.wait;
  const old=f.begin(), before=f.calls.length;const stale=old.searchKnowledge(q);
  f.identity.observe(f.owner,newId());f.identity.observe(f.owner,f.session);stalled.release();
  await assert.rejects(stale);assert.equal(f.calls.length,before);
  const late=hold();f.state.gate=null;pending=[late.wait];let focus=true;
  const blur=f.begin(()=>focus).searchKnowledge(q);await next();focus=false;late.release(page());await assert.rejects(blur);
  const oldToken=f.begin();f.state.token=jwt(f.owner,newId());await assert.rejects(()=>oldToken.searchKnowledge(q));
  f.state.trusted=false;await assert.rejects(()=>f.begin().searchKnowledge(q));
}

function demoFixture(){
  const {createDemoKnowledge}=require('./demo');
  const data=buildDemoData(new Date(at));
  const owner=data.members.find(m=>m.id==='m-spanner'), officer=data.members.find(m=>m.id==='m-rusty');
  const reader={...owner,id:'m-test-reader'}, reporter={...owner,id:'m-test-reporter'};
  data.members=[...data.members,reader,reporter].map(m=>({...m,postingRulesAcceptedOn:'2026-12-01'}));
  let actor=owner.id, club=data, blocks=[], readsUntilMidnight=0, time=at;
  const src=createDemoKnowledge({owner:()=>actor,generation:()=>0,modeCurrent:()=>true,read:()=>club,now:()=>{if(readsUntilMidnight && --readsUntilMidnight===0)time='2026-12-05T02:00:00Z';return time;},newId,
    commitDocument:(change)=>{club=change;}});
  return {src,owner:owner.id,officer:officer.id,reader:reader.id,reporter:reporter.id,
    select:id=>{actor=id;},blocks:b=>{blocks=b;},change:f=>{club=f(club);},get:()=>club,roll:v=>{readsUntilMidnight=v?2:0;},
    api:()=>src.source.begin(()=>true,{blocks:()=>blocks,ordinary:()=>[]})};
}

async function demoTransactions(){
  const f=demoFixture(), command=c=>f.api().runKnowledgeCommand(c);
  const share={operation:'create',requestId:newId(),draft:{kind:'tip',title:'Equal',note:'G06-only-text'}};
  assert.deepEqual(await command(share),ok);assert.deepEqual(await command(share),ok);
  assert.equal((await command({...share,draft:{...share.draft,title:'collision'}})).status,'conflict');
  const mine=(cursor=null)=>f.api().searchKnowledge({...q,scope:'mine',limit:1,cursor});
  const first=(await mine()).value.rows[0];assert.ok(first.entryId);
  assert.deepEqual(await command({...share,requestId:newId()}),ok);
  const one=(await mine()).value,two=(await mine(one.nextCursor)).value;
  assert.notEqual(one.rows[0].entryId,two.rows[0].entryId);
  const unrelated=[one,two].map(p=>p.rows[0].entryId).find(x=>x!==first.entryId);
  assert.deepEqual(await command({operation:'correct',entryId:first.entryId,requestId:newId(),expectedRevision:1,draft:{...share.draft,note:'Corrected'},explanation:'updated'}),ok);
  const report=entryId=>command({operation:'report',entryId,expectedRevision:entryId===first.entryId?2:1,concern:'Posting rules concern'});
  f.select(f.reader);await report(first.entryId);await report(unrelated);
  assert.deepEqual(await f.api().openKnowledgeEntry(first.entryId,null),missing);
  f.select(f.reporter);await report(first.entryId);f.select(f.officer);
  const before=await f.api().readKnowledgeQueue();assert.equal(before.knowledge.rows.length,3);
  const ids=[];let otherReport;
  for(const summary of before.knowledge.rows){
    const r=(await f.api().reviewKnowledgeReport(summary.id)).value;
    if(r.entry.entryId===first.entryId)ids.push(summary.id);else otherReport=summary.id;
  }
  f.select(f.owner);const withdraw={operation:'withdraw',requestId:newId(),entryId:first.entryId,expectedRevision:2};
  f.roll(true);assert.deepEqual(await command(withdraw),dayChanged);f.roll(false);
  assert.equal(f.src.inspect().reports.filter(r=>r.entryId===first.entryId&&r.outcome===null).length,2);
  assert.equal(f.src.inspect().entries.find(e=>e.id===first.entryId).state,'active');
  assert.deepEqual(await command(withdraw),ok);assert.deepEqual(await command(withdraw),ok);
  const state=f.src.inspect();
  assert.equal(state.reports.filter(r=>r.entryId===first.entryId&&r.outcome==='withdrawn').length,2);
  assert.equal(state.receipts.filter(r=>r.requestId===withdraw.requestId).length,1);
  assert.equal(state.entries.find(e=>e.id===first.entryId).state,'withdrawn');
  f.select(f.officer);
  for(const id of ids)assert.deepEqual(await f.api().reviewKnowledgeReport(id),missing);
  assert.equal((await f.api().reviewKnowledgeReport(otherReport)).value.state,'active');
  f.select(f.reader);assert.deepEqual(await f.api().openKnowledgeEntry(unrelated,null),missing);
  f.select(f.officer);assert.deepEqual(await command({operation:'dismiss',reportId:otherReport}),ok);
  f.select(f.reader);assert.equal((await f.api().openKnowledgeEntry(unrelated,null)).status,'ready');
  f.change(data=>({...data,members:data.members.map(m=>m.id===f.owner?{...m,roadName:'Renamed'}:m)}));
  assert.equal((await f.api().openKnowledgeEntry(unrelated,null)).value.authorLabel,'Renamed');
  for(const [blockerId,blockedId] of [[f.owner,f.reader],[f.reader,f.owner]]) {
    f.blocks([{blockerId,blockedId}]);assert.deepEqual(await f.api().openKnowledgeEntry(unrelated,null),missing);
  }
  f.blocks([]);f.change(data=>({...data,members:data.members.map(m=>m.id===f.owner?{...m,approval:'suspended'}:m)}));
  assert.deepEqual(await f.api().openKnowledgeEntry(unrelated,null),missing);
  f.change(data=>({...data,members:data.members.map(m=>m.id===f.owner?{...m,approval:'approved'}:m)}));
  assert.equal((await f.api().openKnowledgeEntry(unrelated,null)).status,'ready');
  f.src.eraseAccount(f.officer);assert.ok(f.src.inspect().reports.every(r=>r.resolvedBy!==f.officer));
  f.src.eraseAccount(f.reader);assert.ok(f.src.inspect().reports.every(r=>r.reporterId!==f.reader));
  f.src.eraseAccount(f.owner);assert.equal(f.src.inspect().entries.length,0);assert.equal(f.src.inspect().receipts.length,0);assert.equal(f.src.inspect().reports.length,0);
}

async function mounted(demo,work,bridge,fixtureReply){
  const h=require('../chosenRemindersProvider.testkit.cjs');
  const {createPlanSubmissions}=require('../social/informalPlansApi');
  const {SocialContext,useSocial}=require('../social/socialContext');
  assert.ok(SocialContext);
  const {GalleryRemovalHubContext,createGalleryRemovalHub}=require('../galleryRemovalContext');
  const {GalleryRegistryContext}=require('../chat/useGallerySessions'),{createGalleryRegistryHub}=require('../../domain/gallerySubmission');
  const {ChatContext}=require('../chat/chatContext');
  const {useClub}=require('../clubContext');
  const stableInstant=new Date(at); h.req('./reviewMode').demoSession.now=()=>stableInstant;
  const submissions=createPlanSubmissions(), hub=createGalleryRemovalHub(),registry=createGalleryRegistryHub();
  if(demo){h.substitute('./chat/ChatProvider',require('../chat/chatContext'));h.substitute('./chat/demoMedia',{DEMO_MEDIA:{}});}
  let social,club;
  function Probe(){social=useSocial();club=useClub();return null;}
  const Social=demo?require('../social/DemoSocialProvider').DemoSocialProvider:require('../social/LiveSocialProvider').LiveSocialProvider;
  const Chat=demo?require('../chat/DemoChatProvider').DemoChatProvider:null;
  function Tree(){
    let t=h.el(Social,{submissions},h.el(Probe));
    t=Chat?h.el(Chat,null,t):h.el(ChatContext.Provider,{value:{blocks:[],reportedGalleryIds:[],albumContentRevision:0}},t);
    return h.el(GalleryRemovalHubContext.Provider,{value:hub},h.el(GalleryRegistryContext.Provider,{value:registry},t));
  }
  const original=globalThis.fetch,calls=[];
  const selected=bridge?.members?.find(m=>m.roadName==='Officer')?.id??newId();
  globalThis.fetch=async(input,init)=>{
    const url=new URL(input);assert.equal(url.host,'fixture.invalid');
    const args=init.body?JSON.parse(init.body):{};
    const name=url.pathname.split('/').at(-1);
    calls.push({name,args,bearer:new Headers(init.headers).get('Authorization'),method:init.method});
    if(fixtureReply && name.startsWith('knowledge_shelf_'))return new Response(JSON.stringify(await fixtureReply(name,args)),{headers:{'Content-Type':'application/json'}});
    let data=[];
    if(name==='content_reports_v2')data=bridge?bridge.officer.read(name):{ordinary:[],knowledge:{status:'ready',rows:[]}};
    if(name==='knowledge_shelf_page')data=bridge?bridge.officer.page(args.p_request):page([],args.p_request);
    if(bridge){
      if(name==='knowledge_shelf_document')data=bridge.officer.document(args.p_document,args.p_version);
      if(name==='knowledge_shelf_entry')data=bridge.officer.entry(args.p_entry,args.p_revision);
      if(name==='knowledge_shelf_file')data=bridge.officer.file(args.p_file);
      if(name==='knowledge_shelf_review_report')data=bridge.officer.review(args.p_report);
    }
    return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
  };
  let tree;
  try {
    tree=await h.mount({demo,screen:false,memberId:selected,extra:Tree,loadGate:async()=>{}});
    await tree.flush();
    await work(()=>social,()=>club,tree,calls);
  } finally {tree?.end();globalThis.fetch=original;}
}
async function mountedLive(bridge){
  await mounted(false,async(get,_club,tree,calls)=>{
    assert.ok(get().knowledgeShelf,'actual LiveSocialProvider must bind the released Club knowledge source');
    const value=await get().contentReportQueue();
    const ordinary=await get().contentReports();
    assert.deepEqual(ordinary,value.ordinary);
    assert.ok(calls.filter(c=>c.name==='content_reports_v2'&&c.method==='POST'&&c.bearer==='Bearer '+tree.session.access_token).length>=2);
    if(bridge){
      assert.deepEqual(value.ordinary.map(r=>r.id),bridge.ordinary.map(r=>r.id));
      assert.deepEqual(value.knowledge,bridge.mixed.knowledge);
      assert.ok(value.ordinary.length>0&&value.knowledge.rows.length>0);
      if(bridge.predecessor)assert.deepEqual(bridge.predecessor.ordinary,bridge.ordinary);
      const result=await get().knowledgeShelf.begin(()=>true).searchKnowledge({...q,kind:'document'});
      assert.equal(result.status,'ready');assert.ok(result.value.rows.length);
      const api=get().knowledgeShelf.begin(()=>true);
      const doc=result.value.rows[0];
      const detail=await api.openKnowledgeDocument(doc.documentId,doc.versionId);
      assert.equal(detail.value.selected.id,doc.versionId);
      const review=await api.reviewKnowledgeReport(value.knowledge.rows[0].id);
      assert.equal(review.status,'ready');assert.equal(review.value.reportId,value.knowledge.rows[0].id);
      const files=await api.searchKnowledge({...q,kind:'board_file'});assert.ok(files.value.rows.length);
      const file=await api.readFilePresentation(files.value.rows[0].fileId);
      assert.equal(file.status,'ready');assert.ok(!('path' in file.value));
      const entries=await api.searchKnowledge({...q,kind:'tip'});
      if(entries.value.rows.length){
        const e=entries.value.rows[0];assert.equal((await api.openKnowledgeEntry(e.entryId,e.revision)).value.entryId,e.entryId);
      }
    }
    const auth=require('../supabase').supabase().auth, oldGet=auth.getSession, gate=hold(), entered=hold();
    const initialCalls=calls.filter(c=>c.name==='knowledge_shelf_page').length;
    const attempt=get().knowledgeShelf.begin(()=>true);
    auth.getSession=async()=>{entered.release();await gate.wait;return oldGet();};
    try{
      const late=attempt.searchKnowledge(q);await entered.wait;
      tree.authEvent(tree.member.id);gate.release();await assert.rejects(late);
      assert.equal(calls.filter(c=>c.name==='knowledge_shelf_page').length,initialCalls);
    }finally{gate.release();auth.getSession=oldGet;}
  },bridge);
}
async function mountedDemo(){
  await mounted(true,async(get,club,tree)=>{
    tree.select('m-spanner');await tree.flush();await club().acceptPostingRules();await tree.flush();
    assert.ok(get().knowledgeShelf,'actual DemoSocialProvider must bind the Club-owned scoped store');
    const shelf=()=>get().knowledgeShelf.begin(()=>true);
    const result=await shelf().runKnowledgeCommand({operation:'create',requestId:newId(),draft:{kind:'tip',title:'Mounted sentinel',note:'Private G06 words'}});
    assert.deepEqual(result,ok);
    const entry=(await shelf().searchKnowledge({...q,scope:'mine'})).value.rows.find(r=>r.title==='Mounted sentinel');
    assert.ok(entry);assert.ok(!JSON.stringify(club().data).includes('Private G06 words'));
    const old=shelf();await club().deleteMyAccount();await tree.flush();
    await assert.rejects(()=>old.openKnowledgeEntry(entry.entryId,null));
    tree.select('m-rusty');await tree.flush();
    assert.deepEqual(await shelf().openKnowledgeEntry(entry.entryId,null),missing);
  });
}
async function runKnowledgeShelfProvider(bridge){await mountedLive(bridge);}
module.exports={exactReads,sdkCalls,delays,demoTransactions,mountedDemo,mountedLive,runKnowledgeShelfProvider};

function demoDocumentFixture(){
  const f=demoFixture();
  const chapter=f.get().members.find(m=>m.id===f.owner).chapterId;
  const docs=vectors.rows.map(r=>({id:r.documentId,chapterId:chapter,kind:r.documentKind,title:r.title,asksSignOff:true,reviewMonths:12,reviewedOn:null,createdBy:null,createdAt:at}));
  const versions=vectors.rows.map((r,i)=>({id:r.versionId,documentId:r.documentId,number:i?1:2,label:r.label,publishedAt:r.publishedAt,
    body:vectors.bodyWord,whatChanged:vectors.changeWord,approvedOn:'2026-11-01',approvingBody:'chapter_board',commencesOn:r.stateCommencesOn??'2026-11-01',freshSignOff:true,publishedBy:null}));
  f.change(data=>({...data,documents:docs,documentVersions:versions,documentSignoffs:[]}));
  return f;
}
async function documentsAndCache(){
  const f=demoDocumentFixture();
  const rows=(await f.api().searchKnowledge({...q,query:vectors.changeWord})).value.rows;
  assert.deepEqual(rows,vectors.rows);
  const {KIND_LABELS}=require('../../domain/documents'),{knowledgeDocumentStateLabel}=require('../../domain/knowledgeShelfRules');
  assert.deepEqual(rows.map(r=>KIND_LABELS[r.documentKind]+' / '+knowledgeDocumentStateLabel(r)),vectors.labels);
  const selected=rows[0],cmd={operation:'sign',documentId:selected.documentId,versionId:selected.versionId};
  const before=await f.api().openKnowledgeDocument(cmd.documentId,cmd.versionId);
  assert.ok(before.value.canSign);
  const observedSignoffs=[];
  assert.deepEqual(await f.api().runKnowledgeCommand(cmd,()=>observedSignoffs.push(f.get().documentSignoffs.length)),ok);
  assert.deepEqual(observedSignoffs,[1]);
  assert.equal(f.get().documentSignoffs.length,1);
  assert.equal((await f.api().openKnowledgeDocument(cmd.documentId,cmd.versionId)).value.signStatus,'signed');
  f.select(f.officer);
  assert.deepEqual(await f.api().runKnowledgeCommand({...cmd,operation:'review'}),ok);
  assert.equal(f.get().documents.find(d=>d.id===cmd.documentId).reviewedOn,vectors.clubDay);
  const seededFile=f.get().boardFiles.find(b=>b.path.startsWith('demo/'));
  assert.ok(seededFile);
  await assert.rejects(()=>f.api().openBoardFile(seededFile.id),/demo/);
  const {createClubCache}=require('../offlineCache');
  const disk=new Map(),cache=createClubCache({getItem:async k=>disk.get(k)??null,setItem:async(k,v)=>{disk.set(k,v);},removeItem:async k=>{disk.delete(k);}});
  const sentinels=['Only a shelf query','G06-only-note','https://sentinel.invalid/kept-only-in-source'];
  await f.api().runKnowledgeCommand({operation:'create',requestId:newId(),draft:{kind:'reference',title:'Shelf-only title',sourceLabel:'Publisher',url:sentinels[2],note:sentinels[1]}});
  await f.api().searchKnowledge({...q,query:sentinels[0]});await cache.save(f.officer,f.get(),at);
  const diskText=[...disk.values()].join('');for(const sentinel of sentinels)assert.ok(!diskText.includes(sentinel));
  assert.ok((await cache.load(f.officer)).data.members.length);
}
async function lifecycle(){
  const f=sdkFixture(()=>page());
  const {connectKnowledgeActivity}=require('./controller');
  const web=new EventTarget(),doc=Object.assign(new EventTarget(),{visibilityState:'visible'});
  let change;const native={currentState:'active',addEventListener:(_name,cb)=>{change=cb;return {remove(){}};}};
  const stop=connectKnowledgeActivity(f.source,native,web,doc);
  const old=f.begin();await old.searchKnowledge(q);
  change('background');await assert.rejects(()=>old.searchKnowledge(q));await assert.rejects(()=>f.begin().searchKnowledge(q));
  change('active');const active=f.begin();await active.searchKnowledge(q);
  web.dispatchEvent(new Event('pagehide'));web.dispatchEvent(new Event('pageshow'));
  await assert.rejects(()=>active.searchKnowledge(q));await f.begin().searchKnowledge(q);
  stop();
}
module.exports.documentsAndCache=documentsAndCache;
module.exports.lifecycle=lifecycle;

async function lateConfirmation(){
  const holdResponse=hold(),reached=hold();
  const f=sdkFixture(async c=>{if(c.name==='knowledge_shelf_command'){reached.release();await holdResponse.wait;return ok;}return page();});
  const api=f.begin();const edit={operation:'create',requestId:newId(),draft:{kind:'tip',title:'Wheels',note:'Inspect tyres'}};
  const sent=api.runKnowledgeCommand(edit);await reached.wait;f.source.retire();holdResponse.release();await assert.rejects(sent);
  const seen=[];let tries=0;
  const retry=sdkFixture(c=>{if(c.name==='knowledge_shelf_command'){seen.push(c.args.p_request);if(++tries===1)throw Error('response lost');return ok;}return page();});
  const attempt=retry.begin();
  assert.equal((await attempt.runKnowledgeCommand(edit)).status,'unconfirmed');
  edit.draft.note='changed after dispatch';
  assert.deepEqual(await attempt.retryUnconfirmed(),ok);
  assert.deepEqual(seen[0],seen[1]);assert.equal(seen[1].draft.note,'Inspect tyres');
  await assert.rejects(()=>attempt.searchKnowledge(q));
  await assert.rejects(()=>retry.begin().retryUnconfirmed());
}
module.exports.lateConfirmation=lateConfirmation;

async function demoMixedKind(){
  const f=demoFixture();
  const search={...q,kind:'document'};
  const before=(await f.api().searchKnowledge(search)).value.rows;
  assert.ok(before.length>1 && before.some(r=>!require('./api').uuid(r.documentId)));
  const chosen=before[0].documentId;
  f.change(data=>({...data,documents:data.documents.map(d=>d.id===chosen?{...d,kind:'unrecognised'}:d)}));
  await assert.rejects(()=>f.api().searchKnowledge(search),/incomplete knowledge result/);
}

async function mountedSuperseded(){
  await mounted(false,async(get,_club,_tree,calls)=>{
    const auth=require('../supabase').supabase().auth;
    const original=auth.getSession,entered=hold(),gate=hold();let first=true;
    auth.getSession=async()=>{if(first){first=false;entered.release();await gate.wait;}return original();};
    const attempt=get().knowledgeShelf.begin(()=>true);
    try{
      const sent=attempt.runKnowledgeCommand({operation:'create',requestId:newId(),draft:{kind:'tip',title:'Synthetic',note:'Synthetic'}});
      await entered.wait;
      await attempt.searchKnowledge(q);gate.release();await assert.rejects(sent);
      assert.equal(calls.filter(c=>c.name==='knowledge_shelf_command').length,0);
    }finally{gate.release();auth.getSession=original;}
  });
}
function signable(doc,version){
  const v={id:version,number:1,label:'v1',publishedAt:at,approvingBody:'nec',approvedOn:'2026-12-03',commencesOn:'2026-12-04'};
  return ready({clubDay:'2026-12-04',documentId:doc,documentKind:'policy',title:'Fixture policy',chapterLabel:null,
    asksSignOff:true,reviewMonths:null,reviewedOn:null,selected:{...v,body:'Synthetic body',whatChanged:'',freshSignOff:true,publisherLabel:null},
    versions:[{...v,state:'in_force'}],state:'in_force',inForceId:version,banner:null,signStatus:'unsigned',signedAt:null,canSave:true,canSign:true,publisher:null});
}
async function mountedRefreshLifetime(outcome,retirement){
  const gate=hold(),entered=hold(),doc=newId(),v=newId();let writes=0,reads=0;
  const handler=async(name)=>{
    if(name==='knowledge_shelf_command'){writes++;return outcome;}
    if(name==='knowledge_shelf_document'){if(++reads===2){entered.release();await gate.wait;}return signable(doc,v);}
    return page();
  };
  await mounted(false,async(get,club)=>{
    const attempt=get().knowledgeShelf.begin(()=>true);
    const result=attempt.runKnowledgeCommand({operation:'sign',documentId:doc,versionId:v});
    await entered.wait;
    if(retirement==='discard')attempt.discard();
    if(retirement==='background')club().knowledgeShelfSource.setActive(false);
    if(retirement==='source')club().knowledgeShelfSource.retire();
    if(retirement==='newer')await attempt.searchKnowledge(q);
    gate.release();
    await assert.rejects(result,/Open the knowledge shelf again/);
    await assert.rejects(()=>attempt.retryUnconfirmed());
    assert.equal(writes,1);assert.equal(reads,2);
  },undefined,handler);
}
async function preflightDay(){
  const doc=newId(),version=newId(),calls=[];
  await mounted(false,async(get)=>{
    const api=get().knowledgeShelf.begin(()=>true);
    const result=await api.runKnowledgeCommand({operation:'sign',documentId:doc,versionId:version}).then(value=>({value}),e=>({message:e.message}));
    assert.deepEqual(calls,['knowledge_shelf_document','knowledge_shelf_document']);
    assert.deepEqual(result,{message:'The club day changed. Refresh to check again.'});
  },undefined,name=>{if(name.startsWith('knowledge_shelf_'))calls.push(name);return dayChanged;});
}
async function privateFile(){
  const id=newId(), path='club/info/sample', other='club/info/other';
  const f=sdkFixture(c=>c.name==='knowledge_shelf_file'?ready({fileId:id,path,folder:'Club info',name:'Sample',addedAt:at}):
    {signedURL:'/object/sign/board-files/'+other+'?token=fixture'});
  const a=f.begin();const r=await a.resolveKnowledgeFile(id);
  // Mutating a consumer's own model cannot change what the signer is entitled to open.
  r.value.path=other;r.value.fileId=newId();r.value.folder='National Secretary';
  await assert.rejects(()=>a.signBoardPath(other));
  assert.equal(f.calls.filter(c=>c.url.pathname.startsWith('/storage/')).length,0);
}
function pageBoundary(){
  const {createHash}=require('node:crypto'),{decodePage}=require('./api');
  const actor=newId(),ids=[newId(),newId()].sort(), search={...q,scope:'mine',limit:1};
  const tip=id=>({kind:'tip',entryId:id,revision:1,title:'Equal',authorLabel:'Owner',sharedAt:at,correctedAt:null});
  const digest=who=>createHash('sha256').update(['ks1',who,search.scope,'',search.kind].map(x=>Buffer.byteLength(x)+':'+x).join('')).digest('hex');
  const cursor=(who,id)=>['ks1',digest(who),at,'2',Buffer.from(id).toString('hex')].join('|');
  const more={...search,cursor:cursor(actor,ids[0])};
  const p=page([tip(ids[0])],search);p.value.nextCursor=more.cursor;
  assert.deepEqual(decodePage(p,search,actor),p);
  assert.deepEqual(decodePage(page([tip(ids[1])],search),more,actor).value.rows,[tip(ids[1])]);
  assert.deepEqual(decodePage(page([],search),more,actor).value.rows,[]);
  for(const invalid of [p,page([tip(ids[0])],search)])assert.throws(()=>decodePage(invalid,more,actor));
  for(const terminal of [page([],search),page([tip(ids[1])],search)])
    assert.throws(()=>decodePage(terminal,{...more,cursor:cursor(newId(),ids[0])},actor));
  const alias={...tip(ids[0]),kind:'reference'};
  assert.throws(()=>decodePage(page([tip(ids[0]),alias],search),{...search,limit:2},actor));
}
async function commandBinding(){
  const {decodeCommand}=require('./api');
  const {NO_SIGN_OFF,NO_CYCLE}=require('../../domain/documents'),{AGREE_FIRST}=require('../../domain/postingRules');
  for(const [operation,reason] of [['create',AGREE_FIRST],['correct',AGREE_FIRST],['sign',NO_SIGN_OFF],['review',NO_CYCLE]]){
    const reply={status:'refused',reason};assert.deepEqual(decodeCommand(reply,operation),reply);
  }
  const f=sdkFixture(()=>({status:'refused',reason:NO_SIGN_OFF}));
  const command={operation:'withdraw',entryId:newId(),expectedRevision:1,requestId:newId()};
  assert.deepEqual(await f.begin().runKnowledgeCommand(command),{status:'unconfirmed'});
  for(const [operation,reason] of [['create',NO_CYCLE],['sign',NO_CYCLE],['review',NO_SIGN_OFF],['dismiss',AGREE_FIRST],['remove',AGREE_FIRST],['report',AGREE_FIRST]])
    assert.throws(()=>decodeCommand({status:'refused',reason},operation));
  for(const operation of ['sign','review'])assert.throws(()=>decodeCommand({status:'conflict'},operation));
  for(const operation of ['correct','report','dismiss','remove','withdraw','create'])assert.deepEqual(decodeCommand({status:'conflict'},operation),{status:'conflict'});
}
Object.assign(module.exports,{demoMixedKind,mountedSuperseded,mountedRefreshLifetime,preflightDay,privateFile,pageBoundary,commandBinding});

async function refreshedCredential(){
  const doc=newId(),version=newId(),entered=hold(),gate=hold();
  let reads=0,writes=0;
  const f=sdkFixture(async c=>{
    if(c.name==='knowledge_shelf_command'){writes++;return ok;}
    if(++reads===2){entered.release();await gate.wait;}
    return signable(doc,version);
  });
  const run=f.begin().runKnowledgeCommand({operation:'sign',documentId:doc,versionId:version});
  await entered.wait;f.state.token=f.token.slice(0,-2)+'eQ';gate.release();
  await assert.rejects(run,/Open the knowledge shelf again/);assert.equal(writes,1);
}
module.exports.refreshedCredential=refreshedCredential;

function caseSensitivePageFixture(){
  const {createHash}=require('node:crypto');
  const actor='aaaaaaaa-1111-2222-3333-444444444444';
  const first='12345678-abcd-1234-abcd-000000000001',next='12345678-abcd-1234-abcd-000000000002';
  const search={...q,scope:'mine',limit:2};
  const context=['ks1',actor,search.scope,search.query,search.kind].map(s=>Buffer.byteLength(s)+':'+s).join('');
  const digest=createHash('sha256').update(context).digest('hex');
  const cursor=id=>['ks1',digest,at,'2',Buffer.from(id).toString('hex')].join('|');
  const tip=id=>({kind:'tip',entryId:id,revision:1,title:'Same title',authorLabel:'Owner',sharedAt:at,correctedAt:null});
  return {actor,first,next,search,cursor,tip,page:rows=>page(rows,search)};
}
module.exports.caseSensitivePageFixture=caseSensitivePageFixture;

function publisherSignoffTotals(){
  const {decodeDocument}=require('./api');
  const id=newId(),version=newId();
  function projection(status,asked,signed){
    const detail=signable(id,version);
    Object.assign(detail.value,{signStatus:status,signedAt:status==='signed'?at:null,canSign:status!=='none',publisher:{
      currentVersionId:version,reviewDueOn:null,reviewStatus:null,asked,signed,canPublish:true,
      canRecordApproval:false,canReview:false,canShowSignoffs:true}});
    return detail;
  }
  for(const args of [['signed',3,0],['unsigned',0,0],['unsigned',3,3]]){
    assert.throws(()=>decodeDocument(projection(...args),id,version),/incomplete knowledge result/);
  }
  for(const args of [['signed',1,1],['unsigned',3,2],['none',3,3],['none',3,0]]){
    const detail=projection(...args);assert.deepEqual(decodeDocument(detail,id,version),detail);
  }
}
module.exports.publisherSignoffTotals=publisherSignoffTotals;

async function chapterReviewRefusal(){
  const documentId=newId(), versionId=newId();
  const reason='Only that chapter\u2019s board can do that.';
  const refusal={status:'refused',reason};
  const fixture=sdkFixture(({name,args})=>{
    if(name==='knowledge_shelf_document'){
      const detail=signable(documentId,versionId);
      Object.assign(detail.value,{chapterLabel:'Fixture chapter',reviewMonths:12,publisher:{
        currentVersionId:versionId,reviewDueOn:'2027-12-04',reviewStatus:'ok',asked:1,signed:0,
        canPublish:true,canRecordApproval:false,canReview:true,canShowSignoffs:true,
      }});
      return detail;
    }
    assert.equal(name,'knowledge_shelf_command');
    assert.deepEqual(args.p_request,{operation:'review',documentId,versionId});
    return refusal;
  });
  const result=await fixture.begin().runKnowledgeCommand({operation:'review',documentId,versionId});
  assert.deepEqual(fixture.calls.map(c=>c.name),['knowledge_shelf_document','knowledge_shelf_command']);
  assert.deepEqual(result,refusal);
}
module.exports.chapterReviewRefusal=chapterReviewRefusal;

async function httpLifecycle(){
  const {getEventListeners}=require('node:events');
  const events=['pagehide','pageshow','visibilitychange'];
  const counts=host=>Object.fromEntries(events.map(event=>[event,getEventListeners(host,event).length]));
  const snapshot=()=>({window:counts(global.window),document:counts(global.document)});
  const initial=snapshot(),observations={};
  const fileId=newId(),entryId=newId(),path='club/info/sample';
  const f=sdkFixture(call=>{
    assert.equal(call.url.origin,'https://fixture.invalid');
    if(call.name==='knowledge_shelf_page')return page();
    if(call.name==='knowledge_shelf_command')return ok;
    if(call.name==='knowledge_shelf_file')return ready({fileId,path,folder:'Club info',name:'sample.pdf',addedAt:at});
    assert.equal(call.url.pathname,'/storage/v1/object/sign/board-files/'+path);
    assert.deepEqual(call.args,{expiresIn:600});
    return {signedURL:'/object/sign/board-files/'+path+'?token=fixture'};
  });
  const first=f.begin();
  for(let i=0;i<3;i++)assert.deepEqual(await first.searchKnowledge(q),page());
  observations.reads=snapshot();
  const report={operation:'report',entryId,expectedRevision:1,concern:'Incorrect or out of date'};
  assert.deepEqual(await first.runKnowledgeCommand(report),ok);
  observations.command=snapshot();
  const files=f.begin();
  assert.equal(await files.openBoardFile(fileId),'https://fixture.invalid/storage/v1/object/sign/board-files/'+path+'?token=fixture');
  observations.signing=snapshot();
  assert.deepEqual(f.calls.map(c=>c.name),['knowledge_shelf_page','knowledge_shelf_page','knowledge_shelf_page',
    'knowledge_shelf_command','knowledge_shelf_file','sample','knowledge_shelf_file']);
  assert.deepEqual(f.calls[3].args,{p_request:report});
  assert.ok(f.calls.every(call=>call.auth==='Bearer '+f.token));

  f.source.retire();f.source.setActive(false);
  await assert.rejects(()=>files.searchKnowledge(q));
  await assert.rejects(()=>f.begin().searchKnowledge(q));
  observations.retired=snapshot();
  f.source.setActive(true);
  await assert.rejects(()=>files.searchKnowledge(q));
  const gate=hold(),sameOwner=f.begin();
  f.state.gate=gate.wait;
  const pending=sameOwner.searchKnowledge(q);
  f.replaceSession(f.owner,newId());
  gate.release();await assert.rejects(pending);f.state.gate=null;
  assert.equal(f.calls.length,7);
  const renewed=f.begin();
  assert.deepEqual(await renewed.searchKnowledge(q),page());
  assert.equal(f.calls[7].auth,'Bearer '+f.state.token);
  observations.reentered=snapshot();
  f.replaceSession(newId(),newId());
  await assert.rejects(()=>renewed.searchKnowledge(q));assert.equal(f.calls.length,8);
  assert.deepEqual(await f.begin().searchKnowledge(q),page());
  assert.equal(f.calls[8].auth,'Bearer '+f.state.token);assert.equal(f.calls.length,9);
  f.source.retire();await next();observations.account=snapshot();
  assert.deepEqual(observations,Object.fromEntries(Object.keys(observations).map(stage=>[stage,initial])));
}
module.exports.httpLifecycle=httpLifecycle;

async function heldCommandDispatch(){
  const entered=hold(),auth=hold(),fixture=sdkFixture(()=>ok);
  const command={operation:'remove',reportId:newId(),expectedRevision:1};
  let choice=true,notifications=0;
  const notify=()=>{notifications++;};
  const attempt=fixture.begin(()=>choice);
  assert.deepEqual(await attempt.runKnowledgeCommand({...command,expectedRevision:0},notify),{status:'invalid'});
  fixture.state.gate={then(resolve,reject){entered.release();return auth.wait.then(resolve,reject);}};
  const pending=attempt.runKnowledgeCommand(command,notify);
  await entered.wait;
  assert.equal(notifications,0);assert.equal(fixture.calls.length,0);
  choice=false;auth.release();await assert.rejects(pending,/Open the knowledge shelf again/);
  assert.equal(notifications,0);assert.equal(fixture.calls.length,0);
}

async function commandDispatchOutcome(outcome){
  const receipt=hold(),reply=hold(),events=[];
  const command={operation:'remove',reportId:newId(),expectedRevision:4};
  const fixture=sdkFixture(async call=>{
    if(call.name==='knowledge_shelf_review_report'){events.push('read');return missing;}
    assert.equal(call.name,'knowledge_shelf_command');assert.deepEqual(call.args,{p_request:command});
    events.push('wire');receipt.release();await reply.wait;
    if(outcome==='unconfirmed')throw Error('reply lost');
    return outcome==='club_day_changed'?dayChanged:ok;
  });
  let choice=true,route=true,sent=false;
  const attempt=fixture.begin(()=>route && (choice||sent));
  const pending=attempt.runKnowledgeCommand(command,()=>{
    events.push('notice');sent=true;
  });
  await receipt.wait;const atReceipt=[...events];
  choice=false;if(outcome==='retired')route=false;
  reply.release();
  if(outcome==='retired')await assert.rejects(pending,/Open the knowledge shelf again/);
  else assert.deepEqual(await pending,{status:outcome});
  assert.deepEqual(atReceipt,['wire','notice']);
  assert.deepEqual(events,outcome==='club_day_changed'?['wire','notice','read']:['wire','notice']);
}

async function documentDispatch(){
  const doc=newId(),version=newId(),command={operation:'sign',documentId:doc,versionId:version};
  const events=[];let eligible=false;
  const fixture=sdkFixture(call=>{
    events.push(call.name);
    if(call.name==='knowledge_shelf_document')return eligible?signable(doc,version):missing;
    assert.deepEqual(call.args,{p_request:command});return ok;
  });
  const notice=()=>{events.push('notice');throw Error('observer failure');};
  assert.deepEqual(await fixture.begin().runKnowledgeCommand(command,notice),missing);
  assert.deepEqual(events,['knowledge_shelf_document']);events.length=0;eligible=true;
  assert.deepEqual(await fixture.begin().runKnowledgeCommand(command,notice),ok);
  assert.deepEqual(events,['knowledge_shelf_document','knowledge_shelf_command','notice','knowledge_shelf_document']);
  events.length=0;
  assert.deepEqual(await fixture.begin().runKnowledgeCommand(command),ok);
  assert.deepEqual(events,['knowledge_shelf_document','knowledge_shelf_command','knowledge_shelf_document']);
}

async function demoDispatch(){
  const f=demoFixture(),states=[];
  const create={operation:'create',requestId:newId(),draft:{kind:'tip',title:'Check',note:'Demo only'}};
  const notice=()=>states.push(f.src.inspect().entries.map(entry=>entry.state));
  assert.deepEqual(await f.api().runKnowledgeCommand(create,notice),ok);
  assert.deepEqual(await f.api().runKnowledgeCommand(create,notice),ok);
  const entryId=f.src.inspect().entries[0].id;
  f.select(f.reader);
  assert.deepEqual(await f.api().runKnowledgeCommand({operation:'report',entryId,expectedRevision:1,concern:'Posting rules concern'}),ok);
  f.select(f.officer);
  const reportId=f.src.inspect().reports[0].id,remove={operation:'remove',reportId,expectedRevision:1};
  assert.deepEqual(await f.api().runKnowledgeCommand({...remove,expectedRevision:2},notice),{status:'conflict'});
  f.roll(true);assert.deepEqual(await f.api().runKnowledgeCommand(remove,notice),dayChanged);f.roll(false);
  assert.deepEqual(await f.api().runKnowledgeCommand(remove,notice),ok);
  assert.deepEqual(states,[['active'],['removed']]);
  assert.deepEqual(await f.api().reviewKnowledgeReport(reportId),missing);
}
Object.assign(module.exports,{heldCommandDispatch,commandDispatchOutcome,documentDispatch,demoDispatch});

async function synchronousDispatchFailure(){
  const events=[],fixture=sdkFixture(()=>{
    events.push('wire');throw Error('failed during fetch invocation');
  });
  const command={operation:'remove',reportId:newId(),expectedRevision:1};
  const result=await fixture.begin().runKnowledgeCommand(command,()=>events.push('notice'));
  assert.deepEqual(result,{status:'unconfirmed'});assert.deepEqual(events,['wire','notice']);
  assert.equal(fixture.calls.length,1);
}
module.exports.synchronousDispatchFailure=synchronousDispatchFailure;

async function retiredAtDemoDispatch(){
  const f=demoDocumentFixture(),{documentId,versionId}=vectors.rows[0];
  let notifications=0;
  const pending=f.api().runKnowledgeCommand({operation:'sign',documentId,versionId},()=>{
    notifications++;f.src.source.retire();
  });
  await assert.rejects(pending,/Open the knowledge shelf again/);
  assert.equal(notifications,1);assert.equal(f.get().documentSignoffs.length,1);
}
module.exports.retiredAtDemoDispatch=retiredAtDemoDispatch;
