import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

test('actual RideWall render callbacks stay bound to their focus, owner and membership lifetime',()=>{
 const result=spawnSync(process.execPath,['--import','tsx',path.join(process.cwd(),'src/data/galleryListLifecycle.testkit.cjs')],{encoding:'utf8',timeout:20_000});
 assert.equal(result.status,0,result.stderr||result.stdout);
 assert.match(result.stdout,/RideWall lifecycle cases passed/);
});
