import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveObjectKey, type ArchiveInput, type ArchiveSelectionRef } from '../domain/archiveMaterial';
import { ArchiveTransportError, beginArchiveSession, type ArchiveBackend } from './archiveRepository';
import { captureArchivePhotos, type ExactPhoto } from './chat/privatePhotoOriginal';
import { readFileSync } from 'node:fs';
const bytes = new Uint8Array(readFileSync(new URL('./fixtures/maintenanceAttachments/receipt-baseline.jpg', import.meta.url)));
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const input: ArchiveInput = {
  date: null,
  time: null,
  photoCredit: null,
  source: null,
  accountKind: 'document',
  account: 'Owner words',
  narrator: null,
  rideVisible: false,
  order: null,
  stop: null,
  historyOffer: true,
  pdfAllowed: true
};
const pair: ArchiveSelectionRef = {
  galleryId: 'gallery',
  historyId: 'entry',
  ownerVersion: id(1),
  placementVersion: id(2)
};
const scope = {
    scope: 'entry' as const,
    ...pair
  },
  s = new AbortController().signal;
function setup(options: { stopReply?:unknown; malformedLaterRow?: boolean; beforeExact?: () => Promise<void>; byteLength?: number } = {}) {
  let owner = 'owner',
    available = true,
    revision = 'r1',
    words = 'Owner words',
    length = options.byteLength ?? bytes.length,
    payload = bytes,
    grant = true,
    signs = 0,
    opens = 0;
  let afterSign = () => {},
    afterEof = () => {};
  const exact: ExactPhoto = {
    ref: {
      kind: 'gallery_media',
      targetId: 'gallery'
    },
    conversationId: null,
    path: 'demo/one.jpg',
    kind: 'photo',
    authorId: 'owner',
    rideTitle: null,
    rideId: null,
    caption: 'Caption',
    postedAt: '2025-01-01T00:00:00Z'
  };
  const original = () => ({
    kind: 'demo-bundled' as const,
    objectId: 'asset',
    bytes: length,
    contentType: 'image/jpeg',
    revision
  });
  const key = archiveObjectKey(original());
  const refRow = () => ({
    ...scope,
    caption: exact.caption,
    date: null,
    time: null,
    photoCredit: null,
    source: null,
    accountKind: 'document',
    account: words,
    narrator: null,
    objectKey: key
  });
  const witness = {
    galleryId: 'gallery',
    uploadedBy: 'owner',
    kind: 'photo',
    path: exact.path,
    postedAt: exact.postedAt,
    rideId: null,
    rideTitle: null,
    caption: 'Caption',
    objectKey: key,
    stop: null
  };
  let bound = true;
  const backend: ArchiveBackend = {
    async call(name, args) {
      if(name==='archive_stops')return options.stopReply;
      if(name==='archive_page')return {rows:[{ref:scope,key:['gallery']}],next:{scope:'entry',target:'entry',year:null,query:null,key:['gallery']}};
      if (name === 'archive_check') {
        if (options.malformedLaterRow) return [refRow(), { ...refRow(), galleryId: 'second', caption: 42 }];
        return grant ? [refRow()] : null;
      }
      if (name === 'archive_detail') {
        if ((args.p_ref as {
          scope: string;
        }).scope === 'own') return {
          scope: 'own',
          galleryId: 'gallery',
          ownerVersion: id(1),
          state: bound ? 'bound' : 'unbound-private',
          input,
          witness: bound ? witness : null,
          controls: {
            rideVisible: false,
            historyOffer: bound,
            pdfAllowed: bound
          }
        };
        const p = args.p_ref as {scope: string};
        if (p.scope === 'offer') return grant ? { ...refRow(), ...p } : null;
        return grant ? refRow() : null;
      }
      throw Error('unexpected ' + name);
    }
  };
  const begin = () => beginArchiveSession({
    owner,
    mode: 'demo',
    today: '2026-12-04',
    guard() {},
    changed() {},
    backend,
    photos: captureArchivePhotos({
      mode: 'demo',
      guard() {},
      async read() {
        await options.beforeExact?.();
        return available ? structuredClone(exact) : null;
      },
      async inspect() {
        return original();
      },
      async acquire(_item, o, op) {
        await op.beforeSign?.();
        signs++;
        afterSign();
        return {
          kind: 'demo-bundled',
          original: o as ReturnType<typeof original>,
          asset: 1
        };
      }
    }),
    open: async t => {
      opens++;
      let read = false;
      return {
        original: t.original,
        contentType: 'image/jpeg',
        expectedBytes: bytes.length,
        read: async () => {
          if (read) {
            afterEof();
            return null;
          }
          read = true;
          return payload;
        },
        abort() {},
        async close() {}
      };
    }
  });
  return {
    begin,
    send(data:Uint8Array){payload=Uint8Array.from(data);},
    resize() {
      length++;
    },
    replace() {
      revision = 'r2';
    },
    revoke() {
      grant = false;
    },
    hide() {
      available = false;
    },
    other() {
      owner = 'other';
    },
    draft() {
      bound = false;
      input.historyOffer = false;
      input.pdfAllowed = false;
    },
    restore() {
      input.historyOffer = true;
      input.pdfAllowed = true;
    },
    changeWords() {
      words = 'Different';
    },
    counts: () => [signs, opens],
    atSign(fn: () => void) {
      afterSign = fn;
    },
    atEof(fn: () => void) {
      afterEof = fn;
    }
  };
}
test('checked original byte length includes removed metadata; proof is frozen, capture-bound and field copies cannot authorize bytes', async () => {
  const f = setup(),
    a = f.begin(),
    b = f.begin(),
    proof = (await a.openFigure(scope, s))!;
  assert.deepEqual(Object.keys(proof), ['originalBytes']);
  assert.ok(Object.isFrozen(proof));
  assert.equal(proof.originalBytes, bytes.length);
  assert.deepEqual(f.counts(), [0, 0]);
  await assert.rejects(b.readArchiveJpeg(proof, s));
  await assert.rejects(a.readArchiveJpeg({
    ...proof
  }, s));
  const image = await a.readArchiveJpeg(proof, s);
  assert.ok(image.bytes.length < proof.originalBytes);
});
test('whole selection is rechecked before sign, byte-open and after checked EOF', async () => {
  for (const boundary of ['sign', 'open', 'eof']) {
    const f = setup(),
      a = f.begin(),
      purpose = {
        scope: 'yearbook' as const,
        year: 2025,
        refs: [pair],
        ref: pair
      };
    const proof = (await a.openFigure(purpose, s))!;
    if (boundary === 'sign') f.revoke();else if (boundary === 'open') f.atSign(f.revoke);else f.atEof(f.revoke);
    await assert.rejects(a.readArchiveJpeg(proof, s));
    assert.deepEqual(f.counts(), boundary === 'sign' ? [0, 0] : boundary === 'open' ? [1, 0] : [1, 1]);
  }
});
test('changed original masks bound words and image; owner controls survive and fresh owner may review current facts', async () => {
  const f = setup(),
    a = f.begin(),
    own = {
      scope: 'own' as const,
      galleryId: 'gallery'
    };
  f.replace();
  assert.equal(await a.detail(scope, s), null);
  assert.equal(await a.openFigure(scope, s), null);
  const management = await a.detail(own, s);
  assert.equal(management?.input, null);
  assert.ok(management?.controls);
  const fresh = await a.reviewOwn('gallery', id(1), null, s);
  assert.ok(fresh?.objectKey.includes('r2'));
});
test('fresh unbound-private owner reads current text without an object binding; forged owner or lost ordinary access cannot restore it', async () => {
  const f = setup();
  f.draft();
  try {
    const own = {
      scope: 'own' as const,
      galleryId: 'gallery'
    };
    assert.equal((await f.begin().detail(own, s))?.input?.account, 'Owner words');
    assert.equal(await f.begin().openFigure({
      ...own,
      ownerVersion: id(1)
    }, s), null);
    f.other();
    assert.equal(await f.begin().detail(own, s), null);
    f.hide();
    assert.equal(await f.begin().detail(own, s), null);
  } finally {
    f.restore();
  }
});
test('the issued proof rejects a changed length, original revision, projected account or ordinary access before signing', async () => {
  for (const change of ['resize', 'replace', 'changeWords', 'hide'] as const) {
    const f = setup(),
      session = f.begin(),
      proof = (await session.openFigure(scope, s))!;
    f[change]();
    await assert.rejects(session.readArchiveJpeg(proof, s));
    assert.deepEqual(f.counts(), [0, 0]);
    await assert.rejects(session.readArchiveJpeg(proof, s));
  }
});

