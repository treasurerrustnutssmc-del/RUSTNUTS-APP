import React,{useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState,View,type ScrollViewInstance} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useClub} from '../data/ClubStore';
import {useBikeMaintenance} from '../data/BikeMaintenanceProvider';
import {useMaintenanceAttachments} from '../data/maintenanceAttachmentsProvider';
import {createMaintenanceRead} from '../data/bikeMaintenanceState';
import {canWritePrivateBikeHistory} from '../domain/access';
import {formatAuDate,parseAuDate,typeDate} from '../domain/dates';
import {maintenanceBikeLabel,maintenanceDueState,maintenanceReadingProblem,MAINTENANCE_CHANGED,MAINTENANCE_GONE,type MaintenanceApi,type MaintenanceBook,type MaintenanceEntry,type MaintenancePage,type MaintenanceTask} from '../domain/bikeMaintenance';
import type {RootScreen} from '../navigation/types';
import {Body,Button,Card,ConfirmButton,Field,H2,IconBadge,Label,ListRow,Notice,Screen,Small} from '../ui/primitives';
import {maintenanceBookSource,maintenanceCompletedDate,maintenanceKmInput} from './bikeMaintenanceModel';

export function useMaintenanceRead<T>(initial:T,load:(api:MaintenanceApi)=>Promise<T>,preserveDraft=false){
 const {api}=useBikeMaintenance();const [read]=useState(()=>createMaintenanceRead(initial));const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);
 const refresh=useCallback(()=>read.load(()=>load(api()),undefined,preserveDraft),[api,load,read,preserveDraft]);
 useFocusEffect(useCallback(()=>{void refresh();const sub=AppState.addEventListener('change',s=>{if(s==='active')void refresh();});return()=>{sub.remove();if(preserveDraft)read.cancel();else read.reset();};},[refresh,read,preserveDraft]));
 return{...state,refresh,read};
}
export function useMaintenanceAction(){
 const maintenance=useBikeMaintenance();const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);const running=useRef(false);const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const run=async(job:()=>Promise<unknown>,done?:()=>void)=>{if(running.current)return;const current=maintenance.capture();if(!current())return;running.current=true;setBusy(true);setError(null);try{await job();if(mounted.current&&current())done?.();}catch(e){if(mounted.current&&current())setError(e instanceof Error?e.message:'The change could not be saved.');}finally{if(mounted.current&&current()){running.current=false;setBusy(false);}}};
 return{busy,error,setError,run};
}
export function MaintenanceReadNotice({loading,error,retry}:{loading:boolean;error:string|null;retry:()=>Promise<void>}){
 return <>{loading?<Small>Loading service history…</Small>:null}{error?<><Notice tone="danger">{error}</Notice><Button label="Try again" kind="secondary" onPress={()=>void retry()}/></>:null}</>;
}
/** Resolve only an existing owner/session attempt, even when its source no longer exists. */
export function MaintenancePendingRequests({bookId,requestId}:{bookId?:string;requestId?:string}){
 const maintenance=useBikeMaintenance();const action=useMaintenanceAction();const [confirmed,setConfirmed]=useState<string|null>(null);
 const attempts=maintenance.attempts.filter(a=>(!bookId||a.bookId===bookId)&&(!requestId||a.requestId===requestId));
 return <>{action.error?<Notice tone="danger">{action.error}</Notice>:null}{confirmed?<Notice>{confirmed}</Notice>:null}
  {requestId&&!attempts.length&&!action.error&&!confirmed?<Small>This request no longer needs checking.</Small>:null}
  {attempts.map(a=><Notice key={a.requestId} title="A request needs checking"><Small>{a.kind==='work'?a.input.summary:a.input.title}</Small><Small>Check the original request. If it did not reach the server, this retries those same details. Removed records stay removed.</Small><Button label={a.kind==='work'?'Check pending work':'Check pending task'} kind="secondary" busy={action.busy} onPress={()=>{setConfirmed(null);void action.run(()=>maintenance.retryAttempt(a.requestId),()=>{setConfirmed('Saved request confirmed. Check your history for the current record.');void maintenance.refresh();});}}/></Notice>)}
 </>;
}
export function BikeMaintenanceScreen(props:RootScreen<'BikeMaintenance'>){const {sessionKey}=useBikeMaintenance();return <MaintenanceList key={sessionKey} {...props}/>;}
function MaintenanceList({navigation}:RootScreen<'BikeMaintenance'>){
 const {me,data}=useClub();const maintenance=useBikeMaintenance();const {refresh}=maintenance;const writable=canWritePrivateBikeHistory(me);
 useFocusEffect(useCallback(()=>{void refresh();const sub=AppState.addEventListener('change',s=>{if(s==='active')void refresh();});return()=>sub.remove();},[refresh]));
 const bikes=data.bikes.filter(b=>b.memberId===me?.id);const active=maintenance.data.filter(b=>!b.archivedAt);const archived=maintenance.data.filter(b=>b.archivedAt);
 return <Screen onRefresh={refresh}><Body>Your work, parts and due tasks. Only you can see this history.</Body>
  <Card style={{padding:0,gap:0}}><ListRow last title="Service reminders" subtitle="Due tasks and upcoming work across your active bikes" lines="all" left={<IconBadge icon="build-outline"/>} onPress={()=>navigation.navigate('ServiceReminders')}/></Card>
  {!writable?<Notice>You can read or delete your existing records here while your club access is unavailable.</Notice>:null}
  <MaintenancePendingRequests/>
  <MaintenanceReadNotice loading={maintenance.loading} error={maintenance.error} retry={refresh}/>
  {!maintenance.error?<><H2>Active bikes</H2>
   {(writable?bikes.length:active.length)?<Card style={{padding:0,gap:0}}>{writable?bikes.map((bike,i)=>{const book=active.find(b=>b.bikeId===bike.id);return <ListRow key={bike.id} title={maintenanceBikeLabel(bike)} lines="all" subtitle={book?`${book.taskSummary.due} due · ${book.taskSummary.open} open tasks${book.taskSummary.readingNeeded?' · Reading needed':''}`:'Start a private service history'} left={<IconBadge icon="build-outline"/>} last={i===bikes.length-1} onPress={()=>navigation.navigate('BikeMaintenanceBook',book?{bookId:book.id}:{bikeId:bike.id})}/>;}):active.map((book,i)=><ListRow key={book.id} title={maintenanceBikeLabel(book)} subtitle="Only you" last={i===active.length-1} onPress={()=>navigation.navigate('BikeMaintenanceBook',{bookId:book.id})}/>)}</Card>:!maintenance.loading?<Notice>{writable?'Add a bike in your Garage to start recording work.':'You have no active bike histories.'}</Notice>:null}
   {writable?<Button label="Add a bike" kind="secondary" icon="add" onPress={()=>navigation.navigate('EditBike',{})}/>:null}
   {archived.length?<><H2>Removed bikes</H2><Card style={{padding:0,gap:0}}>{archived.map((book,i)=><ListRow key={book.id} title={maintenanceBikeLabel(book)} subtitle="History kept · Tasks paused" lines="all" last={i===archived.length-1} onPress={()=>navigation.navigate('BikeMaintenanceBook',{bookId:book.id})}/>)}</Card></>:null}
  </>:null}
 </Screen>;
}

