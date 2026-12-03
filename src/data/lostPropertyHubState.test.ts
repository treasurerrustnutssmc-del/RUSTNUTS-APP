import assert from 'node:assert/strict';
import test from 'node:test';
import {planningClub,who} from '../domain/planning.testkit';
import {createLostPropertyHub} from './lostPropertyHubState';
const now=new Date('2026-12-03T00:00:00Z');
test('confirmed account erasure clears only original owner, including source receipts and late writes',async()=>{
 const hub=createLostPropertyHub(()=>now);const data=planningClub();const ctx={me:who(data,'rider'),data,blocks:[],reports:[],now:now.toISOString()};
 const a={requestId:'req',id:'notice',rideId:'r-west',revision:0,action:'post' as const,kind:'found' as const,description:'Glove'};
 const api=hub.demo().api(()=>ctx,()=>true);await api.change(a);
 const own=hub.requests('live','rider','r-west'),other=hub.requests('live','sec','r-west');
 await assert.rejects(own.submit(a,()=>true,async()=>{throw Error('offline');}));await assert.rejects(other.submit(a,()=>true,async()=>{throw Error('offline');}));
 hub.eraseAccount('rider');assert.equal(own.pending(),null);assert.equal(other.pending()?.requestId,'req');assert.equal(hub.state.notices.length,0);
 await assert.rejects(api.receipt('req'));await assert.rejects(api.change({...a,requestId:'late'}));
 assert.equal(hub.requests('live','rider','r-west').pending(),null);
});
