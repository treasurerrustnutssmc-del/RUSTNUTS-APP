import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

import type { BookmarkEntry, BookmarkRef } from '../domain/memberBookmarks';
import type { SavedCollectionCommand, SavedCollectionIndex } from '../domain/savedCollections';
import type { ClubContextValue } from '../data/clubContext';
import type { ChatContextValue } from '../data/chat/chatContext';
import type { SocialContextValue } from '../data/social/socialContext';
import type { useMemberBookmarks } from '../data/MemberBookmarksProvider';

type Call = { name: 'list' | 'index' | 'resolve' | 'apply' | 'check'; args: unknown[] };
type Control = { label: string; text: string; onPress?(): void; disabled?: boolean; value?: string; accessibilityState?: { checked?: boolean }; };
type Host = { kind: string; props: { style?: unknown; onRefresh?(): void; keyboardShouldPersistTaps?: string; automaticallyAdjustKeyboardInsets?: boolean;
  accessibilityLiveRegion?: string; accessibilityLabel?: string; children?: unknown; numberOfLines?: number; }; children: Set<Host> };
type Harness = {
  club: ClubContextValue; saved: ReturnType<typeof useMemberBookmarks>; social: SocialContextValue; chat: ChatContextValue;
  fault?: (call: Call, real: () => Promise<unknown>) => Promise<unknown>; calls: Call[];
  stack: { name:string; params?: Record<string, unknown> }[]; history: [string, unknown][]; hosts(): Host[];
  controls(): Control[]; control(label:string): Control | undefined; tap(label:string): Promise<void>; tick(): Promise<void>;
  input(value:string): Promise<void>; back(): Promise<void>; push(name:string,params?: Record<string,unknown>): Promise<void>;
  params(params: Record<string, unknown>): Promise<void>; signIn(id:string): Promise<void>; activityChange(value:string): Promise<void>; text(): string; close():void;
};
const { mount }: { mount(owner?:string, width?:number, fontScale?:number):Promise<Harness> } =
  createRequire(import.meta.url)('./savedCollections.testkit.cjs');

for (const user of ['m-torque', 'm-kerry']) test(user + ' enters Collections from the actual Me tab and Saved screen', async () => {
  const h = await mount(user);
  try {
    const entry = h.controls().find((p: { text: string }) => p.text.startsWith('Saved Your'));
    assert.ok(entry, 'Me exposes the Saved row');
    await h.tap(entry.label);
    assert.equal(h.stack.at(-1)!.name, 'Saved');
    assert.ok(h.control('Collections'), 'Saved offers a Collections entry');
    await h.tap('Collections');
    assert.equal(h.stack.at(-1)!.name, 'SavedCollections');
    assert.match(h.text(), /Keep related Saved items together\./);
  } finally { h.close(); }
});

type App = Awaited<ReturnType<typeof mount>>;
async function enterSaved(h: App) {
  const entry = h.controls().find((p: { text: string }) => p.text.startsWith('Saved Your'));
  assert.ok(entry);
  await h.tap(entry.label);
}
async function create(h: App, name: string) {
  await h.tap('New collection');
  await h.input(name);
  await h.tap('Create');
}
test('two collections keep the same bookmark independently through the real picker, confirmation and global removal', async () => {
  const h = await mount();
  try {
    const ref = { kind:'route' as const, targetId:h.club.data.routes![0].id };
    assert.equal(await h.saved.set(ref, true), true);
    await h.tick();
    await enterSaved(h);
    await h.tap('Routes');
    await h.tap('Organise');
    const original = { ...ref, instanceId:h.saved.entries![0].instanceId };
    assert.deepEqual(h.stack.at(-1)!.params, { organize:original });
    await h.tap('New collection');
    await h.input('Discard me');
    await h.tap('Cancel');
    assert.doesNotMatch(h.text(), /Discard me/);
    for (const name of ['Sunday ride','Back roads']) {
      await create(h, name);
      assert.equal(h.stack.at(-1)!.name, 'SavedCollections');
      assert.equal(h.saved.collections.joined.rows![0].collectionIds.length, name === 'Sunday ride' ? 0 : 1);
      await h.tap('Add to ' + name);
    }
    await h.back();
    assert.equal(h.control('Routes')?.accessibilityState?.checked, true);
    await h.tap('Collections');
    await h.tap('Open Sunday ride');
    await h.tap('Rename collection');
    await h.input('Sunday run');
    await h.tap('Save name');
    assert.match(h.text(), /Sunday run/);
    await h.tap('Choose from Saved');
    assert.equal(h.stack.at(-1)!.name, 'SavedCollections');
    await h.tap('Remove');
    await h.back();
    assert.equal(h.stack.at(-1)!.name, 'SavedCollection');
    assert.match(h.text(), /No items in this collection yet\./);
    assert.equal(h.saved.collections.joined.rows![0].collectionIds.length, 1);
    await h.tap('Delete collection');
    await h.tap('Cancel');
    assert.equal(h.saved.collections.index!.collections.length, 2);
    await h.tap('Delete collection');
    await h.tap('Yes, delete');
    assert.equal(h.stack.at(-1)!.name, 'SavedCollections');
    assert.equal(h.saved.entries![0].instanceId, original.instanceId);
    assert.ok(await h.saved.resolve(ref));
    await h.tap('Open Back roads');
    await h.tap('Open route');
    assert.deepEqual(h.history.at(-1), ['Route', { routeId:ref.targetId }]);
    await h.back();
    await h.back(); await h.back();
    await h.tap('Remove from Saved');
    assert.deepEqual(h.saved.collections.index!.links, []);
    assert.deepEqual(h.saved.entries, []);
  } finally { h.close(); }
});

