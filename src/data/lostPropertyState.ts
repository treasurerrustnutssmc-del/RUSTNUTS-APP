import {cleanLostPropertyAttempt,LostPropertyError,LOST_PROPERTY_ACCOUNT,LOST_PROPERTY_UNKNOWN,type LostPropertyAttempt,type LostPropertyReceipt} from '../domain/lostProperty';
export function createLostPropertyRequests(){
 let pending:LostPropertyAttempt|null=null;let generation=0;let revision=0;let running=false;const listeners=new Set<()=>void>();
 const emit=()=>{revision++;listeners.forEach(f=>f());};
 const confirm=(receipt:LostPropertyReceipt)=>{if(!pending||receipt.requestId!==pending.requestId||receipt.outcome==='saved'&&(receipt.id!==pending.id||receipt.revision!==pending.revision+1||receipt.state!==(pending.action==='post'?'open':pending.action==='resolve'?'resolved':'withdrawn')))throw new LostPropertyError(LOST_PROPERTY_UNKNOWN,'uncertain');pending=null;emit();};
 const check=async(current:()=>boolean,read:(requestId:string)=>Promise<LostPropertyReceipt|null>)=>{
  if(!current())throw new LostPropertyError(LOST_PROPERTY_ACCOUNT,'account');if(!pending||running)return null;running=true;const token=generation;
  try{const result=await read(pending.requestId);if(token!==generation||!current())throw new LostPropertyError(LOST_PROPERTY_ACCOUNT,'account');if(result)confirm(result);return result;}finally{if(token===generation){running=false;emit();}}
 };
 return {subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},snapshot:()=>revision,pending:()=>pending?{...pending}:null,busy:()=>running,
  clear(){generation++;pending=null;running=false;emit();},check,
  async submit(input:LostPropertyAttempt,current:()=>boolean,write:(a:LostPropertyAttempt)=>Promise<LostPropertyReceipt>){
   if(!current())throw new LostPropertyError(LOST_PROPERTY_ACCOUNT,'account');const a=cleanLostPropertyAttempt(input);
   if(running||pending&&JSON.stringify(pending)!==JSON.stringify(a))throw new LostPropertyError(LOST_PROPERTY_UNKNOWN,'uncertain');
   pending=Object.freeze({...a});running=true;const token=generation;emit();
   try{const result=await write({...pending});if(token!==generation||!current())throw new LostPropertyError(LOST_PROPERTY_ACCOUNT,'account');confirm(result);return result;}
   catch(error){if(token===generation&&current()&&error instanceof LostPropertyError&&['invalid','changed'].includes(error.code)){pending=null;emit();}throw error;}
   finally{if(token===generation){running=false;emit();}}
  },
 };
}
