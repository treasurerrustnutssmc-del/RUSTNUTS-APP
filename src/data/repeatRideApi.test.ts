import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repeatRideArgs, RepeatRideError, saveRepeatRide, loadPastRides, type RepeatRideClient } from './repeatRideApi';
import type { RepeatRideAttempt } from '../domain/repeatRide';

const attempt: RepeatRideAttempt = { requestId: 'request', sourceId: 'source', input: {
  title: '  New ride ', startsAt: '2026-12-10T22:00:00Z', endsAt: null, allDay: false, category: 'west',
  notes: ' ', location: ' Servo ', website: false, labels: ['west'], guestsWelcome: true,
}, choices: { routeId: null, copyStops: false, planUpdatedAt: 'old-version' } };
const client = (result: unknown): RepeatRideClient => ({ rpc: () => Promise.resolve(result) } as RepeatRideClient);

test('repeat request sends a narrow cleaned allowlist and omits unchecked plan revision', () => {
  assert.deepEqual(repeatRideArgs(attempt), { p_request: 'request', p_source: 'source', p_title: 'New ride',
    p_starts_at: '2026-12-10T22:00:00Z', p_ends_at: null, p_all_day: false, p_category: 'west', p_notes: null,
    p_location: 'Servo', p_website: false, p_labels: ['west'], p_guests_welcome: true, p_route: null, p_copy_stops: false, p_plan_seen: null });
});

test('known transaction refusal is editable; ambiguous errors preserve the exact retry', async () => {
  await assert.rejects(saveRepeatRide(client({ data: null, error: { code: 'P0001', message: 'That route has been archived.' } }), attempt),
    e => e instanceof RepeatRideError && e.outcome === 'refused' && e.message === 'That route has been archived.');
  await assert.rejects(saveRepeatRide(client({ data: null, error: { message: 'Failed to fetch' } }), attempt),
    e => e instanceof RepeatRideError && e.outcome === 'uncertain');
  await assert.rejects(saveRepeatRide(client({ data: null, error: null }), attempt), e => e instanceof RepeatRideError && e.outcome === 'uncertain');
  await assert.rejects(saveRepeatRide({ rpc: () => Promise.reject(new Error('Lost connection')) }, attempt), e => e instanceof RepeatRideError && e.outcome === 'uncertain');
});

test('a confirmed saved id is returned without another network call that could hide success', async () => {
  let calls = 0;
  const db = { rpc: () => { calls++; return Promise.resolve({ data: 'new-ride', error: null }); } } as RepeatRideClient;
  assert.equal(await saveRepeatRide(db, attempt), 'new-ride');
  assert.equal(calls, 1);
});

test('historical cursor carries both fields and empty pages remain empty', async () => {
  let sent: unknown;
  const db = { rpc: (_name: string, args: unknown) => { sent = args; return Promise.resolve({ data: [], error: null }); } } as RepeatRideClient;
  assert.deepEqual(await loadPastRides(db, { id: 'last', startsAt: '2026-11-01T00:00:00Z' }), []);
  assert.deepEqual(sent, { p_before: '2026-11-01T00:00:00Z', p_before_id: 'last' });
});