test('create from index opens a current empty collection and same-owner fresh reads update or retire it', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections');
    await create(h, 'Sunday');
    assert.equal(h.stack.at(-1)!.name, 'SavedCollection');
    const collectionId = h.stack.at(-1)!.params?.collectionId; assert.equal(typeof collectionId, 'string'); assert.ok(typeof collectionId === 'string');
    await h.saved.collections.apply({ op:'rename', requestId:crypto.randomUUID(), collectionId, expectedRevision:1, name:'Renamed elsewhere' });
    await h.tick();
    assert.match(h.text(), /Renamed elsewhere/);
    await h.saved.collections.apply({ op:'delete', requestId:crypto.randomUUID(), collectionId, expectedRevision:2 });
    await h.tick();
    assert.match(h.text(), /This collection is unavailable\./);
    assert.doesNotMatch(h.text(), /Renamed elsewhere|No items in this collection yet/);
  } finally { h.close(); }
});

const labels = (h: App) => h.controls().map(p => p.label);
const spoken = (h: App) => h.hosts().filter(n => n.props.accessibilityLiveRegion === 'polite');
const routeRef = (h: App): BookmarkRef => ({ kind:'route', targetId:h.club.data.routes![0].id });
async function save(h:App, ref:BookmarkRef) {
  assert.equal(await h.saved.set(ref, true), true);
  await h.tick();
}
async function familyBookmark(h:App) {
  const message = h.chat.messages('family').find(m => m.authorId === 'm-spanner')!;
  const ref:BookmarkRef = { kind:'message', targetId:message.id };
  await save(h, ref); return { ref, message };
}
function gate() {
  let release!: () => void, entered!: () => void;
  const hit = new Promise<void>(r => { entered = r; }), wait = new Promise<void>(r => { release = r; });
  return { hit, release, hold: async () => { entered(); await wait; } };
}
const sameUuid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

test('ordinary and collection rows resolve and navigate to the same six production destinations', async () => {
  const h = await mount();
  try {
    const refs: BookmarkRef[] = [routeRef(h), { kind:'message', targetId:'dm-11' }, { kind:'document', targetId:'doc-v4' },
      { kind:'listing', targetId:'listing-1' }, { kind:'gallery_media', targetId:'demo-g-1' }, { kind:'chat_media', targetId:'dm-4-0' }];
    const destinations = [['Route',{ routeId:refs[0].targetId }],['SavedMessage',{ messageId:'dm-11' }],
      ['Document',{ id:'doc-v4', saved:true }],['Listing',{ listingId:'listing-1', saved:true }],
      ['MediaViewer',{ saved:refs[4] }],['MediaViewer',{ saved:refs[5] }]];
    for (const ref of refs) await save(h, ref);
    await enterSaved(h);
    for (const surface of ['Saved','SavedCollection']) {
      if (surface === 'SavedCollection') {
        await h.tap('Collections'); await create(h, 'The six'); await h.tap('Choose from Saved');
        for (const ref of refs) await h.tap(labels(h).find(l => l.startsWith('Add ') && l.includes(h.saved.entries!.findIndex(r => r.targetId === ref.targetId) + 1 + ' to The six'))!);
        await h.back();
      }
      for (let i = 0; i < refs.length; i++) {
        const number = h.saved.entries!.findIndex(r => r.targetId === refs[i].targetId) + 1;
        const open = labels(h).find(l => /^(Open |Read )/.test(l) && l.endsWith('item ' + number));
        assert.ok(open);
        await h.tap(open);
        assert.deepEqual(h.history.at(-1), destinations[i]);
        await h.back();
      }
    }
  } finally { h.close(); }
});

test('Family retains its filter and a reported source loses its content and every open or Add action', async () => {
  const h = await mount('m-kerry');
  try {
    const { ref, message } = await familyBookmark(h);
    await enterSaved(h);
    assert.deepEqual(labels(h).slice(0,4), ['Collections','All','Messages','Pictures']);
    await h.tap('Pictures'); assert.match(h.text(), /Nothing in this filter/);
    assert.deepEqual(labels(h), ['Collections','All','Messages','Pictures']);
    await h.tap('Messages'); await h.tap('Organise'); await create(h,'Family photos'); await create(h,'Rides');
    await h.tap('Add to Family photos');
    await h.chat.report(ref.targetId, 'Synthetic report'); await h.tick();
    assert.match(h.text(), /Item unavailable/); assert.match(h.text(), /It was removed or you can no longer access it\./);
    assert.ok(!h.text().includes(message.body!)); assert.ok(!h.text().includes('Family chat'));
    assert.deepEqual(labels(h), ['Remove from Family photos']);
    assert.equal(h.hosts().some(n => n.kind === 'Image'), false);
    await h.tap('Remove from Family photos'); await h.back();
    assert.equal(h.control('Messages')?.accessibilityState?.checked, true);
    assert.deepEqual(labels(h).slice(4).map(l => l.split(',')[0]), ['Remove from Saved']);
    await h.tap('Collections'); await h.tap('Open Family photos'); await h.tap('Choose from Saved');
    assert.match(h.text(), /Item unavailable/); assert.deepEqual(labels(h), []);
  } finally { h.close(); }
});

