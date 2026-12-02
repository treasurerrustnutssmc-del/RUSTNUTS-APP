import assert from 'node:assert/strict';
import test from 'node:test';
import { guestRecognitionEndpoint, readRecognitionBody, type RecognitionEndpointDeps } from '../../supabase/functions/_shared/guestRecognitionEndpoint';
import { guestPassEndpoint } from '../../supabase/functions/_shared/guestPassEndpoint';
const id='10000000-0000-0000-0000-000000000001';
const segment=(m:number,b:number[])=>[255,m,(b.length+2)>>8,(b.length+2)&255,...b];
const image=new Uint8Array([255,216,...segment(0xe1,[71,80,83]),...segment(0xc0,[8,0,60,0,80,1,1,17,0]),...segment(0xdb,[0,...Array(64).fill(1)]),
 ...segment(0xc4,[0,1,...Array(15).fill(0),0]),...segment(0xda,[1,1,0,0,63,0]),1,2,255,217]);
const raw={action:'upload',publication:id,request:id,kind:'portrait',image:Buffer.from(image).toString('base64')};
function deps():RecognitionEndpointDeps { return {userId:async()=>id,hash:async()=> 'a'.repeat(64),
 rpc:async(name)=>({data:name==='prepare_guest_meetup_media'?{id,path:id+'.jpg',ready:false,width:80,height:60}:null,error:null}),
 memberRpc:async()=>({data:id+'.jpg',error:null}),upload:async()=>{},sign:async()=> 'https://private.invalid/signed',abandon:async()=>{},now:()=>0}; }
test('upload verifies member and strips metadata before immutable upload',async()=>{
 let written:Uint8Array|undefined; let finalised=false;
 const ports=deps(); ports.upload=async(path,bytes)=>{ assert.equal(path,id+'.jpg');written=bytes; };
 ports.rpc=async(name,args)=>{ if(name==='finish_guest_meetup_media')finalised=true; return {data:name==='prepare_guest_meetup_media'?{id,path:id+'.jpg',ready:false,width:80,height:60}:null,error:null}; };
 const result=await guestRecognitionEndpoint(raw,ports);
 assert.equal(result.status,200); assert.equal(finalised,true); assert.ok(written); assert.equal(written.includes(71),false);
 assert.equal(JSON.stringify(result).includes('.jpg'),false);
 assert.equal((await guestRecognitionEndpoint(raw,{...deps(),userId:async()=>null})).status,403);
});
test('invalid image never uploads; finalisation refusal queues abandonment; exact completed retry skips upload',async()=>{
 let uploads=0,abandoned=0; const ports=deps(); ports.upload=async()=>{uploads++;};ports.abandon=async()=>{abandoned++;};
 assert.equal((await guestRecognitionEndpoint({...raw,image:'AAAA'},ports)).status,400);assert.equal(uploads,0);
 ports.rpc=async(name)=>({data:name==='prepare_guest_meetup_media'?{id,path:id+'.jpg',ready:false,width:80,height:60}:null,error:name==='finish_guest_meetup_media'?{message:'These guest photos are unavailable. Refresh and try again.',code:'P0001'}:null,status:400});
 assert.equal((await guestRecognitionEndpoint(raw,ports)).status,503);assert.equal(abandoned,1);
 ports.rpc=async()=>({data:{id,path:id+'.jpg',ready:true,width:80,height:60},error:null});
 assert.equal((await guestRecognitionEndpoint(raw,ports)).status,200);assert.equal(uploads,1);
});
test('member preview signs only checked server paths and expires in sixty seconds',async()=>{
 const result=await guestRecognitionEndpoint({action:'read',publication:id,recognition:id,media:id},deps());
 assert.equal(result.status,200); assert.deepEqual(result.body,{ok:true,photo:{url:'https://private.invalid/signed',expiresAt:'1970-01-01T00:01:00.000Z'}});
 assert.equal((await guestRecognitionEndpoint({action:'read',publication:id,recognition:id,media:id},{...deps(),memberRpc:async()=>({data:'other-bucket/private.jpg',error:null})})).status,503);
});
test('guest link requires capability check and never forwards bearer or client storage path',async()=>{
 let received:unknown; const result=await guestPassEndpoint('photo',{ride:id,token:'c'.repeat(64),publication:id,recognition:id,media:id,path:'ignore'},
 {hash:async()=> 'd'.repeat(64),rpc:async(name,args)=>{assert.equal(name,'guest_meetup_recognition_media');received=args;return {data:id+'.jpg',error:null};},signPhoto:async()=> 'https://private.invalid/signed',now:()=>0});
 assert.equal(result.status,200);assert.equal(JSON.stringify(received).includes('c'.repeat(64)),false);assert.equal(JSON.stringify(received).includes('ignore'),false);
 assert.equal((await guestPassEndpoint('photo',{ride:id,token:'c'.repeat(64),publication:id,recognition:id,media:id},
 {hash:async()=>'',rpc:async()=>({data:null,error:{message:'These guest photos are unavailable. Refresh and try again.'}}),signPhoto:async()=>{throw new Error('must not sign');}})).status,400);
});
test('raw upload reader caps bytes before parse with absent or false content-length',async()=>{
 assert.deepEqual(await readRecognitionBody(new Request('https://x.invalid',{method:'POST',body:JSON.stringify(raw)})),raw);
 assert.equal(await readRecognitionBody(new Request('https://x.invalid',{method:'POST',body:'x'.repeat(2_810_001)})),null);
});

test('member and guest signing reauthorise after awaited URL generation and discard revoked or changed paths',async()=>{
 for(const mismatch of [false,true]){
  let signed=false;const ports=deps();
  ports.sign=async()=>{await Promise.resolve();signed=true;return 'https://private.invalid/signed';};
  ports.memberRpc=async()=>signed ? {data:mismatch?'20000000-0000-0000-0000-000000000002.jpg':null,error:mismatch?null:{message:'revoked'}} : {data:id+'.jpg',error:null};
  assert.notEqual((await guestRecognitionEndpoint({action:'read',publication:id,recognition:id,media:id},ports)).status,200);
  signed=false;
  const out=await guestPassEndpoint('photo',{ride:id,token:'a'.repeat(64),publication:id,recognition:id,media:id},{
   hash:async()=> 'b'.repeat(64),rpc:async()=>signed ? {data:mismatch?'20000000-0000-0000-0000-000000000002.jpg':null,error:mismatch?null:{message:'These guest photos are unavailable. Refresh and try again.'}} : {data:id+'.jpg',error:null},
   signPhoto:async()=>{await Promise.resolve();signed=true;return 'https://private.invalid/signed';},
  });
  assert.notEqual(out.status,200);assert.equal(JSON.stringify(out).includes('https://private.invalid/signed'),false);
 }
});
test('ambiguous finish errors preserve completed uploads for exact retry',async()=>{
 let ready=false,abandoned=0;
 const ports=deps();ports.abandon=async()=>{abandoned++;};
 ports.rpc=async(name)=> {
  if(name==='prepare_guest_meetup_media')return {data:{id,path:id+'.jpg',ready,width:80,height:60},error:null,status:200};
  ready=true;return {data:null,error:{message:'gateway response lost',code:'FETCH_ERROR'},status:503};
 };
 assert.equal((await guestRecognitionEndpoint(raw,ports)).status,503);assert.equal(abandoned,0);
 assert.equal((await guestRecognitionEndpoint(raw,ports)).status,200);assert.equal(abandoned,0);
});