test('an empty receiver-filtered page retains its complete SQL cursor',async()=>{
  const f=setup();f.replace();
  const result=await f.begin().page({scope:'entry',target:'entry',year:null,limit:1},null,s);
  assert.deepEqual(result,{rows:[],next:{scope:'entry',target:'entry',year:null,query:null,key:['gallery']}});
});

test('a genuine composite proof requires an exact-length original through EOF',async()=>{
  for(const data of [bytes.slice(0,-1),Uint8Array.from([...bytes,0])]){
    const f=setup(),a=f.begin(),proof=await a.openFigure(scope,s);
    assert.ok(proof);f.send(data);
    await assert.rejects(a.readArchiveJpeg(proof,s));
    assert.deepEqual(f.counts(),[1,1]);await assert.rejects(a.readArchiveJpeg(proof,s));
  }
});

test('simultaneous preparations for the same selection target each receive one usable original',async()=>{
  const f=setup(),a=f.begin(),purpose={scope:'yearbook' as const,year:2025,refs:[pair],ref:pair};
  const proofs=await Promise.all([a.openFigure(purpose,s),a.openFigure(purpose,s)]);
  for(const proof of proofs){assert.ok(proof);assert.ok((await a.readArchiveJpeg(proof,s)).width);}
  assert.deepEqual(f.counts(),[2,2]);
});