test('index and ordinary errors have separate recovery and loading, failed and unfiltered empty states keep their ordered controls', async () => {
  const h = await mount(); const pause = gate();
  try {
    await enterSaved(h);
    const filters = ['Collections','All','Routes','Messages','Documents','Pictures','Swap'];
    assert.deepEqual(labels(h), filters); assert.match(h.text(), /Keep it for later/);
    h.fault = async (call, real) => { if (call.name === 'list') await pause.hold(); return real(); };
    const pending = h.saved.refresh(); await pause.hit; await h.tick();
    assert.match(h.text(), /Checking your Saved items/); assert.deepEqual(labels(h), filters);
    assert.doesNotMatch(h.text(), /Keep it for later/); assert.ok(spoken(h).length);
    h.fault = undefined; pause.release(); await pending; await h.tick();
    h.fault = async (call, real) => { if (call.name === 'list') throw Error('Couldn’t read Saved.'); return real(); };
    await h.saved.refresh(); await h.tick();
    assert.deepEqual(labels(h), [...filters,'Try again']); assert.doesNotMatch(h.text(), /Keep it for later/);
    h.fault = undefined; await h.tap('Try again');
    await save(h, routeRef(h));
    h.fault = async (call, real) => { if (call.name === 'index') throw Error('index unavailable'); return real(); };
    await h.tap('Collections');
    assert.deepEqual(labels(h), ['Try again']); assert.ok(spoken(h).length); assert.doesNotMatch(h.text(), /Keep related|New collection/);
    await h.back(); assert.ok(h.control('Open route')); assert.ok(h.control('Organise'));
    h.fault = undefined; await h.tap('Collections'); assert.deepEqual(labels(h), ['New collection']);
  } finally { pause.release(); h.close(); }
});

test('frozen Organise identity and previously rendered handlers retire across identical-time unsave and re-save', async () => {
  const h = await mount();
  try {
    const ref = routeRef(h); await save(h, ref); await enterSaved(h); await h.tap('Organise'); await create(h, 'Old trip');
    const original = h.saved.entries![0], stale = h.control('Add to Old trip')!.onPress!;
    await h.saved.set(ref,false); await h.saved.set(ref,true); await h.tick();
    assert.equal(h.saved.entries![0].savedAt, original.savedAt); assert.notEqual(h.saved.entries![0].instanceId, original.instanceId);
    assert.match(h.text(), /This save is no longer available\./); assert.deepEqual(labels(h), []);
    const count = h.calls.filter(c => c.name === 'apply').length; stale(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length, count);
    assert.ok(spoken(h).length);
  } finally { h.close(); }
});

for (const mismatch of ['list','index']) test(mismatch + ' skew masks both joined reads, retries the pair once, then exposes read-only retry', async () => {
  const h = await mount(); const pause = gate();
  try {
    await save(h, routeRef(h)); await enterSaved(h); await h.tap('Collections'); await create(h,'Sunday');
    h.calls.length = 0;
    h.fault = async (call, real) => {
      const got = await real();
      if (call.name !== mismatch) return got;
      await pause.hold();
      if (mismatch === 'list') return (got as BookmarkEntry[]).map(r => ({ ...r, instanceId:sameUuid }));
      const index = got as SavedCollectionIndex;
      return { ...index, refs:index.refs.map(r => ({ ...r, instanceId:sameUuid })) };
    };
    const checking = h.saved.collections.refreshJoined(); await pause.hit; await h.tick();
    assert.deepEqual(labels(h), []); assert.doesNotMatch(h.text(), /No items in this collection yet|Sunday/);
    pause.release(); await checking; await h.tick();
    assert.deepEqual(labels(h), ['Try again']); assert.ok(spoken(h).length);
    assert.equal(h.calls.filter(c => c.name === 'list').length, 2); assert.equal(h.calls.filter(c => c.name === 'index').length, 2);
    h.fault = undefined; await h.tap('Try again');
    assert.match(h.text(), /No items in this collection yet\./);
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 0);
  } finally { pause.release(); h.close(); }
});

test('first proven refusal keeps a correctable name and a new deliberate edit gets its own request', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h,'Sunday'); await h.back();
    await create(h,'Sunday');
    assert.equal(h.saved.collections.outcome, 'refused');
    assert.match(h.text(), /You already have a collection with that name\./);
    assert.equal(h.control('Collection name')?.value, 'Sunday');
    assert.ok(h.control('Create')?.onPress); assert.ok(!h.control('Retry same change'));
    await h.input('Sunday Ride'); await h.tap('Create');
    assert.match(h.text(), /Sunday Ride/);
    const commands = h.calls.filter(c => c.name === 'apply').map(c => c.args[0] as SavedCollectionCommand);
    assert.equal(new Set(commands.map(c => c.requestId)).size, 3);
  } finally { h.close(); }
});

