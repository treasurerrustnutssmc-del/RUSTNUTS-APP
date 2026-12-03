import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import path from 'node:path';import test from 'node:test';
test('actual notice screen callbacks reject stale focus, account, permissions and source',()=>{
 const result=spawnSync(process.execPath,['--import','tsx',path.join(process.cwd(),'src/data/lostPropertyLifecycle.testkit.cjs')],{encoding:'utf8',timeout:20_000});
 assert.equal(result.status,0,result.stderr||result.stdout);assert.match(result.stdout,/Lost-property screen lifecycle passed/);
});
