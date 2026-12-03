import {buildRideDaySheet,rideDaySheetAllowed,RIDE_DAY_SHEET_ACCOUNT,RIDE_DAY_SHEET_INVALID,type RideDaySheetRows} from '../domain/rideDaySheet';
import type {ClubData,Member} from '../domain/types';
import type {RideDaySheetSource} from './rideDaySheetSource';

export function createRideDaySheetDemoSource(memberId:string,read:()=>{me:Member|null;data:ClubData;ready:boolean}):RideDaySheetSource {
 return {read:async(rideId,generatedAt,guard)=>{
  guard();const source=read();if(source.me?.id!==memberId||!rideDaySheetAllowed(source.me))throw Error(RIDE_DAY_SHEET_ACCOUNT);
  if(!source.ready)throw Error('The ride instructions are still loading. Try the preview again.');
  const data=source.data;
  function one<T>(items:T[],matches:(item:T)=>boolean):T|null {const found=items.filter(matches);if(found.length>1)throw Error(RIDE_DAY_SHEET_INVALID);return found[0]??null;}
  const r=one(data.rides,r=>r.id===rideId);if(!r)throw Error(RIDE_DAY_SHEET_INVALID);
  const b=one(data.briefings??[],b=>b.rideId===rideId);const l=one(data.rideRoutes??[],l=>l.rideId===rideId);const route=l?one(data.routes??[],route=>route.id===l.routeId):null;
  const p=one(data.ridePlans??[],p=>p.rideId===rideId);const c=one(data.rideCalls??[],c=>c.rideId===rideId);
  const rows:RideDaySheetRows={
   ride:{id:r.id,title:r.title,starts_at:r.startsAt,ends_at:r.endsAt,all_day:r.allDay,location:r.location,cancelled_at:r.cancelledAt,updated_at:null,synced_at:data.ridesSyncedAt??null},
   briefing:b?{ride_id:b.rideId,hazards:b.hazards,changes:b.changes,notes:b.notes,updated_at:b.updatedAt}:null,
   link:l?{ride_id:l.rideId,route_id:l.routeId,set_at:null}:null,
   route:route?{id:route.id,name:route.name,notes:route.notes,distance_m:route.distanceM,stops:route.stops,archived_at:route.archivedAt,updated_at:route.updatedAt}:null,
   plan:p?{ride_id:p.rideId,stops:p.stops,updated_at:p.updatedAt}:null,
   call:c?{ride_id:c.rideId,state:c.state,reason:c.reason,new_day:c.newDay,called_at:c.calledAt}:null,
  };
  const report=buildRideDaySheet(rows,generatedAt);guard();return report;
 }};
}