test('case-incorrect Apply, failed Check and refused Retry keep only the original request and recovery controls', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections');
    h.fault = async (call, real) => {
      const c = call.args[0] as SavedCollectionCommand;
      if (call.name === 'apply') return { requestId:c.requestId.toUpperCase(), collectionId:c.collectionId, outcome:'applied' };
      return real();
    };
    await create(h,'Uncertain Sunday');
    const pending = h.saved.collections.pending;
    assert.ok(pending); assert.match(h.text(), /Couldn’t confirm this change\./);
    const recovery = ['Check change','Retry same change'];
    assert.deepEqual(labels(h), recovery);
    h.fault = async (call, real) => {
      if (call.name === 'check') throw Error('offline');
      if (call.name === 'apply') throw { code:'P0001', message:'D08_STALE' };
      return real();
    };
    await h.tap('Check change'); assert.match(h.text(), /Couldn’t check this change\./); assert.deepEqual(labels(h), recovery);
    await h.tap('Retry same change'); assert.match(h.text(), /Still couldn’t confirm this change\./); assert.deepEqual(labels(h), recovery);
    h.fault = undefined;
    await h.tap('Check change'); assert.match(h.text(), /Not confirmed yet\./); assert.deepEqual(labels(h), recovery);
    await h.tap('Retry same change');
    assert.equal(h.stack.at(-1)!.name,'SavedCollection'); assert.match(h.text(),/Uncertain Sunday/);
    assert.ok(h.calls.filter(c => c.name === 'apply' || c.name === 'check').every(c => c.args[0] === pending));
  } finally { h.close(); }
});

test('accepted change with failed read allows only a refresh and never resends the mutation', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections');
    let accepted = false;
    h.fault = async (call, real) => {
      if (call.name === 'index' && accepted) throw Error('offline');
      const got = await real(); if (call.name === 'apply') accepted = true; return got;
    };
    await create(h,'Saved despite failed read');
    assert.deepEqual(labels(h), ['Retry refresh']);
    assert.match(h.text(), /Change saved\. Couldn’t refresh collections\./);
    assert.doesNotMatch(h.text(), /Saved despite failed read|Collection name/);
    h.fault = undefined; await h.tap('Retry refresh');
    assert.equal(h.stack.at(-1)!.name,'SavedCollection'); assert.match(h.text(), /Saved despite failed read/);
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 1);
  } finally { h.close(); }
});

test('a recovery control captured on a former focus cannot dispatch a later pending command', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections');
    h.fault = async (call, real) => { if (call.name === 'apply') throw Error('offline'); return real(); };
    await create(h, 'First');
    const retiredCheck = h.control('Check change')!.onPress!;
    await h.back(); await h.tap('Collections');
    h.fault = undefined;
    await h.tap('Retry same change');
    assert.equal(h.stack.at(-1)!.name, 'SavedCollections');
    h.fault = async (call, real) => { if (call.name === 'apply') throw Error('offline'); return real(); };
    await create(h, 'Second');
    h.calls.length = 0;
    retiredCheck(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'check').length, 0);
    assert.deepEqual(labels(h), ['Check change','Retry same change']);
  } finally { h.close(); }
});

for (const transition of ['same frame', 'back and refocus','reported','background','removed link']) test('an in-flight collection open across ' + transition, async () => {
  const h = await mount('m-kerry'); const delay = gate();
  try {
    const { ref } = await familyBookmark(h);
    await enterSaved(h); await h.tap('Organise'); await create(h,'Family'); await h.tap('Add to Family'); await h.back();
    await h.tap('Collections'); await h.tap('Open Family');
    const before = h.history.filter(([n]) => n === 'SavedMessage').length;
    const tapped = h.control('Read message')!.onPress!;
    h.calls.length = 0;
    h.fault = async (call, real) => {
      const result = await real(); if (call.name === 'resolve') await delay.hold(); return result;
    };
    tapped(); tapped(); await delay.hit;
    assert.equal(h.calls.filter(c => c.name === 'resolve').length,1);
    if (transition === 'back and refocus') { await h.tap('Choose from Saved'); await h.back(); }
    if (transition === 'reported') { await h.chat.report(ref.targetId, 'Synthetic report'); await h.tick(); }
    if (transition === 'background') {
      await h.activityChange('background'); assert.deepEqual(labels(h), []); assert.equal(h.text(), '');
      await h.activityChange('active'); assert.ok(h.control('Read message'));
    }
    if (transition === 'removed link') await h.tap('Remove from collection');
    delay.release(); await h.tick();
    assert.equal(h.history.filter(([n]) => n === 'SavedMessage').length - before, transition === 'same frame' ? 1 : 0);
    if (transition === 'reported') {
      assert.match(h.text(), /Item unavailable/); assert.ok(!h.control('Read message')); assert.ok(h.control('Remove from collection'));
    }
  } finally { delay.release(); h.close(); }
});

