import {SUPABASE_PUBLISHABLE_KEY,SUPABASE_URL} from './config';
import {supabase} from './supabase';
import {planTransport} from './social/informalPlansLive';
import {createRideDaySheetSource} from './rideDaySheetSource';
import {rideDaySheetSessionReader} from './rideDaySheetSession';

/** Read only, own membership and minimal RLS-visible ride instructions; no cached live fallback. */
export function createRideDaySheetLiveSource(memberId:string){
 return createRideDaySheetSource({memberId,open:guard=>rideDaySheetSessionReader({
  memberId,guard,session:()=>supabase().auth.getSession(),reader:(token,current)=>{
   const db=planTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,()=>{current();return true;});
   return async spec=>{
    current();let query=db.from(spec.table).select(spec.columns,{count:'exact'});
    for(const [column,value] of Object.entries(spec.equals))query=query.eq(column,value);
    const result=await query.range(0,spec.limit-1).setHeader('Authorization',`Bearer ${token}`);current();
    if(result.error)throw Error('The current ride instructions could not be loaded. Check your connection and refresh the preview.');
    const rows:unknown=result.data;
    if(!Array.isArray(rows)||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('The ride instructions returned an incomplete response. Refresh the preview.');
    return {rows:rows as Record<string,unknown>[],count:result.count};
   };
  },
 })});
}
