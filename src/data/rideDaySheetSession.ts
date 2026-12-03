import {RIDE_DAY_SHEET_ACCOUNT} from '../domain/rideDaySheet';
import type {RideDaySheetReader} from './rideDaySheetSource';
export async function rideDaySheetSessionReader(options:{memberId:string;guard:()=>void;session:()=>Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>;reader:(token:string,guard:()=>void)=>RideDaySheetReader}):Promise<RideDaySheetReader>{
 options.guard();const result=await options.session();options.guard();const session=result.data.session;
 if(result.error||session?.user.id!==options.memberId||!session.access_token)throw Error(RIDE_DAY_SHEET_ACCOUNT);
 return options.reader(session.access_token,options.guard);
}
