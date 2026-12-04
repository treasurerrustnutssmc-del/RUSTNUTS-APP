import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareReceipt } from './maintenanceAttachmentFiles.shared';
import { attachment, fixture, webFilesHarness } from './maintenanceAttachmentFiles.testkit';

test('browser PDF picker dispatches synchronously, copies original bytes and removes its input', async () => {
  const h = webFilesHarness(), pending = h.api.pick('pdf', h.guard);
  assert.deepEqual(h.state.calls, ['picker']); h.selected();
  assert.deepEqual((await pending)?.bytes, fixture()); assert.equal(h.state.elements.length, 0); assert.equal(h.state.urls.size, 0);
});
test('browser cancel and owner switch clear the picker without disclosing selected bytes', async () => {
  const h = webFilesHarness(); const cancelled = h.api.pick('pdf', h.guard); h.cancel(); assert.equal(await cancelled, null);
  const pending = h.api.pick('pdf', h.guard); h.state.expired = true; h.selected(); await assert.rejects(pending, /account changed/); assert.equal(h.state.elements.length, 0);
});
test('browser photo measures actual JPEG before decoding, emits .85 JPEG and releases canvas/image/URL', async () => {
  const h = webFilesHarness(), pending = h.api.pick('photo', h.guard); h.selected(fixture('receipt-baseline.jpg'), 'Receipt.jpg', 'image/jpeg');
  const prepared = await pending; assert.equal(prepared?.contentType, 'image/jpeg'); assert.equal(prepared?.bytes.length, fixture('receipt-baseline.jpg').length - 18);
  assert.ok(h.state.calls.includes('encode:image/jpeg:0.85')); assert.ok(h.state.calls.includes('release-image')); assert.equal(h.state.urls.size, 0);
});
test('browser rejects excessive actual dimensions before creating a decoder', async () => {
  const h = webFilesHarness(), bytes = fixture('receipt-baseline.jpg'), at = Buffer.from(bytes).indexOf(Buffer.from([255, 192]));
  bytes[at + 5] = 255; bytes[at + 6] = 255; bytes[at + 7] = 255; bytes[at + 8] = 255;
  const pending = h.api.pick('photo', h.guard); h.selected(bytes, 'Receipt.jpg', 'image/jpeg'); await assert.rejects(pending);
  assert.equal(h.state.calls.includes('decode'), false); assert.equal(h.state.urls.size, 0);
});
for (const boundary of ['decode', 'encode']) {
  test(`browser owner change during ${boundary} disposes resources and returns no bytes`, async () => {
    const h = webFilesHarness(); if (boundary === 'decode') h.state.imageHook = async () => { h.state.expired = true; }; else h.state.blobHook = async () => { h.state.expired = true; };
    const pending = h.api.pick('photo', h.guard); h.selected(fixture('receipt-baseline.jpg'), 'Receipt.jpg', 'image/jpeg');
    await assert.rejects(pending, /account changed/); assert.equal(h.state.urls.size, 0); assert.ok(h.state.calls.includes('release-image'));
  });
}
test('browser PDF open stays metadata-only until explicit synchronous download, then disposes', async () => {
  const h = webFilesHarness(), file = await h.api.open(attachment(), fixture(), h.guard);
  assert.equal(file.uri, ''); assert.equal(h.state.urls.size, 0); assert.equal(h.state.calls.includes('download'), false);
  const handed = h.api.handoff(file, h.guard); assert.equal(h.state.calls.includes('download'), true);
  await handed; assert.equal(h.state.urls.size, 0); assert.equal(h.state.elements.length, 0); await file.dispose();
  await assert.rejects(h.api.handoff(file, h.guard));
});
test('browser native-share dispatch precedes the first await and revalidates after return', async () => {
  const h = webFilesHarness(); h.state.canShare = true;
  const file = await h.api.open(attachment(), fixture(), h.guard); h.state.shareHook = async () => { h.state.expired = true; };
  const pending = h.api.handoff(file, h.guard); assert.ok(h.state.calls.includes('share'));
  await assert.rejects(pending, /account changed/); assert.equal(h.state.urls.size, 0);
});
test('browser handoff refuses stale opening authority and forged files before dispatch', async () => {
  const h = webFilesHarness(), file = await h.api.open(attachment(), fixture(), h.guard); h.state.expired = true;
  await assert.rejects(h.api.handoff(file, () => {}), /account changed/); assert.equal(h.state.calls.includes('download'), false);
  h.state.expired = false; await assert.rejects(h.api.handoff({ attachment: attachment(), uri: 'https://untrusted.invalid', dispose: async () => {} }, h.guard));
  assert.equal(h.state.calls.includes('download'), false);
});

