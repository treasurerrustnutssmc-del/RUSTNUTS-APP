import { inflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { createAlbumCapture, advanceAlbumPage, toggleAlbumSelection, captureAlbumPlan } from '../domain/albumExport';
import { openOwnedInput } from './albumExportFiles.shared';
import { createAlbumExportFiles as webFiles } from './albumExportFiles.web';
import { writeAlbumZip } from './albumExportZip';
import { ArchiveWriteUncertain, ArchiveMutationRefused } from './archiveRepository';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { ChatContextValue } from './chat/chatContext';
import type { SocialContextValue } from './social/socialContext';
import type { ClubData } from '../domain/types';
import type { ArchiveInput } from '../domain/archiveMaterial';
const req = createRequire(import.meta.url);
const {
  mount,
  server,
  bytes,
  id
} = req('./archiveProvider.testkit.cjs') as {
  mount(mode: 'demo' | 'live', remote?: ReturnType<typeof server>): {
    store: {
      setChat(fn: (chat: import('./chat/demoChatActions').ChatData) => import('./chat/demoChatActions').ChatData): void;
    };
    club: ClubData;
    social: SocialContextValue;
    chat: ChatContextValue;
    owner: {
      id: string;
    };
    settle(): Promise<void>;
    render():void;
    select(id: string): void;
    rotate(): void;
    erase(id?:string):void; modeSwitch():void;
    renew(): void;
    drift():()=>void;
    close(): void;
  };
  server: () => {
    fetch: typeof fetch;
    owner: {
      id: string;
    };
    keeper: {
      id: string;
    };
    calls: {
      route: string;
      subject: string;storageSign:boolean;storageInfo:boolean;
      token: string;
    }[];
    version: string;
    byteAt:number[];platformBytes?:boolean;byteGets?:number;versions:Map<string,string>; reported:Map<string,string[]>;
    seedSession:{now():Date};readSeedClock?:()=>Date;
    gallery:{id:string;path:string;rideId:string|null;uploadedBy:string;removedAt:string|null}[];
    historyWrite?:()=>Promise<void>;
    authFailure?:{status:number};failure?:{status:number;body:unknown};
    bodyOverride?: string;
    historyError: string | null;
    albumRows?: Record<string, unknown>[];
    originals?: Map<string, Uint8Array>;
    contentTypes?: Map<string, string>;
    club: ClubData;
    objectMissing: boolean;
    ordinaryOverride?: unknown;
    blocks: {
      blockerId: string;
      blockedId: string;
    }[];
    history: {
      id: string;
      title: string;
      happenedOn: string;
      archivedAt: null;
    }[];
    signed: number;
    sign: (() => Promise<void>) | null;
    eof: (() => Promise<void>) | null;
    before: ((route: string,args:Record<string,unknown>,url:URL) => Promise<void>) | null;
    after: ((route: string) => Promise<void>) | null;
  };
  bytes: Uint8Array;
  id: (n: number) => string;
};
export type ArchiveProviderTestKit={mount:typeof mount;server:typeof server;id:typeof id};
const s = new AbortController().signal;
const input: ArchiveInput = {
  date: null,
  time: null,
  photoCredit: 'Owner',
  source: null,
  accountKind: 'document',
  account: 'Recorded here',
  narrator: null,
  rideVisible: false,
  order: null,
  stop: null,
  historyOffer: true,
  pdfAllowed: true
};
for (const mode of ['demo', 'live'] as const) test('real ' + mode + ' chat and social providers authorize owner review, keeper placement, member reading and withdrawal', async () => {
  const remote = server(),
    originalFetch = globalThis.fetch;
  globalThis.fetch = remote.fetch;
  const tree = mount(mode, remote),
    other = mode === 'live' ? mount(mode, remote) : tree;
  const begin = (t = tree) => t.social.archive.begin(() => {});
  try {
    await tree.settle();
    await other.settle();
    let gid = id(5);
    if (mode === 'demo') {
      const file = new File([Uint8Array.from(bytes)], 'club.jpg', {
        type: 'image/jpeg'
      });
      const request = tree.chat.gallerySession('archive', {
        rideId: null,
        albumChosen: true,
        requireRecentAlbum: false,
        websiteOk: false,
        consent: false,
        caption: 'Club archive',
        files: [{
          id: 'file',
          label: 'club',
          media: {
            kind: 'photo',
            file,
            uri: 'blob:https://demo.invalid/club',
            width: 1,
            height: 1,
            fileSize: file.size,
            mimeType: file.type,
            durationMs: null
          }
        }]
      });
      assert.equal((await request.submit())?.count, 1);
      assert.equal((await request.submit())?.count, 1);
      await tree.settle();
      const page = await tree.chat.searchPhotos({
        query: 'Club archive'
      });
      gid = page.items.find(p => p.gallery?.caption === 'Club archive')!.id;
    }
    const own = {
        scope: 'own' as const,
        galleryId: gid
      },
      ownerSession = begin();
    const witness = await ownerSession.reviewOwn(gid, null, null, s);
    assert.ok(witness);
    assert.equal(witness.galleryId, gid);
    const version = await ownerSession.save(gid, null, randomUUID(), {
      op: 'write',
      input,
      witness,
      affirmed: ['history', 'pdf']
    }, s);
    assert.throws(ownerSession.guard);
    await tree.settle();
    const keep = mode === 'demo' ? 'm-rusty' : remote.keeper.id;
    other.select(keep);
    await other.settle();
    const keeper = begin(other),
      offers = await keeper.page({
        scope: 'offers',
        target: null,
        year: null
      }, null, s);
    assert.equal(offers.rows[0]?.ref.galleryId, gid);
    const target = (await keeper.targets('', null, s)).rows[0];
    assert.ok(target);
    const placement = await keeper.place(gid, version, null, randomUUID(), target.id, s);
    await other.settle();
    const pair = {
      galleryId: gid,
      ownerVersion: version,
      historyId: target.id,
      placementVersion: placement
    };
    const entry = {
        scope: 'entry' as const,
        ...pair
      },
      a = begin(other);
    assert.equal((await a.detail(entry, s))?.account, 'Recorded here');
    const proof = await a.openFigure(entry, s);
    assert.ok(proof);
    assert.equal(proof.originalBytes, bytes.length);
    assert.ok((await a.readArchiveJpeg(proof, s)).bytes.length < bytes.length);
    if (mode === 'demo') {
      other.select(tree.owner.id);
      await tree.settle();
    }
    const owner = begin();
    await owner.save(gid, version, randomUUID(), {
      op: 'reduce',
      remove: ['history']
    }, s);
    await tree.settle();
    assert.equal(await begin(other).detail(entry, s), null);
    assert.equal((await begin().detail(own, s))?.controls?.historyOffer, false);
    if (mode === 'live') {
      assert.ok(remote.calls.some(c => c.subject === remote.keeper.id && c.route === 'archive_place'));
    }
  } finally {
    other.close();
    tree.close();
    globalThis.fetch = originalFetch;
  }
});
test('mounted live transport keeps same-session refresh, retires a renewed login and distinguishes incomplete replies and History retry', async () => {
  const remote = server(),
    previous = globalThis.fetch;
  globalThis.fetch = remote.fetch;
  const tree = mount('live', remote);
  try {
    await tree.settle();
    assert.equal(tree.social.historyRead.phase, 'ready');
    assert.equal(tree.social.history.length, 1);
    const capture = tree.social.archive.begin(() => {});
    const own = {
      scope: 'own' as const,
      galleryId: id(5)
    };
    const rev = tree.social.archive.revision;
    tree.rotate();
    assert.equal((await capture.detail(own, s))?.state, 'absent');
    capture.guard();
    assert.equal(tree.social.archive.revision, rev);
    remote.bodyOverride = '';
    await assert.rejects(capture.detail(own, s));
    remote.bodyOverride = '{}';
    await assert.rejects(capture.detail(own, s));
    remote.bodyOverride = undefined;
    let release!: () => void, entered!: () => void;
    const hit = new Promise<void>(r => {
        entered = r;
      }),
      gate = new Promise<void>(r => {
        release = r;
      });
    remote.before = async route => {
      if (route === 'archive_detail') {
        remote.before = null;
        entered();
        await gate;
      }
    };
    const pending = capture.detail(own, s);
    await hit;
    tree.renew();
    release();
    await assert.rejects(pending);
    assert.throws(capture.guard);
    const exposed=tree.social.archive.begin(()=>{}),restore=tree.drift();
    await assert.rejects(exposed.detail(own,s));restore();assert.throws(exposed.guard);
    remote.historyError = '42P01';
    tree.social.historyRead.retry();
    await tree.settle();
    assert.equal(tree.social.historyRead.phase, 'unavailable');
    assert.equal(tree.social.history.length, 0);
    remote.historyError = 'temporary';
    tree.social.historyRead.retry();
    await tree.settle();
    assert.equal(tree.social.historyRead.phase, 'error');
    remote.historyError = null;
    tree.social.historyRead.retry();
    await tree.settle();
    assert.equal(tree.social.historyRead.phase, 'ready');
  } finally {
    tree.close();
    globalThis.fetch = previous;
  }
});
for (const loss of ['relocate', 'withdraw ride', 'keeper downgrade'] as const) test('two live sessions reject ' + loss + ' before sign, after sign and after EOF', async () => {
  for (const stage of ['before sign', 'before open', 'after EOF']) {
    const remote = server(),
      previous = globalThis.fetch;
    globalThis.fetch = remote.fetch;
    const owner = mount('live', remote),
      keeper = mount('live', remote);
    const own = () => owner.social.archive.begin(() => {}),
      keep = () => keeper.social.archive.begin(() => {});
    try {
      keeper.select(remote.keeper.id);
      await owner.settle();
      await keeper.settle();
      const gid = id(6),
        a = own(),
        w = await a.reviewOwn(gid, null, null, s);
      assert.ok(w);
      const v = await a.save(gid, null, randomUUID(), {
        op: 'write',
        witness: w,
        input: {
          ...input,
          rideVisible: true
        },
        affirmed: ['ride', 'history', 'pdf']
      }, s);
      await owner.settle();
      const link = await keep().place(gid, v, null, randomUUID(), id(4), s);
      await keeper.settle();
      const pair = {
          galleryId: gid,
          historyId: id(4),
          ownerVersion: v,
          placementVersion: link
        },
        entry = {
          scope: 'entry' as const,
          ...pair
        };
      const ride = {
        scope: 'ride' as const,
        galleryId: gid,
        ownerVersion: v,
        rideId: id(3)
      };
      const actor = loss === 'relocate' ? own() : keep();
      const proof = await actor.openFigure(loss === 'keeper downgrade' ? {
        scope: 'yearbook',
        year: 2025,
        refs: [pair],
        ref: pair
      } : loss === 'relocate' ? entry : ride, s);
      assert.ok(proof);
      const change = async () => {
        remote.sign = null;
        remote.eof = null;
        if (loss === 'relocate') {
          remote.history.push({
            id: id(44),
            title: 'Another entry',
            happenedOn: '2025-01-04',
            archivedAt: null
          });
          const writer = keep();
          await writer.detail({
            scope: 'offer',
            ...pair
          }, s);
          await writer.place(gid, v, link, randomUUID(), id(44), s);
        } else if (loss === 'withdraw ride') await own().save(gid, v, randomUUID(), {
          op: 'reduce',
          remove: ['ride']
        }, s);else remote.club.positions = remote.club.positions.filter(p => p.memberId !== remote.keeper.id);
      };
      if (stage === 'before sign') await change();else if (stage === 'before open') remote.sign = change;else remote.eof = change;
      await assert.rejects(actor.readArchiveJpeg(proof, s), loss + ' ' + stage);
      assert.equal(remote.signed, stage === 'before sign' ? 0 : 1);
      await owner.settle();
      await keeper.settle();
      if (loss === 'relocate') assert.equal((await own().detail(ride, s))?.account, 'Recorded here');else if (loss === 'keeper downgrade') assert.equal((await own().detail(entry, s))?.account, 'Recorded here');else assert.equal((await own().page({
        scope: 'entry',
        target: id(4),
        year: null
      }, null, s)).rows.length, 1);
    } finally {
      keeper.close();
      owner.close();
      globalThis.fetch = previous;
    }
  }
});
test('mounted live exact gallery source refuses chat collisions, video posters and blocked or missing rows before Storage', async () => {
  const remote = server(),
    previous = globalThis.fetch;
  globalThis.fetch = remote.fetch;
  const tree = mount('live', remote);
  try {
    tree.select(remote.keeper.id);
    await tree.settle();
    const photos = tree.chat.beginArchivePhotos(() => {});
    const item = (await photos.exact(id(5), s))!;
    assert.equal(item.rideId, null);
    const row = {
      id: id(5),
      gallery: true,
      position: 0,
      kind: 'photo',
      message_id: null,
      conversation_id: null,
      ride_id: null,
      created_at: '2026-12-01T00:00:00Z',
      path: item.path,
      author_id: remote.owner.id,
      caption: item.caption
    };
    for (const raw of [{
      ...row,
      gallery: false,
      message_id: id(9),
      conversation_id: id(8)
    }, {
      ...row,
      id: id(6)
    }, {
      ...row,
      path: 'gallery/' + remote.keeper.id + '/other.jpg'
    }]) {
      remote.ordinaryOverride = raw;
      await assert.rejects(photos.exact(id(5), s));
    }
    remote.ordinaryOverride = {
      ...row,
      kind: 'video',
      poster_path: item.path
    };
    assert.equal(await photos.exact(id(5), s), null);
    remote.ordinaryOverride = undefined;
    remote.blocks.push({
      blockerId: remote.keeper.id,
      blockedId: remote.owner.id
    });
    assert.equal(await photos.exact(id(5), s), null);
    await assert.rejects(photos.inspect(item, s));
    assert.equal(remote.signed, 0);
    tree.select(remote.owner.id);
    await tree.settle();
    const own = tree.social.archive.begin(() => {}),
      w = await own.reviewOwn(id(5), null, null, s);
    assert.ok(w);
    await own.save(id(5), null, randomUUID(), {
      op: 'write',
      input,
      witness: w,
      affirmed: ['history', 'pdf']
    }, s);
    await tree.settle();
    remote.objectMissing = true;
    const fallback = await tree.social.archive.begin(() => {}).detail({
      scope: 'own',
      galleryId: id(5)
    }, s);
    assert.equal(fallback?.input, null);
    assert.equal(fallback?.controls?.historyOffer, true);
    assert.equal(remote.signed, 0);
  } finally {
    tree.close();
    globalThis.fetch = previous;
  }
});

// The same synthetic red MPEG-4 frame used by the ZIP-format fixtures.
const movie = new Uint8Array(inflateSync(Buffer.from('eNqNUb1Kw1AUPmm1Fn+wYgaHIBE6dKigpeJUEVw6COKggziY5t7Y0Nwm5N4GFMQKCjr4Dj6CIPoEXRxcnHRz07eo56apSa2Kl5ycv+/8A4BmiSPP5i4DSIHkSCXmlZcBIGv5lCLXGDEEgHIHuTFkD7mD7YvMS/HsDSA9wVw3QIzDgjpBDu+rG6eS0PeBagEUkF/8BpRhfR3+fCn89oRvNFDeF42wZjqu+ZWtMBT5n7q5iADylAguZ6cOF4mIQhyrPDNiGyjojHyfvRS2utMJ0Yt14vj9OoFNaLLuLupu1WgSh0qMcsLspoWCGrAwabLNPOn5NOJTK9HUZMt39J6sVLioOSi/csFJAvOIRw1+WYUcOgdV5NU+YnzTCEydefSw/PMh5rpd/G9RTuSaIN1ut9cw8QjyJX0mNE3hTqdvRtEyjxlvZXf3V7O98ooOnetLeILzlGpmEKKkZBuewb2oQUlqTfi97UfJZGEuwstAjJOhoOHA5qA9zoO+48inxjbTTeCLSJUWEfKiK4yGXL6F5PXw4r7heU5yE1nb4eIT1pp0Dg==', 'base64')));
for (const mode of ['demo', 'live'] as const) test('real ' + mode + ' ride ZIP preserves mixed-source originals, schema and credits without an archive grant', async () => {
  const remote = server(),
    previous = globalThis.fetch;
  globalThis.fetch = remote.fetch;
  const tree = mount(mode, remote);
  const stamp = '2026-12-04T02:00:00.000Z';
  try {
    await tree.settle();
    const ride = mode === 'live' ? id(3) : tree.club.rides.find(r => r.id !== 'r-1')!.id;
    if (mode === 'live') {
      const base = {
        author_id: remote.owner.id,
        created_at: stamp,
        position: 0,
        ride_id: ride
      };
      const image = {
        ...base,
        gallery: true,
        id: id(6),
        message_id: null,
        conversation_id: null,
        caption: 'Club archive',
        kind: 'photo',
        path: 'gallery/' + remote.owner.id + '/photo1.jpg',
        cursor: {
          id: id(6),
          gallery: true,
          created_at: stamp
        }
      };
      const video = {
        ...base,
        gallery: false,
        id: id(8),
        message_id: id(9),
        conversation_id: id(7),
        kind: 'video',
        path: id(7) + '/ride.mp4',
        poster_path: id(7) + '/poster.jpg',
        cursor: {
          id: id(9),
          gallery: false,
          created_at: stamp
        }
      };
      remote.albumRows = [video, image];
      remote.originals = new Map([[id(6), bytes], [id(8), movie]]);
    } else {
      const media = (kind: 'photo' | 'video', data: Uint8Array) => {
        const type = kind === 'photo' ? 'image/jpeg' : 'video/mp4',
          file = new File([Uint8Array.from(data)], kind, {
            type
          });
        return {
          kind,
          file,
          uri: 'blob:https://demo.invalid/' + kind,
          width: 1,
          height: 1,
          durationMs: kind === 'video' ? 200 : null,
          fileSize: file.size,
          mimeType: type
        };
      };
      await tree.chat.addToGallery({
        rideId: ride,
        caption: 'Club archive',
        websiteOk: false,
        consent: false,
        files: [media('photo', bytes)]
      });
      const chat = await tree.chat.rideChat(ride);
      await tree.chat.send(chat, 'Private message text', [media('video', movie)], null);
      tree.store.setChat(c => ({
        ...c,
        gallery: c.gallery?.map(g => g.caption === 'Club archive' ? {
          ...g,
          createdAt: stamp
        } : g),
        messages: c.messages.map(m => m.body === 'Private message text' ? {
          ...m,
          createdAt: stamp,
          media: m.media.map(v => ({
            ...v,
            posterPath: 'poster.jpg'
          }))
        } : m)
      }));
      await tree.settle();
    }
    assert.throws(() => tree.chat.beginAlbumExport(null as unknown as string, () => {}));
    const source = tree.chat.beginAlbumExport(ride, () => {}),
      {
        context,
        credits
      } = await source.readContext([tree.owner.id], s);
    const page = await source.readPage(null, s),
      exact = await Promise.all(page.candidates.map(i => source.readExact(i.ref, s)));
    let captured = advanceAlbumPage(createAlbumCapture(context), {
      page,
      exact,
      credits
    });
    const video = captured.page.find(i => i.evidence.kind === 'video')!;
    assert.ok(video);
    captured = toggleAlbumSelection(captured, video);
    for (const scope of ['full-captured', 'selected'] as const) {
      const plan = {
          ...captureAlbumPlan(captured, scope),
          preparedAt: stamp
        },
        chunks: Uint8Array[] = [];
      assert.equal(plan.items.length, scope === 'selected' ? 1 : 2);
      const files=webFiles(),sink=await files.newSink(source.guard,s);
      const artifact=await writeAlbumZip(plan,async({evidence})=>{
        const item=(await source.readExact(evidence.ref,s))!,original=await source.inspectOriginal(item,s);
        return files.openBytes(await source.acquireOriginal(item,original,s),source.guard,s);
      },{...sink,async write(piece){chunks.push(piece.slice());await sink.write(piece);}},source.guard,()=>{});
      const anchor={download:'',style:{},click(){clicks++;},remove(){}};
      let clicks=0,invoked=0;
      const oldDoc=Object.getOwnPropertyDescriptor(globalThis,'document'),oldURL=URL.createObjectURL;
      Object.defineProperty(globalThis,'document',{configurable:true,value:{body:{appendChild(){}},createElement:()=>anchor}});
      try{
        URL.createObjectURL=()=>'blob:https://demo.invalid/synthetic-handoff';
        assert.equal(await artifact.handoff('ride-album-2026-12-04.zip',source.guard,()=>{invoked++;}),'download-requested');
        assert.equal(clicks,1);assert.equal(invoked,1);
      }finally{
        URL.createObjectURL=oldURL;
        if(oldDoc)Object.defineProperty(globalThis,'document',oldDoc);else Reflect.deleteProperty(globalThis,'document');
        await artifact.dispose();
      }
      const zip = unzipSync(Buffer.concat(chunks)),
        manifest = JSON.parse(new TextDecoder().decode(zip['manifest.json']));
      assert.equal(manifest.scope, scope);
      assert.equal(manifest.fileCount, plan.items.length);
      for (const [i, item] of plan.items.entries()) {
        const data = item.evidence.kind === 'video' ? movie : bytes,
          entry = manifest.files[i];
        assert.deepEqual(entry, {
          file: 'media/' + String(i + 1).padStart(3, '0') + (item.evidence.kind === 'video' ? '.mp4' : '.jpg'),
          bytes: data.length,
          kind: item.evidence.kind,
          source: item.presentation.source,
          postedAt: stamp,
          credit: item.presentation.credit,
          caption: item.presentation.caption
        });
        assert.deepEqual(zip[entry.file], data);
        assert.equal(entry.credit,'Spanner');
      }
      assert.doesNotMatch(JSON.stringify(manifest), /objectKey|pdfAllowed|historyOffer|poster|Private message text/);
    }
    assert.equal(remote.calls.filter(c => c.route.startsWith('archive_')).length, 0);
  } finally {
    tree.close();
    globalThis.fetch = previous;
  }
});

test('fresh mounted owner sessions restore unbound words only through ordinary access, then review before first grant',async()=>{
  const remote=server(),previous=globalThis.fetch;globalThis.fetch=remote.fetch;
  const owner=mount('live',remote),peer=mount('live',remote),ref={scope:'own' as const,galleryId:id(5)};
  try{
    peer.select(remote.keeper.id);await owner.settle();await peer.settle();
    const draft={...input,rideVisible:false,historyOffer:false,pdfAllowed:false};
    const version=await owner.social.archive.begin(()=>{}).save(id(5),null,randomUUID(),{op:'write',input:draft,witness:null,affirmed:[]},s);
    owner.renew();await owner.settle();
    const a=owner.social.archive.begin(()=>{});
    assert.equal((await a.detail(ref,s))?.input?.account,draft.account);
    assert.equal(await a.openFigure({...ref,ownerVersion:version},s),null);
    assert.equal(await peer.social.archive.begin(()=>{}).detail(ref,s),null);
    remote.ordinaryOverride=null;assert.equal(await a.detail(ref,s),null);assert.equal(await a.reviewOwn(id(5),version,null,s),null);
    remote.ordinaryOverride=undefined;const w=await a.reviewOwn(id(5),version,null,s);assert.ok(w);
    await assert.rejects(a.save(id(5),version,randomUUID(),{op:'write',input,witness:{...w},affirmed:['history','pdf']},s));
    const approved=await a.save(id(5),version,randomUUID(),{op:'write',input,witness:w,affirmed:['history','pdf']},s);
    assert.ok(approved);await owner.settle();
    remote.version='replacement';const b=owner.social.archive.begin(()=>{});assert.equal((await b.detail(ref,s))?.input,null);
    const changed=await b.reviewOwn(id(5),approved,null,s);assert.ok(changed);assert.notEqual(changed.objectKey,w.objectKey);
  }finally{peer.close();owner.close();globalThis.fetch=previous;}
});
test('demo archive material survives a role switch and ends on provider reload',async()=>{
  const remote=server(),previous=globalThis.fetch;globalThis.fetch=remote.fetch;
  const a=mount('demo',remote);
  try{
    a.select('m-sparks');await a.settle();const ref={scope:'own' as const,galleryId:'demo-g-1'};
    const capture=a.social.archive.begin(()=>{});
    await capture.save(ref.galleryId,null,randomUUID(),{op:'write',input:{...input,historyOffer:false,pdfAllowed:false},witness:null,affirmed:[]},s);
    a.select('m-rusty');await a.settle();assert.throws(capture.guard);
    a.select('m-sparks');await a.settle();assert.equal((await a.social.archive.begin(()=>{}).detail(ref,s))?.state,'unbound-private');
    a.close();const fresh=mount('demo',remote);
    try{fresh.select('m-sparks');await fresh.settle();assert.equal((await fresh.social.archive.begin(()=>{}).detail(ref,s))?.state,'absent');}finally{fresh.close();}
  }finally{a.close();globalThis.fetch=previous;}
});

test('uncertain live reply can be reconciled with the frozen command and an authorized fresh owner read',async()=>{
  const remote=server(),previous=globalThis.fetch;globalThis.fetch=remote.fetch;
  const tree=mount('live',remote);
  try{
    await tree.settle();const own={scope:'own' as const,galleryId:id(5)};
    const write={galleryId:own.galleryId,expected:null,change:randomUUID(),command:{op:'write' as const,input:{...input,historyOffer:false,pdfAllowed:false},affirmed:[],witness:null}};
    const a=tree.social.archive.begin(()=>{});
    remote.after=async route=>{if(route==='archive_save'){remote.after=null;throw Error('synthetic lost reply');}};
    await assert.rejects(a.save(write.galleryId,null,write.change,write.command,s),ArchiveWriteUncertain);
    const fresh=tree.social.archive.begin(()=>{});const receipt=await fresh.detail(own,s,write);
    assert.equal(receipt?.receipt.status,'matched');assert.ok(receipt.receipt.version);
    assert.equal((await fresh.detail(own,s,{...write,change:randomUUID()}))?.receipt.status,'unconfirmed');
    await assert.rejects(fresh.save(write.galleryId,null,randomUUID(),write.command,s),ArchiveMutationRefused);
  }finally{tree.close();globalThis.fetch=previous;}
});

test('a retained History retry cannot cancel a renewed session or clear its ready History',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;const tree=mount('live',remote);
  try{
    await tree.settle();const retired=tree.social.historyRead.retry;tree.renew();await tree.settle();
    assert.equal(tree.social.historyRead.phase,'ready');retired();await tree.settle();
    assert.equal(tree.social.historyRead.phase,'ready');assert.equal(tree.social.history.length,1);
  }finally{tree.close();globalThis.fetch=old;}
});
test('archive revision is opaque and changes on an accepted ride title, plan, or source author change',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;const tree=mount('live',remote);
  try{
    await tree.settle();const rev=()=>tree.social.archive.revision;
    assert.doesNotMatch(rev(),/00000000|archive photo|positions/i);
    for(const change of ['title','plan','author']){
      const before=rev(),a=tree.social.archive.begin(()=>{});await a.reviewOwn(id(6),null,null,s);
      if(change==='title')tree.club.rides=tree.club.rides.map(r=>r.id===id(3)?{...r,title:'Renamed ride'}:r);
      else if(change==='plan')tree.club.ridePlans=[{rideId:id(3),stops:[],updatedAt:'2026-12-04T10:00:00Z',updatedBy:id(1)}];
      else tree.club.members=tree.club.members.map(m=>m.id===id(1)?{...m,roadName:'Changed credit'}:m);
      tree.render();await tree.settle();assert.notEqual(rev(),before);assert.throws(a.guard);
      const accepted=rev();tree.render();await tree.settle();assert.equal(rev(),accepted);
    }
  }finally{tree.close();globalThis.fetch=old;}
});

