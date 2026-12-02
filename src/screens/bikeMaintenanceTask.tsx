import React,{useCallback,useState} from 'react';
import {useClub} from '../data/ClubStore';
import {useBikeMaintenance} from '../data/BikeMaintenanceProvider';
import {canWritePrivateBikeHistory} from '../domain/access';
import {formatAuDate,parseAuDate,typeDate} from '../domain/dates';
import {MAINTENANCE_ARCHIVED,MAINTENANCE_CHANGED,MAINTENANCE_GONE,MaintenanceError,maintenanceBikeLabel,maintenanceTaskProblem,maintenanceReadingProblem,type MaintenanceApi,type MaintenanceBook,type MaintenanceTask} from '../domain/bikeMaintenance';
import type {RootScreen} from '../navigation/types';
import {Body,Button,Card,ConfirmButton,Field,Notice,Screen} from '../ui/primitives';
import {MaintenancePendingRequests,MaintenanceReadNotice,useMaintenanceAction,useMaintenanceRead} from './bikeMaintenance';
import {findMaintenanceItem,maintenanceKmInput,maintenanceTaskAttempt,taskFromForm} from './bikeMaintenanceModel';
type TaskSource={book:MaintenanceBook;task:MaintenanceTask|null};
export function BikeMaintenanceTaskScreen(props:RootScreen<'BikeMaintenanceTask'>){const {sessionKey}=useBikeMaintenance();return <TaskLoader key={`${sessionKey}:${props.route.params.bookId}:${props.route.params.taskId??''}`} {...props}/>;}
function TaskLoader(props:RootScreen<'BikeMaintenanceTask'>){
 const {me}=useClub();const maintenance=useBikeMaintenance();const {bookId,taskId}=props.route.params;const [draftVersion,setDraftVersion]=useState(0);
 const [pendingRequest]=useState(()=>maintenanceTaskAttempt(maintenance.attempts,bookId,taskId)?.requestId);
 const load=useCallback(async(api:MaintenanceApi):Promise<TaskSource|null>=>{if(pendingRequest)return null;const book=await api.book(bookId);if(!book)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');const task=taskId?await findMaintenanceItem(c=>api.tasks(bookId,c),taskId):null;if(taskId&&!task)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');return{book,task};},[bookId,taskId,pendingRequest]);
 const state=useMaintenanceRead<TaskSource|null>(null,load,true);
 if(pendingRequest)return <Screen><MaintenancePendingRequests requestId={pendingRequest}/><Button label="Check history" kind="secondary" onPress={()=>props.navigation.popTo('BikeMaintenance')}/></Screen>;
 if(!canWritePrivateBikeHistory(me))return <Screen><Notice>{MAINTENANCE_GONE}</Notice></Screen>;
 if(!state.data)return <Screen><MaintenanceReadNotice loading={state.loading} error={state.error} retry={state.refresh}/></Screen>;
 return <TaskEditor key={draftVersion} {...props} source={state.data} checking={state.loading} readError={state.error} recheck={state.refresh} refresh={async()=>{await state.refresh();setDraftVersion(n=>n+1);}}/>;
}
function TaskEditor({navigation,source,refresh,checking,readError,recheck}:RootScreen<'BikeMaintenanceTask'>&{source:TaskSource;refresh:()=>Promise<void>;checking:boolean;readError:string|null;recheck:()=>Promise<void>}){
 const maintenance=useBikeMaintenance();const action=useMaintenanceAction();const {book,task}=source;const pending=maintenanceTaskAttempt(maintenance.attempts,book.id,task?.id);
 const [baseline]=useState(source);const conflict=!pending&&task?.revision!==baseline.task?.revision;const blocked=checking||!!readError||conflict;
 const saved=pending?.kind==='task'?pending.input:task;const [form,setForm]=useState(()=>({title:saved?.title??'',date:formatAuDate(saved?.dueOn),km:saved?.dueKm==null?'':String(saved.dueKm)}));const locked=!!pending||action.busy;
 const set=(key:keyof typeof form,value:string)=>{if(!locked)setForm(old=>({...old,[key]:value}));};
 const save=()=>{if(blocked)return;const input=taskFromForm(form);const problem=maintenanceTaskProblem(input);if(problem){action.setError(problem);return;}void action.run(async()=>{if(task)await maintenance.api().editTask(task.id,baseline.task!.revision,input);else await maintenance.submitTask(book.id,input);await maintenance.refresh();},()=>navigation.popTo('BikeMaintenanceBook',{bookId:book.id}));};
 if(book.archivedAt&&!pending)return <Screen><Notice>{MAINTENANCE_ARCHIVED}</Notice></Screen>;
 if(task?.completedAt)return <Screen><Notice>This task is completed. Add a new task for the next service.</Notice></Screen>;
 return <Screen><Body>{maintenanceBikeLabel(book)} · Only you</Body><Body>Choose a date, kilometres, or both. The task is due when either threshold is reached. Nothing is sent automatically.</Body>
  <MaintenanceReadNotice loading={checking} error={readError} retry={recheck}/>{conflict?<Notice>{MAINTENANCE_CHANGED}</Notice>:null}
  {action.error?<Notice tone="danger">{action.error}</Notice>:null}{pending?<><Notice>A request needs checking. Retry these same details.</Notice><Button label="Check history" kind="secondary" onPress={()=>navigation.popTo('BikeMaintenanceBook',{bookId:book.id})}/></>:null}
  <Card><Field label="Task" value={form.title} onChangeText={v=>set('title',v)} hint="Up to 120 characters." editable={!locked}/><Field label="Due date" value={form.date} onChangeText={v=>set('date',typeDate(v))} placeholder="DD/MM/YYYY" inputMode="numeric" hint="Optional if you enter kilometres." editable={!locked}/><Field label="Due at odometer (km)" value={form.km} onChangeText={v=>set('km',v)} inputMode="numeric" keyboardType="number-pad" hint="The full odometer reading, not kilometres from now." editable={!locked}/></Card>
  <Button label={pending?'Retry same request':task?'Save task':'Add task'} busy={action.busy} disabled={blocked} onPress={save}/>
  {task?<ConfirmButton kind="secondary" label="Refresh record" confirmLabel="Refresh and discard edits" confirmNote="Loads the current task and discards your unsaved changes." disabled={action.busy||checking} onConfirm={()=>void refresh()}/>:null}
 </Screen>;
}
export function BikeMaintenanceOdometerScreen(props:RootScreen<'BikeMaintenanceOdometer'>){const {sessionKey}=useBikeMaintenance();return <ReadingLoader key={`${sessionKey}:${props.route.params.bookId}`} {...props}/>;}
function ReadingLoader(props:RootScreen<'BikeMaintenanceOdometer'>){
 const {me}=useClub();const {bookId}=props.route.params;const [draftVersion,setDraftVersion]=useState(0);const load=useCallback(async(api:MaintenanceApi)=>{const b=await api.book(bookId);if(!b)throw new MaintenanceError(MAINTENANCE_GONE,'unavailable');return b;},[bookId]);const state=useMaintenanceRead<MaintenanceBook|null>(null,load,true);
 if(!canWritePrivateBikeHistory(me))return <Screen><Notice>{MAINTENANCE_GONE}</Notice></Screen>;
 if(!state.data)return <Screen><MaintenanceReadNotice loading={state.loading} error={state.error} retry={state.refresh}/></Screen>;
 if(state.data.archivedAt)return <Screen><Notice>{MAINTENANCE_ARCHIVED}</Notice></Screen>;
 return <ReadingEditor key={draftVersion} {...props} book={state.data} checking={state.loading} readError={state.error} recheck={state.refresh} refresh={async()=>{await state.refresh();setDraftVersion(n=>n+1);}}/>;
}
function ReadingEditor({navigation,book,refresh,checking,readError,recheck}:RootScreen<'BikeMaintenanceOdometer'>&{book:MaintenanceBook;refresh:()=>Promise<void>;checking:boolean;readError:string|null;recheck:()=>Promise<void>}){
 const {today}=useClub();const maintenance=useBikeMaintenance();const action=useMaintenanceAction();const [km,setKm]=useState(book.odometerKm===null?'':String(book.odometerKm));const [date,setDate]=useState(formatAuDate(today));
 const [baseline]=useState(book);const conflict=book.revision!==baseline.revision;const blocked=checking||!!readError||conflict;
 const value=maintenanceKmInput(km);const observedOn=parseAuDate(date)??'';const correction=value!==null&&book.odometerKm!==null&&value<book.odometerKm||!!observedOn&&book.odometerOn!==null&&observedOn<book.odometerOn;
 const save=(confirmed:boolean)=>{if(blocked)return;const input={odometerKm:value??NaN,observedOn,correction:confirmed};const problem=maintenanceReadingProblem(input,baseline,today);if(problem){action.setError(problem);return;}void action.run(async()=>{await maintenance.api().setReading(book.id,baseline.revision,input);await maintenance.refresh();},()=>navigation.popTo('BikeMaintenanceBook',{bookId:book.id}));};
 return <Screen><Body>{maintenanceBikeLabel(book)} · Only you</Body><Body>Enter the reading you saw on the bike. This is separate from fuel range and historical service entries.</Body>{action.error?<Notice tone="danger">{action.error}</Notice>:null}
  <MaintenanceReadNotice loading={checking} error={readError} retry={recheck}/>{conflict?<Notice>{MAINTENANCE_CHANGED}</Notice>:null}
  <Card><Field label="Current odometer (km)" value={km} onChangeText={setKm} inputMode="numeric" keyboardType="number-pad" editable={!action.busy}/><Field label="Reading date" value={date} onChangeText={v=>setDate(typeDate(v))} placeholder="DD/MM/YYYY" inputMode="numeric" editable={!action.busy}/></Card>
  {correction?<ConfirmButton kind="primary" label="Correct reading" confirmLabel="Save corrected reading" confirmNote="This moves the current reading or its date backwards and recalculates due tasks. Past service entries stay unchanged." disabled={action.busy||blocked} onConfirm={()=>save(true)}/>:<Button label="Save reading" busy={action.busy} disabled={blocked} onPress={()=>save(false)}/>}
  <ConfirmButton kind="secondary" label="Refresh record" confirmLabel="Refresh and discard edits" confirmNote="Loads the current reading and discards your unsaved changes." disabled={action.busy||checking} onConfirm={()=>void refresh()}/>
 </Screen>;
}
