import assert from 'node:assert/strict';
import test from 'node:test';
import type { MaintenanceAttachment } from '../domain/maintenanceAttachments';
import { ID, attachment, fixture, nativeFilesHarness } from './maintenanceAttachmentFiles.testkit';

test('native photo preparation measures actual bytes, decodes only an owned copy, canonicalizes once and cleans temporary files', async () => {
  const h = nativeFilesHarness(); const prepared = await h.api.pick('photo', h.guard);
  assert.ok(prepared); assert.equal(prepared.bytes.length, fixture('receipt-baseline.jpg').length - 18);
  assert.ok(h.state.calls.includes('decode:{"maxWidth":4096,"maxHeight":4096}'));
  assert.equal(h.state.calls.filter(value => value.startsWith('save:')).length, 1);
  assert.ok(h.state.calls.some(value => value.includes('"compress":0.85')));
  assert.ok(h.state.calls.includes('release-context')); assert.ok(h.state.calls.includes('release-image'));
  assert.equal([...h.files.keys()].some(uri => uri.includes('/maintenance-attachments-v1/source-')), false);
  assert.ok(h.state.deleted.includes(h.state.photoUri)); assert.ok(h.state.deleted.includes(h.state.outputUri));
});
test('native JPEG selection preserves an original library file and rejects oversize before reading or decoding', async () => {
  const h = nativeFilesHarness(); h.state.photoUri = 'file:///library/original.jpg'; h.files.set(h.state.photoUri, fixture('receipt-baseline.jpg'));
  await h.api.pick('photo', h.guard); assert.ok(h.files.has(h.state.photoUri)); assert.equal(h.state.deleted.includes(h.state.photoUri), false);
  h.state.calls = []; h.state.sourceSize = 100 * 1024 * 1024 + 1;
  await assert.rejects(h.api.pick('photo', h.guard)); assert.equal(h.state.calls.some(value => value.startsWith('read:') || value.startsWith('decode:')), false);
});
test('native PDF reads original bytes and clears only the returned picker copy', async () => {
  const h = nativeFilesHarness(); const prepared = await h.api.pick('pdf', h.guard);
  assert.deepEqual(prepared?.bytes, fixture()); assert.ok(h.state.deleted.includes(h.state.pdfUri));
  assert.equal(h.state.calls.some(value => value.startsWith('decode:')), false);
});
for (const extension of ['.bin', '.', '', '.invoice%20copy']) {
  test(`native PDF cleanup follows the exact returned SDK UUID with extension ${JSON.stringify(extension)}`, async () => {
    const h = nativeFilesHarness(), original = h.state.pdfUri;
    h.state.pdfUri = `file:///cache/DocumentPicker/${ID}${extension}`; h.files.set(h.state.pdfUri, fixture());
    const prepared = await h.api.pick('pdf', h.guard); assert.deepEqual(prepared?.bytes, fixture());
    assert.equal(h.files.has(h.state.pdfUri), false); assert.ok(h.files.has(original), 'unselected SDK files are untouched');
  });
}
test('native rejected GIF and retired extensionless PDF picker copies are cleared', async () => {
  const h = nativeFilesHarness(); h.state.photoUri = `file:///cache/ImagePicker/${ID}.gif`;
  h.files.set(h.state.photoUri, new TextEncoder().encode('GIF89a'));
  await assert.rejects(h.api.pick('photo', h.guard)); assert.equal(h.files.has(h.state.photoUri), false);
  h.state.pdfUri = `file:///cache/DocumentPicker/${ID}.`; h.files.set(h.state.pdfUri, fixture());
  h.state.hook = async event => { if (event === 'pdf') h.state.expired = true; };
  await assert.rejects(h.api.pick('pdf', h.guard), /account changed/); assert.equal(h.files.has(h.state.pdfUri), false);
});
for (const boundary of ['photo', 'read', 'render', 'save']) {
  test(`native ${boundary} await refuses an owner change and clears known generated files`, async () => {
    const h = nativeFilesHarness(); h.state.hook = async event => { if (event === boundary) h.state.expired = true; };
    await assert.rejects(h.api.pick('photo', h.guard), /account changed/);
    assert.equal([...h.files.keys()].some(uri => uri.includes('/maintenance-attachments-v1/')), false);
    assert.equal(h.files.has(h.state.photoUri), false);
    if (boundary === 'save') assert.equal(h.files.has(h.state.outputUri), false);
  });
}
test('native cancellation and denied camera permission do not prepare a file', async () => {
  const h = nativeFilesHarness(); h.state.cancelled = true; assert.equal(await h.api.pick('photo', h.guard), null);
  h.state.cancelled = false; h.state.cameraAllowed = false; await assert.rejects(h.api.pick('camera', h.guard));
  assert.equal(h.state.calls.includes('camera'), false); assert.equal(h.state.calls.some(value => value.startsWith('decode:')), false);
});
test('native startup cleans only feature-generated files once across factory instances', async () => {
  const h = nativeFilesHarness(), root = 'file:///cache/maintenance-attachments-v1';
  h.directories.add(root); h.files.set(`${root}/view-${ID}.pdf`, fixture()); h.files.set(`${root}/unrelated.txt`, new Uint8Array([1]));
  await h.api.startup(); assert.equal(h.files.has(`${root}/view-${ID}.pdf`), false); assert.ok(h.files.has(`${root}/unrelated.txt`)); assert.ok(h.files.has(h.state.pdfUri));
  const open = await h.api.open(attachment(), fixture(), h.guard); await h.factory().startup(); assert.ok(h.files.has(open.uri));
  await open.dispose(); assert.equal(open.uri, '');
});
test('native open/dispose owns an opaque artifact and retries exact cleanup after a failure', async () => {
  const h = nativeFilesHarness(), file = await h.api.open(attachment(), fixture(), h.guard), uri = file.uri;
  assert.match(uri, /\/maintenance-attachments-v1\/view-[0-9a-f-]+\.pdf$/); assert.ok(Object.isFrozen(file.attachment));
  h.state.failDelete = true; await assert.rejects(file.dispose()); assert.equal(file.uri, '');
  h.state.failDelete = false; await file.dispose(); await file.dispose(); assert.equal(h.files.has(uri), false);
});
test('native handoff uses only a prepared live artifact, rechecks after availability/return, and disposes it', async () => {
  const h = nativeFilesHarness(), file = await h.api.open(attachment(), fixture(), h.guard), uri = file.uri;
  await h.api.handoff(file, h.guard); assert.ok(h.state.calls.includes(`share:${uri}`)); assert.equal(file.uri, ''); assert.equal(h.files.has(uri), false);
  await assert.rejects(h.api.handoff(file, h.guard));
  const next = await h.api.open(attachment(), fixture(), h.guard); h.state.hook = async event => { if (event === 'available') h.state.expired = true; };
  const count = h.state.calls.filter(value => value.startsWith('share:')).length;
  await assert.rejects(h.api.handoff(next, h.guard), /account changed/); assert.equal(h.state.calls.filter(value => value.startsWith('share:')).length, count); assert.equal(next.uri, '');
});
test('native delayed write invalidation clears the partial owned artifact without touching its source bytes', async () => {
  const h = nativeFilesHarness(), bytes = fixture(); h.state.hook = async event => { if (event === 'write') h.state.expired = true; };
  await assert.rejects(h.api.open(attachment(), bytes, h.guard), /account changed/);
  assert.deepEqual(bytes, fixture()); assert.equal([...h.files.keys()].some(uri => uri.includes('/maintenance-attachments-v1/')), false);
});