type Mounted=ReturnType<typeof mount>;
async function placePhotos(remote:ReturnType<typeof server>,owner:Mounted,keeper:Mounted,count:number,entry=id(4)){
  const pairs=[];
  for(let i=0;i<count;i++){
    const gid=id(100+i);
    remote.gallery.push({...remote.gallery[0],id:gid,path:'gallery/'+remote.owner.id+'/selected'+i+'.jpg',rideId:null});
    const a=owner.social.archive.begin(()=>{}),w=await a.reviewOwn(gid,null,null,s);
    assert.ok(w);
    const v=await a.save(gid,null,randomUUID(),{op:'write',input,witness:w,affirmed:['history','pdf']},s);
    await owner.settle();
    const placed=await keeper.social.archive.begin(()=>{}).place(gid,v,null,randomUUID(),entry,s);
    await keeper.settle();
    pairs.push({galleryId:gid,historyId:entry,ownerVersion:v,placementVersion:placed});
  }
  return pairs;
}
for(const scope of ['entry','yearbook'] as const)test('whole '+scope+' page drops the first annotation withdrawn while its second row is pending',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;
  const owner=mount('live',remote),keeper=mount('live',remote);
  try{
    keeper.select(remote.keeper.id);await owner.settle();await keeper.settle();
    const [first,second]=await placePhotos(remote,owner,keeper,2);
    remote.before=async(route,args)=>{if(route==='bookmark_source_media' && args.p_target===second.galleryId){
      remote.before=null;await owner.social.archive.begin(()=>{}).save(first.galleryId,first.ownerVersion,randomUUID(),{op:'reduce',remove:['history']},s);
    }};
    const page=await keeper.social.archive.begin(()=>{}).page({scope,target:scope==='entry'?id(4):null,year:scope==='yearbook'?2025:null,limit:2},null,s);
    assert.deepEqual(page.rows.map(r=>r.ref.galleryId),[second.galleryId]);
  }finally{keeper.close();owner.close();globalThis.fetch=old;}
});
test('eight photographs share full selection admission with bounded metadata requests per authority boundary',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;
  const owner=mount('live',remote),keeper=mount('live',remote);
  try{
    keeper.select(remote.keeper.id);await owner.settle();await keeper.settle();
    const refs=await placePhotos(remote,owner,keeper,8),a=keeper.social.archive.begin(()=>{});
    remote.calls.length=0;
    const proofs=await Promise.all(refs.map(ref=>a.openFigure({scope:'yearbook',year:2025,refs,ref},s)));
    const admission=remote.calls.length;
    remote.calls.length=0;remote.platformBytes=true;
    const boundaries:number[][]=[];
    for(const proof of proofs){
      assert.ok(proof);const start=remote.calls.length;
      const image=await a.readArchiveJpeg(proof,s);assert.ok(image.width>0);
      const signed=remote.calls.findIndex((call,i)=>i>=start && call.storageSign);
      const get=remote.byteAt.at(-1)!;
      const between=remote.calls.slice(signed+1,get);
      assert.equal(between.filter(c=>c.route==='archive_check').length,2);
      assert.equal(between.filter(c=>c.route==='members').length,1);
      assert.equal(between.filter(c=>c.route==='bookmark_source_media').length,8);
      assert.equal(between.filter(c=>c.storageInfo).length,8);
      boundaries.push([signed-start,between.length,remote.calls.length-get]);
    }
    const read=remote.calls.length;
    assert.ok(admission<=25,'admission '+admission+'; reads '+read);
    assert.ok(read<=8*85,'read requests '+read);
    assert.deepEqual(boundaries,Array.from({length:8},()=>[22,19,19]));
    assert.equal(remote.byteGets,8);
    console.log('eight web figures: admission '+admission+', eight reads '+read+', per photo metadata before sign / signed-to-GET / after EOF '+boundaries[0].join('/')+', GETs '+remote.byteGets);
  }finally{keeper.close();owner.close();globalThis.fetch=old;}
});
test('live archive distinguishes an unissued mutation and definitive PostgREST refusals from response loss',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;const tree=mount('live',remote);
  try{
    await tree.settle();const a=tree.social.archive.begin(()=>{}),save=()=>a.save(id(5),null,randomUUID(),{op:'clear'},s);
    for(const [code,status] of [['22023',400],['P0001',400],['55P03',500],['42501',403]] as const){
      remote.failure={status,body:{code,message:'Synthetic transaction refused',details:null,hint:null}};
      await assert.rejects(save(),ArchiveMutationRefused);a.guard();
    }
    remote.failure=undefined;const sent=remote.calls.length;
    remote.authFailure={status:503};await assert.rejects(save(),{name:'Error',message:'The archive change was not sent.'});
    assert.equal(remote.calls.length,sent);
    remote.authFailure=undefined;remote.failure={status:401,body:{code:'PGRST301',message:'Unauthenticated'}};
    await assert.rejects(save());assert.throws(a.guard);
  }finally{tree.close();globalThis.fetch=old;}
});

