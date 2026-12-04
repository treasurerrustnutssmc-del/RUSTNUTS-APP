import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { member } from '../domain/stage4.testkit';
import type { GalleryItem } from '../domain/gallery';
import type { Position } from '../domain/types';
import cases from '../../supabase/tests/archiveYearbookCases.json';
import { archiveObjectKey, archiveActorFor, forgetArchiveSource, archiveDetail, archiveCheck, archivePage, archivePending, archiveTargets, archiveStops, type ArchiveScope, applyArchiveSave, applyArchivePlacement, type ArchiveActor, type ArchiveState, type SourceWitness, type ArchiveInput } from '../domain/archiveMaterial';
const ids = cases.ids;
const witness: SourceWitness = { galleryId: ids.gallery, uploadedBy: ids.owner, kind: 'photo', path: 'gallery/' + ids.owner + '/photo.jpg',
  postedAt: '2021-03-01T04:05:06.123456+00:00', rideId: ids.ride, rideTitle: 'First ride', caption: 'Original',
  objectKey: JSON.stringify(['demo-bundled', 'photo', 100, 'image/jpeg', 'one']), stop: null };
function actor(role: keyof typeof ids): ArchiveActor {
  const me = member(ids[role], { status: role === 'family' ? 'family' : 'full', approval: role === 'pending' ? 'pending' : 'approved' });
  const positions: Position[] = ['keeper', 'keeper2', 'reported', 'expired', 'editor'].includes(role) ? [
    { id: 'seat', memberId: me.id, chapterId: 'west', role: role === 'editor' ? 'social_media_officer' : 'secretary', startedOn: '2000-01-01', endedOn: null,
      actingUntil: role === 'expired' ? '2001-01-01' : null }
  ] : [];
  const gallery = (id: string): GalleryItem => ({ id, uploadedBy: ids.owner, rideId: ids.ride, kind: 'photo', path: witness.path, posterPath: null,
    width: 120, height: 80, durationMs: null, caption: 'Original', websiteOk: true, websiteDeclinedAt: null, onWebsite: true, createdAt: witness.postedAt, removedAt: null });
  return archiveActorFor({ today: cases.today, me, positions, authExists: role !== 'erased', gallery, blocks: role === 'blocked' ? [{ blockerId: me.id, blockedId: ids.owner }] : [],
    ownOpenReports: role === 'reported' ? [{ kind: 'gallery_media', targetId: ids.gallery }] : [] });
}
const initial = (): ArchiveState => ({ today: cases.today, freshVersion: randomUUID, materials: {}, placements: {},
  sources: { [ids.gallery]: { ...witness, stops: [] } }, history: { [ids.history]: { id: ids.history, title: 'First entry', happenedOn: '2021-03-01', archived: false } } });
