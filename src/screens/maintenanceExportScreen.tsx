import React,{useCallback,useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {AppState,Platform,Switch,View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useClub} from '../data/ClubStore';
import {useBikeMaintenance} from '../data/BikeMaintenanceProvider';
import {useMaintenanceCosts} from '../data/maintenanceCostsProvider';
import {createMaintenanceExportController} from '../data/maintenanceExportController';
import {maintenanceExportTransport} from '../data/maintenanceExportTransport';
import {maintenanceBikeLabel} from '../domain/bikeMaintenance';
import {maintenanceExportCompleted,maintenanceExportCosts,maintenanceExportDate,maintenanceExportKm,maintenanceExportTaskStatus,maintenanceExportText,maintenanceExportUnknownCosts,MAINTENANCE_EXPORT_COST_SCOPE} from '../domain/maintenanceExport';
import {formatMaintenanceCost} from '../domain/maintenanceCosts';
import {colors} from '../theme';
import {Body,Button,Card,H2,Label,Notice,Screen,Small} from '../ui/primitives';

export interface MaintenanceExportScreenProps {route:{params:{bookId:string}}}
export function MaintenanceExportScreen({route}:MaintenanceExportScreenProps){
 const {sessionKey}=useBikeMaintenance();const {me,today}=useClub();
 return me?<MaintenanceExportPreview key={`${sessionKey}:${route.params.bookId}:${today}`} bookId={route.params.bookId} ownerId={me.id} today={today}/>:<Screen><Notice>This service history is unavailable.</Notice></Screen>;
}
function MaintenanceExportPreview({bookId,ownerId,today}:{bookId:string;ownerId:string;today:string}){
 const maintenance=useBikeMaintenance();const recordedCosts=useMaintenanceCosts();
 const [includeCosts,setIncludeCosts]=useState(false);
 const [controller]=useState(()=>createMaintenanceExportController({api:maintenance.api,costsApi:recordedCosts.api,capture:maintenance.capture,ownerId,bookId,today:()=>today,transport:maintenanceExportTransport}));
 const state=useSyncExternalStore(controller.subscribe,controller.snapshot,controller.snapshot);
 const [workLimit,setWorkLimit]=useState(20);const [taskLimit,setTaskLimit]=useState(20);const [foreground,setForeground]=useState(true);
 useLayoutEffect(()=>()=>controller.cancel(),[controller]);
 useFocusEffect(useCallback(()=>{
  setIncludeCosts(false);void controller.load();const sub=AppState.addEventListener('change',next=>{
   setForeground(next==='active');
   // An intentional system share/print window can temporarily take focus. Do not interrupt it.
   if(controller.snapshot().phase==='sharing')return;
   if(next==='active'){setIncludeCosts(false);void controller.load();}else controller.cancel();
  });return()=>{sub.remove();controller.cancel();};
 },[controller]));
 const busy=state.phase==='loading'||state.phase==='exporting'||state.phase==='sharing';const report=state.report;const costs=report?maintenanceExportCosts(report):null;
 const refresh=async()=>{if(busy)return;setWorkLimit(20);setTaskLimit(20);await controller.load(includeCosts);};
 if(!foreground)return <Screen><Small>Return to the app to view your private report.</Small></Screen>;
 return <Screen onRefresh={refresh}>
  <View style={{flexDirection:'row',alignItems:'center',gap:12,minHeight:56}}><View style={{flex:1,gap:4}}><Body strong>Include recorded costs (AUD)</Body><Small>Off by default each visit. {busy?'Wait for the current report action to finish.':'Turn on only if you want these private amounts in this copy.'}</Small></View><Switch accessibilityLabel="Include recorded costs (AUD)" accessibilityState={{disabled:busy,checked:includeCosts}} disabled={busy} value={includeCosts} trackColor={{false:colors.steelHi,true:colors.redBright}} thumbColor={colors.bone} onValueChange={value=>{if(busy)return;setIncludeCosts(value);setWorkLimit(20);setTaskLimit(20);void controller.load(value);}}/></View>
  {state.phase==='loading'?<Notice title="Preparing preview">Loading this bike’s recorded work and tasks…</Notice>:null}
  {state.error?<Notice tone="danger">{state.error}</Notice>:null}
  {state.message?<Notice>{state.message}</Notice>:null}
  {report?<>
   <H2>{maintenanceBikeLabel(report.book)}</H2>
   <Small>{report.book.year?`${report.book.year} `:''}{report.book.make} {report.book.model}</Small>
   <Body>Preview for one bike · {maintenanceExportDate(report.preparedOn)}</Body>
   <Body>{report.entries.length} work {report.entries.length===1?'record':'records'} · {report.tasks.length} {report.tasks.length===1?'task':'tasks'}</Body>
   <Notice title="Choose who gets a copy">{`The report includes all work, parts, notes and tasks shown here. ${costs?'Recorded costs are included by your choice. Receipts are not included.':'Costs and receipts are not included.'} Your history stays private in the app until you choose to print, save or share a copy.`}</Notice>
   {costs?<><H2>Recorded costs (AUD)</H2><Body>Recorded-cost subtotal: {costs.recorded?formatMaintenanceCost(costs.amountCents):'No costs recorded'}</Body><Small>{costs.recorded} work {costs.recorded===1?'record':'records'} with a recorded cost · {maintenanceExportUnknownCosts(costs.unknown)}</Small><Small>{MAINTENANCE_EXPORT_COST_SCOPE}</Small></>:null}
   {report.book.archivedAt?<Notice title="Removed bike">This report uses your retained service history. Open tasks are paused.</Notice>:null}
   <Button label={Platform.OS==='web'?'Print / save PDF':'Share PDF'} icon={Platform.OS==='web'?'print-outline':'share-outline'} busy={state.phase==='exporting'||state.phase==='sharing'} disabled={busy} onPress={()=>void controller.export()}/>
   <Small>{Platform.OS==='web'?'Opens your browser’s print window. Choose Save as PDF if your browser offers it.':'Opens your phone’s share sheet. You choose the destination; the temporary app copy is removed afterwards.'}</Small>
   <Button label="Refresh preview" kind="secondary" disabled={busy} onPress={()=>void refresh()}/>
   <H2>Current odometer</H2>
   <Card><Label>{maintenanceExportKm(report.book.odometerKm)}</Label><Body>Reading date: {maintenanceExportDate(report.book.odometerOn)}</Body><Small>Entered by you. Historical work does not change this reading.</Small></Card>
   <H2>Work history</H2>
   {!report.entries.length?<Small>No work recorded. The report will say this.</Small>:null}
   {report.entries.slice(0,workLimit).map(entry=><Card key={entry.id}><Label>{entry.summary}</Label><Small>{maintenanceExportDate(entry.performedOn)} · {entry.kind}</Small><Body>Odometer at the time: {maintenanceExportKm(entry.odometerKm)}</Body><Body>Parts: {maintenanceExportText(entry.parts)}</Body><Body>Notes: {maintenanceExportText(entry.notes)}</Body>{costs?<Body>Recorded cost: {formatMaintenanceCost(costs.amounts.get(entry.id)!)}</Body>:null}</Card>)}
   {report.entries.length>workLimit?<><Small>Showing {workLimit} of {report.entries.length} work records. The PDF includes all of them.</Small><Button label="Show more work" kind="secondary" disabled={busy} onPress={()=>setWorkLimit(n=>n+20)}/></>:null}
   <H2>Tasks</H2>
   {!report.tasks.length?<Small>No tasks recorded. The report will say this.</Small>:null}
   {report.tasks.slice(0,taskLimit).map(task=><Card key={task.id}><Label>{task.title}</Label><Body>{maintenanceExportTaskStatus(task,report.book,report.preparedOn)}</Body><Small>Due date: {maintenanceExportDate(task.dueOn)}</Small><Small>Due odometer: {maintenanceExportKm(task.dueKm)}</Small>{task.completedAt?<Small>Task marked completed: {maintenanceExportCompleted(task.completedAt)}</Small>:null}</Card>)}
   {report.tasks.length>taskLimit?<><Small>Showing {taskLimit} of {report.tasks.length} tasks. The PDF includes all of them.</Small><Button label="Show more tasks" kind="secondary" disabled={busy} onPress={()=>setTaskLimit(n=>n+20)}/></>:null}
   <Small>Task completion dates show when a task was marked completed; the work date is recorded separately. These are owner-entered records, not a mechanical inspection or a guarantee of condition.</Small>
  </>:!busy?<Button label="Refresh preview" kind="secondary" onPress={()=>void refresh()}/>:null}
 </Screen>;
}
