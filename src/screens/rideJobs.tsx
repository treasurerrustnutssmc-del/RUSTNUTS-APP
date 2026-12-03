import { useIsFocused } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { useClub } from '../data/ClubStore';
import { demoSession } from '../data/reviewMode';
import { createMyRideJobsSelectedRead } from '../data/myRideJobsSelected';
import { createMyRideJobsSelectedSource } from '../data/myRideJobsSelectedData';
import { createMyRideJobsAuthority } from '../data/myRideJobsLive';
import { supabase } from '../data/supabase';
import { isApprovedMember } from '../domain/access';
import { canManageRideJobs, eligibleRideJobAssignees, rideJobCompletionProblem, rideJobInputProblem, rideJobsScopeKey, type RideJob, type RideJobInput, type RideJobsContext } from '../domain/rideJobs';
import { formatAuDate, parseAuDate } from '../domain/dates';
import { displayName } from '../domain/profile';
import { melbourneDate } from '../domain/rides';
import { space } from '../theme';
import { Body, Button, Card, Choices, ConfirmButton, Field, H1, H2, Notice, Screen, Small, Stack } from '../ui/primitives';
import { createRideJobsRead, rideJobReopenPlan } from './rideJobsUi';

export function RideJobsScreen({ route }: {route:{params:{rideId:string}}}) {
 const club=useClub();const focused=useIsFocused();
 const [active,setActive]=useState(AppState.currentState==='active');
 const [authority]=useState(createMyRideJobsAuthority);const [authEpoch,setAuthEpoch]=useState(0);
 const member=club.data.members.find(m=>m.id===club.me?.id);
 const blocked=club.loading || !!club.loadError || !!club.refreshError || !!club.savedAt;
 const key=JSON.stringify([club.isDemo,club.isDemo?demoSession.now().toISOString():null,club.me?.id,club.me?.approval,club.me?.status,
  route.params.rideId,blocked,focused,active,club.data.positions,club.data.chapters.map(c=>[c.id,c.slug]),
  club.data.rides.find(r=>r.id===route.params.rideId),club.data.members.map(m=>[m.id,m.approval,m.status,m.fullName,m.roadName])]);
 useLayoutEffect(()=>{authority.update(club.me?.id??null,key,club.isDemo?'demo':'live');},[authority,club.me?.id,club.isDemo,key]);
 useEffect(()=>{
  const update=(value:boolean)=>{authority.invalidate();setActive(value);};
  const sub=AppState.addEventListener('change',state=>update(state==='active'));
  const blur=Platform.OS==='android'?AppState.addEventListener('blur',()=>update(false)):null;
  const focus=Platform.OS==='android'?AppState.addEventListener('focus',()=>update(AppState.currentState==='active')):null;
  return()=>{sub.remove();blur?.remove();focus?.remove();authority.invalidate();};
 },[authority]);
 useEffect(()=>{
  if(club.isDemo)return;
  const {data:{subscription}}=supabase().auth.onAuthStateChange((event,session)=>{
   if(authority.session(session?.user.id??null)||event==='SIGNED_OUT'){authority.invalidate();setAuthEpoch(n=>n+1);}
  });return()=>subscription.unsubscribe();
 },[club.isDemo,authority]);
 if(!focused || !active)return null;
 if(!isApprovedMember(club.me)||!member||!isApprovedMember(member))return <Screen><Notice title="Ride jobs unavailable">These jobs are for current approved club members with access to this ride.</Notice></Screen>;
 if(blocked)return <Screen><Notice title="Ride jobs unavailable">Private jobs are hidden until club records refresh. Connect and refresh to continue.</Notice><Button label="Refresh jobs" kind="secondary" onPress={()=>{void club.refresh();}} /></Screen>;
 return <SelectedRideJobs key={`${key}:${authEpoch}`} ctx={{me:club.me,data:club.data}} rideId={route.params.rideId} isDemo={club.isDemo} refreshClub={club.refresh} authority={authority}/>;
}

