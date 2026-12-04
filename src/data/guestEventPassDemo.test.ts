import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { club, member, ride } from '../domain/stage4.testkit';
import { createDemoGuestPass } from './guestEventPassDemo';
import { GuestPassRefusal } from './guestEventPassApi';
import { bookGuestPlace } from './charityActions';
import type { RideInOffer } from '../domain/rideInTogether';
const now = '2026-11-01T00:00:00Z';
const input = { name: 'PRIVATE', email: 'guest@example.invalid', phone: 'PRIVATE', riding: true, pillion: true, guests: 0, guestNames: '', job: null, notes: 'PRIVATE' };
test('demo uses existing atomic booking rules, exact replay, current publication and own RSVP only', async () => {
  let data = club({ rides: [ride('event')], charityRides: [{ rideId: 'event', cause: 'Public cause', about: '', closesOn: null, jobs: [], places: 2, website: true, updatedBy: 'sec', updatedAt: now }] });
  const offer = { id: 'offer', hostId: 'rider', place: 'Public station', departsAt: '2026-11-07T20:00:00Z', cancelledAt: null, guests: [] };
  const hash = async (text: string) => createHash('sha256').update(text).digest('hex');
  const api = createDemoGuestPass({ data: () => data, now: () => now, hash, offers: async () => [offer],
    book: async (id, form) => { data = bookGuestPlace({ data, me: null, today: '2026-11-01', now }, id, form); return data.websiteSignups!.at(-1)!.id; } });
  const credential = { version: 1 as const, rideId: 'event', requestId: 'request', token: 'a'.repeat(64), payloadFingerprint: await hash(JSON.stringify(input)) };
  const [first, second] = await Promise.all([api.book(credential, input), api.book(credential, input)]);
  assert.deepEqual(first, second);
  assert.equal(data.websiteSignups!.length, 1);
  await assert.rejects(api.book({ ...credential, token: 'b'.repeat(64) }, input),
    error => error instanceof GuestPassRefusal && error.message === 'That booking request cannot be reused.');
  assert.equal(await api.state({ ...credential, token: 'b'.repeat(64) }), null);
  await api.propose(member('rider'), 'event', offer, 'pub', 'Host', 'At the sign');
  assert.deepEqual((await api.state(credential))!.meetups, []);
  await assert.rejects(api.approve(member('rider'), 'event', 'pub'), /Only the charity organisers/);
  await api.approve(member('sec'), 'event', 'pub');
  assert.equal((await api.state(credential))!.meetups.length, 1);
  await api.join(credential, 'pub', true, 'Visitor', 2);
  assert.equal((await api.state(credential))!.meetup!.people, 2);
  await assert.rejects(api.join(credential, 'pub', true, 'Visitor', 3), /party size/);
  assert.equal(JSON.stringify(await api.state(credential)).includes('PRIVATE'), false);
  await api.withdraw(member('rider'), 'event', 'pub');
  assert.equal((await api.state(credential))!.meetup!.status, 'unavailable');
  assert.equal(JSON.stringify(await api.state(credential)).includes('Public station'), false);
  data = { ...data, websiteSignups: [] };
  assert.equal((await api.state(credential))!.booking.status, 'removed');
});

