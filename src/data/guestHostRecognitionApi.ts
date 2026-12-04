import type { RecognitionLink, RecognitionPhoto } from '../domain/guestHostRecognition';
import { RECOGNITION_UNAVAILABLE } from '../../supabase/functions/_shared/guestRecognition';
import { RECOGNITION_JPEG_ERROR } from '../../supabase/functions/_shared/guestRecognitionJpeg';
export function recognitionBase64(bytes: Uint8Array): string {
 let text=''; for(let i=0;i<bytes.length;i+=8192) text+=String.fromCharCode(...bytes.subarray(i,i+8192)); return btoa(text);
}
export function createGuestHostRecognitionApi(base:string,token:()=>Promise<string|null>,request:typeof fetch=fetch) {
 async function post(body:object) {
  const bearer=await token();if(!bearer)throw new Error(RECOGNITION_UNAVAILABLE);
  let response:Response, result:{ok?:boolean;error?:string;media?:RecognitionPhoto;photo?:RecognitionLink};
  try {response=await request(base+'/functions/v1/guest-meetup-photo',{method:'POST',cache:'no-store',
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+bearer},body:JSON.stringify(body)});
   result=await response.json();
  }catch{throw new Error(RECOGNITION_UNAVAILABLE);}
  if(!response.ok||result.ok!==true)throw new Error([RECOGNITION_JPEG_ERROR,'That photo request cannot be reused.','Finish or remove your pending guest photos before adding more.'].includes(result.error??'')?result.error:RECOGNITION_UNAVAILABLE);
  return result;
 }
 return {
  prepare:async(publication:string,requestId:string,kind:'portrait'|'bike',bytes:Uint8Array):Promise<RecognitionPhoto>=>{
   const result=await post({action:'upload',publication,request:requestId,kind,image:recognitionBase64(bytes)});
   if(!result.media)throw new Error(RECOGNITION_UNAVAILABLE);return result.media;
  },
  read:async(publication:string,recognition:string,media:string):Promise<RecognitionLink>=>{
   const result=await post({action:'read',publication,recognition,media});
   if(!result.photo)throw new Error(RECOGNITION_UNAVAILABLE);return result.photo;
  },
 };
}
