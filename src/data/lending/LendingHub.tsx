import React, { createContext, useContext, useState, useSyncExternalStore } from 'react';
import * as Crypto from 'expo-crypto';
import { createLendingHubState } from './lendingHubState';
import { demoSession } from '../reviewMode';

function createHub(){
  return createLendingHubState({seedNow:()=>demoSession.now().toISOString(),now:()=>new Date().toISOString(),newId:Crypto.randomUUID,
    sha256:value=>Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,value)});
}
const HubContext=createContext<ReturnType<typeof createHub>|null>(null);
/** Above the mode-keyed club tree: uncertain actions survive navigation and authority branch changes. */
export function LendingHubProvider({children}:{children:React.ReactNode}) {
  const [hub]=useState(createHub);return <HubContext.Provider value={hub}>{children}</HubContext.Provider>;
}
export function useLendingHub(){const hub=useContext(HubContext);if(!hub)throw new Error('Lending hub unavailable.');return hub;}
export function useLendingRevision(){const hub=useLendingHub();return useSyncExternalStore(hub.subscribe,hub.snapshot,hub.snapshot);}
/** Synthetic unresolved report refs only, never private loan rows or report prose. */
export const DemoLendingReportsContext=createContext<readonly {targetId:string;reporterId:string}[]>([]);