const input = cases.input as ArchiveInput;
test('private drafts open on another owner session and cannot cross audience boundaries', () => {
  const request = { galleryId: ids.gallery, expected: null, change: randomUUID(), command: { op: 'write' as const, input, witness: null, affirmed: [] } };
  const saved = applyArchiveSave(initial(), actor('owner'), request);
  const own = { scope: 'own' as const, galleryId: ids.gallery };
  assert.deepEqual(archiveDetail(saved.state, actor('owner'), own)?.input, input);
  assert.equal(archiveDetail(saved.state, actor('owner'), own)?.ownerVersion, saved.version);
  for (const row of cases.scopeCases.filter(c => !c.own))
    assert.equal(archiveDetail(saved.state, actor(row.role as keyof typeof ids), own), null);
  assert.equal(applyArchiveSave(saved.state, actor('owner'), request).version, saved.version);
  assert.throws(() => applyArchiveSave(saved.state, actor('owner'), { ...request, command: { ...request.command, input: { ...input, account: 'different' } } }));
});
test('one linked edition is visible only to the correct ordinary audience and version', () => {
  const saved = applyArchiveSave(initial(), actor('owner'), { galleryId: ids.gallery, expected: null, change: randomUUID(),
    command: { op: 'write', input: { ...input, rideVisible: true, historyOffer: true, pdfAllowed: true }, witness, affirmed: ['ride', 'history', 'pdf'] } });
  const req = { galleryId: ids.gallery, ownerVersion: saved.version, expected: null, change: randomUUID(), historyId: ids.history };
  const link = applyArchivePlacement(saved.state, actor('keeper'), req);
  const pair = { galleryId: ids.gallery, ownerVersion: saved.version, placementVersion: link.version, historyId: ids.history };
  for (const row of cases.scopeCases) {
    const who = actor(row.role as keyof typeof ids);
    assert.equal(!!archiveDetail(link.state, who, { scope: 'ride', galleryId: ids.gallery, ownerVersion: saved.version, rideId: ids.ride }), row.ride, row.role);
    assert.equal(!!archiveDetail(link.state, who, { scope: 'entry', ...pair }), row.entry, row.role);
    assert.equal(!!archiveDetail(link.state, who, { scope: 'offer', ...pair }), row.offer, row.role);
    assert.equal(!!archiveCheck(link.state, who, 2021, [pair]), row.pdf, row.role);
  }
  const reduced = applyArchiveSave(link.state, actor('owner'), { galleryId: ids.gallery, expected: saved.version, change: randomUUID(), command: { op: 'reduce', remove: ['pdf'] } });
  assert.equal(archiveCheck(reduced.state, actor('keeper'), 2021, [pair]), null);
  assert.equal(archiveDetail(reduced.state, actor('reader'), { scope: 'entry', ...pair }), null);
  assert.equal(reduced.state.placements[ids.gallery].historyId, ids.history);
});
test('current source-row drift masks old private words while the owner can withdraw', () => {
  const saved = applyArchiveSave(initial(), actor('owner'), { galleryId: ids.gallery, expected: null, change: randomUUID(),
    command: { op: 'write', input: { ...input, historyOffer: true }, witness, affirmed: ['history'] } });
  const moved = { ...saved.state, sources: { [ids.gallery]: { ...saved.state.sources[ids.gallery], caption: 'Changed on another device' } } };
  const own = archiveDetail(moved, actor('owner'), { scope: 'own', galleryId: ids.gallery });
  assert.equal(own?.state, 'bound');
  assert.equal(own?.input, null);
  assert.equal(own?.witness, null);
  assert.deepEqual(own?.controls, { rideVisible: false, historyOffer: true, pdfAllowed: false });
  const reduced = applyArchiveSave(moved, actor('owner'), { galleryId: ids.gallery, expected: saved.version, change: randomUUID(), command: { op: 'reduce', remove: ['pdf'] } });
  assert.equal(reduced.state.materials[ids.gallery].input?.historyOffer, false);
});
for (const row of cases.lifecycleCases)
  test(row.name + ' exposes exactly the intended pages', () => {
    const state = initial(), enabled = row.enabled as ArchiveScope[], id = ids.gallery;
    const data = { ...input, rideVisible: enabled.includes('ride'), historyOffer: enabled.includes('history'), pdfAllowed: enabled.includes('pdf') };
    let { state: next, version } = applyArchiveSave(state, actor('owner'), { galleryId: id, expected: null, change: randomUUID(),
      command: { op: 'write', input: data, witness: enabled.length ? witness : null, affirmed: enabled } });
    if (row.place)
      next = applyArchivePlacement(next, actor('keeper'), { galleryId: id, ownerVersion: version, expected: null, change: randomUUID(), historyId: ids.history }).state;
    if (row.remove.length)
      next = applyArchiveSave(next, actor('owner'), { galleryId: id, expected: version, change: randomUUID(), command: { op: 'reduce', remove: row.remove as ArchiveScope[] } }).state;
    assert.equal(!!archivePage(next, actor('reader'), 'ride', ids.ride, null, null, 25).rows.length, row.ride);
    assert.equal(!!archivePage(next, actor('keeper'), 'offers', null, null, null, 25).rows.length, row.offer);
    assert.equal(!!archivePage(next, actor('reader'), 'entry', ids.history, null, null, 25).rows.length, row.entry);
    assert.equal(!!archivePage(next, actor('keeper'), 'yearbook', null, 2021, null, 25).rows.length, row.pdf);
  });
