import { canonicalMaintenanceInput,MAINTENANCE_ACCOUNT,MaintenanceError,type MaintenanceReceipt,type MaintenanceTaskInput,type MaintenanceWorkInput } from '../domain/bikeMaintenance';
export interface MaintenanceReadState<T>{data:T;loading:boolean;error:string|null}
export function createMaintenanceRead<T>(initial:T){
 let state:MaintenanceReadState<T>={data:initial,loading:false,error:null};let version=0;const listeners=new Set<()=>void>();
 const update=(next:MaintenanceReadState<T>)=>{state=next;listeners.forEach(fn=>fn());};
 return{subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},snapshot:()=>state,
  reset(){version++;update({data:initial,loading:false,error:null});},
  cancel(){version++;update({...state,loading:false});},
  async load(job:()=>Promise<T>,merge?: (previous:T,next:T)=>T,preserveDraft=false){const token=++version;const previous=state.data;update({data:merge||preserveDraft?previous:initial,loading:true,error:null});try{const data=await job();if(token===version)update({data:merge?merge(previous,data):data,loading:false,error:null});}catch(e){const lost=e instanceof MaintenanceError&&['unavailable','account_changed'].includes(e.code);if(token===version)update({data:preserveDraft&&!lost?previous:initial,loading:false,error:e instanceof Error?e.message:'Service history could not be loaded.'});}},
 };
}
export type MaintenanceAttemptInput = {kind:'work';bookId:string;input:MaintenanceWorkInput;complete?:{taskId:string;revision:number}}|{kind:'task';bookId:string;input:MaintenanceTaskInput};
export type MaintenanceAttempt = MaintenanceAttemptInput & {requestId:string};
const scope=(book:string,kind:'work'|'task',task?:string)=>`${book}:${kind}:${task??''}`;
export function createMaintenanceSubmissions(){
 const pending=new Map<string,MaintenanceAttempt>();const running=new Map<string,Promise<MaintenanceReceipt>>();const listeners=new Set<()=>void>();let revision=0;let epoch=0;
 const changed=()=>{revision++;listeners.forEach(fn=>fn());};
 const store={subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},version:()=>revision,
  pending:(bookId:string,kind:'work'|'task',taskId?:string)=>pending.get(scope(bookId,kind,taskId))??null,
  all:()=>[...pending.values()],clear(){epoch++;pending.clear();running.clear();changed();},
  submit(input:MaintenanceAttemptInput,newId:()=>string,current:()=>boolean,write:(requestId:string)=>Promise<MaintenanceReceipt>):Promise<MaintenanceReceipt>{
   if(!current())return Promise.reject(new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed'));
   const complete=input.kind==='work'?input.complete:undefined;const key=scope(input.bookId,input.kind,complete?.taskId);const previous=pending.get(key);
   if(previous&&canonicalMaintenanceInput(previous.kind,previous.bookId,previous.input,previous.kind==='work'?previous.complete:undefined)!==canonicalMaintenanceInput(input.kind,input.bookId,input.input,complete))return Promise.reject(new MaintenanceError('Finish the pending request before changing these details.','uncertain'));
   const active=running.get(key);if(active)return active;
   const attempt=previous??{...input,input:{...input.input},...(complete?{complete:{...complete}}:{}),requestId:newId()} as MaintenanceAttempt;pending.set(key,attempt);changed();const generation=epoch;
   const stillCurrent=()=>epoch===generation&&current();
   const result=(async()=>{try{const receipt=await write(attempt.requestId);if(!stillCurrent())throw new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed');pending.delete(key);changed();if(receipt.outcome==='removed')throw new MaintenanceError('This saved record was removed. Check your service history.','removed');return receipt;}catch(e){if(stillCurrent()&&e instanceof MaintenanceError&&['invalid','changed'].includes(e.code)){pending.delete(key);changed();}throw e;}})();
   running.set(key,result);void result.finally(()=>{if(running.get(key)===result)running.delete(key);}).catch(()=>{});return result;
  },
  retry(requestId:string,current:()=>boolean,write:(attempt:MaintenanceAttempt)=>Promise<MaintenanceReceipt>):Promise<MaintenanceReceipt>{
   if(!current())return Promise.reject(new MaintenanceError(MAINTENANCE_ACCOUNT,'account_changed'));
   const attempt=[...pending.values()].find(a=>a.requestId===requestId);
   if(!attempt)return Promise.reject(new MaintenanceError('This request no longer needs checking.','changed'));
   return store.submit(attempt,()=>{throw new MaintenanceError('This request no longer needs checking.','changed');},current,()=>write(attempt));
  },
 };return store;
}
