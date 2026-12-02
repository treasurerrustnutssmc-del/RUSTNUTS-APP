import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { forFamily } from './familyData';
import { DEMO_DATA as data, STORY_NOW } from './demoStory.testkit';
import type { ParticipationDeclaration } from '../domain/participationContract';
import { acknowledgementLabels, participationSections, TERMS_VERSION } from '../domain/rideParticipation';
import * as service from './rideParticipationApiDemo';

const guest = { data, me: null };
const desk = { data, me: data.members.find(m => m.id === 'm-torque')! };
const rider: ParticipationDeclaration = {
  role: 'adult_rider', ageBand: 'adult', seat: null, participantName: 'Alex', signerName: 'Alex',
  guardianRelationship: '', contact: '', acknowledgements: acknowledgementLabels('adult_rider').map(a => a.key),
};

test('a shared phone can record distinct signers, a retry returns one acceptance, and reservations stay separate', () => {
  const store = service.createParticipationDemo(STORY_NOW);
  const [ride] = store.list(undefined, guest);
  assert.equal(ride.rideId, 'r-6');
  const count = data.charitySignups!.length;
  const first = store.submit(ride.rideId, ride.version, 'first', rider, guest);
  assert.deepEqual(store.submit(ride.rideId, ride.version, 'first', rider, guest), first);
  assert.deepEqual(store.receipt(ride.rideId, ride.version, 'first'), first);
  assert.equal(store.receipt('other ride', ride.version, 'first'), null);
  assert.throws(() => store.submit(ride.rideId, ride.version, 'first', { ...rider, participantName: 'Jo', signerName:'Jo' }, guest));
  store.submit(ride.rideId, ride.version, 'second', { ...rider, participantName:'Jo', signerName:'Jo' }, guest);
  assert.equal(store.desk('r-6', desk).records.length, 2);
  assert.equal(data.charitySignups!.length, count);
  assert.deepEqual(store.evidence(ride.rideId, first.reference, desk).sections, participationSections('adult_rider', null));
  assert.throws(() => store.evidence(ride.rideId, first.reference, guest));
  assert.throws(() => store.setForm(ride.rideId, ride.version,true,'',desk,STORY_NOW,'old version'));
  assert.throws(() => store.desk('r-6', guest));
  assert.throws(() => store.setForm('r-6', ride.version, false, '', guest));
  store.setForm('r-6', ride.version, false, '', desk);
  assert.equal(store.list(undefined, guest).length, 0);
  assert.deepEqual(store.submit(ride.rideId, ride.version, 'first', rider, guest), first);
  assert.throws(() => store.submit(ride.rideId, ride.version, 'third', rider, guest));
});

test('a retry cannot silently drop optional contact information', () => {
  const store = service.createParticipationDemo(STORY_NOW);
  const [event] = store.list(undefined, guest);
  store.submit(event.rideId, event.version, 'private-fields', { ...rider, emergencyName:'Sample', emergencyPhone:'0400000000' }, guest);
  assert.throws(() => store.submit(event.rideId, event.version, 'private-fields', rider, guest));
});

test('a past desk remains reachable when the member calendar no longer includes its ride', () => {
  const store = service.createParticipationDemo(STORY_NOW);
  const event = store.list('r-6', guest)[0];
  store.submit(event.rideId, event.version, 'past', rider, guest);
  const nextYear = new Date('2028-03-01T12:00:00Z');
  const cold = { ...desk, data:{ ...data, rides:[], charityRides:[] } };
  const history = store.history(cold, undefined, nextYear);
  assert.deepEqual(history.rides, [{ rideId:event.rideId, title:event.title, startsAt:event.startsAt }]);
  const record = store.desk(history.rides[0].rideId,cold,undefined,nextYear);
  assert.equal(record.ride.title,event.title);
  assert.equal(record.ride.mayOpen,false);
  assert.equal(record.records[0].participantName,rider.participantName);
  assert.deepEqual(store.history({...cold, me:data.members.find(m=>m.id==='m-kerry')!},undefined,nextYear).rides, []);
  assert.throws(()=>store.desk(event.rideId,{...cold,me:null},undefined,nextYear));
});

test('public event visibility requires both a publishable ride and guest sign-ups, and snapshots expire on changes', () => {
  const store = service.createParticipationDemo(STORY_NOW);
  const [ride] = store.list(undefined, guest);
  const hidden = { data: { ...data, rides: data.rides.map(r => r.id === ride.rideId ? {...r, source:'app' as const, website:false} : r) }, me: null };
  const family = data.members.find(m => m.status === 'family' && m.approval === 'approved')!;
  assert.equal(store.list(ride.rideId, { data:forFamily(data,family),me:family }).length,1);
  assert.deepEqual(store.list(ride.rideId, { data:forFamily(hidden.data,family),me:family }),[]);
  assert.deepEqual(store.list(ride.rideId, hidden), []);
  assert.throws(() => store.submit(ride.rideId, ride.version, 'ineligible', rider, hidden));
  assert.equal(store.list(ride.rideId, { ...hidden, me:desk.me }).length, 1);
  const moved = { ...guest, data: { ...data, rides: data.rides.map(r => r.id === ride.rideId ? {...r, title:'Different event'} : r) } };
  assert.deepEqual(store.list(ride.rideId, moved), []);
  assert.throws(() => store.submit(ride.rideId, ride.version, 'changed', rider, moved));
});

test('archived database terms match every app declaration and acknowledgement verbatim', () => {
  const sql = readFileSync('supabase/migrations/20271080000000_ride_participation.sql', 'utf8');
  const archive = JSON.parse(sql.split('$archive$')[1]);
  assert.equal(archive.version, TERMS_VERSION);
  for (const role of ['adult_rider', 'adult_pillion', 'guardian'] as const) {
    for (const seat of role === 'adult_rider' ? [null] : ['pillion','sidecar'] as const) {
      assert.deepEqual(archive.forms[role + '/' + (seat ?? 'none')], {
        sections: participationSections(role, seat), acknowledgements: acknowledgementLabels(role),
      });
    }
  }
});