test('exact receipts cannot be claimed by a different keeper or revived through request ID reuse', () => {
  const write = { galleryId: ids.gallery, expected: null, change: randomUUID(), command: { op: 'write' as const,
      input: { ...input, rideVisible: true, historyOffer: true, pdfAllowed: true }, witness, affirmed: ['ride', 'history', 'pdf'] as ArchiveScope[] } };
  const owner = actor('owner'), keeper = actor('keeper'), own = { scope: 'own' as const, galleryId: ids.gallery };
  const saved = applyArchiveSave(initial(), owner, write);
  assert.equal(archivePending(saved.state, owner, own, write)?.receipt.status, 'matched');
  assert.equal(archivePending(saved.state, owner, own, { ...write, expected: saved.version })?.receipt.status, 'unconfirmed');
  const place = { galleryId: ids.gallery, ownerVersion: saved.version, expected: null, change: randomUUID(), historyId: ids.history };
  const linked = applyArchivePlacement(saved.state, keeper, place);
  const ref = { scope: 'offer' as const, galleryId: ids.gallery, ownerVersion: saved.version, placementVersion: linked.version, historyId: ids.history };
  assert.equal(archivePending(linked.state, keeper, ref, place)?.receipt.status, 'matched');
  assert.equal(archivePending(linked.state, actor('keeper2'), ref, place)?.receipt.status, 'unconfirmed');
  assert.throws(() => applyArchivePlacement(linked.state, actor('keeper2'), place));
  const unlink = { ...place, expected: linked.version, change: randomUUID(), historyId: null };
  const unlinked = applyArchivePlacement(linked.state, keeper, unlink);
  assert.equal(applyArchivePlacement(unlinked.state, keeper, unlink).version, unlinked.version);
  const offer = archivePage(unlinked.state, keeper, 'offers', null, null, null, 1).rows[0];
  assert.ok('ref' in offer && offer.ref.scope === 'offer' && offer.ref.historyId === null && offer.ref.placementVersion === unlinked.version);
  const relink = applyArchivePlacement(unlinked.state, keeper, { ...place, expected: unlinked.version });
  assert.notEqual(relink.version, linked.version);
  assert.equal(archiveDetail(relink.state, keeper, ref), null);
  const clear = { galleryId: ids.gallery, expected: saved.version, change: randomUUID(), command: { op: 'clear' as const } };
  const cleared = applyArchiveSave(relink.state, owner, clear);
  assert.equal(applyArchiveSave(cleared.state, owner, clear).version, cleared.version);
  assert.equal(archiveDetail(cleared.state, owner, own)?.input, null);
  assert.throws(() => applyArchiveSave(cleared.state, owner, write));
  const revised = applyArchiveSave(cleared.state, owner, { ...write, expected: cleared.version });
  assert.notEqual(revised.version, saved.version);
  assert.equal(archiveDetail(revised.state, keeper, ref), null);
});
test('reviewed nullable facts and current stops must match on positive consent', () => {
  const stop = { rideId: ids.ride, index: 0, planVersion: '2021-03-01T04:05:06.654321+00:00', kind: 'coffee', name: 'First cafe' };
  const s = initial(), origin = { ...s.sources[ids.gallery], stops: [stop] }, state = { ...s, sources: { [ids.gallery]: origin } };
  const owner = actor('owner'), command = { op: 'write' as const, input: { ...input, rideVisible: true, historyOffer: true, stop: { index: 0, planVersion: stop.planVersion } },
    witness: { ...witness, stop }, affirmed: ['ride', 'history'] as ArchiveScope[] };
  const req = { galleryId: ids.gallery, expected: null, change: randomUUID(), command };
  const saved = applyArchiveSave(state, owner, req);
  for (const patch of [{ caption: null }, { rideId: null, rideTitle: null }, { rideTitle: 'Changed' }, { kind: 'video' as const }, { stops: [{ ...stop, name: 'Renamed' }] }]) {
    const edited = { ...saved.state, sources: { [ids.gallery]: { ...origin, ...patch } } };
    assert.throws(() => applyArchiveSave(edited, owner, { ...req, expected: saved.version, change: randomUUID() }));
    assert.throws(() => applyArchivePlacement(edited, actor('keeper'), { galleryId: ids.gallery, ownerVersion: saved.version, expected: null, change: randomUUID(), historyId: ids.history }));
  }
  assert.deepEqual(archiveStops(state, owner, ids.gallery), [stop]);
  assert.deepEqual(archiveStops(state, actor('keeper'), ids.gallery), []);
  const reduced = applyArchiveSave(saved.state, owner, { galleryId: ids.gallery, expected: saved.version, change: randomUUID(), command: { op: 'reduce', remove: ['history', 'ride'] } });
  assert.deepEqual(reduced.state.materials[ids.gallery].witness, { ...witness, stop });
  assert.throws(() => applyArchiveSave(reduced.state, owner, { ...req, expected: reduced.version, change: randomUUID(), command: { op: 'write', witness: null, input, affirmed: [] } }));
  const privateEdit = applyArchiveSave(reduced.state, owner, { ...req, expected: reduced.version, change: randomUUID(),
    command: { op: 'write', witness: { ...witness, stop }, input: { ...input, account: 'Reviewed again' }, affirmed: [] } });
  assert.equal(archiveDetail(privateEdit.state, owner, { scope: 'own', galleryId: ids.gallery })?.state, 'bound');
});
test('scope-bound cursors traverse sparse readable pages with equal sequence facts', () => {
  let state = initial();
  const history: Record<string, ArchiveState['history'][string]> = { ...state.history };
  const sources: Record<string, ArchiveState['sources'][string]> = { ...state.sources };
  for (let n = 0; n < 60; n++) {
    const id = String(n).padStart(3, '0');
    sources[id] = { ...sources[ids.gallery], galleryId: id };
    history[id] = { id, title: 'Entry ' + id, happenedOn: '2021-03-01', archived: false };
    state = applyArchiveSave({ ...state, sources, history }, actor('owner'), { galleryId: id, expected: null, change: randomUUID(),
      command: { op: 'write', witness: { ...witness, galleryId: id }, input: { ...input, rideVisible: true, order: 7 }, affirmed: ['ride'] } }).state;
  }
  const reader = { ...actor('reader'), canRead: (id: string) => Number(id) % 2 === 1 };
  const a = archivePage(state, reader, 'ride', ids.ride, null, null, 25), b = archivePage(state, reader, 'ride', ids.ride, null, a.next, 25);
  assert.equal(a.rows.length, 25);
  assert.equal(b.rows.length, 5);
  assert.equal(b.next, null);
  assert.deepEqual([...a.rows, ...b.rows].map(row => 'ref' in row && row.ref.galleryId), Array.from({ length: 30 }, (_, i) => String(i * 2 + 1).padStart(3, '0')));
  assert.throws(() => archivePage(state, reader, 'entry', ids.history, null, a.next, 25));
  const first = archiveTargets(state, actor('keeper'), 'entry', null, 25), next = archiveTargets(state, actor('keeper'), 'entry', first.next, 25);
  assert.equal(next.rows.length, 25);
  assert.equal(archiveTargets(state, actor('keeper'), 'Entry 059', null, 25).rows.length, 1);
  assert.throws(() => archiveTargets(state, actor('keeper'), 'different', first.next, 25));
});
test('confirmed physical source removal forgets both current rows and receipts', () => {
  const saved = applyArchiveSave(initial(), actor('owner'), { galleryId: ids.gallery, expected: null, change: randomUUID(),
    command: { op: 'write', input: { ...input, historyOffer: true }, witness, affirmed: ['history'] } });
  const link = applyArchivePlacement(saved.state, actor('keeper'), { galleryId: ids.gallery, ownerVersion: saved.version, expected: null, change: randomUUID(), historyId: ids.history });
  const forgotten = forgetArchiveSource(link.state, ids.gallery);
  assert.equal(forgotten.materials[ids.gallery], undefined);
  assert.equal(forgotten.placements[ids.gallery], undefined);
});
test('latest owner proof agrees with the independent Unicode command vector', () => {
  const { change, command, digest } = cases.commandVector;
  const result = applyArchiveSave(initial(), actor('owner'), { galleryId: ids.gallery, expected: null, change,
    command: command as import('../domain/archiveMaterial').ArchiveOwnerCommand });
  assert.equal(result.state.materials[ids.gallery].digest, digest);
});
test('UUID parameters canonicalize before checking an exact receipt', () => {
  const change='ABCDEFAB-ABCD-4ABC-9ABC-ABCDEFABCDEF';
  const request={galleryId:ids.gallery.toUpperCase(),expected:null,change,command:{op:'write' as const,input,witness:null,affirmed:[]}};
  const saved=applyArchiveSave(initial(),actor('owner'),request);
  assert.equal(saved.state.materials[ids.gallery].change,change.toLowerCase());
  const retry=applyArchiveSave(saved.state,actor('owner'),{...request,change:change.toLowerCase()});
  assert.equal(retry.version,saved.version);
});

