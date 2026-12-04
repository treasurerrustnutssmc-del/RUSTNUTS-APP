import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority } from '../../domain/gallerySubmission';
import { galleryOwnerAction } from './galleryOwnerAction';

test('loss and restore between identity helper and operation cannot start upload, publish, or cleanup', async () => {
  for (const operation of ['validate', 'prepare', 'upload', 'publish', 'discard']) {
    const authority = createGalleryAuthority(); authority.update('a', true, 'live'); const guard = authority.capture('a');
    let resolve!: () => void; const identity = new Promise<void>(done => { resolve = done; }); let calls = 0;
    const check = async () => { guard(); await identity; guard(); };
    const pending = galleryOwnerAction(guard, check, async () => { calls++; return operation; });
    resolve(); queueMicrotask(() => { authority.update('a', false, 'live'); authority.update('a', true, 'live'); });
    await assert.rejects(pending, /account or access changed/); assert.equal(calls, 0, operation);
  }
});