test('demo permanently invalidates host photos on source changes, including invalid passes and unobserved off/on transitions', async () => {
  let data = club({ rides: [ride('event')], charityRides: [{ rideId: 'event', cause: 'Public cause', about: '', closesOn: null, jobs: [], places: 2, website: true, updatedBy: 'sec', updatedAt: now }] });
  const offer: RideInOffer = { id: 'offer', hostId: 'rider', place: 'Public station', departsAt: '2026-11-07T20:00:00Z', cancelledAt: null, guests: [] };
  const api = createDemoGuestPass({ data: () => data, now: () => now, hash: async s => s, offers: async () => [offer], book: async () => 'unused' });
  const segment=(m:number,b:number[])=>[255,m,0,b.length+2,...b];
  const bytes=new Uint8Array([255,216,...segment(0xc0,[8,0,60,0,80,1,1,17,0]),...segment(0xdb,[0,...Array(64).fill(1)]),...segment(0xc4,[0,1,...Array(15).fill(0),0]),...segment(0xda,[1,1,0,0,63,0]),1,255,217]);
  await api.propose(member('rider'),'event',offer,'pub','Host','');await api.approve(member('sec'),'event','pub');
  for (let scenario=0;scenario<4;scenario++) {
    const p='portrait'+scenario,b='bike'+scenario,r='recognition'+scenario;
    await api.recognition.prepare(member('rider'),'pub',p,'portrait',bytes);await api.recognition.prepare(member('rider'),'pub',b,'bike',bytes);
    await api.recognition.propose(member('rider'),'pub',r,p,b,'Blue bike',true);await api.recognition.approve(member('sec'),'pub',r);
    assert.ok(await api.recognition.published('pub'));
    if(scenario===0){offer.cancelledAt=now;await api.review(member('rider'),'event');offer.cancelledAt=null;}
    else {
      const previous=data;
      data=scenario===1?{...data,rideCalls:[{rideId:'event',state:'off',reason:'Fixture',newDay:null,calledBy:null,calledAt:now}]}:scenario===2?{...data,charityRides:data.charityRides!.map(c=>({...c,website:false}))}:{...data,members:data.members.map(m=>m.id==='rider'?{...m,approval:'suspended' as const}:m)};
      if(scenario===1)await api.state({version:1,rideId:'event',requestId:'invalid',token:'invalid',payloadFingerprint:''});
      else api.sourceChanged(); // Provider observes source changes even with no guest photo read.
      data=previous;api.sourceChanged();
    }
    assert.equal(await api.recognition.published('pub'),undefined,'restoring eligibility does not resurrect earlier consented images');
    await assert.rejects(()=>api.recognition.approve(member('sec'),'pub',r));
  }
});

test('demo preserves first text and photo approvers and never revives their withdrawn photo version after deletion', async () => {
  for (const removed of ['sec','tre']) {
    let data=club({rides:[ride('event')],charityRides:[{rideId:'event',cause:'Fixture',about:'',closesOn:null,jobs:[],places:2,website:true,updatedBy:'sec',updatedAt:now}]});
    const original=data;
    const offer:RideInOffer={id:'offer',hostId:'rider',place:'Station',departsAt:'2026-11-07T20:00:00Z',cancelledAt:null,guests:[]};
    const api=createDemoGuestPass({data:()=>data,now:()=>now,hash:async s=>s,offers:async()=>[offer],book:async()=>'unused'});
    const segment=(m:number,b:number[])=>[255,m,0,b.length+2,...b];
    const bytes=new Uint8Array([255,216,...segment(0xc0,[8,0,60,0,80,1,1,17,0]),...segment(0xdb,[0,...Array(64).fill(1)]),...segment(0xc4,[0,1,...Array(15).fill(0),0]),...segment(0xda,[1,1,0,0,63,0]),1,255,217]);
    await api.propose(member('rider'),'event',offer,'pub','Host','');
    await api.approve(member('sec'),'event','pub');await api.approve(member('tre'),'event','pub');
    await api.recognition.prepare(member('rider'),'pub','p','portrait',bytes);await api.recognition.prepare(member('rider'),'pub','b','bike',bytes);
    await api.recognition.propose(member('rider'),'pub','r','p','b','Blue bike',true);
    await api.recognition.approve(member('tre'),'pub','r');await api.recognition.approve(member('sec'),'pub','r');
    data={...data,members:data.members.filter(m=>m.id!==removed)};api.sourceChanged();
    assert.equal(await api.recognition.published('pub'),undefined,'removing either original approver withdraws photos');
    if(removed==='tre')assert.equal((await api.review(member('sec'),'event'))[0].status,'approved','photo approver removal preserves separately approved text');
    data=original;api.sourceChanged();await api.approve(member('sec'),'event','pub');
    assert.equal(await api.recognition.published('pub'),undefined,'restoration and text reapproval do not revive photos');
    await assert.rejects(()=>api.recognition.approve(member('tre'),'pub','r'));
  }
});
