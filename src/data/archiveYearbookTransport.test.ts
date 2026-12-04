import { createLiveArchiveBackend } from './archiveRepositoryLive';
import { createLiveSessionIdentity } from './liveSessionIdentity';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
function sub(name: string, exports: unknown) {
  const key = req.resolve(name);
  req.cache[key] = { exports, loaded: true, filename: key, id: key } as NodeJS.Module;
}
const approvedLogo = 'https://assets.fixture.invalid/approved-logo.png';
let expectedLogo: string | null = approvedLogo;
sub('./reportPdf', { reportAssets: async () => ({ logoSrc: expectedLogo, fontSrc: null }) });
const expected = [1, 2].map((slot) => ({
  slot,
  src: 'data:image/jpeg;base64,' + (slot === 1 ? 'AAAA' : 'BBBB'),
  width: 10,
  height: 20,
}));
const guard = () => {};
const allow = async () => {};
const issue = { html: '<p>book</p>', manifest: expected };
function fake(slot: number) {
  const f = expected[slot - 1];
  const img = {
    complete: true,
    naturalWidth: 10,
    naturalHeight: 20,
    src: f.src,
    currentSrc: f.src,
    srcset: '',
    parentElement: { tagName: 'FIGURE' },
    getAttribute: () => img.src,
    decode: async () => {},
  };
  return { getAttribute: () => String(slot), querySelectorAll: () => [img], img };
}
test('strict frame compares independent expected figures, dimensions, bytes and actual decode before printing', async (t) => {
  const { archiveYearbookTransport }: typeof import('./archiveYearbookTransport.web') = req(
    './archiveYearbookTransport.web',
  );
  for (const scenario of [
    'ok',
    'zero',
    'missing',
    'extra',
    'duplicate',
    'swapped',
    'bytes',
    'resolved bytes',
    'dimensions',
    'decode',
    'timeout',
    'abort',
    'final change',
    'stray JPEG',
    'late stray JPEG',
    'wrong logo',
    'duplicate logo',
    'missing logo',
    'no artwork',
    'unexpected artwork',
    'late changed logo',
    'print-only picture',
    'late responsive source',
  ])
    await t.test(scenario, async (t) => {
      expectedLogo = ['no artwork', 'unexpected artwork'].includes(scenario) ? null : approvedLogo;
      const figs = [fake(1), fake(2)];
      if (scenario === 'zero') figs.length = 0;
      if (scenario === 'missing') figs.pop();
      if (scenario === 'extra') figs.push(fake(2));
      if (scenario === 'duplicate') figs[1] = fake(1);
      if (scenario === 'swapped') figs.reverse();
      if (scenario === 'bytes') figs[0].img.src = expected[1].src;
      if (scenario === 'resolved bytes') figs[0].img.currentSrc = expected[1].src;
      if (scenario === 'dimensions') figs[0].img.naturalWidth = 9;
      if (scenario === 'decode')
        figs[0].img.decode = async () => {
          throw Error('Bad JPEG');
        };
      if (scenario === 'print-only picture') figs[0].img.parentElement = { tagName: 'PICTURE' };
      const stop = new AbortController();
      let removed = 0,
        prints = 0;
      let loaded = () => {};
      let done = () => {};
      const logo = {
        ...fake(1).img,
        src: approvedLogo,
        currentSrc: approvedLogo,
        getAttribute: (name: string) => (name === 'src' ? logo.src : 'logo'),
      };
      const inventory = [
        ...(['missing logo', 'no artwork'].includes(scenario) ? [] : [logo]),
        ...figs.map((f) => f.img),
      ];
      if (scenario === 'stray JPEG') inventory.push(fake(2).img);
      if (scenario === 'wrong logo') {
        logo.src = expected[0].src;
        logo.currentSrc = logo.src;
      }
      if (scenario === 'duplicate logo') inventory.push({ ...logo });
      const frame = {
        setAttribute: (k: string, v: string) => {
          if (k === 'title') assert.equal(v, 'Illustrated yearbook print preview');
        },
        style: {},
        onload: null as null | (() => Promise<void>),
        remove: () => {
          removed++;
        },
        srcdoc: '',
        contentDocument: {
          fonts: { ready: Promise.resolve() },
          images: inventory,
          querySelectorAll: () => figs,
        },
        contentWindow: {
          focus() {},
          addEventListener: (_k: string, fn: () => void) => {
            done = fn;
          },
          print() {
            prints++;
            done();
          },
        },
      };
      const prior = Object.getOwnPropertyDescriptor(globalThis, 'document');
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: {
          createElement: () => frame,
          body: {
            appendChild() {
              loaded();
              if (!['timeout', 'abort'].includes(scenario)) void frame.onload?.();
            },
          },
        },
      });
      try {
        if (scenario === 'timeout') t.mock.timers.enable({ apis: ['setTimeout'] });
        const appended = new Promise<void>((r) => {
          loaded = r;
        });
        const pending = archiveYearbookTransport.prepareIssue(
          issue,
          'Club-yearbook-2021.pdf',
          guard,
          allow,
          stop.signal,
        );
        await appended;
        if (scenario === 'timeout') t.mock.timers.tick(15001);
        if (scenario === 'abort') stop.abort();
        if (
          [
            'ok',
            'no artwork',
            'final change',
            'late stray JPEG',
            'late changed logo',
            'late responsive source',
          ].includes(scenario)
        ) {
          const file = await pending;
          if (['ok', 'no artwork'].includes(scenario)) await file.share(guard, allow);
          else
            await assert.rejects(
              file.share(guard, async () => {
                if (scenario === 'late responsive source') figs[0].img.srcset = expected[1].src + ' 2x';
                else if (scenario === 'late stray JPEG') inventory.push(fake(2).img);
                else if (scenario === 'late changed logo') {
                  logo.src = expected[0].src;
                  logo.currentSrc = logo.src;
                } else figs[1].img.src = expected[0].src;
              }),
            );
          file.dispose();
          file.dispose();
        } else await assert.rejects(pending, scenario);
        assert.equal(removed, 1, scenario);
        assert.equal(prints, ['ok', 'no artwork'].includes(scenario) ? 1 : 0, scenario);
      } finally {
        if (scenario === 'timeout') t.mock.timers.reset();
        if (prior) Object.defineProperty(globalThis, 'document', prior);
        else Reflect.deleteProperty(globalThis, 'document');
      }
    });
});
test('yearbook native adapter uses reviewed titled factory, A4, named file and explicit OS share', async () => {
  let shares = 0,
    prints = 0,
    deletes = 0;
  const files = new Set<string>();
  class File {
    uri: string;
    constructor(p: string, name?: string) {
      this.uri = name ? p + '/' + name : p;
    }
    get exists() {
      return files.has(this.uri);
    }
    move(f: File) {
      files.delete(this.uri);
      files.add(f.uri);
    }
    delete() {
      files.delete(this.uri);
      deletes++;
    }
  }
  sub('expo-crypto', { randomUUID: () => 'fixture' });
  sub('expo-file-system', { File, Paths: { cache: 'cache' } });
  sub('expo-print', {
    async printToFileAsync(v: unknown) {
      assert.deepEqual(v, { html: issue.html, width: 595, height: 842 });
      prints++;
      files.add('temp');
      return { uri: 'temp' };
    },
  });
  sub('expo-sharing', {
    isAvailableAsync: async () => true,
    shareAsync: async (uri: string, opts: unknown) => {
      assert.ok(files.has(uri) && uri.endsWith('Club-yearbook-2021.pdf'));
      assert.deepEqual(opts, {
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
        dialogTitle: 'Share Illustrated yearbook',
      });
      shares++;
    },
  });
  const { archiveYearbookTransport }: typeof import('./archiveYearbookTransport') = req(
    './archiveYearbookTransport',
  );
  const artifact = await archiveYearbookTransport.prepareIssue(
    issue,
    'Club-yearbook-2021.pdf',
    guard,
    allow,
    new AbortController().signal,
  );
  assert.equal(prints, 1);
  assert.equal(shares, 0);
  await artifact.share(guard, allow);
  artifact.dispose();
  assert.equal(deletes, 1);
  assert.equal(shares, 1);
});
test('pinned yearbook RPC enforces advertised and consumed response bounds and discards a retired response', async () => {
  const owner = 'a4000000-0000-4000-8000-000000000012',
    sid = 'a4000000-0000-4000-8000-000000000013';
  const token = [{ alg: 'RS256' }, { sub: owner, session_id: sid }, 'sig']
    .map((v) => Buffer.from(JSON.stringify(v)).toString('base64url'))
    .join('.');
  for (const problem of ['advertised', 'streamed', 'malformed', 'retired', 'valid'] as const) {
    const identity = createLiveSessionIdentity();
    identity.observe(owner, sid);
    let canceled = false;
    const backend = createLiveArchiveBackend({
      ownerId: owner,
      url: 'https://fixture.invalid',
      key: 'synthetic',
      identity,
      guard() {},
      getSession: async () => ({
        data: { session: { user: { id: owner }, access_token: token } },
        error: null,
      }),
      fetcher: async (url, init) => {
        assert.equal(new URL(String(url)).pathname, '/rest/v1/rpc/archive_yearbook_check');
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + token);
        if (problem === 'retired') identity.observe(owner, null);
        if (problem === 'streamed')
          return new Response(
            new ReadableStream({
              start(c) {
                c.enqueue(new Uint8Array(700));
                c.enqueue(new Uint8Array(400));
              },
              cancel() {
                canceled = true;
              },
            }),
          );
        return new Response(problem === 'malformed' ? 'indeterminate' : 'null', {
          headers: problem === 'advertised' ? { 'content-length': '1025' } : {},
        });
      },
    });
    const req = backend.call('archive_yearbook_check', { p_request: {} }, new AbortController().signal);
    if (problem === 'valid') assert.equal(await req, null);
    else await assert.rejects(req);
    if (problem === 'streamed') assert.equal(canceled, true);
  }
});