test('a malformed later selection row rejects the batch before any physical lookup can start or reject unhandled', async () => {
  const unhandled: unknown[] = [];
  const collect = (reason: unknown) => { unhandled.push(reason); };
  let calls = 0;
  const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));
  const f = setup({
    malformedLaterRow: true,
    async beforeExact() {
      calls++;
      await nextTurn();
      throw new Error('Synthetic ordinary lookup failure');
    },
  });
  process.on('unhandledRejection', collect);
  try {
    const a = f.begin(), refs = [pair, { ...pair, galleryId: 'second' }];
    await assert.rejects(a.check(2025, refs, s), ArchiveTransportError);
    await nextTurn();
    await nextTurn();
    assert.equal(calls, 0);
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', collect); }
});

test('bound-form review refuses reusing words from another original while explicit replacement review remains possible', async () => {
  const f = setup(),
    repo = f.begin();
  assert.ok(await repo.reviewOwn('gallery', id(1), null, s, 'bound-form'));
  f.replace();
  assert.equal(await repo.reviewOwn('gallery', id(1), null, s, 'bound-form'), null);
  assert.equal(await repo.reviewOwn('gallery', id(1), null, s, 'retained'), null);
  assert.ok(await repo.reviewOwn('gallery', id(1), null, s));
});

test('ordinary original review uses one current offer proof per capture and guards displayed bytes through return', async () => {
  const offer = { ...pair, scope: 'offer' as const };
  const drain = async (input: import('./archiveRepository').OfferImageInput) => {
    assert.deepEqual(Object.keys(input).sort(), ['bytes', 'contentType', 'read']);
    let total = 0;
    for (let piece = await input.read(); piece; piece = await input.read()) total += piece.length;
    assert.equal(total, input.bytes);
  };
  for (const boundary of [
    'valid',
    'foreign',
    'copied',
    'entry',
    'before sign',
    'after sign',
    'eof',
    'after display',
    'no display',
  ]) {
    const f = setup(),
      a = f.begin(),
      proof = await a.openFigure(boundary === 'entry' ? scope : offer, s);
    assert.ok(proof);
    if (boundary === 'foreign') {
      await assert.rejects(f.begin().readOfferOriginal(proof, s, drain));
      assert.deepEqual(f.counts(), [0, 0]);
      continue;
    }
    if (boundary === 'copied') {
      await assert.rejects(a.readOfferOriginal({ ...proof }, s, drain));
      assert.deepEqual(f.counts(), [0, 0]);
      continue;
    }
    if (boundary === 'before sign') f.revoke();
    if (boundary === 'after sign') f.atSign(f.replace);
    if (boundary === 'eof') f.atEof(f.changeWords);
    const reading = a.readOfferOriginal(proof, s, boundary === 'no display' ? async () => {} : drain);
    if (boundary === 'valid' || boundary === 'after display') {
      const verify = await reading;
      await verify();
      if (boundary === 'after display') {
        f.hide();
        await assert.rejects(verify());
      }
    } else await assert.rejects(reading);
    const counts = ['entry', 'before sign'].includes(boundary) ? [0, 0] : boundary === 'after sign' ? [1, 0] : [1, 1];
    assert.deepEqual(f.counts(), counts, boundary);
    await assert.rejects(a.readOfferOriginal(proof, s, drain));
    assert.deepEqual(f.counts(), counts);
  }
});

test('ordinary offer proof exceeding the verified per-file limit cannot sign or acquire bytes', async () => {
  const f = setup({ byteLength: 50 * 1024 * 1024 + 1 }),
    session = f.begin(),
    proof = await session.openFigure({ ...pair, scope: 'offer' }, s);
  assert.ok(proof);
  await assert.rejects(session.readOfferOriginal(proof, s, async () => assert.fail('Oversized original was opened')));
  assert.deepEqual(f.counts(), [0, 0]);
});
test('stop replies require a bounded nonblank name and an existing ride-plan kind', async () => {
  const stop = {
    rideId: 'ride',
    planVersion: '2025-01-01T00:00:00Z',
    index: 0,
    name: '🏍'.repeat(60),
    kind: 'regroup',
  };
  assert.equal(
    (
      await setup({ stopReply: [stop] })
        .begin()
        .stops('gallery', s)
    )[0].name,
    stop.name,
  );
  const padded = { ...stop, name: ' ' + stop.name + ' ' };
  assert.equal(
    (
      await setup({ stopReply: [padded] })
        .begin()
        .stops('gallery', s)
    )[0].name,
    padded.name,
  );
  for (const patch of [{ name: '' }, { name: '  ' }, { name: '🏍'.repeat(61) }, { kind: 'imaginary' }]) {
    await assert.rejects(
      setup({ stopReply: [{ ...stop, ...patch }] })
        .begin()
        .stops('gallery', s),
    );
  }
});
