import assert from 'node:assert/strict';
import test from 'node:test';
import { createGuestHostRecognitionApi } from './guestHostRecognitionApi';
import { createDemoRecognition } from './guestHostRecognitionDemo';
import type { Member } from '../domain/types';
const host={id:'host',status:'full',approval:'approved'} as Member, organiser={...host,id:'organiser'},stranger={...host,id:'stranger'};
const segment=(m:number,b:number[])=>[255,m,0,b.length+2,...b];
const bytes=new Uint8Array([255,216,...segment(0xc0,[8,0,60,0,80,1,1,17,0]),...segment(0xdb,[0,...Array(64).fill(1)]),
 ...segment(0xc4,[0,1,...Array(15).fill(0),0]),...segment(0xda,[1,1,0,0,63,0]),1,255,217]);
test('member upload sends bearer only in authorization and stable request in bounded body',async()=>{
 let url='',options:RequestInit|undefined;
 const api=createGuestHostRecognitionApi('https://example.invalid',async()=> 'member-jwt',async(u,o)=>{url=String(u);options=o;return Response.json({ok:true,media:{id:'photo',width:80,height:60}});});
 assert.deepEqual(await api.prepare('publication','request','portrait',bytes),{id:'photo',width:80,height:60});
 assert.equal(url,'https://example.invalid/functions/v1/guest-meetup-photo');
 assert.equal(JSON.stringify(options?.body).includes('member-jwt'),false);
 assert.equal((options?.headers as Record<string,string>).Authorization,'Bearer member-jwt');
 assert.equal(JSON.parse(String(options?.body)).request,'request');
});
test('demo consent, exact approval and replacement never alter parent meetup and revoked photos stay revoked',async()=>{
 let current=true; const parent={id:'publication',rideId:'ride',hostId:'host',current:true,approved:true};
 const demo=createDemoRecognition({now:()=>1000,parent:async()=>({...parent,current}),parents:()=>[parent],organiser:(me)=>me?.id==='organiser',memberExists:id=>[host.id,organiser.id,stranger.id].includes(id)});
 const p=await demo.prepare(host,'publication','p','portrait',bytes),b=await demo.prepare(host,'publication','b','bike',bytes);
 await assert.rejects(()=>demo.propose(host,'publication','r',p.id,b.id,'Blue bike',false));
 await demo.propose(host,'publication','r',p.id,b.id,'Blue bike',true);
 assert.equal(await demo.published('publication'),undefined);
 await assert.rejects(()=>demo.approve(stranger,'publication','r')); await demo.approve(organiser,'publication','r');
 assert.equal((await demo.published('publication'))?.description,'Blue bike');
 assert.ok((await demo.guestPhoto('publication','r','p')).url.startsWith('data:image/jpeg;base64,'));
 await assert.rejects(()=>demo.propose(host,'publication','r',p.id,b.id,'Changed',true));
 const p2=await demo.prepare(host,'publication','p2','portrait',bytes),b2=await demo.prepare(host,'publication','b2','bike',bytes);
 await demo.propose(host,'publication','r2',p2.id,b2.id,'Red bike',true);
 assert.equal(parent.approved,true);assert.equal(await demo.published('publication'),undefined);
 await assert.rejects(()=>demo.guestPhoto('publication','r','p'));
 await demo.approve(organiser,'publication','r2');current=false;
 assert.equal(await demo.published('publication'),undefined);current=true;
 assert.equal(await demo.published('publication'),undefined,'no revival');
});