test('a cleared note needs contributor text before new consent can take effect', () => {
  const owner = actor('owner');
  const empty = { ...input, account: null, accountKind: null, historyOffer: true };
  const first = { galleryId: ids.gallery, expected: null, change: randomUUID(),
    command: { op: 'write' as const, witness, input: empty, affirmed: ['history'] as ArchiveScope[] } };
  const saved = applyArchiveSave(initial(), owner, first);
  const cleared = applyArchiveSave(saved.state, owner, {galleryId: ids.gallery, expected: saved.version, change: randomUUID(), command: {op:'clear'}});
  for (const fields of [empty, { ...empty, date: {on:'1965-01-01',precision:'year' as const} }, { ...empty, source:'  ' }]) {
    assert.throws(() => applyArchiveSave(cleared.state, owner, {...first, expected:cleared.version, change:randomUUID(), command:{...first.command,input:fields}}));
  }
  const added = applyArchiveSave(cleared.state, owner, {...first, expected:cleared.version, change:randomUUID(),
    command:{...first.command,input:{...empty,photoCredit:'New credit'}}});
  assert.equal(archiveDetail(added.state,owner,{scope:'own',galleryId:ids.gallery})?.input?.photoCredit,'New credit');
});

test('read-only receipt checks canonicalize frozen owner and keeper UUID parameters', () => {
  const owner=actor('owner'), keeper=actor('keeper');
  const req={galleryId:ids.gallery.toUpperCase(),expected:null,change:randomUUID().toUpperCase(),
    command:{op:'write' as const,input:{...input,historyOffer:true},witness,affirmed:['history'] as ArchiveScope[]}};
  const own={scope:'own' as const,galleryId:ids.gallery};
  const saved=applyArchiveSave(initial(),owner,req);
  assert.equal(applyArchiveSave(saved.state,owner,req).version,saved.version);
  assert.deepEqual(archivePending(saved.state,owner,own,req)?.receipt,{status:'matched',version:saved.version});
  const link={galleryId:req.galleryId,ownerVersion:saved.version.toUpperCase(),expected:null,change:randomUUID().toUpperCase(),historyId:ids.history.toUpperCase()};
  const placed=applyArchivePlacement(saved.state,keeper,link);
  const offer={scope:'offer' as const,galleryId:ids.gallery,ownerVersion:saved.version,placementVersion:placed.version,historyId:ids.history};
  assert.equal(applyArchivePlacement(placed.state,keeper,link).version,placed.version);
  assert.deepEqual(archivePending(placed.state,keeper,offer,link)?.receipt,{status:'matched',version:placed.version});
  assert.equal(archivePending(placed.state,actor('keeper2'),offer,link)?.receipt.status,'unconfirmed');
  assert.equal(archivePending(placed.state,keeper,offer,{...link,historyId:ids.history2})?.receipt.status,'unconfirmed');
  const unlink={...link,expected:placed.version.toUpperCase(),change:randomUUID().toUpperCase(),historyId:null};
  const unlinked=applyArchivePlacement(placed.state,keeper,unlink);
  assert.deepEqual(archivePending(unlinked.state,keeper,{...offer,placementVersion:unlinked.version,historyId:null},unlink)?.receipt,
    {status:'matched',version:unlinked.version});
});