test('acting demo keeper expires on the Melbourne wall day with a frozen seed and delayed club commit', async t => {
  const before = '2026-12-04T12:59:59.000Z', after = '2026-12-04T13:00:01.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(before) });
  const remote = server();
  remote.readSeedClock = () => new Date();
  const tree = mount('demo', remote);
  try {
    const galleryId = 'demo-g-1';
    tree.select('m-sparks');
    await tree.settle();
    const owner = tree.social.archive.begin(() => {});
    const witness = await owner.reviewOwn(galleryId, null, null, s);
    assert.ok(witness);
    const ownerVersion = await owner.save(galleryId, null, randomUUID(), { op: 'write', witness, input, affirmed: ['history', 'pdf'] }, s);
    tree.select('m-rusty');
    tree.club.positions = tree.club.positions.map(p => p.memberId === 'm-rusty' ? { ...p, actingUntil: '2026-12-04' } : p);
    tree.render();
    await tree.settle();
    assert.equal(remote.seedSession.now().toISOString(), before);
    const keeper = tree.social.archive.begin(() => {});
    const historyId = (await keeper.targets('', null, s)).rows[0].id;
    const placementVersion = await keeper.place(galleryId, ownerVersion, null, randomUUID(), historyId, s);
    await tree.settle();
    const entry = { scope: 'entry' as const, galleryId, ownerVersion, historyId, placementVersion };
    const capture = tree.social.archive.begin(() => {});
    assert.ok((await capture.targets('', null, s)).rows.length);
    const pending = capture.targets('', null, s);
    t.mock.timers.setTime(Date.parse(after));
    // Hold the published club rows/day unchanged through both the pending result and a fresh capture.
    assert.equal(new Date().toISOString(), after);
    assert.equal(remote.seedSession.now().toISOString(), before);
    await assert.rejects(pending);
    assert.throws(capture.guard);
    const fresh = tree.social.archive.begin(() => {});
    assert.deepEqual((await fresh.targets('', null, s)).rows, []);
    assert.ok(tree.club.positions.some(p => p.memberId === 'm-rusty' && p.endedOn === null && p.actingUntil === '2026-12-04'));
    assert.equal((await fresh.detail(entry, s))?.account, input.account);
    fresh.guard();
  } finally { tree.close(); }
});
for(const loss of ['other grant','other original'] as const)for(const stage of ['sign','open','EOF'] as const)
test('different selected photo loses '+loss+' at '+stage,async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;
  const owner=mount('live',remote),keeper=mount('live',remote);
  try{
    keeper.select(remote.keeper.id);await owner.settle();await keeper.settle();
    const refs=await placePhotos(remote,owner,keeper,2),[first,other]=refs,a=keeper.social.archive.begin(()=>{});
    const proof=await a.openFigure({scope:'yearbook',year:2025,refs,ref:first},s);assert.ok(proof);
    const lose=async()=>{
      remote.before=null;remote.sign=null;remote.eof=null;
      if(loss==='other grant')await owner.social.archive.begin(()=>{}).save(other.galleryId,other.ownerVersion,randomUUID(),{op:'reduce',remove:['pdf']},s);
      else remote.versions.set(other.galleryId,'replacement');
    };
    if(stage==='sign'){
      // This complete-set SQL read runs inside the actual Storage sign transport callback.
      remote.before=async route=>{if(route==='archive_check')await lose();};
    }else if(stage==='open')remote.sign=lose;
    else remote.eof=lose;
    await assert.rejects(a.readArchiveJpeg(proof,s));assert.equal(remote.signed,stage==='sign'?0:1);
  }finally{keeper.close();owner.close();globalThis.fetch=old;}
});
test('requester-hidden ordinary media stays unavailable to its keeper even when another member can read the same original',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;
  const owner=mount('live',remote),keeper=mount('live',remote);
  try{
    keeper.select(remote.keeper.id);await owner.settle();await keeper.settle();
    const [pair]=await placePhotos(remote,owner,keeper,1);
    remote.reported.set(remote.keeper.id,[pair.galleryId]);remote.calls.length=0;
    const ref={scope:'entry' as const,...pair},a=keeper.social.archive.begin(()=>{});
    assert.equal(await a.detail(ref,s),null);assert.equal(await keeper.chat.beginArchivePhotos(()=>{}).exact(pair.galleryId,s),null);
    assert.ok(!remote.calls.some(c=>c.route.includes('review')||c.route.includes('admin')));
    assert.ok(await owner.social.archive.begin(()=>{}).detail(ref,s));assert.equal(remote.signed,0);
  }finally{keeper.close();owner.close();globalThis.fetch=old;}
});
for(const loss of ['erase','modeSwitch'] as const)test('pending live archive read retires on '+loss,async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;const tree=mount('live',remote);
  try{
    await tree.settle();const a=tree.social.archive.begin(()=>{});
    remote.before=async route=>{if(route==='archive_detail'){remote.before=null;tree[loss]();}};
    await assert.rejects(a.detail({scope:'own',galleryId:id(5)},s));assert.throws(a.guard);
  }finally{tree.close();globalThis.fetch=old;}
});