test('browser concurrent share dispatches once while the first OS handoff is pending', async () => {
  const h = webFilesHarness(); h.state.canShare = true;
  const file = await h.api.open(attachment(), fixture(), h.guard);
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; }); h.state.shareHook = () => pending;
  const first = h.api.handoff(file, h.guard), duplicate = h.api.handoff(file, h.guard);
  // One stable gate prevents a buggy duplicate share from leaving this regression pending.
  release();
  const outcomes = await Promise.allSettled([first, duplicate]);
  assert.deepEqual(outcomes.map(value => value.status), ['fulfilled', 'rejected']);
  assert.equal(h.state.calls.filter(value => value === 'share').length, 1);
});

test('browser decoding failure revokes its source URL and removes the picker', async () => {
  const h = webFilesHarness(); h.state.decodeError = true;
  const pending = h.api.pick('photo', h.guard); h.selected(fixture('receipt-baseline.jpg'), 'Receipt.jpg', 'image/jpeg');
  await assert.rejects(pending, /readable JPEG/); assert.equal(h.state.urls.size, 0); assert.equal(h.state.elements.length, 0);
  assert.ok(h.state.calls.includes('release-image')); assert.equal(h.state.calls.some(value => value.startsWith('encode:')), false);
});

test('browser source bounds refuse files before reading or creating a decoder', async () => {
  for (const [source, size] of [['pdf', 10 * 1024 * 1024 + 1], ['photo', 100 * 1024 * 1024 + 1]] as const) {
    const h = webFilesHarness(), pending = h.api.pick(source, h.guard), file = new File([fixture()], 'Receipt.pdf');
    Object.defineProperty(file, 'size', { value: size });
    file.arrayBuffer = async () => { assert.fail('oversize file was read'); };
    file.slice = () => { assert.fail('oversize photo was read'); };
    const input = h.state.elements.find(element => element.tagName === 'input')!; input.files = [file]; input.dispatchEvent(new Event('change'));
    await assert.rejects(pending); assert.equal(h.state.urls.size, 0); assert.equal(h.state.elements.length, 0);
    assert.equal(h.state.calls.includes('decode'), false);
  }
});

test('browser disposal observer runs after cleanup once across duplicate and reentrant disposal', async () => {
  const h = webFilesHarness(), prepared = prepareReceipt('Receipt.jpg', 'image/jpeg', fixture('receipt-baseline.jpg'));
  const observed: { urls: number; uri: string }[] = [];
  const file = await h.api.open({ ...attachment(), name: prepared.name, contentType: prepared.contentType, byteSize: prepared.bytes.length }, prepared.bytes, h.guard, () => {
    observed.push({ urls: h.state.urls.size, uri: file.uri }); void file.dispose();
  });
  assert.equal(h.state.urls.size, 1);
  await Promise.all([file.dispose(), file.dispose()]); await file.dispose();
  assert.deepEqual(observed, [{ urls: 0, uri: '' }]); assert.equal(h.state.calls.filter(call => call === 'revoke').length, 1);
});

test('browser observer exceptions cannot reject cleanup or cause duplicate notifications', async () => {
  const h = webFilesHarness(); let observed = 0;
  const file = await h.api.open(attachment(), fixture(), h.guard, () => { observed++; throw Error('observer failed'); });
  await file.dispose(); await file.dispose(); assert.equal(observed, 1);
  await assert.rejects(h.api.handoff(file, h.guard)); assert.equal(h.state.calls.includes('download'), false);
});

test('browser observed artifact preserves synchronous handoff identity and notifies after release', async () => {
  const h = webFilesHarness(), observed: number[] = [];
  const file = await h.api.open(attachment(), fixture(), h.guard, () => { observed.push(h.state.urls.size); });
  const handoff = h.api.handoff(file, h.guard);
  assert.ok(h.state.calls.includes('download')); assert.deepEqual(observed, []);
  await handoff; await file.dispose(); assert.deepEqual(observed, [0]);
});
