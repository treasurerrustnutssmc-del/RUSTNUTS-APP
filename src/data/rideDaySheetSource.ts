import {buildRideDaySheet,rideDaySheetKey,RIDE_DAY_SHEET_ACCOUNT,RIDE_DAY_SHEET_CHANGED,RIDE_DAY_SHEET_INVALID,type RideDaySheet,type RideDaySheetRows} from '../domain/rideDaySheet';
export interface RideDaySheetQuery {table:string;columns:string;equals:Record<string,string>;limit:2}
export type RideDaySheetReader=(query:RideDaySheetQuery)=>Promise<{rows:Record<string,unknown>[];count:number|null}>;
export interface RideDaySheetSource {read(rideId:string,generatedAt:string,guard:()=>void):Promise<RideDaySheet>}
export function createRideDaySheetSource(options:{memberId:string;open:(guard:()=>void)=>Promise<RideDaySheetReader>}):RideDaySheetSource {
 return {read:async(rideId,generatedAt,guard)=>{
  guard();if(!rideId||rideId.length>128)throw Error(RIDE_DAY_SHEET_INVALID);const reader=await options.open(guard);guard();
  async function one(table:string,columns:string,equals:Record<string,string>,required=false){
   guard();const result=await reader({table,columns,equals,limit:2});guard();
   if(!Array.isArray(result.rows)||result.count===null||!Number.isInteger(result.count)||result.count<0||result.count>1||result.count!==result.rows.length||(required&&result.count!==1))throw Error(RIDE_DAY_SHEET_INVALID);
   const value=result.rows[0]??null;if(value&&(typeof value!=='object'||Array.isArray(value)||Object.entries(equals).some(([key,expected])=>value[key]!==expected)))throw Error(RIDE_DAY_SHEET_INVALID);
   return value;
  }
  async function authorize(){
   const member=await one('members','id,approval,status',{id:options.memberId});
   if(!member||member.approval!=='approved'||!['introduced','fng','full','nomad','supporter','legacy'].includes(String(member.status)))throw Error(RIDE_DAY_SHEET_ACCOUNT);
  }
  async function snapshot():Promise<RideDaySheet>{
   const ride=await one('rides','id,title,starts_at,ends_at,all_day,location,cancelled_at,updated_at,synced_at',{id:rideId},true);
   const briefing=await one('ride_briefings','ride_id,hazards,changes,notes,updated_at',{ride_id:rideId});
   const link=await one('ride_routes','ride_id,route_id,set_at',{ride_id:rideId});
   let route:RideDaySheetRows['route']=null;
   if(link&&link.route_id!==null){if(typeof link.route_id!=='string'||!link.route_id||link.route_id.length>128)throw Error(RIDE_DAY_SHEET_INVALID);route=await one('routes','id,name,notes,distance_m,stops,archived_at,updated_at',{id:link.route_id},true);}
   const plan=await one('ride_plans','ride_id,stops,updated_at',{ride_id:rideId});
   const call=await one('ride_calls','ride_id,state,reason,new_day,called_at',{ride_id:rideId});
   return buildRideDaySheet({ride:ride!,briefing,link,route,plan,call},generatedAt);
  }
  await authorize();const first=await snapshot();const second=await snapshot();await authorize();guard();
  if(rideDaySheetKey(first)!==rideDaySheetKey(second))throw Error(RIDE_DAY_SHEET_CHANGED);
  return second;
 }};
}
