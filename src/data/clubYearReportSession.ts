import type {ClubYearReportReader} from './clubYearReportSource';
import {CLUB_YEAR_REPORT_ACCOUNT} from '../domain/clubYearReport';
export interface ClubYearReportSessionOptions {
 memberId:string;guard:()=>void;
 session:()=>Promise<{data:{session:{user:{id:string};access_token:string}|null};error:unknown}>;
 reader:(token:string,guard:()=>void)=>ClubYearReportReader;
}
export async function clubYearReportSessionReader(options:ClubYearReportSessionOptions):Promise<ClubYearReportReader>{
 options.guard();const result=await options.session();options.guard();
 const session=result.data.session;
 if(result.error||session?.user.id!==options.memberId||!session.access_token)throw new Error(CLUB_YEAR_REPORT_ACCOUNT);
 return options.reader(session.access_token,options.guard);
}