type SelectedSource=ReturnType<typeof createMyRideJobsSelectedSource>;
function SelectedRideJobs({ctx,rideId,isDemo,refreshClub,authority}:{ctx:RideJobsContext;rideId:string;isDemo:boolean;refreshClub:()=>Promise<void>;authority:ReturnType<typeof createMyRideJobsAuthority>}){
 const [read]=useState(createMyRideJobsSelectedRead);const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);
 const latest=useRef(ctx);const mounted=useRef(true);useLayoutEffect(()=>{latest.current=ctx;},[ctx]);
 const [source]=useState(()=>createMyRideJobsSelectedSource(isDemo,ctx.me!.id,rideId,()=>{const valid=authority.capture();return()=>mounted.current&&valid();}));
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;read.invalidate();};},[read]);
 const load=useCallback(()=>read.load(()=>source.context(latest.current)),[read,source]);
 useEffect(()=>{void load();},[load]);
 const refresh=useCallback(async()=>{
  read.invalidate();try{await refreshClub();}catch{/* Club provider masks failed refreshes. */}
  if(mounted.current)await load();
 },[read,refreshClub,load]);
 if(state.phase==='loading')return <Screen><Notice title="Checking this ride">Refreshing access to the selected checklist.</Notice></Screen>;
 if(!state.context)return <Screen><Notice title="Ride jobs unavailable">{state.error}</Notice><Button label="Refresh jobs" onPress={()=>void refresh()}/></Screen>;
 const scope=rideJobsScopeKey(state.context,rideId,isDemo,demoSession.now().toISOString());
 if(!scope)return <Screen><Notice title="Ride jobs unavailable">These jobs are for current approved club members with access to this ride.</Notice></Screen>;
 return <RideJobsPage key={scope} ctx={state.context} rideId={rideId} source={source} refreshSelected={refresh}/>;
}

function RideJobsPage({ctx,rideId,source,refreshSelected}:{ctx:RideJobsContext;rideId:string;source:SelectedSource;refreshSelected:()=>Promise<void>}){
 const [read]=useState(createRideJobsRead);const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);
 const current=useRef(ctx);useLayoutEffect(()=>{current.current=ctx;},[ctx]);
 const [editing,setEditing]=useState<{job:RideJob|null;reopen:boolean}|null>(null);
 const mounted=useRef(true);
 const load=useCallback(()=>source.list(current.current),[source]);
 const refresh=useCallback(async()=>{setEditing(null);read.invalidate();await refreshSelected();},[read,refreshSelected]);
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;read.invalidate();};},[read]);
 useEffect(()=>{void read.load(load);},[read,load]);
 const ride=ctx.data.rides.find(r=>r.id===rideId)!;
 const manager=canManageRideJobs(ctx.me,ride,ctx.data);
 const write=(operation:()=>Promise<unknown>)=>{
  if(!mounted.current)return;
  setEditing(null);void read.mutate(operation,load);
 };
 if(state.phase==='loading')return <Screen><Notice title="Checking ride jobs">Refreshing the private checklist.</Notice><Button label="Refresh jobs" kind="secondary" onPress={()=>{void refresh();}} /></Screen>;
 if(state.phase==='saving')return <Screen><Notice title="Saving job">Checking the saved checklist before showing it.</Notice></Screen>;
 if(state.phase==='error')return <Screen><Notice tone="warn" title="Ride jobs unavailable">{state.error}</Notice><Button label="Refresh jobs" onPress={()=>{void refresh();}} /></Screen>;
 if(editing && manager)return <RideJobEditor key={editing.job?.id??'new'} ctx={ctx} job={editing.job} reopening={editing.reopen} cancel={()=>setEditing(null)}
  save={(id,version,input)=>write(()=>source.save(current.current,id,version,input))} />;
 const assignees=eligibleRideJobAssignees(ctx.data);
 const name=(id:string|null)=>id?assignees.find(m=>m.id===id)?displayName(assignees.find(m=>m.id===id)!):'Member unavailable':'Unassigned';
 return <Screen onRefresh={refresh}>
  <Stack gap={space.sm}><H1>Ride jobs</H1><H2>{ride.title}</H2><Body>Optional jobs for this ride. Crew and briefing details stay in ride preparation.</Body></Stack>
  {ride.cancelledAt?<Notice title="Cancelled ride">Recorded jobs remain available for follow-up.</Notice>:null}
  {manager?<Button label="Add a job" icon="add" onPress={()=>setEditing({job:null,reopen:false})} />:null}
  {!state.jobs.length?<Notice title="No jobs added">A checklist is optional. Ride managers can add a job when there’s something to organise.</Notice>:null}
  {state.jobs.map(job=><Card key={job.id}>
   <Small>{job.state==='open'?'Open':job.state==='done'?'Done':'Cancelled'}</Small>
   <Body strong>{job.description}</Body><Small>{name(job.assigneeId)}{job.dueOn?` · Due ${formatAuDate(job.dueOn)}`:''}</Small>
   {job.completedAt?<Small>Marked done by {job.completedBy?name(job.completedBy):'a former member'} on {formatAuDate(melbourneDate(job.completedAt))}.</Small>:null}
   {rideJobCompletionProblem(ctx.me,ride,job,job.version,ctx.data)===null?<Button label="Mark done" kind="secondary" accessibilityLabel={`Mark done: ${job.description}`} onPress={()=>write(()=>source.complete(current.current,job.id,job.version))} />:null}
   {manager?<>
    <Button label="Edit job" kind="secondary" accessibilityLabel={`Edit job: ${job.description}`} onPress={()=>setEditing({job,reopen:false})} />
    {job.state!=='open'?<Button label="Reopen job" kind="secondary" onPress={()=>{
     const plan=rideJobReopenPlan(job,current.current.data);
     if(plan.kind==='edit')setEditing({job,reopen:true});
     else write(()=>source.save(current.current,job.id,job.version,plan.input));
    }} />:null}
    {job.state!=='cancelled'?<ConfirmButton label="Cancel job" confirmLabel="Yes, cancel job" confirmNote="This keeps the job as cancelled and clears its completion mark."
     onConfirm={()=>write(()=>source.save(current.current,job.id,job.version,{...job,state:'cancelled'}))} />:null}
   </>:null}
  </Card>)}
  <Button label="Refresh jobs" kind="secondary" icon="refresh" onPress={()=>{void refresh();}} />
 </Screen>;
}

