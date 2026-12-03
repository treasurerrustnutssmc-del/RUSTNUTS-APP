import type {ContentReport} from '../domain/reports';
import {createLostPropertyDemo} from './lostPropertyDemo';
import {createLostPropertyRequests} from './lostPropertyState';
export function createLostPropertyHub(now:()=>Date){
 let instant=now();let demo=createLostPropertyDemo();let reports:ContentReport[]=[];let revision=0;
 const requests=new Map<string,ReturnType<typeof createLostPropertyRequests>>();const listeners=new Set<()=>void>();
 const changed=()=>{revision++;listeners.forEach(fn=>fn());};
 const currentDemo=()=>{if(instant!==now()){instant=now();demo=createLostPropertyDemo();reports=[];}return demo;};
 return {changed,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},snapshot:()=>revision,
  demo:currentDemo,get state(){return currentDemo().state;},demoReports(){currentDemo();return reports;},saveDemoReports(next:ContentReport[]){currentDemo();reports=next;changed();},
  requests(source:string,ownerId:string,rideId:string){const key=JSON.stringify([source,ownerId,rideId]);let store=requests.get(key);if(!store){store=createLostPropertyRequests();requests.set(key,store);}return store;},
  boardReport(report:ContentReport):ContentReport{return report.kind==='lost_property'?{...report,get snapshot(){return reports.find(r=>r.id===report.id)?.snapshot??'Notice no longer available';}}:report;},
  eraseAccount(ownerId:string){
   const source=currentDemo();const removed=new Set(source.state.notices.filter(n=>n.ownerId===ownerId).map(n=>n.id));
   reports=reports.map(r=>removed.has(r.targetId)?{...r,snapshot:'Notice no longer available'}:r);source.eraseAccount(ownerId);
   for(const [key,store] of requests)if((JSON.parse(key) as string[])[1]===ownerId){store.clear();requests.delete(key);}changed();
  },
  clear(){for(const store of requests.values())store.clear();requests.clear();reports=[];demo=createLostPropertyDemo();changed();},
 };
}
