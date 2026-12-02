import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVoteSnooze, VOTE_SNOOZE_KEY } from './voteSnooze';

const day = '2026-10-24';
const tomorrow = '2026-10-25';
const journal = (ownerId: string, date = day, voteIds = ['old-vote']) =>
  JSON.stringify({ version: 1, ownerId, day: date, voteIds });

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function storage(initial: string | null = null) {
  let value = initial;
  return {
    read: () => value,
    getItem: async (key: string) => { assert.equal(key, VOTE_SNOOZE_KEY); return value; },
    setItem: async (key: string, next: string) => { assert.equal(key, VOTE_SNOOZE_KEY); value = next; },
    removeItem: async (key: string) => { assert.equal(key, VOTE_SNOOZE_KEY); value = null; },
  };
}

test('hydrating the same account keeps only day and vote IDs, including on a fresh store', async () => {
  const disk = storage();
  const snooze = createVoteSnooze(disk);
  await snooze.setOwner('owner-a');
  await snooze.dismiss(snooze.snapshot().owner, day, ['a', 'a', 'b']);
  await snooze.dismiss(snooze.snapshot().owner, day, ['c', 'b']);
  assert.equal(disk.read(), journal('owner-a', day, ['a', 'b', 'c']));

  const restarted = createVoteSnooze(disk);
  assert.equal(restarted.snapshot().ready, false, 'startup authentication is still unknown');
  assert.equal(disk.read(), journal('owner-a', day, ['a', 'b', 'c']));
  await restarted.setOwner('owner-a');
  assert.deepEqual(restarted.snapshot().snooze?.voteIds, ['a', 'b', 'c']);
  await restarted.expire(restarted.snapshot().snooze, tomorrow);
  assert.equal(restarted.snapshot().snooze, null);
  assert.equal(disk.read(), null);
});

test('a stale startup read neither publishes to nor clears the replacement owner journal', async () => {
  const disk = storage(journal('owner-b'));
  const entered = deferred(), release = deferred();
  const firstRead = disk.getItem;
  disk.getItem = async key => {
    disk.getItem = firstRead;
    const value = await firstRead(key);
    entered.resolve();
    await release.promise;
    return value;
  };
  const snooze = createVoteSnooze(disk);
  const a = snooze.setOwner('owner-a');
  await entered.promise;
  const b = snooze.setOwner('owner-b');
  assert.equal(snooze.snapshot().owner?.id, 'owner-b');
  assert.equal(snooze.snapshot().ready, false);
  assert.equal(snooze.snapshot().snooze, null);
  release.resolve();
  await Promise.all([a, b]);
  assert.equal(snooze.snapshot().owner?.id, 'owner-b');
  assert.deepEqual(snooze.snapshot().snooze?.voteIds, ['old-vote']);
  assert.equal(disk.read(), journal('owner-b'));
});

test('sign-out and replacement run after a delayed old write and old actions cannot snooze again', async () => {
  const disk = storage();
  const entered = deferred(), release = deferred();
  const firstWrite = disk.setItem;
  disk.setItem = async (key, value) => {
    disk.setItem = firstWrite;
    entered.resolve();
    await release.promise;
    await firstWrite(key, value);
  };
  const snooze = createVoteSnooze(disk);
  await snooze.setOwner('owner-a');
  const oldOwner = snooze.snapshot().owner;
  const pending = snooze.dismiss(oldOwner, day, ['old-vote']);
  assert.deepEqual(snooze.snapshot().snooze?.voteIds, ['old-vote'], 'hides before persistence');
  await entered.promise;
  const signOut = snooze.setOwner(null);
  const replacement = snooze.setOwner('owner-b');
  assert.equal(snooze.snapshot().ready, false);
  release.resolve();
  await Promise.all([pending, signOut, replacement]);
  assert.equal(disk.read(), null);
  assert.equal(snooze.snapshot().snooze, null);
  await snooze.dismiss(snooze.snapshot().owner, day, ['new-vote']);
  await snooze.dismiss(oldOwner, day, ['old-vote']);
  assert.equal(disk.read(), journal('owner-b', day, ['new-vote']));

  await snooze.setOwner('owner-a');
  await snooze.dismiss(oldOwner, day, ['old-vote']);
  assert.equal(snooze.snapshot().snooze, null, 'an old A action remains stale even after returning from B');
  assert.equal(disk.read(), null);
});

test('known sign-out can clear the former account before any member rows are loaded', async () => {
  const disk = storage(journal('owner-a'));
  const snooze = createVoteSnooze(disk);
  assert.equal(disk.read(), journal('owner-a'));
  await snooze.setOwner(null);
  assert.equal(disk.read(), null);
});

