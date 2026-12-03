import type { MyRideJobsCursor,MyRideJobsPage } from '../domain/myRideJobs';
type Cursor=MyRideJobsCursor|null;
type Loader=(cursor:Cursor)=>Promise<MyRideJobsPage>;
interface State extends MyRideJobsPage {phase:'loading'|'ready'|'error';error:string|null;cursor:Cursor;previous:Cursor[]}
export function createMyRideJobsRead(){
 let generation=0;let state:State={phase:'loading',items:[],nextCursor:null,error:null,cursor:null,previous:[]};const listeners=new Set<()=>void>();
 const publish=(next:State)=>{state=next;listeners.forEach(fn=>fn());};
 async function load(loader:Loader,cursor:Cursor,previous:Cursor[]){
  const token=++generation;publish({phase:'loading',items:[],nextCursor:null,error:null,cursor,previous});
  try{const page=await loader(cursor);if(token===generation)publish({...page,phase:'ready',error:null,cursor,previous});}
  catch(e){if(token===generation)publish({phase:'error',items:[],nextCursor:null,error:e instanceof Error?e.message:'Couldn’t load your ride jobs. Connect and refresh.',cursor,previous});}
 }
 return {snapshot:()=>state,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  invalidate(){generation++;publish({phase:'loading',items:[],nextCursor:null,error:null,cursor:null,previous:[]});},
  first:(loader:Loader)=>load(loader,null,[]),recheck:(loader:Loader)=>load(loader,state.cursor,state.previous),
  async next(loader:Loader){if(state.phase==='ready'&&state.nextCursor)await load(loader,state.nextCursor,[...state.previous,state.cursor]);},
  async previous(loader:Loader){if(state.phase!=='loading'&&state.previous.length)await load(loader,state.previous.at(-1)!,state.previous.slice(0,-1));},
 };
}
