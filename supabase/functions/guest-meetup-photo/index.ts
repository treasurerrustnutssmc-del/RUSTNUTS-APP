// Signed-in host preparation/review. No public object access and no image bytes/URLs in logs.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { guestRecognitionEndpoint, readRecognitionBody } from '../_shared/guestRecognitionEndpoint.ts';
import { RECOGNITION_BUCKET, RECOGNITION_URL_SECONDS } from '../_shared/guestRecognition.ts';
const RECOGNITION_CORS={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, x-client-info, apikey, content-type','access-control-allow-methods':'POST, OPTIONS','cache-control':'no-store'};
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:RECOGNITION_CORS});
 if(req.method!=='POST')return Response.json({error:'POST a guest photo request.'},{status:405,headers:RECOGNITION_CORS});
 const member=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')??''}},auth:{persistSession:false}});
 const admin=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const digest=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes))),b=>b.toString(16).padStart(2,'0')).join('');
 const result=await guestRecognitionEndpoint(await readRecognitionBody(req),{
  userId:async()=> (await member.auth.getUser()).data.user?.id??null,hash:digest,
  rpc:async(name,args)=>{const r=await admin.rpc(name,args);return {data:r.data,error:r.error,status:r.status};},
  memberRpc:async(name,args)=>{const r=await member.rpc(name,args);return {data:r.data,error:r.error};},
  upload:async(path,bytes,hash)=>{
   const r=await admin.storage.from(RECOGNITION_BUCKET).upload(path,bytes,{contentType:'image/jpeg',cacheControl:'0',upsert:false});
   if(!r.error)return;
   // A concurrent retry may have uploaded first. Only exactly matching sanitised bytes are safe.
   if(String(r.error.statusCode)!=='409' && r.error.message!=='The resource already exists')throw new Error();
   const existing=await admin.storage.from(RECOGNITION_BUCKET).download(path);
   if(existing.error||!existing.data||await digest(new Uint8Array(await existing.data.arrayBuffer()))!==hash)throw new Error();
  },
  abandon:async(media,host)=>{const r=await admin.rpc('abandon_guest_meetup_media',{p_media:media,p_host:host});if(r.error)throw new Error();},
  sign:async(path)=>{const r=await admin.storage.from(RECOGNITION_BUCKET).createSignedUrl(path,RECOGNITION_URL_SECONDS);if(r.error||!r.data)throw new Error();return r.data.signedUrl;},
 });
 return Response.json(result.body,{status:result.status,headers:RECOGNITION_CORS});
});
