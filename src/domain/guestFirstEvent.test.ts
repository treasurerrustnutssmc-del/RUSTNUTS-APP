import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GuestPassState } from './guestEventPass';
import { guestFirstEventChecklist } from './guestFirstEvent';

const now = '2026-12-03T00:00:00.000Z';
const pass = (): GuestPassState => ({ reference:'receipt',rideId:'ride',expiresAt:'2026-12-20T00:00:00.000Z',
  booking:{status:'reserved',riding:true,pillion:false,guests:0,partySize:1,job:null},eventStatus:'on',
  event:{rideId:'ride',title:'Charity ride',startsAt:'2026-12-10T00:00:00.000Z',endsAt:null,closesOn:null,allDay:false,location:'Meet here',cause:'Cause',about:'',jobs:[],places:null,placesLeft:null,status:'on',bookingOpen:true,declarationAvailable:true},
  meetups:[],meetup:null });

test('rider sees separate declaration, payment and arrival checks with optional meeting',()=>{
  const rows=guestFirstEventChecklist(pass(),now);
  assert.deepEqual(rows.map(r=>r.id),['details','declaration','payment','meetup','arrival']);
  assert.equal(rows.find(r=>r.id==='declaration')?.action,'declaration');
  assert.equal(rows.find(r=>r.id==='payment')?.action,'contact');
  assert.match(rows.find(r=>r.id==='meetup')!.body,/optional/i);
  assert.ok(rows.every(r=>!('completed' in r)));
});
test('helper checklist does not request a rider declaration',()=>{
  const s=pass();s.booking.riding=false;s.booking.job='BBQ';
  assert.ok(!guestFirstEventChecklist(s,now).some(r=>r.id==='declaration'));
});
test('unpublished declaration directs rider to organiser without a broken action',()=>{
  const s=pass();s.event!.declarationAvailable=false;
  assert.equal(guestFirstEventChecklist(s,now).find(r=>r.id==='declaration')?.action,'contact');
});
test('joined meeting is acknowledged only if it still appears in current approved meetings',()=>{
  const s=pass();s.meetup={id:'meet',status:'joined',displayName:'Rider',people:1};
  const missing=guestFirstEventChecklist(s,now).find(r=>r.id==='meetup')!;
  assert.match(missing.body,/unavailable/i);
  s.meetups=[{id:'meet',hostName:'Host',place:'Place',departsAt:'2026-12-10T00:00:00Z',contactText:''}];
  assert.match(guestFirstEventChecklist(s,now).find(r=>r.id==='meetup')!.body,/chosen/i);
  s.meetup.status='unavailable';
  assert.match(guestFirstEventChecklist(s,now).find(r=>r.id==='meetup')!.body,/unavailable/i);
});
test('closed, removed, withdrawn, mismatched and expired passes never offer travel steps',()=>{
  const variations:((s:GuestPassState)=>void)[]=[
    s=>{s.booking.status='removed';},s=>{s.event=null;},s=>{s.event!.rideId='other';},
    s=>{s.expiresAt=now;},s=>{s.expiresAt='invalid';},
    ...(['cancelled','postponed','finished','unavailable'] as const).map(status=>(s:GuestPassState)=>{s.eventStatus=status;}),
    ...(['cancelled','postponed','finished'] as const).map(status=>(s:GuestPassState)=>{s.event!.status=status;})
  ];
  for(const change of variations){const s=pass();change(s);assert.deepEqual(guestFirstEventChecklist(s,now),[]);}
  assert.deepEqual(guestFirstEventChecklist(null,now),[]);
  assert.deepEqual(guestFirstEventChecklist(pass(),'invalid'),[]);
});