test('a blurred create finishes in the provider without navigating on a later visit', async () => {
  const h = await mount(); const slow = gate();
  try {
    await enterSaved(h); await h.tap('Collections');
    h.fault = async (call, real) => { if (call.name === 'apply') await slow.hold(); return real(); };
    await create(h, 'Late'); await slow.hit;
    await h.back(); await h.tap('Collections');
    slow.release(); await h.tick();
    assert.equal(h.stack.at(-1)!.name,'SavedCollections'); assert.ok(h.control('Open Late'));
    assert.equal(h.history.some(([n]) => n === 'SavedCollection'), false);
  } finally { slow.release(); h.close(); }
});

test('account switch during inline rename clears the field and retires its old submit callback', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Member Sunday');
    await h.tap('Rename collection'); await h.input('Private original draft');
    const oldSubmit = h.control('Save name')!.onPress!;
    await h.signIn('m-kerry');
    assert.doesNotMatch(h.text(), /Member Sunday|Private original draft/); assert.ok(!h.control('Collection name'));
    h.calls.length = 0; oldSubmit(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 0);
    assert.deepEqual(h.saved.collections.index!.collections, []);
  } finally { h.close(); }
});

for (const width of [320,390]) test(width + ' nominal width with enlarged text keeps actions stacked, labels unique, and the keyboard form scrollable', async () => {
  const h = await mount('m-torque',width,1.8);
  try {
    await save(h,routeRef(h)); await enterSaved(h);
    const directions = h.hosts().filter(n => n.kind === 'View').flatMap(n => [n.props.style].flat(2)) as ({flexDirection?:string}|undefined)[];
    assert.ok(directions.some(s => s?.flexDirection === 'column'));
    assert.ok(h.controls().every(p => p.onPress));
    await h.tap('Organise');
    const long = 'Long Sunday ride '.repeat(3) + '🏍 ending';
    await create(h,long); await create(h,'Second');
    assert.ok(h.text().includes(long));
    const name = h.hosts().find(n => n.kind === 'Text' && n.props.children === long);
    assert.ok(name); assert.equal(name.props.numberOfLines, undefined);
    assert.equal(new Set(labels(h)).size, labels(h).length); assert.ok(h.control('Add to ' + long)?.onPress);
    await h.tap('New collection'); await h.input('Keyboard text');
    const list = h.hosts().find(n => n.kind === 'FlatList')!;
    assert.equal(list.props.keyboardShouldPersistTaps,'handled'); assert.equal(list.props.automaticallyAdjustKeyboardInsets,true);
    assert.equal(h.control('Collection name')?.value, 'Keyboard text'); await h.tap('Cancel');
    await h.back(); await h.tap('Collections'); await h.tap('Open Second'); assert.ok(spoken(h).length);
  } finally { h.close(); }
});

test('two same-frame Create presses navigate once to the one acknowledged request', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await h.tap('New collection'); await h.input('One Sunday');
    const submit = h.control('Create')!.onPress!;
    submit(); submit(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length,1);
    assert.equal(h.stack.at(-1)!.name,'SavedCollection');
    assert.match(h.text(), /One Sunday/);
  } finally { h.close(); }
});

test('an All Saved handler loses authority when its row is filtered away', async () => {
  const h = await mount(); const delay = gate();
  try {
    await save(h, routeRef(h)); await enterSaved(h);
    const organise = h.control('Organise')!.onPress!, open = h.control('Open route')!.onPress!;
    h.fault = async (call, real) => { const got = await real(); if (call.name === 'resolve') await delay.hold(); return got; };
    open(); await delay.hit; await h.tap('Messages');
    organise(); delay.release(); await h.tick();
    assert.equal(h.stack.at(-1)!.name,'Saved');
    assert.match(h.text(), /Nothing in this filter/);
  } finally { delay.release(); h.close(); }
});

test('returning to an open collection after a global removal drops every former membership', async () => {
  const h = await mount();
  try {
    const ref = routeRef(h); await save(h,ref); await enterSaved(h); await h.tap('Organise');
    for (const group of ['Trips','Rides']) { await create(h,group); await h.tap('Add to ' + group); }
    await h.back(); await h.tap('Collections'); await h.tap('Open Trips');
    await h.tap('Open route');
    assert.equal(await h.saved.set(ref,false),true); await h.tick(); await h.back();
    assert.match(h.text(), /No items in this collection yet\./); assert.ok(!h.control('Open route'));
    assert.deepEqual(h.saved.collections.index!.links, []);
    await save(h,ref); assert.deepEqual(h.saved.collections.joined.rows![0].collectionIds, []);
    assert.ok(await h.saved.resolve(ref));
  } finally { h.close(); }
});

test('an acknowledged create already deleted before refresh stays on the current index with an explanation', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections');
    let hide = false;
    h.fault = async (call, real) => {
      const got = await real();
      if (call.name === 'apply') hide = true;
      if (call.name === 'index' && hide) return { ...(got as SavedCollectionIndex), collections:[] };
      return got;
    };
    await create(h,'Gone');
    assert.equal(h.stack.at(-1)!.name,'SavedCollections'); assert.doesNotMatch(h.text(), /Gone/);
    assert.match(h.text(), /This collection is unavailable\./);
    assert.ok(!h.control('Collection name')); assert.ok(h.control('New collection'));
  } finally { h.close(); }
});

