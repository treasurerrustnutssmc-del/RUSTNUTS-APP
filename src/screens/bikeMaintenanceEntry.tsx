import React,{useCallback,useState} from 'react';
import {useClub} from '../data/ClubStore';
import {useBikeMaintenance} from '../data/BikeMaintenanceProvider';
import {canWritePrivateBikeHistory} from '../domain/access';
import {formatAuDate,typeDate} from '../domain/dates';
import {MAINTENANCE_ARCHIVED,MAINTENANCE_CHANGED,MAINTENANCE_GONE,MAINTENANCE_KINDS,MaintenanceError,maintenanceBikeLabel,maintenanceWorkProblem,type MaintenanceApi,type MaintenanceBook,type MaintenanceEntry,type MaintenanceTask} from '../domain/bikeMaintenance';
import type {RootScreen} from '../navigation/types';
import {Body,Button,Card,Choices,ConfirmButton,Field,Notice,Screen,Small} from '../ui/primitives';
import {MaintenancePendingRequests,MaintenanceReadNotice,useMaintenanceAction,useMaintenanceRead} from './bikeMaintenance';
import {findMaintenanceItem,maintenanceWorkAttempt,workFromForm,type MaintenanceWorkForm} from './bikeMaintenanceModel';
type WorkSource={book:MaintenanceBook;entry:MaintenanceEntry|null;task:MaintenanceTask|null};
export function BikeMaintenanceEntryScreen(props:RootScreen<'BikeMaintenanceEntry'>){const {sessionKey}=useBikeMaintenance();return <WorkLoader key={`${sessionKey}:${props.route.params.bookId}:${props.route.params.entryId??''}:${props.route.params.completeTaskId??''}`} {...props}/>;}
function WorkLoader(props:RootScreen<'BikeMaintenanceEntry'>){
 const {me}=useClub();const maintenance=useBikeMaintenance();const {bookId,entryId,completeTaskId}=props.route.params;const [draftVersion,setDraftVersion]=useState(0);
 const [pendingRequest]=useState(()=>maintenanceWorkAttempt(maintenance.attempts,bookId,entryId,completeTaskId)?.requestId);
 const load=useCallback(async(api:MaintenanceApi):Promise<WorkSource|null>=>{
  if(pendingRequest)return null;
  if(entryId&&completeTaskId)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');const book=await api.book(bookId);if(!book)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');
  const entry=entryId?await findMaintenanceItem(cursor=>api.entries(bookId,cursor),entryId):null;
  const task=completeTaskId?await findMaintenanceItem(cursor=>api.tasks(bookId,cursor),completeTaskId):null;
  if(entryId&&!entry||completeTaskId&&!task)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');return{book,entry,task};
 },[bookId,entryId,completeTaskId,pendingRequest]);
 const state=useMaintenanceRead<WorkSource|null>(null,load,true);
 if(pendingRequest)return <Screen><MaintenancePendingRequests requestId={pendingRequest}/><Button label="Check history" kind="secondary" onPress={()=>props.navigation.popTo('BikeMaintenance')}/></Screen>;
 if(!canWritePrivateBikeHistory(me))return <Screen><Notice>{MAINTENANCE_GONE}</Notice></Screen>;
 if(!state.data)return <Screen><MaintenanceReadNotice loading={state.loading} error={state.error} retry={state.refresh}/></Screen>;
 return <WorkEditor key={draftVersion} {...props} source={state.data} checking={state.loading} readError={state.error} recheck={state.refresh} refresh={async()=>{await state.refresh();setDraftVersion(n=>n+1);}}/>;
}
function WorkEditor({navigation,source,refresh,checking,readError,recheck}:RootScreen<'BikeMaintenanceEntry'>&{source:WorkSource;refresh:()=>Promise<void>;checking:boolean;readError:string|null;recheck:()=>Promise<void>}){
 const {today}=useClub();const maintenance=useBikeMaintenance();const action=useMaintenanceAction();const {book,entry,task}=source;
 const [baseline]=useState(source);
 const pending=maintenanceWorkAttempt(maintenance.attempts,book.id,entry?.id,task?.id);
 const saved=pending?.kind==='work'?pending.input:entry;
 const [form,setForm]=useState<MaintenanceWorkForm>(()=>({date:formatAuDate(saved?.performedOn??today),kind:saved?.kind??'service',summary:saved?.summary??task?.title??'',km:saved?.odometerKm==null?'':String(saved.odometerKm),parts:saved?.parts??'',notes:saved?.notes??''}));
 const locked=!!pending||action.busy;const set=<K extends keyof MaintenanceWorkForm>(key:K,value:MaintenanceWorkForm[K])=>{if(!locked)setForm(old=>({...old,[key]:value}));};
 const conflict=!pending&&(entry?.revision!==baseline.entry?.revision||task?.revision!==baseline.task?.revision);const blocked=checking||!!readError||conflict;
 const save=()=>{if(blocked)return;const input=workFromForm(form);const problem=maintenanceWorkProblem(input,today);if(problem){action.setError(problem);return;}
  void action.run(async()=>{if(entry)await maintenance.api().editWork(entry.id,baseline.entry!.revision,input);else await maintenance.submitWork(book.id,input,pending?.kind==='work'?pending.complete:task?{taskId:task.id,revision:baseline.task!.revision}:undefined);await maintenance.refresh();},()=>navigation.popTo('BikeMaintenanceBook',{bookId:book.id}));};
 if(book.archivedAt&&!pending)return <Screen><Notice>{MAINTENANCE_ARCHIVED}</Notice></Screen>;
 if(task?.completedAt&&!pending)return <Screen><Notice>This task is already completed. Check the bike’s history.</Notice><Button label="Open service history" onPress={()=>navigation.popTo('BikeMaintenanceBook',{bookId:book.id})}/></Screen>;
 return <Screen><Body>{maintenanceBikeLabel(book)} · Only you</Body>{task?<Notice title="Complete a task"><Small>Saving this work closes “{task.title}” at the same time. Add another task separately when you choose its next date or kilometres.</Small></Notice>:null}
  <MaintenanceReadNotice loading={checking} error={readError} retry={recheck}/>{conflict?<Notice><Small>{MAINTENANCE_CHANGED} Your unsaved values are kept below until you choose Refresh and discard edits.</Small></Notice>:null}{action.error?<Notice tone="danger">{action.error}</Notice>:null}
  {pending?<><Notice>A request needs checking. Retry these same details, or check your history before recording more work.</Notice><Button label="Check history" kind="secondary" onPress={()=>navigation.popTo('BikeMaintenanceBook',{bookId:book.id})}/></>:null}
  <Card><Field label="Work date" value={form.date} onChangeText={v=>set('date',typeDate(v))} placeholder="DD/MM/YYYY" inputMode="numeric" editable={!locked}/>
   {locked?<Small>Kind of work: {form.kind}</Small>:<Choices label="Kind of work" value={form.kind} onChange={v=>set('kind',v)} options={MAINTENANCE_KINDS.map(value=>({value,label:value.charAt(0).toUpperCase()+value.slice(1)}))}/>}
   <Field label="Work done" value={form.summary} onChangeText={v=>set('summary',v)} hint="Up to 120 characters." editable={!locked}/>
   <Field label="Odometer at the time (km)" value={form.km} onChangeText={v=>set('km',v)} inputMode="numeric" keyboardType="number-pad" hint="Optional. This does not change your current reading." editable={!locked}/>
   <Field label="Parts used" value={form.parts} onChangeText={v=>set('parts',v)} multiline hint="Optional. Names, part numbers and quantities; up to 1,000 characters." editable={!locked}/>
   <Field label="Notes" value={form.notes} onChangeText={v=>set('notes',v)} multiline hint="Optional. Up to 2,000 characters." editable={!locked}/>
  </Card><Button label={pending?'Retry same request':task?'Save work and complete task':entry?'Save changes':'Save work'} busy={action.busy} disabled={blocked} onPress={save}/>
  {(entry||task)&&!pending?<ConfirmButton kind="secondary" label="Refresh record" confirmLabel="Refresh and discard edits" confirmNote="Loads the current record and discards your unsaved changes." disabled={action.busy||checking} onConfirm={()=>void refresh()}/>:null}
 </Screen>;
}