test('malformed journals fail open and live writes are bounded', async () => {
  for (const malformed of [
    '{partial', journal('owner-a', '2026-02-31'), journal('owner-a', day, ['']),
    JSON.stringify({ version: 2, ownerId: 'owner-a', day, voteIds: ['old-vote'] }),
    journal('owner-a', day, Array.from({ length: 1000 }, (_, i) => String(i))),
  ]) {
    const disk = storage(malformed);
    const snooze = createVoteSnooze(disk);
    await snooze.setOwner('owner-a');
    assert.equal(snooze.snapshot().ready, true);
    assert.equal(snooze.snapshot().snooze, null);
  }
  const disk = storage();
  const snooze = createVoteSnooze(disk);
  await snooze.setOwner('owner-a');
  const ids = Array.from({ length: 1000 }, (_, i) => String(i));
  await snooze.dismiss(snooze.snapshot().owner, day, ids);
  assert.deepEqual(snooze.snapshot().snooze?.voteIds, ids, 'every visible vote hides in memory');
  const persisted = JSON.parse(disk.read()!);
  assert.ok(persisted.voteIds.length > 0 && persisted.voteIds.length < ids.length);
});

test('failed local reads and writes leave the current state usable', async () => {
  const disk = storage();
  const save = disk.setItem;
  disk.getItem = async () => { throw new Error('read failed'); };
  disk.setItem = async () => { throw new Error('write failed'); };
  const snooze = createVoteSnooze(disk);
  await snooze.setOwner('owner-a');
  assert.equal(snooze.snapshot().ready, true);
  assert.equal(snooze.snapshot().snooze, null);
  await snooze.dismiss(snooze.snapshot().owner, day, ['a']);
  assert.deepEqual(snooze.snapshot().snooze?.voteIds, ['a']);
  assert.equal(disk.read(), null);
  disk.setItem = save;
  await snooze.dismiss(snooze.snapshot().owner, day, ['b']);
  assert.equal(disk.read(), journal('owner-a', day, ['a', 'b']));
});

test('ephemeral snoozes are isolated from a live journal for the same member ID', async () => {
  const disk = storage(journal('owner-a'));
  const live = createVoteSnooze(disk);
  const demo = createVoteSnooze();
  await Promise.all([live.setOwner('owner-a'), demo.setOwner('owner-a')]);
  assert.deepEqual(live.snapshot().snooze?.voteIds, ['old-vote']);
  assert.equal(demo.snapshot().snooze, null);
  await demo.dismiss(demo.snapshot().owner, day, ['demo-vote']);
  await demo.setOwner(null);
  assert.equal(disk.read(), journal('owner-a'));
});

for (const operation of ['read', 'remove'] as const) {
  test(`known sign-out retries a transient journal ${operation} failure before completing`, async () => {
    const disk = storage(journal('owner-a'));
    const snooze = createVoteSnooze(disk);
    await snooze.setOwner('owner-a');
    let failures = 0;
    const read = disk.getItem;
    const remove = disk.removeItem;
    if (operation === 'read') {
      disk.getItem = async key => {
        if (!failures++) throw new Error('temporary read failure');
        return read(key);
      };
    } else {
      disk.removeItem = async key => {
        if (!failures++) throw new Error('temporary remove failure');
        return remove(key);
      };
    }
    await snooze.setOwner(null);
    assert.equal(failures, 2);
    assert.equal(disk.read(), null);
    const restarted = createVoteSnooze(disk);
    await restarted.setOwner('owner-a');
    assert.equal(restarted.snapshot().snooze, null);
  });
}

test('repeating known sign-out can finish an earlier cleanup after storage recovers', async () => {
  const disk = storage(journal('owner-a'));
  const snooze = createVoteSnooze(disk);
  await snooze.setOwner('owner-a');
  let attempts = 0;
  const remove = disk.removeItem;
  disk.removeItem = async key => {
    if (++attempts < 3) throw new Error('temporary remove failure');
    return remove(key);
  };
  await snooze.setOwner(null);
  assert.equal(attempts, 2);
  assert.equal(disk.read(), journal('owner-a'));
  await snooze.setOwner(null);
  assert.equal(disk.read(), null);
});

test('returning to a retired owner retries an unfinished cleanup before restoring any snooze', async () => {
  const disk = storage(journal('owner-a'));
  const snooze = createVoteSnooze(disk);
  await snooze.setOwner('owner-a');
  const remove = disk.removeItem;
  disk.removeItem = async () => { throw new Error('temporary remove failure'); };
  await snooze.setOwner('owner-b');
  assert.equal(snooze.snapshot().snooze, null);
  assert.equal(disk.read(), journal('owner-a'));
  disk.removeItem = remove;
  await snooze.setOwner('owner-a');
  assert.equal(snooze.snapshot().snooze, null);
  assert.equal(disk.read(), null);
});
