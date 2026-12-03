import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import ts from 'typescript';
import { buildDemoData } from '../demoData';
import { deleteMyAccount } from '../demoActions';
import type { ChatContextValue } from '../chat/chatContext';
import { createDemoHomeSafeLifetime, DemoHomeSafeLifetime } from '../homeSafeLifetime';
import type { ContentReport } from '../../domain/reports';
import { createLendingHubState } from './lendingHubState';
import { createLostPropertyHub } from '../lostPropertyHubState';
import { createGalleryRemovalHub } from '../galleryRemovalContext';
const now='2026-12-03T00:00:00Z';
function fixture(){
  let data=buildDemoData(new Date(now));data={...data,members:data.members.map(m=>({...m,postingRulesAcceptedOn:'2026-12-03'}))};let me=data.members.find(m=>m.id==='m-spanner')!;let blocks:any[]=[];
  const lifetime = createDemoHomeSafeLifetime(me, data.members);
  const actor = (id: string) => {
    me = data.members.find(member => member.id === id)!;
    lifetime.select(id);
  };
  const hub=createLendingHubState({now:()=>now,newId:()=> 'generated',sha256:async s=>createHash('sha256').update(s).digest('hex')});
  const instant=new Date(now);const lostProperty=createLostPropertyHub(()=>instant);
  const galleryHub=createGalleryRemovalHub();
  const galleryContext={useGalleryRemovalHub:()=>galleryHub,useDemoReportRevision:()=>galleryHub.revision(),
    DemoGalleryModerationContext:{Provider:'gallery'},
    useGalleryRemovalCapability:(_owner:unknown,api:unknown,begin:unknown)=>({...api as object,begin,resume:()=>null})};
  const source=readFileSync(new URL('../social/DemoSocialProvider.tsx',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  function mount(){let index=0;const slots:any[]=[];const cleanups:(()=>void)[]=[];let lastValue:any;const hooks={
    useState(initial:any){const i=index++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],(v:any)=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
    useRef(v:any){return hooks.useState(()=>({current:v}))[0];},useLayoutEffect(fn:any){fn();},useCallback:(fn:any)=>fn,useContext:()=>blocks,
    useEffect(fn:any){const i=index++;if(!(i in slots)){slots[i]=true;const cleanup=fn();if(cleanup)cleanups.push(cleanup);}},
    useSyncExternalStore(subscribe:(fn:()=>void)=>()=>void,read:()=>unknown){
      const i=index++;
      if(!(i in slots)){
        slots[i]=read();
        cleanups.push(subscribe(()=>{const next=read();if(!Object.is(slots[i],next)){slots[i]=next;render();}}));
      }
      return slots[i];
    },
    createElement:(_type:any,props:any,...children:any[])=>props?.value?.reportContent?props.value:children[0],
  };const real=createRequire(new URL('../social/DemoSocialProvider.tsx',import.meta.url));const exports:any={};
  new Function('require','exports',compiled)((name:string)=>name==='react'?{...hooks,default:hooks}:name==='../clubContext'?{useClub:()=>({me,data,today:'2026-12-03'})}:
    name==='../reviewMode'?{demoSession:{now:()=>new Date(now)}}:name==='../chat/ChatProvider'?{useChat:()=>({blocks})}:
    name==='../chat/demoMedia'?{DEMO_MEDIA:{}}:name==='../chat/demoBlockContext'?{DemoBlockContext:'blocks'}:
    name==='../lending/LendingHub'?{useLendingHub:()=>hub,DemoLendingReportsContext:{Provider:'reports'}}:
    name==='../lostPropertyHub'?{useLostPropertyHub:()=>lostProperty}:
    name==='../galleryRemovalContext'?galleryContext:
    name==='./socialContext'?{SocialContext:{Provider:'social'}}:real(name),exports);
    function render(){index=0;lastValue=exports.DemoSocialProvider({children:null,submissions:{pending:()=>null}});return lastValue;}
    return Object.assign(render,{published:()=>lastValue,unmount:()=>{cleanups.forEach(fn=>fn());}});
  }
  function mountChat() {
    let index = 0;
    const slots: unknown[] = [];
    const effects = new Map<number, { deps: readonly unknown[]; cleanup: void | (() => void) }>();
    const hooks = {
      useState<T>(initial: T | (() => T)) {
        const slot = index++;
        if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? (initial as () => T)() : initial;
        const set = (next: T | ((state: T) => T)) => {
          slots[slot] = typeof next === 'function' ? (next as (state: T) => T)(slots[slot] as T) : next;
        };
        return [slots[slot] as T, set] as const;
      },
      useRef: <T>(current: T) => hooks.useState(() => ({ current }))[0],
      useMemo: <T>(calculate: () => T) => calculate(),
      useCallback: <T>(fn: T) => fn,
      useContext(context: unknown) {
        assert.equal(context, DemoHomeSafeLifetime);
        return lifetime;
      },
      // These tests advance renders explicitly. Each render reads the real store snapshots.
      useSyncExternalStore(_subscribe: (notify: () => void) => () => void, read: () => unknown) {
        return read();
      },
      useLayoutEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
        const slot = index++;
        const previous = effects.get(slot);
        if (previous && deps.length === previous.deps.length && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return;
        previous?.cleanup?.();
        effects.set(slot, { deps, cleanup: effect() });
      },
      createElement(_type: unknown, props: { value?: ChatContextValue } | null, ...children: unknown[]) {
        return props?.value?.setBlock ? props.value : children[0];
      },
    };
    const crypto = {
      CryptoDigestAlgorithm: { SHA256: 'sha256' },
      digestStringAsync: async (algorithm: string, value: string) => createHash(algorithm).update(value).digest('hex'),
    };
    const path = new URL('../chat/DemoChatProvider.tsx', import.meta.url);
    const source = readFileSync(path, 'utf8');
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText;
    const real = createRequire(path);
    const dependencies: Record<string, unknown> = {
      react: { ...hooks, default: hooks },
      'expo-crypto': crypto,
      '../clubContext': { useClub: () => ({ me, data, today: '2026-12-03' }) },
      '../reviewMode': { demoSession: { now: () => new Date(now) } },
      './demoMedia': { DEMO_MEDIA: {} },
      './chatContext': { ChatContext: { Provider: 'chat' } },
      './demoBlockContext': { DemoBlockContext: { Provider: 'blocks' } },
      '../lending/LendingHub': { useLendingHub: () => hub },
      '../galleryRemovalContext': galleryContext,
      './useGallerySessions': { useGallerySessions: () => ({ gallerySession: () => null, galleryUnsettled: () => [] }) },
    };
    // The synthetic createElement returns the actual context value for the tests to call.
    const exports = {} as { DemoChatProvider: (props: { children: null }) => ChatContextValue };
    new Function('require', 'exports', compiled)(
      (name: string) => Object.hasOwn(dependencies, name) ? dependencies[name] : real(name), exports,
    );
    const render = () => {
      index = 0;
      const value = exports.DemoChatProvider({ children: null });
      blocks = hub.demoBlocks([]);
      return value;
    };
    return Object.assign(render, { unmount() {
      for (const { cleanup } of effects.values()) cleanup?.();
      effects.clear();
    } });
  }
  let n=0;const sync=()=>hub.setContext({me,members:data.members,authIds:data.members.map(m=>m.id),blocks:hub.demoBlocks(blocks),reports:hub.demoReports().filter(r=>!r.resolvedAt),today:'2026-12-03'});
  const loan=async()=>{actor('m-spanner');sync();const request=await hub.store.execute({requestId:`k${++n}`,operation:'request_loan',itemId:'lending-demo-camping',input:{dueOn:'2026-12-10',expectedItemRevision:1}},()=>{});const id=request.loanId!;
    for(const [idOfActor,operation,revision,input] of [['m-torque','accept',1,{conditionNote:'Owner private condition'}],['m-spanner','acknowledge',2,{}],['m-torque','handover',3,{}]] as const){actor(idOfActor);sync();await hub.store.execute({requestId:`k${++n}`,operation,loanId:id,expectedRevision:revision,input},()=>{});}actor('m-spanner');sync();return id;};
  const erase=(id:string)=>{
    const member=data.members.find(m=>m.id===id)!;
    data=deleteMyAccount({me:member,data,today:'2026-12-03',now});
    hub.eraseAccount(id);
    lifetime.erase(id);
    lifetime.updateMembers(data.members);
  };
  return {mount,mountChat,hub,sync,loan,erase,me:()=>me,replaceMe:()=>{me={...me};},actor,block:()=>{blocks=[{blockerId:'m-torque',blockedId:'m-spanner'}];},revokeBoard:()=>{data={...data,positions:[]};}};
}
test('owner deletion scrubs the retained board rows and both mounted and remounted demo queues',async()=>{
  const f=fixture();
  const first=f.mount();
  f.actor('m-chook');f.sync();
  const offered=await f.hub.store.execute({requestId:'new-item',operation:'create_item',input:{
    title:'Blue test kit',description:'Fictional catalogue description',area:'Test suburb',
    audienceChapterId:null,category:'tools',state:'listed',
  }},()=>{});
  const id=offered.itemId!;
  const other='lending-demo-camping';
  f.actor('m-spanner');
  await first().reportContent('lending_item',id,'Missing part');
  await first().reportContent('lending_item',other,'Check the listing');
  f.actor('m-rusty');
  const board=first();
  const rows:ContentReport[]=await board.contentReports();
  const find=(all:ContentReport[],target:string)=>all.find(r=>r.targetId===target)!;
  assert.equal(find(rows,id).snapshot,'Blue test kit\nFictional catalogue description\nTest suburb');
  const unchanged={...find(rows,other)};
  // A repeated report replaces its record while a board screen still holds the earlier row.
  const beforeUpdate=find(f.hub.demoReports(),id);
  f.actor('m-spanner');await first().reportContent('lending_item',id,'Check the case');
  assert.notEqual(find(f.hub.demoReports(),id),beforeUpdate);
  assert.equal(beforeUpdate.reason,'Missing part');
  assert.equal(find(f.hub.demoReports(),id).reason,'Check the case');
  f.actor('m-rusty');const current=first();
  f.erase('m-chook');
  assert.equal(f.hub.state.items.some(i=>i.id===id),false);
  assert.notEqual(first.published(),current,'hub erasure must publish a new SocialContext value to the mounted board');
  for(const queue of [rows,await current.contentReports(),await first.published().contentReports(),await f.mount()().contentReports()]){
    assert.equal(find(queue,id).snapshot,'Item no longer listed');
    assert.deepEqual(find(queue,other),unchanged);
  }
  f.hub.saveDemoReports([]);
  assert.equal(find(rows,other).snapshot,'Item no longer listed');
});
test('actual demo report callback refuses a later reverse block and permits equivalent member replacement',async()=>{
  const f=fixture();const render=f.mount();const before=render();f.block();render();await assert.rejects(()=>before.reportContent('lending_item','lending-demo-camping',''),/changed|unavailable/);
  const g=fixture();const rerender=g.mount();const same=rerender();g.replaceMe();rerender();await same.reportContent('lending_item','lending-demo-camping','Reason');assert.equal((await rerender().contentReports()).length,0);
});
test('actual demo resolution callback cannot use a board seat removed after rendering',async()=>{
  const f=fixture();const render=f.mount();await render().reportContent('lending_item','lending-demo-camping','Reason');f.actor('m-rusty');const before=render();const report=(await before.contentReports())[0];assert.ok(report);
  f.revokeBoard();render();await assert.rejects(()=>before.resolveContentReport(report.id,true),/changed|board/);assert.equal(f.hub.state.items.find(i=>i.id==='lending-demo-camping')!.takenDownAt,null);
});
test('actual social remount retains the lending report and its private visibility restriction',async()=>{
  const f=fixture();const id=await f.loan();assert.equal(f.hub.store.getLoan(id)?.acceptedCondition,'Owner private condition');const first=f.mount();await first().reportContent('lending_item','lending-demo-camping','Reason');assert.equal(first().myOpenReports.some((r:any)=>r.kind==='lending_item'),true);f.sync();assert.equal(f.hub.store.getLoan(id)?.visibility,'settlement');
  // review -> live destroys the keyed social tree; review re-entry mounts it again over the same hub.
  const second=f.mount();assert.equal(second().myOpenReports.some((r:any)=>r.kind==='lending_item'&&r.targetId==='lending-demo-camping'),true);
  f.sync();const restored=f.hub.store.getLoan(id)!;assert.equal(restored.visibility,'settlement');assert.equal(restored.acceptedCondition,'');assert.equal(restored.counterparty,null);
  f.actor('m-rusty');assert.equal((await second().contentReports()).filter((r:any)=>r.kind==='lending_item').length,1);
});
test('actual chat remount preserves the block that restricts an existing private loan', async () => {
  const f = fixture();
  const first = f.mountChat();
  first();
  const id = await f.loan();
  assert.equal(f.hub.store.getLoan(id)?.visibility, 'participant');
  const oldChat = first();
  await oldChat.setBlock('m-torque', true);
  first();
  f.sync();
  assert.equal(f.hub.store.getLoan(id)?.visibility, 'settlement');
  first.unmount();
  const restored = f.mountChat();
  assert.equal(restored().blocks.some(b => b.blockerId === 'm-spanner' && b.blockedId === 'm-torque'), true);
  await assert.rejects(() => oldChat.setBlock('m-torque', false), { kind: 'account_changed' });
  f.sync();
  assert.equal(f.hub.store.getLoan(id)?.visibility, 'settlement');
  assert.equal(f.hub.store.getLoan(id)?.acceptedCondition, '');
});
test('successive block writes from the same render preserve the canonical visibility edges',async()=>{
  const f=fixture();const render=f.mountChat();const caller=render();await caller.setBlock('m-torque',true);await caller.setBlock('m-rusty',true);
  const mine=render().blocks.filter(b=>b.blockerId==='m-spanner').map(b=>b.blockedId);assert.ok(mine.includes('m-torque'));assert.ok(mine.includes('m-rusty'));
});
test('retired demo report and moderation callbacks cannot mutate the hub after a new provider mounts',async()=>{
  const f=fixture();const first=f.mount();const oldReport=first().reportContent;first.unmount();f.actor('m-rusty');const second=f.mount();second();
  await assert.rejects(()=>oldReport('lending_item','lending-demo-camping','Old callback'),/changed/);assert.equal(f.hub.demoReports().length,0);
  f.actor('m-spanner');await second().reportContent('lending_item','lending-demo-camping','Current report');f.actor('m-rusty');const oldBoard=second();const report=(await oldBoard.contentReports())[0];second.unmount();f.revokeBoard();const third=f.mount();third();
  await assert.rejects(()=>oldBoard.resolveContentReport(report.id,true),/changed/);assert.equal(f.hub.state.items.find(i=>i.id==='lending-demo-camping')!.takenDownAt,null);
});
