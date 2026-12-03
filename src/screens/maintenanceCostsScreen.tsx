import React,{useCallback,useRef,useState,useSyncExternalStore} from 'react';
import {AppState} from 'react-native';import {useFocusEffect} from '@react-navigation/native';
import {useClub} from '../data/ClubStore';import {useBikeMaintenance} from '../data/BikeMaintenanceProvider';import {useMaintenanceCosts} from '../data/maintenanceCostsProvider';
import {createMaintenanceRead} from '../data/bikeMaintenanceState';import {loadMaintenanceCosts} from '../data/maintenanceCostsController';
import {canWritePrivateBikeHistory} from '../domain/access';import {maintenanceBikeLabel} from '../domain/bikeMaintenance';import {formatAuDate} from '../domain/dates';
import {formatMaintenanceCost,maintenanceCostInput,parseMaintenanceCost,type MaintenanceCostInput,type MaintenanceCostReport,type MaintenanceCostRow} from '../domain/maintenanceCosts';
import {Body,Button,Card,ConfirmButton,Field,H2,Label,Notice,Screen,Small} from '../ui/primitives';
export interface MaintenanceCostsScreenProps{route:{params:{bookId:string;entryId?:string}}}
export function MaintenanceCostsScreen({route}:MaintenanceCostsScreenProps){const {sessionKey}=useBikeMaintenance();const {me}=useClub();return me?<Costs key={`${sessionKey}:${route.params.bookId}`} ownerId={me.id} bookId={route.params.bookId} entryId={route.params.entryId}/>:<Screen><Notice>This service history is unavailable.</Notice></Screen>;}
function Costs({ownerId,bookId,entryId}:{ownerId:string;bookId:string;entryId?:string}){
 const maintenance=useBikeMaintenance();const costs=useMaintenanceCosts();const {me}=useClub();
 const [read]=useState(()=>createMaintenanceRead<MaintenanceCostReport|null>(null));const state=useSyncExternalStore(read.subscribe,read.snapshot,read.snapshot);useSyncExternalStore(costs.submissions.subscribe,costs.submissions.version,costs.submissions.version);
 const [selected,setSelected]=useState<MaintenanceCostRow|null>(null);const [limit,setLimit]=useState(20);const [busy,setBusy]=useState(false);const [error,setError]=useState<string|null>(null);const [message,setMessage]=useState<string|null>(null);const [foreground,setForeground]=useState(true);const initial=useRef(false);
 const {api:journalApi,capture}=maintenance;const {api:costApi}=costs;
 const load=useCallback(async()=>{await read.load(()=>loadMaintenanceCosts(journalApi(),costApi(),ownerId,bookId,capture()));const data=read.snapshot().data;if(!initial.current&&data){initial.current=true;if(entryId)setSelected(data.rows.find(r=>r.entry.id===entryId)??null);}},[bookId,costApi,journalApi,capture,ownerId,read,entryId]);
 useFocusEffect(useCallback(()=>{void load();const sub=AppState.addEventListener('change',next=>{setForeground(next==='active');if(next==='active')void load();else read.reset();});return()=>{sub.remove();read.reset();};},[load,read]));
 const report=state.data;const pending=costs.submissions.pending(bookId);const currentRow=selected&&report?.rows.find(r=>r.entry.id===selected.entry.id);const conflict=!!selected&&(!currentRow||currentRow.entry.revision!==selected.entry.revision);
 const save=async(input:MaintenanceCostInput)=>{if(busy)return;const current=maintenance.capture();setBusy(true);setError(null);setMessage(null);try{const receipt=await costs.submit(input);if(!current())return;read.reset();setSelected(null);setMessage(receipt.outcome==='removed'?'That work was removed. No cost was recreated.':input.amountCents===null?'Recorded cost cleared.':'Recorded cost saved.');
  // A confirmed change invalidates this report immediately. The book list refresh has its own state.
  const reloaded=load();void maintenance.refresh().catch(()=>{});await reloaded;
 }catch(e){if(current()){setError(e instanceof Error?e.message:'The cost could not be confirmed. Check the same request.');read.reset();}}finally{if(current())setBusy(false);}};
 const refresh=async()=>{if(busy)return;setSelected(null);setLimit(20);setError(null);await load();};
 if(!foreground)return <Screen><Small>Return to the app to view your private recorded costs.</Small></Screen>;
 return <Screen onRefresh={refresh}>
  {state.loading?<Notice>Loading all work for this bike…</Notice>:null}{state.error?<Notice tone="danger">{state.error}</Notice>:null}{error?<Notice tone="danger">{error}</Notice>:null}{message?<Notice>{message}</Notice>:null}
  {pending?<Notice title="Cost request needs checking"><Body>{pending.amountCents===null?'Clear the recorded cost':`Record ${formatMaintenanceCost(pending.amountCents)}`}. Check this same request before changing another cost.</Body><Button label="Check same request" busy={busy} onPress={()=>void save(pending)}/></Notice>:null}
  {report?<>
   <H2>{maintenanceBikeLabel(report.book)}</H2><Small>Only you · Optional actual costs</Small>
   <Body>Recorded total: {report.total.recorded?formatMaintenanceCost(report.total.amountCents):'No costs recorded'}</Body><Small>{report.total.recorded} of {report.rows.length} work records have a cost. {report.total.unknown} have no recorded cost.</Small>
   <Notice>Excludes work with no recorded cost. This is not the full cost of owning the bike. Costs stay out of your service-history PDF unless you choose Include recorded costs when exporting.</Notice>
   {report.book.archivedAt?<Notice>This bike was removed. You can read or clear its recorded costs.</Notice>:!canWritePrivateBikeHistory(me)?<Notice>You can read or clear retained costs. Adding or changing a cost needs an approved account.</Notice>:null}
   {selected?<CostForm key={`${selected.entry.id}:${selected.entry.revision}`} row={selected} canSet={canWritePrivateBikeHistory(me)&&!report.book.archivedAt} blocked={busy||!!pending||conflict||state.loading} conflict={conflict} onCancel={()=>setSelected(null)} onSave={amountCents=>void save({bookId,entryId:selected.entry.id,revision:selected.entry.revision,amountCents})}/>:null}
   <H2>Work history</H2>{!report.rows.length?<Small>No work recorded. Record work in Service history before adding an optional cost.</Small>:null}
   {report.rows.slice(0,limit).map(row=><Card key={row.entry.id}><Label>{row.entry.summary}</Label><Small>{formatAuDate(row.entry.performedOn)} · {row.entry.kind}</Small><Body>{formatMaintenanceCost(row.amountCents)}</Body>{!selected&&(canWritePrivateBikeHistory(me)&&!report.book.archivedAt||row.amountCents!==null)?<Button kind="secondary" label={row.amountCents===null?'Record cost':'View / change cost'} accessibilityLabel={`${row.amountCents===null?'Record cost for':'View cost for'} ${row.entry.summary}`} disabled={busy||!!pending} onPress={()=>{setSelected(row);setMessage(null);}}/>:null}</Card>)}
   {report.rows.length>limit?<><Small>Showing {limit} of {report.rows.length} work records. The total includes all recorded costs.</Small><Button kind="secondary" label="Show more work" onPress={()=>setLimit(n=>n+20)}/></>:null}
  </>:null}
  <Button label={selected?'Refresh and discard amount':'Refresh costs'} kind="secondary" disabled={busy||state.loading} onPress={()=>void refresh()}/>
 </Screen>;
}
function CostForm({row,canSet,blocked,conflict,onCancel,onSave}:{row:MaintenanceCostRow;canSet:boolean;blocked:boolean;conflict:boolean;onCancel:()=>void;onSave:(amount:number|null)=>void}){
 const [input,setInput]=useState(()=>maintenanceCostInput(row.amountCents));let amount:number|null=null;let problem:string|null=null;try{amount=parseMaintenanceCost(input);}catch(e){problem=e instanceof Error?e.message:'Enter an amount.';}
 return <Card><H2>{row.entry.summary}</H2><Small>{formatAuDate(row.entry.performedOn)} · Current cost: {formatMaintenanceCost(row.amountCents)}</Small>
  {conflict?<Notice>This work changed. Refresh costs before changing its amount.</Notice>:null}
  {canSet?<><Field label="Actual cost (AUD)" value={input} onChangeText={setInput} inputMode="decimal" keyboardType="decimal-pad" maxLength={9} editable={!blocked} hint="Optional. Enter 0 only if the actual cost was zero. Up to 999999.99."/>{problem?<Small>{problem}</Small>:null}
   <ConfirmButton key={input} kind="primary" label={row.amountCents===null?'Record cost':'Change cost'} confirmLabel="Confirm recorded cost" confirmNote={`Record ${formatMaintenanceCost(amount)} for ${row.entry.summary}?`} disabled={blocked||!!problem||amount===null||amount===row.amountCents} onConfirm={()=>onSave(amount)}/></>:null}
  {row.amountCents!==null?<ConfirmButton label="Clear recorded cost" confirmLabel="Confirm clear cost" confirmNote="This removes the amount. The work record stays, and its cost becomes not recorded." disabled={blocked} onConfirm={()=>onSave(null)}/>:null}
  <Button label="Close amount" kind="secondary" disabled={blocked&&!conflict} onPress={onCancel}/>
 </Card>;
}
