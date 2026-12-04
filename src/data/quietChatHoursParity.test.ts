import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {quietChatHoursParityAnswer} from './quietChatHoursParity.testkit';
import {fixtureData,type ParityCase} from './parityFixture.testkit';
const cases=JSON.parse(readFileSync('docs/superpowers/quietChatHours-parity-cases.json','utf8')) as ParityCase[];
for(const c of cases)test(c.name,async()=>assert.equal((await quietChatHoursParityAnswer(c,fixtureData()))===null,c.allowed));