test('receipt identities preserve case in named demo galleries and targets', () => {
  const demoId='ClubPhoto', target='ClubEvent', base=initial();
  const state={...base,sources:{[demoId]:{...base.sources[ids.gallery],galleryId:demoId}},history:{[target]:{...base.history[ids.history],id:target}}};
  const request={galleryId:demoId,expected:null,change:randomUUID(),command:{op:'write' as const,input:{...input,historyOffer:true},
    witness:{...witness,galleryId:demoId},affirmed:['history'] as ArchiveScope[]}};
  const saved=applyArchiveSave(state,actor('owner'),request), own={scope:'own' as const,galleryId:demoId};
  assert.equal(archivePending(saved.state,actor('owner'),own,request)?.receipt.status,'matched');
  assert.equal(archivePending(saved.state,actor('owner'),own,{...request,galleryId:demoId.toLowerCase()})?.receipt.status,'unconfirmed');
  const link={galleryId:demoId,ownerVersion:saved.version,expected:null,change:randomUUID(),historyId:target};
  const placed=applyArchivePlacement(saved.state,actor('keeper'),link);
  const offer={scope:'offer' as const,galleryId:demoId,ownerVersion:saved.version,placementVersion:placed.version,historyId:target};
  assert.equal(archivePending(placed.state,actor('keeper'),offer,link)?.receipt.status,'matched');
  assert.equal(archivePending(placed.state,actor('keeper'),offer,{...link,historyId:target.toLowerCase()})?.receipt.status,'unconfirmed');
});

