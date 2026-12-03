import type { ItemState, LoanAction, LoanState } from '../../domain/lending';
import { isLendingDateOperation, type LendingDateOperation, type ReservationState } from '../../domain/lendingReservations';

export type LendingOperation = 'create_item' | 'update_item' | 'set_item_state' | 'request_loan' | LoanAction | LendingDateOperation;
export interface LendingCommand { requestId: string; operation: LendingOperation; itemId?: string; loanId?: string; expectedRevision?: number; input: Record<string, unknown> }
export type LendingDraftCommand = Omit<LendingCommand, 'requestId'>;
export type LendingResultTarget = Pick<LendingCommand,'operation'|'itemId'|'loanId'>;
export interface LendingResult { itemId?: string; loanId?: string; reservationId?: string; revision?: number; state?: ItemState | LoanState | ReservationState; removed?: true }
export type LendingGuard = () => void;
export const LENDING_ACCOUNT_CHANGED = 'Your account or access changed. Return with the original account to check this action.';
export const LENDING_PENDING = 'Check the same pending action before making another change.';
/** Only a locked server receipt lookup can establish an initial refusal, never an auth/network error. */
export class LendingRefused extends Error {}
/** Proof that a dated key was fenced after its attempted mutation rolled back. */
export class LendingDateFinalRefusal extends LendingRefused {}

export function createLendingAuthority() {
  let actor: string | null=null; let permitted=false; let mode=''; let generation=0;
  return {
    update(id: string | null, allowed: boolean, scope: string) {
      if(actor!==id || permitted!==allowed || mode!==scope) generation++;
      actor=id; permitted=allowed; mode=scope;
    },
    invalidate() {generation++;},
    capture(id: string, scope: string): LendingGuard {
      const started=generation;
      const guard=()=>{if(!permitted || actor!==id || mode!==scope || started!==generation) throw new Error(LENDING_ACCOUNT_CHANGED);};
      guard();return guard;
    },
  };
}
/** Stable comparison only; persisted receipts store a cryptographic digest, never this text. */
export function canonicalLending(value: unknown): string {
  if(Array.isArray(value)) return `[${value.map(canonicalLending).join(',')}]`;
  if(value && typeof value==='object') return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))
    .map(([k,v])=>`${JSON.stringify(k)}:${canonicalLending(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
const immutable = <T,>(value: T): T => {
  if(value && typeof value==='object') {Object.values(value).forEach(immutable);Object.freeze(value);}
  return value;
};
export interface LendingSessionState {
  phase: 'idle' | 'saving' | 'refused' | 'uncertain' | 'complete'; command: LendingCommand | null; result: LendingResult | null; error: string | null;
}
function createLendingSession() {
  let state: LendingSessionState=immutable({phase:'idle',command:null,result:null,error:null});
  let running: Promise<LendingResult | null> | null=null; let uncertain=false;let disposed=false;
  const listeners=new Set<()=>void>();
  const update=(patch:Partial<LendingSessionState>)=>{state=immutable({...state,...patch});listeners.forEach(f=>f());};
  return {
    dispose:()=>{if(disposed)return;disposed=true;uncertain=false;update({phase:'idle',command:null,result:null,error:null});},
    snapshot:()=>state,
    subscribe:(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};},
    clearCompleted:()=>{if(disposed || running || state.phase!=='complete')return false;update({phase:'idle',result:null,error:null});return true;},
    async submit(draft: LendingDraftCommand | undefined, newId:()=>string, guard:LendingGuard, write:(command:LendingCommand)=>Promise<LendingResult>):Promise<LendingResult|null> {
      if(disposed)throw new Error('This account’s lending session was erased.');guard();
      if(state.command && draft) {
        const {requestId: _request,...prior}=state.command;
        if(canonicalLending(prior)!==canonicalLending(draft)) throw new Error(LENDING_PENDING);
      }
      if(running) return running;
      if(state.result) {if(draft)throw new Error('Read the saved confirmation before starting another action.');return state.result;}
      if(!state.command) {
        if(!draft)throw new Error('There is no pending action to check.');
        update({command:immutable(JSON.parse(JSON.stringify({...draft,requestId:newId()})) as LendingCommand),phase:'saving',error:null});
      } else update({phase:'saving',error:null});
      const execute=async()=>{
        try {
          guard();const result=await write(state.command!);if(disposed)return null;
          // Store the acknowledgement before checking the consumer generation; never keep private draft text after success.
          update({phase:'complete',command:null,result:{...result},error:null});uncertain=false;
          guard();return result;
        } catch(error) {
          if(disposed)return null;
          let message=error instanceof Error?error.message:'This action could not be checked.';
          if(state.result) {update({error:message});return null;}
          const dated=isLendingDateOperation(state.command?.operation);
          if(dated && error instanceof LendingDateFinalRefusal) {
            try {guard();uncertain=false;}
            catch(accessError) {
              uncertain=true;
              message=accessError instanceof Error?accessError.message:LENDING_ACCOUNT_CHANGED;
            }
          } else if(dated || !(error instanceof LendingRefused) || error instanceof LendingDateFinalRefusal) {
            uncertain=true;
          }
          update(uncertain?{phase:'uncertain',error:`${message} ${LENDING_PENDING}`}:{phase:'refused',command:null,error:message});
          return null;
        }
      };
      running=execute();
      try{return await running;}finally{running=null;}
    },
  };
}
export type LendingSession = ReturnType<typeof createLendingSession>;
/** Kept above account-keyed children. One current attempt per owner/mode; no persistent storage. */
export function createLendingSessions() {
  const sessions=new Map<string,LendingSession>();
  return {dispose:()=>{sessions.forEach(session=>session.dispose());sessions.clear();},get:(actor:string,mode:string)=>{const key=JSON.stringify([actor,mode]);let session=sessions.get(key);if(!session){session=createLendingSession();sessions.set(key,session);}return session;}};
}