test('a keeper mutation settling after renewal cannot refresh or cancel the newer ready History',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;const tree=mount('live',remote);
  try{
    tree.select(remote.keeper.id);await tree.settle();
    let entered!:()=>void,release!:()=>void;
    const hit=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});
    remote.historyWrite=async()=>{entered();await gate;};
    const pending=tree.social.archiveHistoryEntry(id(4));await hit;tree.renew();await tree.settle();
    assert.equal(tree.social.historyRead.phase,'ready');const calls=remote.calls.length;
    release();await pending;await tree.settle();
    assert.equal(remote.calls.length,calls);assert.equal(tree.social.historyRead.phase,'ready');assert.equal(tree.social.history.length,1);
  }finally{tree.close();globalThis.fetch=old;}
});

test('a board member can inspect a reported demo photo administratively while the archive requires ordinary access',async()=>{
  const tree=mount('demo',server()),gid='demo-g-1';
  try{
    tree.select('m-sparks');await tree.settle();
    const a=tree.social.archive.begin(()=>{}),w=await a.reviewOwn(gid,null,null,s);assert.ok(w);
    const ownerVersion=await a.save(gid,null,randomUUID(),{op:'write',input,witness:w,affirmed:['history','pdf']},s);
    tree.select('m-torque');await tree.settle();
    const keeper=tree.social.archive.begin(()=>{}),historyId=(await keeper.targets('',null,s)).rows[0].id;
    const placementVersion=await keeper.place(gid,ownerVersion,null,randomUUID(),historyId,s);await tree.settle();
    const ref={scope:'entry' as const,galleryId:gid,ownerVersion,historyId,placementVersion};
    const request=tree.chat.galleryRemoval.open(gid);request.edit('Please review this image');
    const receipt=await request.submit();assert.ok(receipt);await tree.settle();
    assert.equal((await tree.chat.galleryRemoval.reviewMedia(receipt.id))?.id,gid);
    const hidden=tree.social.archive.begin(()=>{});
    assert.equal(await hidden.detail(ref,s),null);assert.equal(await hidden.openFigure(ref,s),null);
    await tree.social.resolveContentReport(receipt.id,false);await tree.settle();
    const ordinary=tree.social.archive.begin(()=>{});assert.ok(await ordinary.detail(ref,s));
    const pending=ordinary.openFigure(ref,s);tree.erase('m-sparks');
    await assert.rejects(pending);await tree.settle();
    assert.equal(await tree.social.archive.begin(()=>{}).detail(ref,s),null);
  }finally{tree.close();}
});