function RideJobEditor({ctx,job,reopening,cancel,save}:{ctx:RideJobsContext;job:RideJob|null;reopening:boolean;cancel:()=>void;save:(id:string,version:number,input:RideJobInput)=>void}){
 const [id]=useState(()=>job?.id??randomUUID());const [description,setDescription]=useState(job?.description??'');
 const [assigneeId,setAssigneeId]=useState(job?.assigneeId??'');const [due,setDue]=useState(formatAuDate(job?.dueOn));
 const [error,setError]=useState<string|null>(null);const [query,setQuery]=useState('');
 const all=eligibleRideJobAssignees(ctx.data);const matches=all.filter(m=>!query || displayName(m).toLowerCase().includes(query.toLowerCase()));
 const submit=()=>{
  const dueOn=due.trim()?parseAuDate(due):null;
  if(due.trim()&&!dueOn){setError('Enter a real date as DD/MM/YYYY, or leave it blank.');return;}
  const input:RideJobInput={description,assigneeId:assigneeId||null,dueOn,state:reopening || job?.state==='done'?'open':job?.state??'open'};
  const problem=rideJobInputProblem(input,ctx.data,job??undefined);if(problem){setError(problem);return;}
  save(id,job?.version??0,input);
 };
 return <Screen>
  <H1>{job?'Edit job':'Add a job'}</H1>
  {reopening?<Notice title="Reopen this job">Choose a current approved member or Unassigned before saving.</Notice>:job?.state==='done'?<Notice title="Editing reopens this job">Saving clears the previous completion mark so the revised work can be marked done again.</Notice>:null}
  <Field label="Job description" value={description} onChangeText={setDescription} multiline hint="Up to 300 characters. Keep crew and briefing details in their existing sections." />
  <Field label="Due date (optional)" value={due} onChangeText={setDue} placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" />
  <Small>Assignee: {assigneeId?all.find(m=>m.id===assigneeId)?displayName(all.find(m=>m.id===assigneeId)!):'Member unavailable — choose again':'Unassigned'}</Small>
  <Field label="Find an assignee (optional)" value={query} onChangeText={setQuery} />
  <Choices minChoiceHeight={48} value={assigneeId} options={[{value:'',label:'Unassigned'},...matches.map(m=>({value:m.id,label:displayName(m)}))]} onChange={setAssigneeId} />
  {error?<Notice tone="warn">{error}</Notice>:null}
  <Button label={reopening || job?.state==='done'?'Save and reopen job':job?'Save job':'Add job'} onPress={submit} />
  <Button label="Discard changes" kind="secondary" onPress={cancel} />
 </Screen>;
}