test('a legacy All Saved response can open the original source but cannot start Organise', async () => {
  const h = await mount();
  try {
    const ref = routeRef(h); await save(h,ref);
    h.fault = async (call, real) => {
      const got = await real();
      if (call.name !== 'list') return got;
      return (got as BookmarkEntry[]).map(row => { const old = { ...row }; delete old.instanceId; return old; });
    };
    await enterSaved(h); assert.ok(h.control('Open route')); assert.ok(!h.control('Organise'));
    await h.tap('Open route'); assert.deepEqual(h.history.at(-1), ['Route', { routeId:ref.targetId }]);
  } finally { h.close(); }
});

test('changing the collection on the same focused route retires a held source open', async () => {
  const h = await mount('m-kerry'); const delay = gate();
  try {
    await familyBookmark(h); await enterSaved(h); await h.tap('Organise');
    await create(h,'Original'); await h.tap('Add to Original'); await create(h,'Other');
    await h.back(); await h.tap('Collections'); await h.tap('Open Original');
    const other = h.saved.collections.index!.collections.find(c => c.name === 'Other')!;
    h.fault = async (call, real) => { const got = await real(); if (call.name === 'resolve') await delay.hold(); return got; };
    h.control('Read message')!.onPress!(); await delay.hit;
    await h.params({ collectionId:other.id });
    assert.match(h.text(), /No items in this collection yet\./);
    delay.release(); await h.tick();
    assert.equal(h.stack.at(-1)!.name,'SavedCollection');
    assert.equal(h.history.some(([name]) => name === 'SavedMessage'),false);
  } finally { delay.release(); h.close(); }
});

test('a new foreground open can finish while its previous generation is still waiting', async () => {
  const h = await mount(); const delay = gate();
  try {
    await save(h, routeRef(h)); await enterSaved(h);
    let first = true;
    h.fault = async (call, real) => {
      const got = await real();
      if (call.name === 'resolve' && first) { first = false; await delay.hold(); }
      return got;
    };
    h.control('Open route')!.onPress!(); await delay.hit;
    await h.activityChange('background'); await h.activityChange('active');
    const fresh = h.controls().find(p => p.label.startsWith('Open route,'));
    assert.ok(fresh?.onPress && !fresh.disabled, 'fresh foreground has an enabled source action');
    await h.tap(fresh.label); delay.release(); await h.tick();
    assert.equal(h.history.filter(([n]) => n === 'Route').length,1);
  } finally { delay.release(); h.close(); }
});

test('failed source resolution returns collection rows to a masked paired read and exposes read-only retry on failure', async () => {
  const h = await mount();
  try {
    await save(h,routeRef(h)); await enterSaved(h); await h.tap('Organise'); await create(h,'Sunday'); await h.tap('Add to Sunday');
    await h.back(); await h.tap('Collections'); await h.tap('Open Sunday');
    const title = h.saved.entries![0].target!.title;
    h.fault = async (call, real) => { if (call.name === 'resolve' || call.name === 'list') throw Error('read failed'); return real(); };
    await h.tap('Open route');
    assert.equal(h.saved.collections.joined.phase,'error');
    assert.deepEqual(labels(h), ['Try again']); assert.ok(!h.text().includes(title)); assert.ok(!h.text().includes('Sunday'));
    h.fault = undefined; await h.tap('Try again'); assert.ok(h.control('Open route'));
  } finally { h.close(); }
});

test('the membership removal explanation is beside the Remove actions in detail and its source picker', async () => {
  const h = await mount();
  try {
    await save(h,routeRef(h)); await enterSaved(h); await h.tap('Organise'); await create(h,'Sunday'); await h.tap('Add to Sunday');
    await h.back(); await h.tap('Collections'); await h.tap('Open Sunday');
    const nearRemove = () => h.hosts().some(box => {
      const children = [...box.children];
      return children.some(n => n.kind === 'Text' && n.props.children === 'Removing from a collection keeps the item in Saved.') &&
        children.some(n => n.kind === 'Pressable' && n.props.accessibilityLabel?.startsWith('Remove '));
    });
    assert.ok(nearRemove());
    await h.tap('Choose from Saved'); assert.ok(nearRemove());
  } finally { h.close(); }
});

for (const action of ['open', 'delete'] as const) test('round one held joined refresh retires ' + action + ' before React commits', async () => {
  const h = await mount(), resolving = gate(), reading = gate();
  try {
    await save(h, routeRef(h)); await enterSaved(h); await h.tap('Organise'); await create(h, 'Sunday'); await h.tap('Add to Sunday');
    await h.back(); await h.tap('Collections'); await h.tap('Open Sunday');
    if (action === 'delete') await h.tap('Delete collection');
    const callback = h.control(action === 'delete' ? 'Yes, delete' : 'Open route')!.onPress!;
    h.calls.length = 0;
    h.fault = async (call, real) => {
      if (call.name === 'list' || call.name === 'index') await reading.hold();
      const result = await real();
      if (call.name === 'resolve') await resolving.hold();
      return result;
    };
    if (action === 'open') { callback(); await resolving.hit; }
    const refresh = h.saved.collections.refreshJoined();
    if (action === 'delete') callback(); else resolving.release();
    await reading.hit; await h.tick();
    assert.equal(h.saved.collections.joined.phase, 'loading');
    assert.equal(h.history.filter(([name]) => name === 'Route').length, 0);
    assert.equal(h.calls.filter(call => call.name === 'apply').length, 0);
    reading.release(); await refresh; await h.tick();
    callback(); await h.tick();
    assert.equal(h.history.filter(([name]) => name === 'Route').length, 0);
    assert.equal(h.calls.filter(call => call.name === 'apply').length, 0);
    assert.ok(h.control('Open route')?.onPress);
  } finally { resolving.release(); reading.release(); h.close(); }
});