test('a queued mounted web figure loses a different selected grant during input cleanup and sends zero byte GETs',async()=>{
  const remote=server(),old=globalThis.fetch;globalThis.fetch=remote.fetch;remote.platformBytes=true;
  const owner=mount('live',remote),keeper=mount('live',remote);
  let release!:()=>void;
  try{
    keeper.select(remote.keeper.id);await owner.settle();await keeper.settle();
    const refs=await placePhotos(remote,owner,keeper,2),[first,other]=refs,a=keeper.social.archive.begin(()=>{});
    const proof=await a.openFigure({scope:'yearbook',year:2025,refs,ref:first},s);assert.ok(proof);
    const closing=new Promise<void>(r=>{release=r;});
    const prior=await openOwnedInput(()=>{},s,async slot=>{
      slot.own(()=>closing);
      return {original:{kind:'demo-file',objectId:'synthetic-prior',revision:'prior',bytes:1,contentType:null},
        expectedBytes:1,contentType:null,read:async()=>null,abort(){},close:()=>slot.close()};
    });
    const retired=prior.close();
    let enqueue!:()=>void,checks=0;
    const hit=new Promise<void>(r=>{enqueue=r;});
    remote.after=async route=>{if(remote.signed && route==='archive_check' && ++checks===2)enqueue();};
    const pending=a.readArchiveJpeg(proof,s);
    await hit;await new Promise<void>(r=>setImmediate(r));
    await owner.social.archive.begin(()=>{}).save(other.galleryId,other.ownerVersion,randomUUID(),{op:'reduce',remove:['pdf']},s);
    release();await retired;await assert.rejects(pending);assert.equal(remote.signed,1);assert.equal(remote.byteGets??0,0);
  }finally{release?.();keeper.close();owner.close();globalThis.fetch=old;}
});
test('accepted demo gallery owner reassignment retires the captured figure and advances its public revision',async()=>{
  const tree=mount('demo',server()),gid='demo-g-1';
  try{
    tree.select('m-sparks');await tree.settle();
    const old=tree.social.archive.revision,a=tree.social.archive.begin(()=>{});
    assert.ok(await a.reviewOwn(gid,null,null,s));
    tree.store.setChat(c=>({...c,gallery:c.gallery?.map(g=>g.id===gid?{...g,uploadedBy:'m-spanner'}:g)}));
    assert.throws(a.guard);await tree.settle();assert.notEqual(tree.social.archive.revision,old);
    assert.equal(await tree.social.archive.begin(()=>{}).detail({scope:'own',galleryId:gid},s),null);
  }finally{tree.close();}
});

