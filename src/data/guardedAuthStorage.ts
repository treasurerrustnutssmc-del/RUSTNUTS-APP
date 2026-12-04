import { createLiveSessionIdentity, liveSessionIdFromAccessToken } from './liveSessionIdentity';

export interface AuthKeyValue {getItem(key:string):string|null|Promise<string|null>;setItem(key:string,value:string):void|Promise<void>;removeItem(key:string):void|Promise<void>}
type Guard=()=>void;
export interface CleanupAuth {
  signOut(options:{scope:'local'}):Promise<{error:unknown}>;
  onAuthStateChange(callback:(event:string)=>void):{data:{subscription:{unsubscribe():void}}};
}
export type ErasedCleanup='cleared'|'pending'|'replaced';
const changed=()=>new Error('Your account changed. The replacement session was kept.');
function identity(raw:string|null):{id:string;token?:string}|null {
  try{const value=raw?JSON.parse(raw):null;return typeof value?.user?.id==='string'?{id:value.user.id,token:typeof value.access_token==='string'?value.access_token:undefined}:null;}catch{return null;}
}
/** Serializes this client's auth persistence; confirmed erasure is a permanent in-memory subject tombstone. */
export function createGuardedAuthStorage(base:AuthKeyValue,key:string) {
  let tail:Promise<unknown>=Promise.resolve();let subject:string|null|undefined;let committedSubject:string|null|undefined;let epoch=0;
  const erased=new Set<string>();const bearers=new Map<string,string>();
  const sessionIdentity = createLiveSessionIdentity();
  let observation = 0;
  let pendingProposal: { changedSession: boolean } | null = null;
  const sessionId = (token?: string) => token ? liveSessionIdFromAccessToken(token) : null;
  const publishSession = (owner: string | null, id: string | null) => {
    if (owner && erased.has(owner)) return;
    sessionIdentity.observe(owner, id);
  };
  const observeAuthSession = (session: { user: { id: string }; access_token: string } | null) => {
    if (session && erased.has(session.user.id)) return;
    const id = sessionId(session?.access_token);
    observation++;
    // A delayed event and an unfinished write disagree. Wait for settled storage or the next SDK event.
    if (session && pendingProposal && !sessionIdentity.matches(session.user.id, id)) sessionIdentity.observe(null, null);
    else publishSession(session?.user.id ?? null, id);
  };
  const pending=new Set<string>();const authJobs=new Map<string,()=>Promise<ErasedCleanup>>();const cacheJobs=new Map<string,()=>Promise<boolean>>();const listeners=new Set<()=>void>();
  let cleanup:{actor:string;guard:Guard;active:boolean;notified:boolean;failed:boolean;release:()=>void;barrier:Promise<void>}|null=null;
  const emit=()=>listeners.forEach(fn=>fn());
  const observe=(id:string|null)=>{if(subject!==id){subject=id;epoch++;}};
  const remember=(raw:string|null)=>{const who=identity(raw);if(who?.token)bearers.set(who.token,who.id);return who;};
  const serial=<T,>(job:()=>Promise<T>)=>{const pending=tail.then(job);tail=pending.catch(()=>{});return pending;};
  const persist = (name: string, who: ReturnType<typeof identity>, job: () => Promise<void>) => {
    if (name !== key) return serial(job);
    const id = sessionId(who?.token);
    const proposal = { changedSession: !!pendingProposal?.changedSession || !who || !sessionIdentity.matches(who.id, id) };
    observation++;
    pendingProposal = proposal;
    // Reserve the write's place before a synchronous observer can enqueue another write.
    const result = serial(async () => {
      try { await job(); }
      catch (error) {
        if (proposal.changedSession && pendingProposal === proposal) sessionIdentity.observe(null, null);
        throw error;
      } finally { if (pendingProposal === proposal) pendingProposal = null; }
    });
    publishSession(who?.id ?? null, id);
    return result;
  };
  const storage={
    getItem:(name:string)=>{
      if(cleanup?.active || name===key&&committedSubject&&erased.has(committedSubject))return Promise.resolve(null);
      const atRead = observation;
      return serial(async()=>{
        let raw:string|null;
        try{raw=await base.getItem(name);}catch(error){if(name===key&&committedSubject===null)return null;throw error;}
        if(name!==key)return raw;const who=remember(raw);committedSubject=who?.id??null;if(subject===undefined)observe(committedSubject);
        if (atRead === observation && !pendingProposal) publishSession(committedSubject, sessionId(who?.token));
        return who&&erased.has(who.id)?null:raw;
      });
    },
    setItem:(name:string,value:string):Promise<void>=>{
      const who=name===key?remember(value):null;
      if(who&&erased.has(who.id))return Promise.reject(new Error('This account was erased.'));
      if(cleanup?.active)return cleanup.barrier.then(()=>storage.setItem(name,value));
      if(name===key)observe(who?.id??null);
      return persist(name, who, async()=>{
        if(who&&erased.has(who.id))throw new Error('This account was erased.');
        if(name===key)committedSubject=undefined;
        await base.setItem(name,value);if(name===key)committedSubject=who?.id??null;
        // A write already dispatched to native storage may finish after confirmation. No later write can pass it in this queue.
        if(who&&erased.has(who.id)){committedSubject=undefined;await base.removeItem(name);committedSubject=null;throw new Error('This account was erased.');}
      });
    },
    removeItem:(name:string)=>{
      const job=cleanup;
      if(job){
        if(job.notified)throw changed();
        if(!job.active){job.guard();if(subject!==job.actor)throw changed();job.active=true;}
        return persist(name, null, async()=>{
          if(name===key)committedSubject=undefined;
          try{await base.removeItem(name);if(name===key)committedSubject=null;}catch{
            // Destroy durable credentials even where a storage implementation rejects removal.
            try{await base.setItem(name,'null');if(name===key)committedSubject=null;}catch{job.failed=true;}
          }
        });
      }
      if(name===key)observe(null);
      return persist(name, null, async()=>{if(name===key)committedSubject=undefined;await base.removeItem(name);if(name===key)committedSubject=null;});
    },
  };
  const captureActor=(actor:string):Promise<Guard|null>=>{
    const proposedAt=epoch;
    return serial(async()=>{
      let stored:string|null;
      try{stored=identity(await base.getItem(key))?.id??null;committedSubject=stored;}
      catch(error){if(committedSubject===undefined)throw error;stored=committedSubject;}
      if(proposedAt!==epoch)throw changed();
      // Reconcile a failed proposal only after all earlier writes and this read settle.
      observe(stored);if(stored!==actor)return null;const started=epoch;
      return()=>{if(started!==epoch||subject!==actor)throw changed();};
    });
  };
  const resolveLostBinding=async(actor:string):Promise<'replaced'>=>{
    // A proposed write can fail. Only settled ownership can retire the SDK cleanup job.
    if(await captureActor(actor))throw new Error('Device sign-out still needs to finish.');
    return 'replaced';
  };
  return {storage,captureActor,sessionIdentity,observeAuthSession,
    capture:():Guard=>{const started=epoch;return()=>{if(started!==epoch)throw changed();};},
    markErased:(actor:string)=>{
      erased.add(actor);
      if (sessionIdentity.capture(actor)()) { observation++; sessionIdentity.observe(null, null); }
    },
    assertBearer:(headers:Headers)=>{cleanup?.guard();const token=headers.get('Authorization')?.replace(/^Bearer\s+/i,'');const actor=token?bearers.get(token):undefined;if(actor&&erased.has(actor))throw new Error('This account was erased.');},
    erasing:()=>cleanup?.active?cleanup.actor:null,
    subscribeCleanup:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};},
    cleanupPending:()=>pending.size>0||authJobs.size>0||cacheJobs.size>0,
    trackAuthCleanup:async(actor:string,run:()=>Promise<ErasedCleanup>):Promise<ErasedCleanup>=>{
      authJobs.set(actor,run);
      try{const result=await run();if(authJobs.get(actor)===run)authJobs.delete(actor);emit();return result;}
      catch{emit();return'pending';}
    },
    trackCacheCleanup:async(actor:string,clear:()=>Promise<boolean>)=>{
      cacheJobs.set(actor,clear);const complete=await clear().catch(()=>false);
      if(complete&&cacheJobs.get(actor)===clear)cacheJobs.delete(actor);emit();return complete;
    },
    retryCleanup:async()=>{
      // A binding read that failed or raced a replacement is retried before touching credentials.
      for(const [actor,run] of authJobs){try{await run();if(authJobs.get(actor)===run)authJobs.delete(actor);}catch{/* Still cannot establish current ownership. */}}
      await serial(async()=>{
      for(const actor of pending){try{
        const raw=await base.getItem(key);const who=identity(raw);committedSubject=who?.id??null;
        if(who&&who.id!==actor){pending.delete(actor);continue;}
        for(const name of [key,`${key}-user`,`${key}-code-verifier`]){
          if(name===key)committedSubject=undefined;
          try{await base.removeItem(name);}catch{await base.setItem(name,'null');}
          if(name===key)committedSubject=null;
        }
        pending.delete(actor);
      }catch{/* Still pending: a later explicit retry never repeats account deletion. */}}
    });
      for(const [actor,clear] of cacheJobs){const complete=await clear().catch(()=>false);if(complete&&cacheJobs.get(actor)===clear)cacheJobs.delete(actor);}
      emit();
    },
    signOutErased:async(actor:string,guard:Guard,auth:CleanupAuth,onCleared:()=>void):Promise<ErasedCleanup>=>{
      if(cleanup)throw new Error('Device sign-out is in progress.');
      try{guard();}catch{return resolveLostBinding(actor);}
      if(subject!==actor)return resolveLostBinding(actor);
      let release!:()=>void;const barrier=new Promise<void>(r=>{release=r;});
      const job={actor,guard,active:false,notified:false,failed:false,release,barrier};cleanup=job;
      const {data:{subscription}}=auth.onAuthStateChange(event=>{
        if(event!=='SIGNED_OUT'||!job.active||job.notified)return;
        job.notified=true;
        // The actual SDK event reaches current consumers even when disk cleanup failed.
        try{onCleared();}catch{/* Its current UI may already have consumed SIGNED_OUT. */}
        epoch++;job.active=false;job.release();
      });
      try{await auth.signOut({scope:'local'});}catch{/* The SDK event below confirms whether local sign-out completed. */}
      finally{subscription.unsubscribe();cleanup=null;job.active=false;job.release();}
      if(!job.notified)return resolveLostBinding(actor);
      if(job.failed){pending.add(actor);emit();return'pending';}
      return'cleared';
    },
  };
}
export type GuardedAuthStorage=ReturnType<typeof createGuardedAuthStorage>;
