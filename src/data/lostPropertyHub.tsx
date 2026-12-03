import React,{createContext,useContext,useEffect,useState} from 'react';
import {createLostPropertyHub} from './lostPropertyHubState';
import {demoSession} from './reviewMode';
const Context=createContext<ReturnType<typeof createLostPropertyHub>|null>(null);
/** Above ClubProvider and its loading tree: original-account requests survive mode/profile churn. */
export function LostPropertyHubProvider({children}:{children:React.ReactNode}){
 const [hub]=useState(()=>createLostPropertyHub(()=>demoSession.now()));useEffect(()=>()=>hub.clear(),[hub]);
 return <Context.Provider value={hub}>{children}</Context.Provider>;
}
export function useLostPropertyHub(){const hub=useContext(Context);if(!hub)throw new Error('Lost property needs its hub.');return hub;}