test('keeper commands and receipts share the current offer gate', () => {
  const owner = actor('owner'), keeper = actor('keeper');
  const request = {galleryId: ids.gallery, expected: null, change: randomUUID(),
    command: {op: 'write' as const, input: {...input, historyOffer: true}, witness, affirmed: ['history'] as ArchiveScope[]}};
  const saved = applyArchiveSave(initial(), owner, request);
  const link = {galleryId: ids.gallery, ownerVersion: saved.version, expected: null, change: randomUUID(), historyId: ids.history};
  const placed = applyArchivePlacement(saved.state, keeper, link);
  const unlink = {...link, expected: placed.version, change: randomUUID(), historyId: null};
  const unlinked = applyArchivePlacement(placed.state, keeper, unlink);
  for (const [current, pending] of [[placed, link], [unlinked, unlink]] as const) {
    const state = {...current.state, sources: {[ids.gallery]: {...current.state.sources[ids.gallery], caption: 'New source caption'}}};
    const offer = {scope: 'offer' as const, galleryId: ids.gallery, ownerVersion: saved.version,
      placementVersion: current.version, historyId: pending.historyId};
    assert.deepEqual(archivePage(state, keeper, 'offers', null, null, null, 25).rows, []);
    assert.equal(archivePending(state, keeper, offer, pending), null);
    assert.throws(() => applyArchivePlacement(state, keeper, pending));
    assert.throws(() => applyArchivePlacement(state, keeper, {...unlink, expected: current.version, change: randomUUID()}));
    assert.equal(state.placements[ids.gallery].version, current.version);
    const reduced = applyArchiveSave(state, owner, {galleryId: ids.gallery, expected: saved.version, change: randomUUID(),
      command: {op: 'reduce', remove: ['history']}});
    const cleared = applyArchiveSave(reduced.state, owner, {galleryId: ids.gallery, expected: reduced.version, change: randomUUID(),
      command: {op: 'clear'}});
    assert.equal(archiveDetail(cleared.state, owner, {scope:'own',galleryId:ids.gallery})?.state, 'cleared');
  }
});

