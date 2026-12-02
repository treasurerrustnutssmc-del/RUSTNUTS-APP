import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ParticipationDeclaration, ParticipationRole } from './participationContract';
import { acknowledgementLabels, participationProblem, participationSections, TERMS_VERSION } from './rideParticipation';

const adult = (role: ParticipationRole = 'adult_rider'): ParticipationDeclaration => ({
  role, ageBand: 'adult', seat: role === 'adult_rider' ? null : 'pillion',
  participantName: 'Alex Example', signerName: 'Alex Example', guardianRelationship: '', contact: '',
  acknowledgements: ['risks', 'own_choices', 'own_conduct', 'signature'],
});
const guardian = (): ParticipationDeclaration => ({
  ...adult(), role: 'guardian', ageBand: '8_to_17', seat: 'pillion', participantName: 'Lee Example',
  guardianRelationship: 'Parent', acknowledgements: ['risks', 'own_choices', 'guardian_permission', 'child_assent', 'signature'],
});

test('each adult signs only for themselves, for a selected lawful role and seat', () => {
  assert.equal(participationProblem(adult()), null);
  assert.equal(participationProblem(adult('adult_pillion')), null);
  assert.equal(participationProblem({...adult('adult_pillion'), seat:'sidecar'}), null);
  for (const change of [{signerName:'Another adult'}, {ageBand:'8_to_17' as const}, {seat:'pillion' as const}, {participantName:' '}, {guardianRelationship:'Parent'}])
    assert.ok(participationProblem({...adult(), ...change}));
  assert.ok(participationProblem({...adult('adult_pillion'), seat:null}));
});

test('guardian authority, named child, age, seat and assent all affect acceptance', () => {
  assert.equal(participationProblem(guardian()), null);
  assert.equal(participationProblem({...guardian(), ageBand:'under_8', seat:'sidecar'}), null);
  for (const change of [{guardianRelationship:' '}, {signerName:''}, {participantName:''}, {ageBand:'adult' as const}, {ageBand:'under_8' as const}, {seat:null}])
    assert.ok(participationProblem({...guardian(), ...change}));
  assert.match(participationProblem({...guardian(), ageBand:'under_8'})!, /sidecar/i);
});

test('each acknowledgement for the actual role is required once, with no stale or unknown keys', () => {
  for (const form of [adult(), adult('adult_pillion'), guardian()]) {
    assert.deepEqual(acknowledgementLabels(form.role).map(item => item.key).sort(), [...form.acknowledgements].sort());
    for (const key of form.acknowledgements)
      assert.ok(participationProblem({...form, acknowledgements:form.acknowledgements.filter(k => k !== key)}));
    assert.ok(participationProblem({...form, acknowledgements:[...form.acknowledgements, 'extra']}));
    assert.ok(participationProblem({...form, acknowledgements:[...form.acknowledgements, 'risks']}));
  }
});

test('accepts an optional phone number and limits the private fields', () => {
  assert.equal(participationProblem({...adult(), contact:'+61 412 345 678'}), null);
  for (const change of [{contact:'see my medical record'}, {contact:'123'}, {contact:'789012345678901234567890123456789012'}, {participantName:'a'.repeat(121)}, {participantName:'A\nB'}, {signerName:'a'.repeat(121)}])
    assert.ok(participationProblem({...adult(), ...change}));
  assert.ok(participationProblem({...guardian(), guardianRelationship:'x'.repeat(81)}));
});

test('versioned text includes event risks, choices, rights and the correct words for each role and seat', () => {
  assert.match(TERMS_VERSION, /\d/);
  const wording = (form: ParticipationDeclaration) => participationSections(form.role, form.seat).map(s => s.text).join(' ');
  const rider = wording(adult());
  for (const words of [/injury/i, /death/i, /road rules/i, /regroup/i, /report/i, /000/, /law/i, /my own/i]) assert.match(rider, words);
  const minor = wording(guardian());
  assert.match(minor, /child keeps/i);
  assert.match(minor, /both feet/i);
  assert.match(wording({...guardian(), seat:'sidecar'}), /designed to carry/i);
  assert.doesNotMatch(wording({...guardian(), seat:'sidecar'}), /both feet/i);
  assert.match(wording(adult('adult_pillion')), /passenger/i);
});

test('optional bike and emergency details preserve old records and enforce one usable contact', () => {
  assert.equal(participationProblem(adult()), null, 'earlier declarations have no safety fields');
  assert.equal(participationProblem({...adult(), bikeRegistration:'DEMO 123', emergencyName:'Casey Example', emergencyPhone:'(03) 9000 0000'}), null);
  assert.equal(participationProblem({...guardian(), emergencyName:'Alex Example', emergencyPhone:'0400 000 000'}), null);
  assert.ok(participationProblem({...adult(), bikeRegistration:'a'.repeat(13)}));
  assert.ok(participationProblem({...adult(), bikeRegistration:'A\nB'}));
  assert.ok(participationProblem({...adult('adult_pillion'), bikeRegistration:'DEMO 123'}));
  for (const change of [{emergencyPhone:'0439 000 000'}, {emergencyName:'Casey'}, {emergencyName:'Casey',emergencyPhone:'not a phone'}, {emergencyName:'x'.repeat(121), emergencyPhone:'0411000000'}])
    assert.ok(participationProblem({...guardian(), ...change}));
});

test('sidecar seating and child assent cover safety, ability and non-verbal refusal', () => {
  const form = guardian();
  const wording = participationSections(form.role, 'sidecar').map(s => s.text).join(' ');
  assert.match(wording, /sit safely/);
  assert.match(wording, /distress/);
  const assent = acknowledgementLabels('guardian').find(s => s.key === 'child_assent')!.label;
  assert.match(assent, /age and ability/);
  assert.match(assent, /decline|unwilling/);
});