test('native open uses the captured metadata when the caller changes it during startup', async () => {
  const h = nativeFilesHarness(), metadata: MaintenanceAttachment = attachment();
  const pending = h.api.open(metadata, fixture(), h.guard);
  metadata.contentType = 'image/jpeg'; metadata.name = 'Changed.jpg';
  const file = await pending;
  assert.match(file.uri, /\.pdf$/); assert.equal(file.attachment.name, 'Receipt.pdf');
  assert.equal(file.attachment.contentType, 'application/pdf'); await file.dispose();
});

test('native concurrent handoff dispatches once and a duplicate cannot dispose the active copy', async () => {
  const h = nativeFilesHarness(), file = await h.api.open(attachment(), fixture(), h.guard);
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
  h.state.hook = async event => { if (event === 'available') await pending; };
  const first = h.api.handoff(file, h.guard), duplicate = h.api.handoff(file, h.guard);
  release(); const outcomes = await Promise.allSettled([first, duplicate]);
  assert.deepEqual(outcomes.map(value => value.status), ['fulfilled', 'rejected']);
  assert.equal(h.state.calls.filter(value => value.startsWith('share:')).length, 1);
});

test('native refuses excessive actual dimensions and an unowned manipulator result without deleting library files', async () => {
  const h = nativeFilesHarness(), bad = fixture('receipt-baseline.jpg'), at = Buffer.from(bad).indexOf(Buffer.from([255, 192]));
  bad[at + 5] = 255; bad[at + 6] = 255; bad[at + 7] = 255; bad[at + 8] = 255;
  h.state.photoUri = 'file:///library/original.jpg'; h.files.set(h.state.photoUri, bad);
  await assert.rejects(h.api.pick('photo', h.guard)); assert.equal(h.state.calls.some(value => value.startsWith('decode:')), false);
  assert.ok(h.files.has(h.state.photoUri));
  h.files.set(h.state.photoUri, fixture('receipt-baseline.jpg')); h.state.outputUri = 'file:///library/unowned.jpg';
  await assert.rejects(h.api.pick('photo', h.guard)); assert.ok(h.files.has(h.state.outputUri)); assert.ok(h.files.has(h.state.photoUri));
  assert.equal(h.state.deleted.includes(h.state.outputUri), false); assert.ok(h.state.calls.includes('release-image'));
});

