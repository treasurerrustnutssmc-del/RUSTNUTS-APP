import assert from 'node:assert/strict';
import test from 'node:test';
import { BEFORE, planningClub, who } from '../domain/planning.testkit';
import { createPreparationRead, preparationScopeKey, preparationVisibility } from './ridePreparationUi';

const fresh = { loading: false, loadError: null, refreshError: null, savedAt: null, isDemo: true, data: { rides: [] } };
const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };

test('facts remain hidden initially and while refresh runs, then appear after completion', async () => {
  const read = createPreparationRead('member-a');
  const pending = deferred();
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'loading');
  const task = read.refresh(() => pending.promise);
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'loading');
  pending.resolve(); await task;
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'ready');
});

test('provider load errors, refresh errors and cached offline data suppress a resolved refresh', async () => {
  const read = createPreparationRead('member-a');
  await read.refresh(async () => {});
  for (const signal of [{ loadError: 'Could not load' }, { refreshError: 'Could not refresh' }, { savedAt: BEFORE }]) {
    assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...fresh, ...signal }), 'error');
  }
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...fresh, loading: true }), 'loading');
});

test('a superseded live refresh cannot reveal the unchanged previous snapshot', async () => {
  const read = createPreparationRead('member-a');
  const before = { rides: [] };
  const live = { ...fresh, isDemo: false, data: before };
  await read.refresh(async () => {}, before);
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', live), 'error');
  // A later full provider commit reconstructs rides; failure signals still win.
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...live, data: { rides: [] } }), 'ready');
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...live, data: { rides: [] }, refreshError: 'Offline' }), 'error');
});

test('a deferred superseded refresh plus unrelated partial updates cannot unlock old ride facts', async () => {
  const read = createPreparationRead('member-a');
  const before = planningClub();
  const pending = deferred();
  const task = read.refresh(() => pending.promise, before);
  const prefsOnly = { ...before, notificationPrefs: { rideReminders: false } };
  const bodyOnly = { ...before, documentVersions: [] };
  const live = { ...fresh, isDemo: false };
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...live, data: prefsOnly }), 'loading');
  // The older provider reload resolves as superseded; the winning full load is still pending.
  pending.resolve(); await task;
  for (const partial of [prefsOnly, bodyOnly]) {
    assert.notEqual(partial, before);
    assert.equal(partial.rides, before.rides);
    assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...live, data: partial }), 'error');
  }
  // loadClub reconstructs rides when the winning full read finally commits.
  const committed = { ...prefsOnly, rides: [...before.rides] };
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', { ...live, data: committed }), 'ready');
});

test('a thrown refresh failure hides facts and Retry can restore a fresh view', async () => {
  const read = createPreparationRead('member-a');
  await read.refresh(async () => { throw new Error('Offline'); });
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'error');
  const pending = deferred();
  const retry = read.refresh(() => pending.promise);
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'loading');
  pending.resolve(); await retry;
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'ready');
});

test('account changes hide the old snapshot and late responses cannot revive an unmounted view', async () => {
  const old = createPreparationRead('member-a');
  await old.refresh(async () => {});
  assert.equal(preparationVisibility(old.snapshot(), 'member-b', fresh), 'loading');
  const pending = deferred();
  const task = old.refresh(() => pending.promise);
  old.cancel(); pending.resolve(); await task;
  assert.equal(preparationVisibility(old.snapshot(), 'member-a', fresh), 'loading');
  const next = createPreparationRead('member-b');
  assert.equal(preparationVisibility(next.snapshot(), 'member-b', fresh), 'loading');
});

test('returning from another screen requires a new read; an older completion cannot unlock it', async () => {
  const read = createPreparationRead('member-a');
  const older = deferred();
  const first = read.refresh(() => older.promise);
  read.cancel();
  const latest = deferred();
  const second = read.refresh(() => latest.promise);
  older.resolve(); await first;
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'loading');
  latest.resolve(); await second;
  assert.equal(preparationVisibility(read.snapshot(), 'member-a', fresh), 'ready');
});

test('scope identity isolates accounts, demo mode, source and loss/restoration of authority', async () => {
  const data = planningClub();
  const me = who(data, 'sec');
  const key = preparationScopeKey(me, 'r-west', data, true)!;
  assert.notEqual(key, preparationScopeKey(who(data, 'rc'), 'r-west', data, true));
  assert.notEqual(key, preparationScopeKey(me, 'r-west', data, false));
  assert.notEqual(key, preparationScopeKey(me, 'r-club', data, true));
  assert.equal(preparationScopeKey(me, 'r-west', { ...data, positions: [] }, true), null);
  assert.equal(preparationScopeKey({ ...me, status: 'family' }, 'r-west', data, true), null);
  assert.equal(preparationScopeKey(null, 'r-west', data, true), null);
  // The denied branch unmounts the read-only child. Restoring access constructs a new reader.
  const restored = createPreparationRead(preparationScopeKey(me, 'r-west', data, true)!);
  assert.equal(preparationVisibility(restored.snapshot(), key, fresh), 'loading');
});
