import assert from 'node:assert/strict';import test from 'node:test';import {readFileSync} from 'node:fs';
import {lostPropertyParityAnswer} from './lostPropertyParity.testkit';import {fixtureData,type ParityCase} from './parityFixture.testkit';
const cases=JSON.parse(readFileSync(new URL('../../supabase/tests/lostPropertyParityCases.json',import.meta.url),'utf8')) as ParityCase[];
for(const c of cases)test(c.name,async()=>{const answer=await lostPropertyParityAnswer(c,fixtureData([],'2026-12-03',c));assert.equal(answer,c.allowed?null:c.refusal);});
