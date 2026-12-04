import type {FrozenPostgrestTables} from './frozenPostgrestTransport';
import type {ClubYearReportReader} from './clubYearReportSource';
export function clubYearReportQueryReader(db:FrozenPostgrestTables,token:string,current:()=>void,options:import('./clubYearReportSource').ReportValidation={}):ClubYearReportReader{
 return async spec=>{
  current();let query=db.from(spec.table).select(spec.columns,{count:'exact'}).order('id');
  for(const [column,value] of Object.entries(spec.equals??{}))query=query.eq(column,value);
  for(const column of spec.nulls??[])query=query.is(column,null);
  for(const [column,value] of Object.entries(spec.gte??{}))query=query.gte(column,value);
  for(const [column,value] of Object.entries(spec.lt??{}))query=query.lt(column,value);
  if(spec.ids)query=query.in('id',spec.ids);
  const result=await query.range(spec.offset,spec.offset+spec.limit-1).setHeader('Authorization',`Bearer ${token}`);
  current();if(result.error)throw new Error(result.error.message);
  return {rows:options.validation==='yearbook'?result.data:result.data??[],count:result.count};
 };
}