function TaskReadingForm({book,today,onSaved,onCancel}:{
 book:MaintenanceBook;today:string;onSaved:(book:MaintenanceBook)=>void;onCancel:()=>void;
}){
 const maintenance=useBikeMaintenance();
 const action=useMaintenanceAction();
 const [baseline]=useState(book);
 const [km,setKm]=useState('');
 const [date,setDate]=useState(()=>formatAuDate(today));
 const changed=book.revision!==baseline.revision;
 const save=()=>{
  if(changed)return;
  const input={odometerKm:maintenanceKmInput(km)??NaN,observedOn:parseAuDate(date)??'',correction:false};
  const problem=maintenanceReadingProblem(input,baseline,today);
  if(problem){action.setError(problem);return;}
  void action.run(async()=>{
   const current=maintenance.capture();
   const updated=await maintenance.api().setReading(book.id,baseline.revision,input);
   if(current())onSaved(updated);
  });
 };
 return <>
  <Field label="Current odometer (km)" value={km} onChangeText={setKm} inputMode="numeric" keyboardType="number-pad" editable={!action.busy}/>
  <Field label="Reading date" value={date} onChangeText={v=>setDate(typeDate(v))} placeholder="DD/MM/YYYY" inputMode="numeric" editable={!action.busy}/>
  {changed?<Notice>{MAINTENANCE_CHANGED}</Notice>:null}
  {action.error?<Notice tone="danger">{action.error}</Notice>:null}
  <Button label="Save reading" busy={action.busy} disabled={changed} onPress={save}/>
  <Button label="Cancel" kind="quiet" disabled={action.busy} onPress={onCancel}/>
 </>;
}