test('round one the originating index is retired synchronously when its refresh starts', async () => {
  const h = await mount(), reading = gate();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Original'); await h.back();
    await h.tap('New collection'); await h.input('Retired create');
    const createOld = h.control('Create')!.onPress!, openOld = h.control('Open Original')!.onPress!;
    h.calls.length = 0; const before = h.history.length;
    h.fault = async (call, real) => { if (call.name === 'index') await reading.hold(); return real(); };
    const refresh = h.saved.collections.refresh();
    createOld(); openOld();
    await reading.hit; await h.tick();
    assert.equal(h.history.length, before); assert.equal(h.calls.filter(c => c.name === 'apply').length, 0);
    reading.release(); await refresh; await h.tick();
    createOld(); openOld(); await h.tick();
    assert.equal(h.history.length, before); assert.equal(h.calls.filter(c => c.name === 'apply').length, 0);
  } finally { reading.release(); h.close(); }
});

test('round one an intervening rename survives a stale editor and a fresh edit uses the new revision', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Revision one');
    const collection = h.saved.collections.joined.collections![0];
    await h.tap('Rename collection'); await h.input('Old draft');
    const old = h.control('Save name')!.onPress!;
    await h.saved.collections.apply({ op:'rename', requestId:crypto.randomUUID(), collectionId:collection.id, expectedRevision:1, name:'Changed elsewhere' });
    await h.tick(); old();
    h.control('Save name')?.onPress?.(); await h.tick();
    assert.deepEqual(h.saved.collections.joined.collections, [{ ...collection, name:'Changed elsewhere', revision:2 }]);
    await h.tap('Rename collection'); await h.input('Deliberate new edit');
    old(); await h.tick();
    assert.equal(h.saved.collections.joined.collections![0].revision, 2);
    await h.tap('Save name'); assert.equal(h.saved.collections.joined.collections![0].name, 'Deliberate new edit');
    assert.equal(h.saved.collections.joined.collections![0].revision, 3);
  } finally { h.close(); }
});

for (const stage of ['cancelled','replaced'] as const) test('round one a ' + stage + ' name editor cannot submit', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await h.tap('New collection'); await h.input('Cancelled');
    const old = h.control('Create')!.onPress!;
    await h.tap('Cancel');
    if (stage === 'replaced') { await h.tap('New collection'); await h.input('Fresh'); }
    h.calls.length = 0;
    old(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 0);
    assert.equal(h.saved.collections.index!.collections.length, 0);
    if (stage === 'cancelled') { await h.tap('New collection'); await h.input('Fresh'); }
    await h.tap('Create'); assert.equal(h.saved.collections.index!.collections[0].name, 'Fresh');
  } finally { h.close(); }
});

for (const stage of ['cancelled','rearmed'] as const) test('round one a ' + stage + ' delete confirmation cannot reuse an old Yes', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Keep');
    await h.tap('Delete collection'); const old = h.control('Yes, delete')!.onPress!;
    await h.tap('Cancel');
    if (stage === 'rearmed') await h.tap('Delete collection');
    h.calls.length = 0;
    old(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length,0); assert.equal(h.stack.at(-1)!.name, 'SavedCollection');
    if (stage === 'cancelled') await h.tap('Delete collection');
    await h.tap('Yes, delete'); assert.deepEqual(h.saved.collections.index!.collections, []);
  } finally { h.close(); }
});

test('round one returning to Routes leaves the retired open and Organise dead and the fresh Open enabled', async () => {
  const h = await mount(), delay = gate();
  try {
    await save(h, routeRef(h)); await enterSaved(h); await h.tap('Routes');
    const oldOrganise = h.control('Organise')!.onPress!, open = h.control('Open route')!.onPress!;
    let first = true;
    h.fault = async (c, real) => { const got = await real(); if (c.name === 'resolve' && first) { first = false; await delay.hold(); } return got; };
    open(); await delay.hit; await h.tap('Messages'); await h.tap('Routes');
    const fresh = h.controls().find(p => p.label.startsWith('Open route,'));
    assert.ok(fresh?.onPress && !fresh.disabled);
    oldOrganise(); delay.release(); await h.tick();
    assert.deepEqual(h.history.map(([name]) => name), ['Saved']);
    await h.tap('Open route'); assert.equal(h.stack.at(-1)!.name,'Route');
  } finally { delay.release(); h.close(); }
});