test('replacing only the original retains the reviewed key through all-off and clear', () => {
  const sample=cases.originalReplacement, owner=actor('owner'), keeper=actor('keeper');
  const original={kind:'demo-file' as const,objectId:sample.objectId,bytes:sample.bytes,contentType:sample.mime,revision:sample.initialRevision};
  const reviewed={...witness,objectKey:archiveObjectKey(original)};
  const req={galleryId:ids.gallery,expected:null,change:randomUUID(),command:{op:'write' as const,witness:reviewed,
    input:{...input,rideVisible:true,historyOffer:true,pdfAllowed:true},affirmed:['ride','history','pdf'] as ArchiveScope[]}};
  const saved=applyArchiveSave(initial(),owner,req);
  const placed=applyArchivePlacement(saved.state,keeper,{galleryId:ids.gallery,ownerVersion:saved.version,expected:null,change:randomUUID(),historyId:ids.history});
  const pair={galleryId:ids.gallery,ownerVersion:saved.version,placementVersion:placed.version,historyId:ids.history};
  original.revision=sample.replacementRevision;
  assert.notEqual(archiveObjectKey(original),reviewed.objectKey);
  const direct=archiveDetail(placed.state,actor('reader'),{scope:'entry',...pair});
  assert.equal(direct?.account,input.account);
  assert.equal(direct?.objectKey,reviewed.objectKey);
  assert.equal(archiveCheck(placed.state,keeper,2021,[pair])?.[0].objectKey,reviewed.objectKey);
  const off=applyArchiveSave(placed.state,owner,{galleryId:ids.gallery,expected:saved.version,change:randomUUID(),command:{op:'reduce',remove:['ride','history']}});
  const ref={scope:'own' as const,galleryId:ids.gallery};
  const own=archiveDetail(off.state,owner,ref);
  assert.deepEqual(own?.controls,{rideVisible:false,historyOffer:false,pdfAllowed:false});
  assert.equal(own?.state,'bound');
  assert.deepEqual(own?.witness,reviewed);
  assert.equal(archiveDetail(off.state,actor('reader'),{scope:'entry',...pair}),null);
  const fresh={...req,change:randomUUID(),command:{op:'write' as const,witness:null,input:{...input,account:sample.newText},affirmed:[]}};
  assert.throws(()=>applyArchiveSave(off.state,owner,{...fresh,expected:off.version}));
  const clear=applyArchiveSave(off.state,owner,{galleryId:ids.gallery,expected:off.version,change:randomUUID(),command:{op:'clear'}});
  assert.equal(archiveDetail(clear.state,owner,ref)?.input,null);
  const renewed=applyArchiveSave(clear.state,owner,{...fresh,expected:clear.version});
  const reopened=archiveDetail(renewed.state,owner,ref);
  assert.equal(reopened?.state,'unbound-private');
  assert.equal(reopened?.witness,null);
  assert.equal(reopened?.input?.account,sample.newText);
});