type BookRead={book:MaintenanceBook|null;entries:MaintenancePage<MaintenanceEntry>;tasks:MaintenancePage<MaintenanceTask>};
const emptyBook:BookRead={book:null,entries:{items:[],nextCursor:null},tasks:{items:[],nextCursor:null}};
export function BikeMaintenanceBookScreen(props:RootScreen<'BikeMaintenanceBook'>){const {sessionKey}=useBikeMaintenance();return <MaintenanceBookView key={`${sessionKey}:${props.route.params.bookId??props.route.params.bikeId}`} {...props}/>;}
function MaintenanceBookView({route,navigation}:RootScreen<'BikeMaintenanceBook'>){
 const receipts=useMaintenanceAttachments();
 const {me,today}=useClub();const maintenance=useBikeMaintenance();const writable=canWritePrivateBikeHistory(me);const {bookId,bikeId}=route.params;
 const load=useCallback(async(api:MaintenanceApi):Promise<BookRead>=>{const source=maintenanceBookSource({bookId,bikeId},writable);if(!source)throw new Error(MAINTENANCE_GONE);const book='bookId'in source?await api.book(source.bookId):await api.openBike(source.bikeId);if(!book)throw new Error(MAINTENANCE_GONE);const [entries,tasks]=await Promise.all([api.entries(book.id),api.tasks(book.id)]);return{book,entries,tasks};},[bookId,bikeId,writable]);
 const state=useMaintenanceRead(emptyBook,load);const action=useMaintenanceAction();
 const [readingTaskId,setReadingTaskId]=useState<string|null>(null);
 const [savedReading,setSavedReading]=useState<{book:MaintenanceBook;taskId:string}|null>(null);
 const savedBook=savedReading?.book;
 const scroller=useRef<ScrollViewInstance|null>(null);
 const pendingReveal=useRef<string|null>(null);
 const loadedBook=state.data.book;
 // Keep the loaded task pages in place while the provider refreshes the summary.
 const b=loadedBook&&savedBook?.id===loadedBook.id&&savedBook.revision>loadedBook.revision?savedBook:loadedBook;
 const canEdit=!!b&&writable&&b.ownerId===me?.id&&!b.archivedAt;
 const finishReading=(book:MaintenanceBook,taskId:string)=>{
  pendingReveal.current=taskId;
  setSavedReading({book,taskId});
  setReadingTaskId(null);
  void maintenance.refresh();
 };
 const revealTask=(taskId:string,y:number)=>{
  if(pendingReveal.current!==taskId||!scroller.current)return;
  pendingReveal.current=null;
  scroller.current.scrollTo({y,animated:false});
 };
 const remove=(job:()=>Promise<void>)=>action.run(async()=>{await job();await state.refresh();await maintenance.refresh();});
 const more=(kind:'entries'|'tasks')=>{const page=state.data[kind];if(!b||!page.nextCursor||state.loading)return;const cursor=page.nextCursor;void state.read.load(async()=>{const api=maintenance.api();const book=await api.book(b.id);if(!book)throw new Error(MAINTENANCE_GONE);return{...state.data,book,[kind]:await api[kind](b.id,cursor)};},(old,next)=>({...next,[kind]:{...next[kind],items:[...new Map([...old[kind].items,...next[kind].items].map(x=>[x.id,x])).values()]}}));};
 return <Screen onRefresh={state.refresh} scroller={view=>{scroller.current=view;}}><MaintenanceReadNotice loading={state.loading} error={state.error} retry={state.refresh}/>{action.error?<Notice tone="danger">{action.error}</Notice>:null}
  {bookId||b?<MaintenancePendingRequests bookId={bookId??b?.id}/>:null}
  {b?<><H2>{maintenanceBikeLabel(b)}</H2><Small>Only you · {b.year?`${b.year} `:''}{b.make} {b.model}</Small>
   {b.archivedAt?<Notice title="Removed bike">Your history is kept here and open tasks are paused. You can read or delete these records.</Notice>:null}
   <Card><Label>Current odometer</Label><Body>{b.odometerKm===null?'No reading recorded':`${b.odometerKm.toLocaleString('en-AU')} km · ${formatAuDate(b.odometerOn)}`}</Body><Small>Entered by you. Historical work does not change this reading.</Small>{canEdit?<Button label="Update odometer" kind="secondary" onPress={()=>navigation.navigate('BikeMaintenanceOdometer',{bookId:b.id})}/>:null}</Card>
   {canEdit?<><Button label="Record work" icon="add" onPress={()=>navigation.navigate('BikeMaintenanceEntry',{bookId:b.id})}/><Button label="Add a task" kind="secondary" onPress={()=>navigation.navigate('BikeMaintenanceTask',{bookId:b.id})}/></>:null}
   <Button label="Export service history" kind="secondary" icon="share-outline" onPress={()=>navigation.navigate('BikeMaintenanceExport',{bookId:b.id})}/>
   <Button label="Recorded costs" kind="secondary" icon="calculator-outline" onPress={()=>navigation.navigate('MaintenanceCosts',{bookId:b.id})}/>
   <H2>Tasks</H2>{!state.data.tasks.items.length?<Small>No tasks recorded. Choose a date, kilometres, or both when you add one.</Small>:null}
   {state.data.tasks.items.filter(t=>!t.completedAt).map(t=>{const due=maintenanceDueState(t,b,today);const words={due:'Due',paused:'Paused',reading_needed:'Reading needed',upcoming:'Upcoming',completed:'Completed'}[due.state];const card=<Card key={t.id}><Label>{t.title}</Label><Body>{words}{t.dueOn?` · ${formatAuDate(t.dueOn)}`:''}{t.dueKm!==null?` · ${t.dueKm.toLocaleString('en-AU')} km`:''}</Body>{due.daysRemaining!==null?<Small>{due.daysRemaining<0?`${-due.daysRemaining} days overdue`:due.daysRemaining===0?'Due today':`${due.daysRemaining} days remaining`}</Small>:null}{due.kmRemaining!==null?<Small>{due.kmRemaining<0?`${-due.kmRemaining} km overdue`:due.kmRemaining===0?'At the due kilometres':`${due.kmRemaining} km remaining`}</Small>:null}{due.readingMissing?<><Small>Add a current reading to check the kilometre threshold.</Small>
    {canEdit&&(readingTaskId===t.id
     ?<TaskReadingForm book={b} today={today} onSaved={updated=>finishReading(updated,t.id)} onCancel={()=>setReadingTaskId(null)}/>
     :<Button label="Update reading" kind="secondary" onPress={()=>setReadingTaskId(t.id)}/>)}</>:null}{canEdit?<><Button label="Record completed work" kind="secondary" onPress={()=>navigation.navigate('BikeMaintenanceEntry',{bookId:b.id,completeTaskId:t.id})}/><Button label="Edit task" kind="quiet" onPress={()=>navigation.navigate('BikeMaintenanceTask',{bookId:b.id,taskId:t.id})}/></>:null}<ConfirmButton label="Delete task" confirmLabel="Delete this task" disabled={action.busy} onConfirm={()=>void remove(()=>maintenance.api().removeTask(t.id,t.revision))}/></Card>;
    return savedReading?.taskId===t.id?<View key={t.id} onLayout={e=>revealTask(t.id,e.nativeEvent.layout.y)}>{card}</View>:card;
   })}
   {state.data.tasks.items.some(t=>t.completedAt)?<><H2>Completed tasks</H2>{state.data.tasks.items.filter(t=>t.completedAt).map(t=><Card key={t.id}><Label>{t.title}</Label><Small>Completed {maintenanceCompletedDate(t.completedAt!)}</Small><ConfirmButton label="Delete completed task" confirmLabel="Delete this task" disabled={action.busy} onConfirm={()=>void remove(()=>maintenance.api().removeTask(t.id,t.revision))}/></Card>)}</>:null}
   {state.data.tasks.nextCursor?<Button label="Load more tasks" kind="secondary" busy={state.loading} onPress={()=>more('tasks')}/>:null}
   <H2>History</H2>{!state.data.entries.items.length?<Notice>No work recorded yet.</Notice>:null}
   {state.data.entries.items.map(e=><Card key={e.id}><Label>{e.summary}</Label><Small>{formatAuDate(e.performedOn)} · {e.kind}{e.odometerKm!==null?` · ${e.odometerKm.toLocaleString('en-AU')} km`:''}</Small>{e.parts?<Body>Parts: {e.parts}</Body>:null}{e.notes?<Body>{e.notes}</Body>:null}{canEdit?<Button label="Edit work" kind="quiet" onPress={()=>navigation.navigate('BikeMaintenanceEntry',{bookId:b.id,entryId:e.id})}/>:null}<Button label="Receipts" icon="document-attach-outline" kind="secondary" onPress={()=>navigation.navigate('MaintenanceAttachments',{bookId:b.id,entryId:e.id})}/><ConfirmButton label="Delete entry" confirmLabel="Delete this entry" confirmNote="This permanently removes the entry, its recorded cost and receipts. A completed task stays completed." disabled={action.busy} onConfirm={()=>void remove(async()=>{await maintenance.api().removeEntry(e.id,e.revision);receipts.invalidateParent(b.id,e.id);})}/></Card>)}
   {state.data.entries.nextCursor?<Button label="Load more history" kind="secondary" busy={state.loading} onPress={()=>more('entries')}/>:null}
   <ConfirmButton label="Delete this service history" confirmLabel="Delete all this history" confirmNote="Permanently deletes this bike’s work, parts, recorded costs, receipts, reading and tasks. This does not change your Garage." disabled={action.busy} onConfirm={()=>void action.run(async()=>{await maintenance.api().eraseBook(b.id,b.revision);receipts.invalidateParent(b.id);await maintenance.refresh();},()=>navigation.popTo('BikeMaintenance'))}/>
  </>:null}
 </Screen>;
}
