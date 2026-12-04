import type { RecognitionLink } from '../domain/guestHostRecognition';
import { RECOGNITION_UNAVAILABLE } from '../../supabase/functions/_shared/guestRecognition';
export function createRecognitionImageLoader(now:()=>number=Date.now) {
 let generation=0, visible=false;
 return {
  clear:()=>{generation++;visible=false;},
  setVisible:(value:boolean)=>{visible=value;if(!value)generation++;},
  load:async(read:(kind:'portrait'|'bike')=>Promise<RecognitionLink>)=>{
   if(!visible)return null;
   const mine=++generation;
   try {
    const [portrait,bike]=await Promise.all([read('portrait'),read('bike')]);
    if(mine!==generation)return null;
    const expiresAt=Math.min(Date.parse(portrait.expiresAt),Date.parse(bike.expiresAt),now()+60_000);
    if(!Number.isFinite(expiresAt)||expiresAt<=now())throw new Error(RECOGNITION_UNAVAILABLE);
    return {portrait:portrait.url,bike:bike.url,expiresAt};
   }catch(e){if(mine!==generation)return null;throw e;}
  },
 };
}