test('an ordinary three-row page allows at most two concurrent Storage checks in each metadata pass', async () => {
  const remote = server(), previous = globalThis.fetch;
  globalThis.fetch = remote.fetch;
  const owner = mount('live', remote), keeper = mount('live', remote);
  try {
    keeper.select(remote.keeper.id);
    await owner.settle();
    await keeper.settle();
    const pairs = await placePhotos(remote, owner, keeper, 3);
    const maximum = [0, 0];
    let started = 0, active = 0;
    remote.before = async (_route, _args, url) => {
      if (!url.pathname.includes('/object/info/')) return;
      const pass = Math.floor(started++ / pairs.length);
      maximum[pass] = Math.max(maximum[pass], ++active);
      await new Promise<void>(resolve => setImmediate(resolve));
      active--;
    };
    const page = await keeper.social.archive.begin(() => {}).page({ scope: 'entry', target: id(4), year: null, limit: 3 }, null, s);
    assert.deepEqual(page.rows.map(r => r.ref.galleryId), pairs.map(p => p.galleryId));
    assert.equal(started, 6);
    assert.deepEqual(maximum, [2, 2]);
  } finally { keeper.close(); owner.close(); globalThis.fetch = previous; }
});

test('all-off bound edit keeps withdrawn stop private and recovers its exact committed request', async () => {
  const remote = server(),
    previous = globalThis.fetch,
    galleryId = id(6),
    ref = { scope: 'own' as const, galleryId };
  remote.club.ridePlans = [
    {
      rideId: id(3),
      updatedBy: null,
      updatedAt: '2026-12-03T09:00:00.123456Z',
      stops: [{ kind: 'fuel', name: 'Prior reviewed stop', km: 12, time: null }],
    },
  ];
  globalThis.fetch = remote.fetch;
  const tree = mount('live', remote),
    begin = () => tree.social.archive.begin(() => {});
  try {
    await tree.settle();
    let session = begin();
    const [stop] = await session.stops(galleryId, s);
    const selected = { index: stop.index, planVersion: stop.planVersion };
    const witness = await session.reviewOwn(galleryId, null, selected, s);
    assert.ok(witness?.stop);
    const privateInput = { ...input, historyOffer: false, pdfAllowed: false };
    const initial = await session.save(
      galleryId,
      null,
      randomUUID(),
      { op: 'write', input: { ...privateInput, rideVisible: true, stop: selected }, affirmed: ['ride'], witness },
      s,
    );
    await tree.settle();
    session = begin();
    const reduced = await session.save(galleryId, initial, randomUUID(), { op: 'reduce', remove: ['ride'] }, s);
    await tree.settle();
    session = begin();
    const projected = await session.detail(ref, s);
    assert.equal(projected?.input?.stop, null);
    assert.ok(!JSON.stringify(projected).includes('Prior reviewed stop'));
    const retained = await session.reviewOwn(galleryId, reduced, null, s, 'retained');
    assert.ok(retained);
    assert.equal(retained.stop, null);
    assert.equal(await session.reviewOwn(galleryId, reduced, selected, s, 'retained'), null);
    await assert.rejects(
      session.save(
        galleryId,
        reduced,
        randomUUID(),
        { op: 'write', input, witness: retained, affirmed: ['history', 'pdf'] },
        s,
      ),
    );
    const command = {
      op: 'write' as const,
      input: { ...privateInput, photoCredit: 'New credit' },
      witness: retained,
      affirmed: [],
    };
    const change = randomUUID();
    remote.after = async (route) => {
      if (route === 'archive_save') {
        remote.after = null;
        throw Error('Synthetic lost reply');
      }
    };
    await assert.rejects(session.save(galleryId, reduced, change, command, s), ArchiveWriteUncertain);
    const writes = remote.calls.filter((c) => c.route === 'archive_save').length;
    const checked = await session.detail(ref, s, { galleryId, expected: reduced, change, command });
    assert.equal(checked?.receipt.status, 'matched');
    assert.notEqual(checked?.receipt.version, reduced);
    assert.equal(checked?.detail.input?.photoCredit, 'New credit');
    assert.equal(checked?.detail.input?.stop, null);
    assert.deepEqual(checked?.detail.controls, { rideVisible: false, historyOffer: false, pdfAllowed: false });
    assert.equal(await session.save(galleryId, reduced, change, command, s), checked?.receipt.version);
    assert.equal(remote.calls.filter((c) => c.route === 'archive_save').length, writes);
    remote.version = 'changed';
    assert.equal(await session.reviewOwn(galleryId, checked!.receipt.version, null, s, 'retained'), null);
    remote.version = 'v1';
    remote.gallery[1].path += '.replacement';
    assert.equal(await session.reviewOwn(galleryId, checked!.receipt.version, null, s, 'retained'), null);
  } finally {
    tree.close();
    globalThis.fetch = previous;
  }
});
