import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMaintenanceCost,maintenanceCostValid,maintenanceCostsTotal,formatMaintenanceCost} from './maintenanceCosts';
test('AUD input is exact integer cents, zero is known, blank is unknown',()=>{
 for(const [raw,want] of [['',null],['0',0],['0.01',1],['12.3',1230],['999999.99',99999999]] as const)assert.equal(parseMaintenanceCost(raw),want);
 for(const raw of ['-1','1e2','1,000','NaN','Infinity','1.001','.5','1.','1000000','0001',' 1 '])assert.throws(()=>parseMaintenanceCost(raw));
 assert.equal(maintenanceCostValid(0),true);for(const n of [-1,.1,100000000,NaN,Infinity,'5',undefined])assert.equal(maintenanceCostValid(n),false);
 assert.equal(formatMaintenanceCost(1231),'$12.31 AUD');assert.equal(formatMaintenanceCost(null),'Not recorded');
});
test('recorded total excludes unknown but counts explicit zero',()=>{
 assert.deepEqual(maintenanceCostsTotal([{amountCents:null},{amountCents:0},{amountCents:101}]),{amountCents:101,recorded:2,unknown:1});
 assert.throws(()=>maintenanceCostsTotal([{amountCents:NaN}]));
});
