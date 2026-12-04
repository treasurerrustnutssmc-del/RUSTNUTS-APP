import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildDemoData } from './demoData';
import { createDemoGuestPassSource } from './demoGuestPassSource';
import { createDemoHomeSafeLifetime } from './homeSafeLifetime';
import { createDemoOfficerContinuityReader } from './officerContinuitySource';
import { createOfficerContinuityExport } from './officerContinuityExport';

const req = createRequire(import.meta.url);
const substitute = (name: string, exports: unknown) => {
  const path = req.resolve(name);
  req.cache[path] = { id: path, filename: path, loaded: true, exports } as NodeJS.Module;
};

const shareTitles: string[] = [], removed: string[] = [], files = new Set<string>();
class TempFile {
  uri: string;
  constructor(path: string, name?: string) { this.uri = name ? path + '/' + name : path; }
  get exists() { return files.has(this.uri); }
  move(destination: TempFile) { files.delete(this.uri); files.add(destination.uri); }
  delete() { removed.push(this.uri); files.delete(this.uri); }
}
substitute('expo-crypto', { randomUUID: () => 'fixture-temp' });
substitute('expo-file-system', { File: TempFile, Paths: { cache: '/test-cache' } });
substitute('expo-print', {
  async printToFileAsync(options: { html: string; width: number; height: number }) {
    assert.deepEqual(options, { html: '<p>Synthetic</p>', width: 595, height: 842 });
    files.add('/generated.pdf');
    return { uri: '/generated.pdf' };
  },
});
substitute('expo-sharing', {
  isAvailableAsync: async () => true,
  async shareAsync(uri: string, options: { dialogTitle: string; mimeType: string; UTI: string }) {
    assert.ok(files.has(uri));
    shareTitles.push(options.dialogTitle);
    assert.equal(options.mimeType, 'application/pdf');
    assert.equal(options.UTI, 'com.adobe.pdf');
  },
});
substitute('./reportPdf', { reportAssets: async () => ({ logoSrc: null, fontSrc: null }) });
const { clubYearReportTransport: nativeClubYear, createTitledReportTransport: nativeTitled }:
  typeof import('./clubYearReportTransport') = req('./clubYearReportTransport');
const { clubYearReportTransport: webClubYear, createTitledReportTransport: webTitled }:
  typeof import('./clubYearReportTransport.web') = req('./clubYearReportTransport.web');
const guard = () => {};
const authorize = async () => {};

test('the actual native binding uses the existing Club year title and the officer-specific share title', async () => {
  assert.equal(typeof nativeTitled, 'function', 'the actual native adapter must support a caller-supplied report title');
  for (const transport of [nativeClubYear, nativeTitled('Officer handover index')]) {
    const artifact = await transport.prepare('<p>Synthetic</p>', 'index.pdf', guard, authorize);
    await artifact.share(guard, authorize);
    artifact.dispose();
  }
  assert.deepEqual(shareTitles, ['Share Club year report', 'Share Officer handover index']);
  assert.deepEqual(removed, ['/test-cache/fixture-temp-index.pdf', '/test-cache/fixture-temp-index.pdf']);
  assert.equal(files.size, 0);
});

function installPrintFrames(print: (afterPrint: () => void) => void) {
  const frames: FakeFrame[] = [];
  let prints = 0, discarded = 0;
  class FakeFrame {
    attributes = new Map<string, string>();
    style = { cssText: '' };
    srcdoc = '';
    onload: (() => Promise<void>) | null = null;
    contentDocument = { fonts: { ready: Promise.resolve() }, images: [] };
    contentWindow = {
      focus() {},
      addEventListener: (_name: string, listener: () => void) => { this.afterPrint = listener; },
      print: () => { prints++; print(this.afterPrint); },
    };
    afterPrint = () => {};
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    remove() { discarded++; }
  }
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement(tag: string) { assert.equal(tag, 'iframe'); return new FakeFrame(); },
    body: { appendChild(frame: FakeFrame) { frames.push(frame); void frame.onload?.(); } },
  } });
  return { frames, prints: () => prints, discarded: () => discarded, restore() {
    if (prior) Object.defineProperty(globalThis, 'document', prior);
    else Reflect.deleteProperty(globalThis, 'document');
  } };
}

test('the actual browser iframe binding keeps the existing title and applies the officer title without navigating', async () => {
  assert.equal(typeof webTitled, 'function', 'the actual browser adapter must label its iframe for the caller’s report');
  const browser = installPrintFrames(afterPrint => afterPrint());
  try {
    for (const transport of [webClubYear, webTitled('Officer handover index')]) {
      const artifact = await transport.prepare('<p>Synthetic</p>', 'index.pdf', guard, authorize);
      await artifact.share(guard, authorize);
      artifact.dispose();
    }
  } finally { browser.restore(); }
  assert.deepEqual(browser.frames.map(frame => frame.attributes.get('title')), ['Club year report print preview', 'Officer handover index print preview']);
  assert.deepEqual(browser.frames.map(frame => frame.srcdoc), ['<p>Synthetic</p>', '<p>Synthetic</p>']);
  assert.equal(browser.prints(), 2);
  assert.equal(browser.discarded(), 2);
});

test('without afterprint the browser timeout disposes its frame and asks the officer to check the destination', async t => {
  const now = '2026-12-04T02:00:00.000Z';
  const data = buildDemoData(new Date(now));
  const officer = data.members.find(member => member.id === 'm-rusty')!;
  const source = createDemoOfficerContinuityReader({ source: createDemoGuestPassSource(data),
    lifetime: createDemoHomeSafeLifetime(officer, data.members), now: () => now,
    digest: async value => createHash('sha256').update(value).digest('base64') });
  const controller = createOfficerContinuityExport({ source, folder: { chapterId: null, role: null },
    transport: webTitled('Officer handover index'), current: () => true });
  let printRequested!: () => void;
  const requested = new Promise<void>(done => { printRequested = done; });
  const browser = installPrintFrames(() => printRequested());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    controller.connect();
    await controller.setActive(true);
    controller.preview(controller.snapshot().read);
    const index = controller.snapshot().index;
    assert.ok(index);
    const attempt = controller.export(index);
    await requested;
    t.mock.timers.tick(59_999);
    await Promise.resolve();
    assert.equal(controller.snapshot().phase, 'sharing');
    assert.equal(controller.snapshot().message, null);
    assert.equal(browser.discarded(), 0);
    t.mock.timers.tick(1);
    await attempt;
    assert.equal(browser.prints(), 1);
    assert.equal(browser.discarded(), 1);
    assert.equal(controller.snapshot().error, null);
    assert.equal(controller.snapshot().message, 'Check the destination you chose for your copy.');
  } finally { controller.disconnect(); browser.restore(); }
});