test('native failed or stale OS return clears the exact temporary copy and never reports a saved result', async () => {
  for (const failure of ['error', 'owner'] as const) {
    const h = nativeFilesHarness(), file = await h.api.open(attachment(), fixture(), h.guard), uri = file.uri;
    h.state.hook = async event => { if (event === 'share') { if (failure === 'owner') h.state.expired = true; else throw Error('OS refused'); } };
    await assert.rejects(h.api.handoff(file, h.guard), failure === 'owner' ? /account changed/ : /OS refused/);
    assert.equal(file.uri, ''); assert.equal(h.files.has(uri), false);
  }
});

test('native disposal observer runs after exact deletion once across concurrent and repeated disposal', async () => {
  const h = nativeFilesHarness(), observed: { exists: boolean; uri: string }[] = [];
  const file = await h.api.open(attachment(), fixture(), h.guard, () => {
    observed.push({ exists: h.files.has(uri), uri: file.uri }); void file.dispose();
  });
  const uri = file.uri;
  await Promise.all([file.dispose(), file.dispose()]); await file.dispose();
  assert.deepEqual(observed, [{ exists: false, uri: '' }]);
});

test('native failed disposal retains its observer for a successful retry and swallows observer exceptions', async () => {
  const h = nativeFilesHarness(); let observed = 0;
  const file = await h.api.open(attachment(), fixture(), h.guard, () => { observed++; throw Error('observer failed'); }), uri = file.uri;
  h.state.failDelete = true; await assert.rejects(file.dispose(), /cleanup failed/);
  assert.equal(observed, 0); assert.equal(file.uri, ''); assert.ok(h.files.has(uri));
  h.state.failDelete = false; await file.dispose(); await file.dispose();
  assert.equal(observed, 1); assert.equal(h.files.has(uri), false);
});

test('native observed artifact keeps handoff identity and notifies only when final cleanup succeeds', async () => {
  const h = nativeFilesHarness(); let observed = 0;
  const file = await h.api.open(attachment(), fixture(), h.guard, () => { observed++; }), uri = file.uri;
  h.state.hook = async event => { if (event === 'share') { assert.equal(observed, 0); h.state.failDelete = true; } };
  await assert.rejects(h.api.handoff(file, h.guard), /cleanup failed/);
  assert.ok(h.state.calls.includes(`share:${uri}`)); assert.equal(observed, 0);
  h.state.failDelete = false; await file.dispose(); assert.equal(observed, 1);
  await assert.rejects(h.api.handoff(file, h.guard)); assert.equal(observed, 1);
});
