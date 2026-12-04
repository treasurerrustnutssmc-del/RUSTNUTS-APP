import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import type { ArchiveProviderTestKit } from './archiveProvider.test';
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHistoryRow, readStrictCountedRows } from './strictHistoryRows';
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const raw = (n: number) => ({
  id: id(n),
  happened_on: '2019-01-03',
  precision: 'day',
  title: 'Older entry',
  story: null,
  added_by: null,
  archived_at: null
});
test('ordinary History enforces nullable 1–1000 code points and preserves historical partial dates',()=>{
 for(const precision of ['year','month','day']){
   const row={...raw(1),precision,happened_on:'2019-03-17'};
   for(const story of [null,' ', '🏍'.repeat(1000)])assert.equal(parse({...row,story}).story,story);
   for(const story of ['', '🏍'.repeat(1001)])assert.throws(()=>parse({...row,story}));
 }
});
const parse = (v: unknown) => parseHistoryRow(v, '2026-12-04');
const noop = () => {};
const options = {
  size: 200
};
test('ordinary History reads all 10,001 visible rows with an older final date across 51 counted requests', async () => {
  const offsets: number[] = [];
  const rows = await readStrictCountedRows(async (offset, size) => {
    offsets.push(offset);
    return {
      count: 10001,
      error: null,
      data: Array.from({
        length: Math.min(size, 10001 - offset)
      }, (_, i) => ({...raw(offset+i),happened_on:offset+i===10000?'1975-01-01':'2019-01-03'}))
    };
  }, parse, noop, options);
  assert.equal(rows.at(-1)?.id, id(10000));
  assert.equal(rows.at(-1)?.happened_on,'1975-01-01');
  assert.equal(offsets.length, 51);
});
test('short counted pages advance by the rows received, never the requested size', async () => {
  const offsets: number[] = [];
  const rows = await readStrictCountedRows(async offset => {
    offsets.push(offset);
    return {
      data: [raw(offset)],
      count: 2,
      error: null
    };
  }, parse, noop, options);
  assert.deepEqual(offsets, [0, 1]);
  assert.equal(rows.length, 2);
});
test('strict count integrity rejects false zero, changed total, duplicates, missing progress, errors and malformed fields', async () => {
  for (const last of [{
    data: [raw(1)],
    count: 0,
    error: null
  }, {
    data: [raw(1)],
    count: 3,
    error: null
  }, {
    data: [raw(0)],
    count: 2,
    error: null
  }, {
    data: [],
    count: 2,
    error: null
  }, {
    data: null,
    count: 0,
    error: null
  }, {
    data: [],
    count: 2,
    error: {
      code: '42P01'
    }
  }, {
    data: [{
      ...raw(1),
      story: 42
    }],
    count: 2,
    error: null
  }]) {
    await assert.rejects(readStrictCountedRows(async offset => offset ? last : {
      data: [raw(0)],
      count: 2,
      error: null
    }, parse, noop, options));
  }
  await assert.rejects(readStrictCountedRows(async () => ({
    data: [raw(0)],
    count: 0,
    error: null
  }), parse, noop, options));
});
test('a retired session cannot publish a late counted read; a fresh retry can report a real empty table', async () => {
  let active = true;
  await assert.rejects(readStrictCountedRows(async () => {
    active = false;
    return {
      data: [],
      count: 0,
      error: null
    };
  }, parse, () => assert.ok(active), options));
  assert.deepEqual(await readStrictCountedRows(async () => ({
    data: [],
    count: 0,
    error: null
  }), parse, noop, options), []);
});

test('mounted ordinary History reaches the archive link placed on the 10,001st counted row',async()=>{
  const {mount,server,id}=createRequire(import.meta.url)('./archiveProvider.testkit.cjs') as ArchiveProviderTestKit;
  const s=new AbortController().signal;
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;
  const owner=mount('live',remote),keeper=mount('live',remote);
  try{
    keeper.select(remote.keeper.id);await owner.settle();await keeper.settle();
    const seed=remote.history[0];
    remote.history.push(...Array.from({length:10000},(_,i)=>({...seed,id:id(20000+i)})));
    const older=remote.history.at(-1)!;older.happenedOn='1975-01-01';
    const target=older.id,galleryId=id(5),a=owner.social.archive.begin(()=>{});
    const witness=await a.reviewOwn(galleryId,null,null,s);assert.ok(witness);
    const ownerVersion=await a.save(galleryId,null,randomUUID(),{op:'write',witness,affirmed:['history'],input:{
      date:null,time:null,photoCredit:null,source:null,accountKind:'document',account:'Linked older entry',
      narrator:null,rideVisible:false,order:null,stop:null,historyOffer:true,pdfAllowed:false
    }},s);
    const placementVersion=await keeper.social.archive.begin(()=>{}).place(galleryId,ownerVersion,null,randomUUID(),target,s);
    const pair={galleryId,historyId:target,ownerVersion,placementVersion};await keeper.settle();
    remote.calls.length=0;
    keeper.social.historyRead.retry();await keeper.settle();
    assert.equal(keeper.social.historyRead.phase,'ready');assert.equal(keeper.social.history.length,10001);
    assert.ok(keeper.social.history.some(h=>h.id===target));
    assert.equal(remote.calls.filter(c=>c.route==='club_history').length,51);
    const page=await keeper.social.archive.begin(()=>{}).page({scope:'entry',target,year:null},null,s);
    assert.deepEqual(page.rows.map(r=>r.ref),[{scope:'entry',...pair}]);
  }finally{keeper.close();owner.close();globalThis.fetch=old;}
});
