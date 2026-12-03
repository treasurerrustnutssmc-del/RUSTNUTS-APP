import { sampleLendingInstant } from '../../domain/lendingReservations';
import type { LendingContext } from '../../domain/lending';
import { createLendingDemoStore } from './lendingDemo';
import { lendingDemoSeed } from './lendingSeeds';
import { createLendingSessions } from './lendingSession';
import type { Block } from '../../domain/chat';
import type { ContentReport } from '../../domain/reports';

export function createLendingHubState(io:{now:()=>string;seedNow?:()=>string;newId:()=>string;sha256:(s:string)=>Promise<string>}) {
  const actors=new Map<string,ReturnType<typeof createLendingSessions>>();
  const sessions={get:(actor:string,mode:string)=>{let registry=actors.get(actor);if(!registry){registry=createLendingSessions();actors.set(actor,registry);}return registry.get(actor,mode);}};
  const state=lendingDemoSeed((io.seedNow??io.now)());let revision=0;const listeners=new Set<()=>void>();
  let demoBlocks:Block[]|null=null;let demoReports:ContentReport[]=[];
  let reportsById=new Map<string,ContentReport>();
  const replaceReports=(reports:ContentReport[])=>{
    demoReports=reports;
    reportsById=new Map(reports.map(report=>[report.id,report]));
  };
  let context:LendingContext={me:null,members:[],authIds:[],blocks:[],reports:[],today:''};
  const store=createLendingDemoStore({...io,context:()=>context},state);
  const changed=()=>{revision++;listeners.forEach(fn=>fn());};
  return {sessions,state,store,changed,decisionInstant:()=>sampleLendingInstant(io.now),setContext:(next:LendingContext)=>{context=next;},
    demoBlocks:(seed:Block[])=>demoBlocks??(demoBlocks=seed),
    saveDemoBlocks:(next:Block[])=>{demoBlocks=next;changed();},
    demoReports:()=>demoReports,
    saveDemoReports:(next:ContentReport[])=>{replaceReports(next.filter(r=>r.kind==='lending_item'));changed();},
    boardReport:(report:ContentReport):ContentReport=>{
      if(report.kind!=='lending_item')return report;
      // A mounted board holds its returned rows. Read the current snapshot even if this row was superseded.
      const id=report.id;
      return {...report,get snapshot(){return reportsById.get(id)?.snapshot??'Item no longer listed';}};
    },
    // Deliberate account erasure only. Access loss and navigation must retain uncertain commands.
    eraseAccount:(actor:string)=>{
      const targets=new Set(state.items.filter(item=>item.ownerId===actor).map(item=>item.id));
      if(demoReports.some(report=>targets.has(report.targetId))){
        replaceReports(demoReports.map(report=>targets.has(report.targetId)?{...report,snapshot:'Item no longer listed'}:report));
      }
      store.eraseAccount(actor);actors.get(actor)?.dispose();actors.delete(actor);changed();
    },
    subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},snapshot:()=>revision};
}
