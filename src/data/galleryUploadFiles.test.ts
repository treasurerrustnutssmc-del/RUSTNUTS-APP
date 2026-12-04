import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import test from 'node:test';
import { createGalleryUploadNamespace, galleryUploadNamespaceKey, GALLERY_UPLOAD_LIMITS as limits } from '../domain/galleryUploadJournal';
import { createGalleryUploadLocalAdapters } from './galleryUploadJournal';
import { digest, diskFixture, guard, id } from './galleryUploadLocal.testkit';
const namespace = createGalleryUploadNamespace('https://example.supabase.co', id(1));
test('source admission measures disk bytes rather than trusting picker metadata', async () => {
  const f = await diskFixture(); try {
    const source = { ...await f.source('measured bytes'), fileSize: 1 };
    const result = await createGalleryUploadLocalAdapters(f.disk, f.preparation).files.measure(source, guard);
    assert.equal(result.bytes, 14);
  } finally { await f.close(); }
});

test('owned preparation survives adapter replacement and refuses changed/missing bytes and path traversal', async () => {
  const f = await diskFixture(); try {
    const a = createGalleryUploadLocalAdapters(f.disk, f.preparation);
    const prepared = await a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: await f.source() }, guard);
    const b = createGalleryUploadLocalAdapters(f.disk, f.preparation);
    await b.files.verify(namespace, id(2), prepared.main, guard);
    await assert.rejects(b.files.read(namespace, id(2), { ...prepared.main, basename: '../../outside' }, guard));
    const name = `${await galleryUploadNamespaceKey(namespace, digest)}/bodies/${id(2)}/${prepared.main.basename}`;
    await fs.writeFile(f.resolve(name), 'differentbody');
    await assert.rejects(b.files.verify(namespace, id(2), prepared.main, guard), /changed|match/i);
    await assert.rejects(b.files.read(namespace, id(2), prepared.main, guard), /changed|match/i);
    await fs.rm(f.resolve(name)); await assert.rejects(b.files.verify(namespace, id(2), prepared.main, guard), /missing|changed/i);
  } finally { await f.close(); }
});

test('measured oversize source, disk reserve and retained-device limit reject before decode', async () => {
  const f = await diskFixture(); try {
    const source = await f.source(); const a = createGalleryUploadLocalAdapters(f.disk, f.preparation);
    const original = f.disk.sourceSize;
    f.disk.sourceSize = async () => limits.rawPhotoBytes + 1;
    await assert.rejects(a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: source }, guard), /100|large/i);
    f.disk.sourceSize = original; f.capacity(limits.diskReserveBytes);
    await assert.rejects(a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: source }, guard), /space|storage/i);
    f.capacity(2 ** 40, limits.deviceBytes);
    await assert.rejects(a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: source }, guard), /space|storage/i);
    assert.equal(f.calls.some(call => call.startsWith('photo:')), false);
  } finally { await f.close(); }
});

test('a partial copy cannot become an owned final body or overwrite a previous body', async () => {
  const f = await diskFixture(); try {
    const a = createGalleryUploadLocalAdapters(f.disk, f.preparation), source = await f.source();
    const prepared = await a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: source }, guard);
    await assert.rejects(a.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: source }, guard), /exist|already/i);
    f.disk.copySource = async (_source, name) => { await fs.writeFile(f.resolve(name), 'partial', { flag: 'wx' }); throw Error('interrupted copy'); };
    await assert.rejects(a.files.prepare(namespace, id(2), { id: id(4), label: 'Photo', media: source }, guard), /interrupted/);
    await a.files.verify(namespace, id(2), prepared.main, guard);
    assert.equal(f.calls.some(call => call.startsWith('moveNew:') && call.endsWith(`${id(4)}-main.jpg`)), false);
  } finally { await f.close(); }
});

test('concurrent owners share device admission so temporary copies cannot overcommit the retained limit', async () => {
  const f = await diskFixture(); try {
    f.capacity(2 ** 40, limits.deviceBytes - limits.preparedFileBytes - 20);
    const first = createGalleryUploadLocalAdapters(f.disk, f.preparation), second = createGalleryUploadLocalAdapters(f.disk, f.preparation);
    const source = await f.source();
    const result = await Promise.allSettled([
      first.files.prepare(namespace, id(2), { id: id(3), label: 'Photo', media: source }, guard),
      second.files.prepare(createGalleryUploadNamespace(namespace.project, id(9)), id(20), { id: id(21), label: 'Photo', media: source }, guard),
    ]);
    assert.equal(result.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(result.filter(r => r.status === 'rejected').length, 1);
  } finally { await f.close(); }
});
