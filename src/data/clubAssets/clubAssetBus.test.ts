import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMPTY_DATA } from '../clubContext';
import type { BusKm } from '../../domain/types';
import { busMeter } from './clubAssetBus';

function reading(readOn: string, km: number, struckAt: string | null = null): BusKm {
  return {
    id: String(km), readOn, km, struckAt, loggedAt: '2019-01-01T10:00:00Z',
    struckBy: null, loggedBy: null, bookingId: null, note: ''
  };
}
test('selects the native chronological winner before testing G04 representability', () => {
  const ad = reading('2019-01-01', 900), bc = reading('2020-01-01 BC', 100);
  for (const busKm of [[ad, bc], [bc, ad]]) {
    assert.deepEqual(busMeter({ ...EMPTY_DATA, busKm }), { km: 900, on: '2019-01-01' });
    assert.equal(busMeter({ ...EMPTY_DATA, busKm: busKm.map(r => r === ad ? { ...r, struckAt: ad.loggedAt } : r) }), null);
  }
  for (const date of ['infinity', '10000-01-01', '120040-12-30'])
    assert.equal(busMeter({ ...EMPTY_DATA, busKm: [reading(date, 1), ad] }), null);
  for (const date of ['-infinity', '4713-01-01 BC']) {
    assert.equal(busMeter({ ...EMPTY_DATA, busKm: [reading(date, 1)] }), null);
    assert.deepEqual(busMeter({ ...EMPTY_DATA, busKm: [reading(date, 1), ad] }), { km: 900, on: ad.readOn });
  }
  assert.equal(busMeter({ ...EMPTY_DATA, busKm: [ad, reading(ad.readOn, 2000001)] }), null);
  assert.equal(busMeter(EMPTY_DATA), null);
});
