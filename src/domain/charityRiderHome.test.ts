import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AccessLevel } from './access';
import * as charityRider from './charityRiderHome';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => { data.set(key, value); },
  };
}

test('only a signed-out public visitor can use the Charity Rider home', () => {
  const visitor = { level: 'public', signedIn: false, loading: false, needsApplication: false, hasLoadError: false } as const;
  assert.equal(charityRider.canUseCharityRiderHome(visitor), true);
  for (const level of ['pending', 'family', 'member', 'board', 'national'] satisfies AccessLevel[]) {
    assert.equal(charityRider.canUseCharityRiderHome({ ...visitor, level }), false);
  }
  assert.equal(charityRider.canUseCharityRiderHome({ ...visitor, signedIn: true }), false);
  assert.equal(charityRider.canUseCharityRiderHome({ ...visitor, loading: true }), false);
  assert.equal(charityRider.canUseCharityRiderHome({ ...visitor, needsApplication: true }), false);
  assert.equal(charityRider.canUseCharityRiderHome({ ...visitor, hasLoadError: true }), false);
});

test('a device can remember Charity Rider home and switch back later', async () => {
  const storage = memoryStorage();
  assert.equal(await charityRider.readCharityRiderHome(storage, false), false);
  await charityRider.saveCharityRiderHome(storage, false, true);
  assert.equal(await charityRider.readCharityRiderHome(storage, false), true);
  await charityRider.saveCharityRiderHome(storage, false, false);
  assert.equal(await charityRider.readCharityRiderHome(storage, false), false);
});

test('demo settings are separate from live and unreadable storage keeps the welcome screen', async () => {
  const storage = memoryStorage();
  await charityRider.saveCharityRiderHome(storage, true, true);
  assert.equal(await charityRider.readCharityRiderHome(storage, false), false);
  assert.equal(await charityRider.readCharityRiderHome(storage, true), true);
  assert.equal(await charityRider.readCharityRiderHome({ getItem: async () => 'unexpected' }, false), false);
  assert.equal(await charityRider.readCharityRiderHome({ getItem: async () => { throw Error('unavailable'); } }, false), false);
});
