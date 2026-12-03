import { AVAILABILITY_KINDS,type AvailabilityApi,type AvailabilityKind,type AvailabilityNote } from '../domain/availability';
export type AvailabilityRpcResult={data:unknown;error:{message:string;code?:string}|null};
const unreadable=()=>new Error('The availability notes could not be read. Refresh and try again.');
const instant=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export function availabilityFromRow(value:unknown):AvailabilityNote {
 if(!value||typeof value!=='object')throw unreadable();const r=value as Record<string,unknown>;
 if(typeof r.owner_id!=='string'||!r.owner_id||!(AVAILABILITY_KINDS as readonly unknown[]).includes(r.kind)
  ||typeof r.note!=='string'||![...r.note].length||[...r.note].length>160
  ||!(r.audience_chapter_id===null||typeof r.audience_chapter_id==='string'&&!!r.audience_chapter_id)
  ||!instant(r.started_at)||!instant(r.expires_at)||Date.parse(r.expires_at)<=Date.parse(r.started_at)
  ||Date.parse(r.expires_at)-Date.parse(r.started_at)>24*3_600_000||!(r.ended_at===null||instant(r.ended_at))
  ||!Number.isSafeInteger(r.revision)||(r.revision as number)<1)throw unreadable();
 return {ownerId:r.owner_id,kind:r.kind as AvailabilityKind,note:r.note,audienceChapterId:r.audience_chapter_id,startedAt:r.started_at,expiresAt:r.expires_at,endedAt:r.ended_at,revision:r.revision as number};
}
export function createAvailabilityApi(rpc:(name:string,args:Record<string,unknown>)=>Promise<AvailabilityRpcResult>,ownerId:string):AvailabilityApi {
 async function call(name:string,args:Record<string,unknown>,write=false){
  let result:AvailabilityRpcResult;try{result=await rpc(name,args);}catch(e){
   if(e instanceof Error&&e.message.includes('account changed'))throw e;
   throw new Error(write?'The result could not be confirmed. Refresh Availability before trying again.':'Availability could not load. Refresh and try again.');
  }
  if(result.error)throw new Error(write&&!result.error.code?'The result could not be confirmed. Refresh Availability before trying again.':result.error.message);return result.data;
 }
 const owned=(value:unknown)=>{const row=availabilityFromRow(value);if(row.ownerId!==ownerId)throw unreadable();return row;};
 return {
  async list(){const rows=await call('member_availability_list',{});if(!Array.isArray(rows))throw unreadable();const items=rows.map(availabilityFromRow);if(new Set(items.map(n=>n.ownerId)).size!==items.length)throw unreadable();return items;},
  async save(input,expectedRevision){return owned(await call('member_availability_save',{p_input:{kind:input.kind,note:input.note,audience_chapter_id:input.audienceChapterId,duration_hours:input.durationHours},p_expected_revision:expectedRevision},true));},
  async end(expectedRevision){return owned(await call('member_availability_end',{p_expected_revision:expectedRevision},true));},
 };
}
export type AvailabilityFunctions = {
 member_availability_list:{Args:Record<string,never>;Returns:unknown};
 member_availability_save:{Args:{p_input:unknown;p_expected_revision:number};Returns:unknown};
 member_availability_end:{Args:{p_expected_revision:number};Returns:unknown};
}
