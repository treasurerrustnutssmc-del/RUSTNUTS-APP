import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { availabilityParityAnswer } from './availabilityParity.testkit';
import { fixtureData,type ParityCase } from './parityFixture.testkit';
const cases=JSON.parse(readFileSync(new URL('../../docs/superpowers/availability-parity-cases.json',import.meta.url),'utf8')) as ParityCase[];
for(const c of cases)test(c.name,async()=>{
 const answer=await availabilityParityAnswer(c,fixtureData([],'2026-12-03',c),'2026-12-03');assert.equal(answer===null,c.allowed,answer??'allowed');
});
