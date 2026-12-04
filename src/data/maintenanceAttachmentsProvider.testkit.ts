import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement as el, useLayoutEffect } from 'react';
import { planningClub } from '../domain/planning.testkit';
import type { Member, Bike } from '../domain/types';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
import { ClubContext, type ClubContextValue } from './clubContext';
import { BikeMaintenanceDemoContext } from './bikeMaintenanceDemoContext';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createMaintenanceAttachmentsDemoStore } from './maintenanceAttachmentsDemo';
import { captureMaintenanceAttachmentAttempt, type MaintenanceAttachment, type MaintenanceAttachmentRequestState } from '../domain/maintenanceAttachments';
import { MAINTENANCE_ATTACHMENT_METADATA_HEADER as HEADER } from './maintenanceAttachmentsApi';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime, createDemoHomeSafeLifetime, createLiveHomeSafeLifetime } from './homeSafeLifetime';
export const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };
const pdf = new Uint8Array(readFileSync(new URL('./fixtures/maintenanceAttachments/receipt-table.pdf', import.meta.url)));
const req = createRequire(import.meta.url), { createRoot } = req('react-dom/client'), { flushSync } = req('react-dom');
const win = { HTMLIFrameElement: class {} }, doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: win, activeElement: null });
const container = () => Object.assign(new EventTarget(), { ownerDocument: doc, nodeType: 1, tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml' });
Object.assign(doc, { documentElement: container() }); Object.assign(globalThis, { window: win });
function substitute(name: string, exports: unknown) { const key = req.resolve(name); req.cache[key] = { id: key, filename: key, loaded: true, exports } as NodeJS.Module; }
const events = new Map<string, Set<(value: string) => void>>(), authListeners = new Set<(event: string, session: unknown) => void>();
let selectedFiles!: MaintenanceAttachmentFiles, authOwner: string | null = null, tokenWait: (() => Promise<void>) | undefined, strictWebEvents = false;
const auth = {
  async getSession() { await tokenWait?.(); return { data: { session: authOwner ? { user: { id: authOwner }, access_token: `synthetic-${authOwner}` } : null }, error: null }; },
  onAuthStateChange(fn: (event: string, session: unknown) => void) { authListeners.add(fn); return { data: { subscription: { unsubscribe() { authListeners.delete(fn); } } } }; },
};
substitute('expo-crypto', { randomUUID, CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: async (_: string, value: Uint8Array) => { const out = createHash('sha256').update(value).digest(); return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength); } });
substitute('react-native', { Platform: { OS: 'web' }, AppState: { currentState: 'active', addEventListener(name: string, fn: (value: string) => void) {
  if (strictWebEvents && name !== 'change' && name !== 'memoryWarning') throw Error(`Unsupported web AppState event: ${name}`);
  const set = events.get(name) ?? new Set(); set.add(fn); events.set(name, set); return { remove() { set.delete(fn); } }; } } });
substitute('./config', { SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic' });
substitute('./supabase', { supabase: () => ({ auth }) });
substitute('./maintenanceAttachmentFiles', { createMaintenanceAttachmentFiles: () => selectedFiles });
const { BikeMaintenanceProvider } = req('./BikeMaintenanceProvider') as typeof import('./BikeMaintenanceProvider');
const { MaintenanceAttachmentsLifetimeProvider, MaintenanceAttachmentsProvider, useMaintenanceAttachments } = req('./maintenanceAttachmentsProvider') as typeof import('./maintenanceAttachmentsProvider');
export const tick = async () => { await new Promise(resolve => setImmediate(resolve)); flushSync(() => {}); };
export async function mountedFixture(live = false, strictWeb = false, platformFiles?: MaintenanceAttachmentFiles) {
  strictWebEvents = strictWeb;
  let me: Member = { ...planningClub().members[0], id: live ? '11111111-1111-4111-8111-111111111111' : 'm-ben', status: 'family', approval: 'approved' };
  const owner = me.id, other = { ...me, id: live ? '22222222-2222-4222-8222-222222222222' : 'm-other' };
  const bike: Bike = { id: '33333333-3333-4333-8333-333333333333', memberId: owner, make: 'Honda', model: 'CB', year: 2010, nickname: null, isProject: false };
  const data = { ...planningClub(), members: [me, other], bikes: [bike] }, source = () => ({ me, bikes: data.bikes });
  const journal = createMaintenanceDemoStore({ newId: randomUUID, sha256: async text => createHash('sha256').update(text).digest('hex'), now: () => '2026-12-03T00:00:00Z', today: () => '2026-12-03' });
  const api = journal.api(source), book = await api.openBike(bike.id);
  const input = { performedOn: '2026-12-03', kind: 'service' as const, summary: 'Synthetic service', odometerKm: 1000, parts: '', notes: '' };
  await api.recordWork(book.id, randomUUID(), input); const entry = (await api.entries(book.id)).items[0];
  let pickWait: (() => Promise<void>) | undefined, readWait: (() => Promise<void>) | undefined, handoffWait: (() => Promise<void>) | undefined, uploadWait: (() => Promise<void>) | undefined;
  const calls = { pick: 0, open: 0, handoff: 0, dispose: 0, startup: 0, network: [] as string[] };
  selectedFiles = platformFiles ?? {
    startup: async () => { calls.startup++; },
    pick: async (_source, guard) => { calls.pick++; await pickWait?.(); guard(); return { name: 'Private receipt.pdf', contentType: 'application/pdf', bytes: pdf.slice() }; },
    open: async (attachment, _bytes, guard, onDisposed) => { calls.open++; await readWait?.(); guard(); let ended = false; return { attachment, uri: `blob:private-${attachment.id}`, dispose: async () => { if (!ended) { ended = true; calls.dispose++; onDisposed?.(); } } }; },
    handoff: async (_file, guard) => { guard(); calls.handoff++; await handoffWait?.(); guard(); },
  };
  const remote = createMaintenanceAttachmentsDemoStore(journal, { files: selectedFiles, digest: async bytes => createHash('sha256').update(bytes).digest('hex'), newId: randomUUID, now: () => '2026-12-03T00:00:00Z' });
  const remoteApi = remote.api(source);
  const attachmentDto = (item: MaintenanceAttachment) => ({ id: item.id, book_id: item.bookId, entry_id: item.entryId, name: item.name, content_type: item.contentType, byte_size: item.byteSize, created_at: item.createdAt });
  const resultDto = (result: MaintenanceAttachmentRequestState) => result.state === 'saved' ? { owner_id: owner, request_id: result.requestId, state: result.state,
    attachment: attachmentDto(result.attachment), book_revision: result.bookRevision, entry_revision: result.entryRevision } : { owner_id: owner, request_id: result.requestId, state: result.state };
  const demoSource = createDemoHomeSafeLifetime(me, data.members), liveSource = createLiveHomeSafeLifetime();
  liveSource.publishDirectory(data.members, owner); liveSource.session(owner); authOwner = owner; tokenWait = undefined;
  const lifetime = live ? liveSource : demoSource;
  const originalFetch = globalThis.fetch;
  const bookDto = () => { const b = journal.inspect().books[0]; return b && { id: b.id, owner_id: b.ownerId, bike_id: b.bikeId, make: b.make, model: b.model, year: b.year,
    nickname: b.nickname, archived_at: b.archivedAt, odometer_km: b.odometerKm, odometer_on: b.odometerOn, revision: b.revision, created_at: b.createdAt, updated_at: b.updatedAt, task_summary: { open: 0, due: 0, reading_needed: 0 } }; };
  const entryDto = () => { const e = journal.inspect().entries[0]; return e && { id: e.id, book_id: e.bookId, performed_on: e.performedOn, kind: e.kind, summary: e.summary, odometer_km: e.odometerKm, parts: e.parts, notes: e.notes, revision: e.revision, created_at: e.createdAt, updated_at: e.updatedAt }; };
  globalThis.fetch = async (url, init) => {
    const name = new URL(String(url)).pathname.split('/').at(-1)!; calls.network.push(name);
    if (new Headers(init?.headers).get('Authorization') !== `Bearer synthetic-${owner}`) return Response.json({}, { status: 403 });
    if (name === 'bike_maintenance_books') return Response.json(bookDto() ? [bookDto()] : []);
    if (name === 'bike_maintenance_book') return Response.json(bookDto() ?? null);
    if (name === 'bike_maintenance_entries') return Response.json({ items: entryDto() ? [entryDto()] : [], next_cursor: null });
    if (name === 'bike_maintenance_attachments') { const list = await remoteApi.list(book.id, entry.id); return Response.json({ owner_id: owner, book_id: book.id, entry_id: entry.id,
      book_revision: list.bookRevision, entry_revision: list.entryRevision, pending_count: list.pendingCount, items: list.items.map(attachmentDto) }); }
    if (name === 'bike_maintenance_attachment_request') { const body = JSON.parse(String(init?.body)); return Response.json(resultDto(await remoteApi.check(body.p_book, body.p_entry, body.p_request))); }
    if (name === 'remove_bike_maintenance_attachment') {
      const body = JSON.parse(String(init?.body));
      const result = await remoteApi.remove(body.p_book, body.p_entry, body.p_attachment, { bookRevision: body.p_book_revision, entryRevision: body.p_revision });
      return Response.json({ owner_id: owner, book_id: body.p_book, entry_id: body.p_entry, attachment_id: result.attachmentId,
        state: result.state, changed: result.changed, book_revision: result.bookRevision, entry_revision: result.entryRevision });
    }
    if (name === 'maintenance-attachment' && new URL(String(url)).searchParams.get('action') === 'read') {
      const body = JSON.parse(String(init?.body)), list = await remoteApi.list(body.book_id, body.entry_id);
      const item = list.items.find(row => row.id === body.attachment_id);
      if (!item) return Response.json({ error: 'unavailable' }, { status: 404 });
      return new Response(pdf.slice(), { headers: { 'Content-Type': item.contentType,
        [HEADER]: encodeURIComponent(JSON.stringify({ owner_id: owner, attachment: attachmentDto(item) })) } });
    }
    if (name === 'maintenance-attachment' && new URL(String(url)).searchParams.get('action') === 'upload') {
      const dto = JSON.parse(decodeURIComponent(new Headers(init?.headers).get(HEADER)!));
      const attempt = captureMaintenanceAttachmentAttempt({ requestId: dto.request_id, bookId: dto.book_id, entryId: dto.entry_id,
        bookRevision: dto.book_revision, entryRevision: dto.entry_revision, name: dto.name, contentType: dto.content_type, byteSize: dto.byte_size, sha256: dto.sha256 }, new Uint8Array(init?.body as ArrayBuffer));
      const result = await remoteApi.upload(attempt); attempt.dispose(); await uploadWait?.(); return Response.json(resultDto(result));
    }
    throw Error(`Unexpected synthetic request: ${name}`);
  };
  let value!: ReturnType<typeof useMaintenanceAttachments>, mounted = true, navigation = 0;
  function Probe() { const next = useMaintenanceAttachments(); useLayoutEffect(() => { value = next; }); return null; }
  const mountErrors: unknown[] = [];
  const root = createRoot(container(), { onUncaughtError: (error: unknown) => mountErrors.push(error) });
  const render = () => {
    const child = el(MaintenanceAttachmentsLifetimeProvider, null, mounted ? el(BikeMaintenanceProvider, { key: navigation }, el(MaintenanceAttachmentsProvider, null, el(Probe))) : null);
    const sourceTree = live ? el(LiveHomeSafeLifetime.Provider, { value: liveSource }, child) : el(DemoHomeSafeLifetime.Provider, { value: demoSource }, child);
    flushSync(() => root.render(el(ClubContext.Provider, { value: { data, me, isDemo: !live, mode: live ? 'live' : 'demo', today: '2026-12-03' } as ClubContextValue },
      el(BikeMaintenanceDemoContext.Provider, { value: live ? null : journal }, sourceTree))));
  };
  render(); await tick();
  if (mountErrors.length) { flushSync(() => root.unmount()); globalThis.fetch = originalFetch; remote.dispose(); throw mountErrors[0]; }
  return { owner, journal, api, book, entry, input, calls, lifetime, value: () => value,
    session: () => value.session(book.id, entry.id), render,
    waitPick(fn?: typeof pickWait) { pickWait = fn; }, waitRead(fn?: typeof readWait) { readWait = fn; }, waitHandoff(fn?: typeof handoffWait) { handoffWait = fn; },
    waitToken(fn?: typeof tokenWait) { tokenWait = fn; },
    waitUpload(fn?: typeof uploadWait) { uploadWait = fn; },
    remount() { navigation++; render(); }, navigate(show: boolean) { mounted = show; render(); },
    background(state: string) { for (const fn of events.get('change') ?? []) fn(state); },
    switchOwner(id: string) { me = id === owner ? data.members[0] : other; if (live) { liveSource.publishDirectory(data.members, me.id); liveSource.session(me.id); authOwner = me.id; } else demoSource.select(me.id); render(); },
    sessionCycle() { liveSource.session(null); liveSource.session(owner); render(); },
    erase() { lifetime.erase(owner); journal.eraseOwner(owner); },
    archive() { journal.archiveBike(bike); data.bikes = []; render(); },
    approval(approval: Member['approval']) { me = { ...me, approval }; data.members[0] = me; demoSource.updateMembers([...data.members]); liveSource.publishDirectory([...data.members], me.id); render(); },
    authListenerCount: () => authListeners.size,
    end() { tokenWait = undefined; flushSync(() => root.unmount()); remote.dispose(); globalThis.fetch = originalFetch; },
  };
}
