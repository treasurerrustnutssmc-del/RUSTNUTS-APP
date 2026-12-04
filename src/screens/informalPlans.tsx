import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import { useSocial } from '../data/social/SocialProvider';
import { demoSession } from '../data/reviewMode';
import { isApprovedMember } from '../domain/access';
import { directProblem } from '../domain/chat';
import { formatAuDate, typeDate } from '../domain/dates';
import { melbourneDate, melbourneTime } from '../domain/rides';
import { melbourneHhmm } from '../domain/business';
import { typeTime } from '../domain/ridePlan';
import { displayName } from '../domain/profile';
import { AGREE_FIRST } from '../domain/postingRules';
import { planSaveProblem, planState, type PlanAnswer, type PlanInput, type PlanPage, type PlanView } from '../domain/social/informalPlans';
import type { RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Card, Chip, Choices, ConfirmButton, Field, H2, IconBadge, KeyValue, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { ReportBox } from '../ui/ReportBox';
import { createHelpRequestGuard } from './helpPostsModel';
import { planInstant } from './informalPlansModel';

const blank: PlanPage = { items: [], nextCursor: null };
const answerWords: Record<PlanAnswer,string> = { in:'I’m in',maybe:'Maybe',out:'Can’t make it' };
const when = (p: PlanInput) => `${formatAuDate(melbourneDate(p.startsAt))} · ${melbourneTime(p.startsAt)}–${melbourneTime(p.endsAt)}${melbourneDate(p.startsAt)!==melbourneDate(p.endsAt)?` (${formatAuDate(melbourneDate(p.endsAt))})`:''}`;
function usePlanAccessKey(watchRevision:boolean) {
  const { me,data }=useClub(); const { blocks }=useChat(); const { myOpenReports,plansRevision }=useSocial();
  return JSON.stringify([me?.id,me?.approval,me?.status,me?.chapterId,data.members.map(m=>[m.id,m.approval,m.status,m.chapterId]),blocks,myOpenReports,watchRevision?plansRevision:null]);
}
function usePlanRead(id?: string, scope?: 'upcoming'|'mine', watchRevision=true) {
  const social=useSocial(); const { isDemo }=useClub(); const source=useRef(social);
  const key=`${usePlanAccessKey(watchRevision&&!!(id||scope))}|${id??''}|${scope??''}`; const currentKey=useRef(key);
  const clock=useCallback(()=>isDemo?demoSession.now().toISOString():new Date().toISOString(),[isDemo]);
  const [now,setNow]=useState(clock);
  useLayoutEffect(()=>{source.current=social;currentKey.current=key;},[social,key]);
  const guard=useRef(createHelpRequestGuard());
  const [state,setState]=useState({key:'',plan:null as PlanView|null,page:blank,loading:true,error:null as string|null});
  const visible=state.key===key?state:{plan:null,page:blank,loading:true,error:null};
  const load=useCallback(async(cursor: string|null=null)=>{
    const token=guard.current.begin(key,currentKey.current); if(token===null)return;
    setNow(clock());setState(old=>({key,plan:null,page:cursor&&old.key===key?old.page:blank,loading:true,error:null}));
    try {
      const plan=id?await source.current.loadPlan(id):null;
      const page=scope?await source.current.loadPlans({scope,cursor}):blank;
      if(guard.current.current(token,currentKey.current))setState(old=>({key,plan,page:cursor?{...page,items:[...new Map([...old.page.items,...page.items].map(p=>[p.id,p])).values()]}:page,loading:false,error:null}));
    }catch(e){if(guard.current.current(token,currentKey.current))setState({key,plan:null,page:blank,loading:false,error:(e as Error).message});}
  },[key,id,scope,clock]);
  useFocusEffect(useCallback(()=>{void load();const active=guard.current;const sub=AppState.addEventListener('change',s=>{if(s==='active')void load();});return()=>{active.cancel();sub.remove();if(id||scope)setState({key,plan:null,page:blank,loading:true,error:null});};},[load,id,scope,key]));
  const expiry=visible.plan?.endsAt??visible.page.items.map(p=>p.endsAt).filter(t=>Date.parse(t)>Date.parse(now)).sort()[0];
  useEffect(()=>{
    if(isDemo||!expiry||Date.parse(expiry)<=Date.parse(now))return;
    const timer=setTimeout(()=>void load(),Math.max(1,Math.min(2147483647,Date.parse(expiry)-Date.now())));
    return()=>clearTimeout(timer);
  },[expiry,now,isDemo,load]);
  return {...visible,now,load,key};
}
function usePlanAction(key:string) {
  const current=useRef(key); const generation=useRef(0); const busyRef=useRef(false);
  useLayoutEffect(()=>{current.current=key;generation.current++;busyRef.current=false;},[key]);
  useEffect(()=>{const ref=generation;return()=>{ref.current++;};},[]);
  const [state,setState]=useState({key,busy:false,error:null as string|null});
  const setError=(error:string|null)=>setState(old=>({...old,key,error}));
  const run=async(job:()=>Promise<unknown>,done?:()=>void)=>{
    if(busyRef.current||current.current!==key)return;const owner=generation.current;busyRef.current=true;setState({key,busy:true,error:null});
    try{await job();if(owner===generation.current)done?.();}catch(e){if(owner===generation.current)setError((e as Error).message);}
    finally{if(owner===generation.current){busyRef.current=false;setState(old=>({...old,busy:false}));}}
  };
  return {busy:state.key===key&&state.busy,error:state.key===key?state.error:null,setError,run};
}
export function InformalPlansScreen({navigation}:RootScreen<'InformalPlans'>) {
  const { me,data }=useClub();const social=useSocial();const [scope,setScope]=useState<'upcoming'|'mine'>('upcoming');const state=usePlanRead(undefined,scope);
  if(!isApprovedMember(me))return <Screen><Notice>Catch-ups are for approved members.</Notice></Screen>;
  return <Screen onRefresh={()=>state.load()}>
    <Body>Coffee, a shed session or a BBQ. Make a plan and see who’s keen.</Body>
    <Button label={social.pendingPlan()?'Finish pending catch-up':'New catch-up'} icon="add" onPress={()=>navigation.navigate('InformalPlanEdit',{})}/>
    <Choices label="Show" value={scope} onChange={setScope} options={[{value:'upcoming',label:'Upcoming'},{value:'mine',label:'Mine'}]}/>
    {state.loading&&!state.page.items.length?<Small>Loading catch-ups…</Small>:null}
    {state.error?<><Notice tone="danger">{state.error}</Notice><Button label="Try again" onPress={()=>void state.load()}/></>:null}
    {!state.loading&&!state.error&&!state.page.items.length?<Notice title={scope==='mine'?'Your catch-ups stay here':'Nothing planned yet'}>{scope==='mine'?'Plans you post or answer appear here, including cancelled ones.':'Suggest something nearby. Members can answer when they open the app.'}</Notice>:null}
    {state.page.items.length?<Card style={{padding:0,gap:0}}>{state.page.items.map((p,i)=>{
      const owner=data.members.find(m=>m.id===p.ownerId); const status=planState(p,state.now);
      return <ListRow key={p.id} title={p.title} lines="all" left={<IconBadge icon="cafe-outline"/>} last={i===state.page.items.length-1}
        subtitle={`${when(p)}\n${p.place} · ${owner?displayName(owner):'Member'}${status!=='open'?` · ${status==='ended'?'Ended':status==='cancelled'?'Cancelled':'Removed'}`:''}`}
        onPress={()=>navigation.navigate('InformalPlan',{id:p.id})}/>;
    })}</Card>:null}
    {state.page.nextCursor?<Button label="Load more" kind="secondary" busy={state.loading} onPress={()=>{if(!state.loading)void state.load(state.page.nextCursor);}}/>:null}
    <Small>Member plans stay separate from club rides. No alerts are sent.</Small>
  </Screen>;
}
export function InformalPlanScreen({route,navigation}:RootScreen<'InformalPlan'>) {
  const { me,data }=useClub();const social=useSocial();const chat=useChat();const state=usePlanRead(route.params.id);
  const action=usePlanAction(`${me?.id}:${me?.approval}:${route.params.id}`);const p=state.plan;
  if(state.loading)return <Screen><Small>Checking this catch-up…</Small></Screen>;
  if(state.error||!p||!isApprovedMember(me))return <Screen><Notice>{state.error??'That catch-up is unavailable.'}</Notice><Button label="Refresh" onPress={()=>void state.load()}/></Screen>;
  const status=planState(p,state.now);const mine=p.ownerId===me.id;const owner=data.members.find(m=>m.id===p.ownerId);
  const canContact=!mine&&!directProblem(me,owner,chat.blocks);
  return <Screen onRefresh={()=>state.load()}>
    <H2>{p.title}</H2><Small>{owner?`A plan from ${displayName(owner)}`:'A member’s plan'}</Small>
    {status!=='open'?<Notice title={status==='ended'?'Ended':status==='cancelled'?'Cancelled':'Removed'}>{status==='cancelled'?'The host cancelled this catch-up.':status==='ended'?'This catch-up has finished.':'This catch-up was taken down.'}</Notice>:null}
    <Card><KeyValue label="When (Melbourne)" value={when(p)}/><KeyValue label="Meeting place" value={p.place}/>
      <KeyValue label="Who can see it" value={p.audienceChapterId?data.chapters.find(c=>c.id===p.audienceChapterId)?.name??'Chapter':'Whole club'}/>
      {p.details?<Body selectable>{p.details}</Body>:null}</Card>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:space.sm}}><Chip label={`${p.counts.in} in`}/><Chip label={`${p.counts.maybe} maybe`}/></View>
    {status==='open'&&(p.audienceChapterId===null||p.audienceChapterId===me.chapterId)?<Stack>
      <Choices label="Your answer" value={p.myAnswer??'none'} onChange={v=>{if(v!=='none'&&!action.busy)void action.run(()=>social.answerPlan(p.id,p.revision,v));}}
        options={(Object.keys(answerWords) as PlanAnswer[]).map(value=>({value,label:answerWords[value]}))}/>
      {p.myAnswer?<Button label="Clear my answer" kind="quiet" busy={action.busy} onPress={()=>void action.run(()=>social.answerPlan(p.id,p.revision,null))}/>:null}
      <Small>Plans can change. Check here before heading out.</Small>
    </Stack>:p.myAnswer?<Small>Your answer: {answerWords[p.myAnswer]}</Small>:null}
    {action.error?<><Notice tone="danger">{action.error}</Notice><Button label="Refresh catch-up" kind="secondary" onPress={()=>void state.load()}/></>:null}
    {mine&&p.respondents.length?<Card style={{padding:0,gap:0}}>{p.respondents.map((r,i)=>{const member=data.members.find(m=>m.id===r.memberId);return <ListRow key={r.memberId} title={member?displayName(member):'Member'} subtitle={answerWords[r.answer]} last={i===p.respondents.length-1}/>;})}</Card>:null}
    {mine&&status==='open'?<Stack><Button label="Edit catch-up" kind="secondary" disabled={action.busy} onPress={()=>navigation.navigate('InformalPlanEdit',{id:p.id})}/>
      <ConfirmButton label="Cancel catch-up" confirmLabel="Yes, cancel" confirmNote="It stays in Mine as cancelled. No alerts are sent." disabled={action.busy} onConfirm={()=>action.run(()=>social.cancelPlan(p.id,p.revision))}/></Stack>:null}
    {canContact?<Button label={`Message ${owner?displayName(owner):'host'}`} kind="secondary" icon="chatbubble-outline" busy={action.busy} onPress={()=>{let chatId:string;void action.run(async()=>{chatId=await chat.openDirect(p.ownerId);},()=>navigation.navigate('Chat',{chatId}));}}/>:null}
    {!mine&&status!=='removed'?<ReportBox kind="informal_plan" targetId={p.id} authorId={p.ownerId}/>:null}
  </Screen>;
}
export function InformalPlanEditScreen({route,navigation}:RootScreen<'InformalPlanEdit'>) {
  const { me }=useClub();const state=usePlanRead(route.params?.id,undefined,false);const social=useSocial();
  // The provider owns uncertain submissions above this permission gate and the navigation stack.
  if(state.loading)return <Screen><Small>Checking catch-up…</Small></Screen>;
  if(!isApprovedMember(me)||state.error||route.params?.id&&(!state.plan||state.plan.ownerId!==me.id||planState(state.plan,state.now)!=='open'))return <Screen><Notice>{state.error??'That catch-up cannot be edited.'}</Notice><Button label="Refresh" onPress={()=>void state.load()}/></Screen>;
  return <PlanForm key={`${me.id}:${route.params?.id??'new'}`} existing={state.plan} initial={social.pendingPlan()?.input} now={state.now}
    onSaved={id=>route.params?.id?navigation.popTo('InformalPlan',{id}):navigation.replace('InformalPlan',{id})}
    onRules={()=>navigation.navigate('PostingRulesGate')} onRefresh={()=>state.load()}/>;
}
function PlanForm({existing,initial,now,onSaved,onRules,onRefresh}:{existing:PlanView|null;initial?:PlanInput;now:string;onSaved:(id:string)=>void;onRules:()=>void;onRefresh:()=>Promise<void>}) {
  const {me}=useClub();const social=useSocial();const base=existing??initial;
  const [title,setTitle]=useState(base?.title??'');const [details,setDetails]=useState(base?.details??'');const [place,setPlace]=useState(base?.place??'');
  const [date,setDate]=useState(base?formatAuDate(melbourneDate(base.startsAt)):formatAuDate(melbourneDate(now)));
  const [start,setStart]=useState(base?melbourneHhmm(base.startsAt):'');const [endDate,setEndDate]=useState(base?formatAuDate(melbourneDate(base.endsAt)):formatAuDate(melbourneDate(now)));
  const [end,setEnd]=useState(base?melbourneHhmm(base.endsAt):'');const [audience,setAudience]=useState<'chapter'|'club'>(base?.audienceChapterId===null?'club':'chapter');
  const action=usePlanAction(`${me?.id}:${me?.approval}`);const pending=existing?null:social.pendingPlan();const lock=!!pending||action.busy;
  const scheduleLock=lock||!!existing?.scheduleLocked;
  const save=()=>{
    if(!me)return;const input=pending?.input??{title,details,place,startsAt:planInstant(date,start)??'',endsAt:planInstant(endDate,end)??'',audienceChapterId:existing?existing.audienceChapterId:audience==='chapter'?me.chapterId:null};
    if(!pending){const problem=planSaveProblem(me,input,existing??undefined,existing?.revision??null,now);if(problem){action.setError(problem);return;}}
    let id=existing?.id;
    void action.run(async()=>{if(existing)await social.editPlan(existing.id,existing.revision,input);else id=await social.createPlan(input);},()=>{if(id)onSaved(id);});
  };
  return <Screen scrollToTopKey={action.error}>
    {pending?<Notice title="Finish this catch-up">Its last submission is not confirmed yet. Retry the same plan to avoid posting it twice.</Notice>:null}
    <Field label="What’s the plan?" value={title} onChangeText={setTitle} editable={!lock} maxLength={160} placeholder="Coffee, shed session or BBQ"/>
    <Field label="Meeting place" value={place} onChangeText={setPlace} editable={!scheduleLock} maxLength={320}/>
    {existing?.scheduleLocked?<Notice>Someone has answered. To change the time or place, cancel this catch-up and make a new one.</Notice>:null}
    <Field label="Start date (Melbourne)" value={date} onChangeText={v=>setDate(typeDate(v))} editable={!scheduleLock} placeholder="DD/MM/YYYY" inputMode="numeric" maxLength={10}/>
    <Field label="Start time" value={start} onChangeText={v=>setStart(typeTime(v))} editable={!scheduleLock} placeholder="12:00" inputMode="numeric" maxLength={5}/>
    <Field label="End date (Melbourne)" value={endDate} onChangeText={v=>setEndDate(typeDate(v))} editable={!scheduleLock} placeholder="DD/MM/YYYY" inputMode="numeric" maxLength={10}/>
    <Field label="End time" value={end} onChangeText={v=>setEnd(typeTime(v))} editable={!scheduleLock} placeholder="14:00" inputMode="numeric" maxLength={5}/>
    <Small>Answers close when the catch-up ends. Times use the 24-hour clock.</Small>
    {existing||pending?<KeyValue label="Who can see it" value={base?.audienceChapterId?'Your chosen chapter':'Whole club'}/>:<Choices label="Who can see it" value={audience} onChange={setAudience} options={[{value:'chapter',label:'My chapter'},{value:'club',label:'Whole club'}]}/>}
    <Field label="Details (optional)" value={details} onChangeText={setDetails} editable={!lock} multiline maxLength={2000}/>
    {action.error?<Notice tone="danger">{action.error}</Notice>:null}
    {existing&&action.error?<ConfirmButton label="Refresh catch-up" confirmLabel="Discard edits and refresh" confirmNote="Load the latest catch-up. Your unsaved changes will be cleared." disabled={action.busy} onConfirm={onRefresh}/>:null}
    {action.error===AGREE_FIRST?<Button label="Read and agree to the rules" kind="secondary" onPress={onRules}/>:null}
    <Button label={pending?'Retry catch-up':existing?'Save changes':'Post catch-up'} busy={action.busy} onPress={save}/>
    <Small>This is a member’s plan, separate from official rides. No alerts are sent.</Small>
  </Screen>;
}