test('round one cancelling and delivering a retained Yes in the same JavaScript turn sends no delete', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Keep');
    await h.tap('Delete collection');
    const cancel = h.control('Cancel')!.onPress!, yes = h.control('Yes, delete')!.onPress!;
    h.calls.length = 0;
    cancel(); yes(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 0);
    assert.equal(h.stack.at(-1)!.name, 'SavedCollection');
    await h.tap('Delete collection'); await h.tap('Yes, delete');
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 1);
  } finally { h.close(); }
});

for (const width of [320, 390]) test('round one the actual armed Delete controls are a single column at ' + width, async () => {
  const h = await mount('m-torque', width, 1.8);
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Sunday'); await h.tap('Delete collection');
    const label = (host: Host) => [...host.children].find(child => child.kind === 'Text')?.props.children;
    const group = h.hosts().find(host => {
      const names = [...host.children].filter(child => child.kind === 'Pressable').map(label);
      return names.length === 2 && names[0] === 'Yes, delete' && names[1] === 'Cancel';
    });
    assert.ok(group);
    const styles = Object.assign({}, ...[group.props.style].flat(Infinity));
    assert.equal(styles.flexDirection, 'column');
    assert.ok(h.control('Yes, delete')?.onPress); assert.ok(h.control('Cancel')?.onPress);
  } finally { h.close(); }
});

test('final review index Create after leaving detail confirms on its own read and opens detail once when ordinary Saved fails', async () => {
  const h = await mount();
  try {
    await enterSaved(h); await h.tap('Collections'); await create(h, 'Existing');
    assert.equal(h.stack.at(-1)!.name, 'SavedCollection');
    await h.back();
    assert.equal(h.stack.at(-1)!.name, 'SavedCollections');
    h.fault = async (call, real) => {
      if (call.name === 'list') throw Error('Synthetic ordinary Saved failure');
      return real();
    };
    h.calls.length = 0; const prior = h.history.length;
    await create(h, 'Index-only create');
    const writes = h.calls.filter(c => c.name === 'apply');
    assert.equal(writes.length, 1);
    const command = writes[0].args[0] as SavedCollectionCommand;
    assert.equal(command.op, 'create'); assert.equal(h.saved.collections.phase, 'ready');
    assert.ok(h.saved.collections.index!.collections.some(c => c.id === command.collectionId && c.name === 'Index-only create'));
    assert.deepEqual(h.history.slice(prior), [['SavedCollection', { collectionId: command.collectionId }]]);
    assert.equal(h.saved.collections.pending, null); assert.equal(h.saved.collections.outcome, 'idle');
    assert.equal(h.saved.collections.consumeConfirmed(command.requestId, command.collectionId), null);
    assert.deepEqual(labels(h), ['Try again']); assert.doesNotMatch(h.text(), /No items in this collection yet/);
    await h.tap('Try again');
    assert.deepEqual(labels(h), ['Try again']); assert.equal(h.history.length, prior + 1);
    h.fault = undefined; await h.tap('Try again');
    assert.match(h.text(), /Index-only create/); assert.match(h.text(), /No items in this collection yet/);
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 1);
  } finally { h.close(); }
});

test('final review superseded paired read permits the enabled second membership before the first read returns', async () => {
  const h = await mount(), firstRead = gate(), secondRead = gate();
  try {
    await save(h, routeRef(h)); await enterSaved(h); await h.tap('Organise');
    await create(h, 'First'); await create(h, 'Second');
    const second = h.saved.collections.joined.collections!.find(c => c.name === 'Second')!;
    h.calls.length = 0;
    let reads = 0;
    h.fault = async (call, real) => {
      const value = await real();
      if (call.name === 'list') {
        reads++;
        if (reads === 1) await firstRead.hold();
        if (reads === 3) await secondRead.hold();
      }
      return value;
    };
    await h.tap('Add to First'); await firstRead.hit;
    assert.equal(h.saved.collections.phase, 'ready'); assert.equal(h.saved.collections.joined.phase, 'loading');
    const refresh = h.hosts().find(n => n.kind === 'FlatList')?.props.onRefresh;
    assert.ok(refresh); refresh(); await h.tick();
    assert.equal(h.saved.collections.outcome, 'idle'); assert.equal(h.saved.collections.pending, null);
    assert.equal(h.saved.collections.joined.phase, 'ready'); assert.ok(h.control('Remove from First')?.onPress);
    const add = h.control('Add to Second')?.onPress; assert.ok(add);
    add(); add(); await h.tick();
    const writes = h.calls.filter(c => c.name === 'apply');
    assert.equal(writes.length, 2, 'new ready view must dispatch exactly one second write before releasing the old read');
    assert.equal((writes[1].args[0] as SavedCollectionCommand).collectionId, second.id);
    await secondRead.hit;
    firstRead.release(); await h.tick(); add(); await h.tick();
    assert.equal(h.calls.filter(c => c.name === 'apply').length, 2);
    secondRead.release(); await h.tick();
    assert.ok(h.control('Remove from First')?.onPress); assert.ok(h.control('Remove from Second')?.onPress);
    assert.equal(h.saved.collections.pending, null);
  } finally { firstRead.release(); secondRead.release(); h.close(); }
});
