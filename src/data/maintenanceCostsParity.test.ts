import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {join} from 'node:path';
import {fixtureData,parityToday,type ParityCase} from './parityFixture.testkit';import {maintenanceCostsParityAnswer} from './maintenanceCostsParity.testkit';
const cases=JSON.parse(readFileSync(join(process.cwd(),'docs/superpowers/specs/maintenanceCosts-parity-fragment.json'),'utf8')) as ParityCase[];
for(const c of cases)test(c.name,async()=>{const today=parityToday();const answer=await maintenanceCostsParityAnswer(c,fixtureData(c.without??[],today,c),today);assert.equal(answer,c.allowed?null:c.refusal);});
