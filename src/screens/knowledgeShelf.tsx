import { useIsFocused, useNavigation } from '@react-navigation/native';
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, Pressable, Text, View, type ViewStyle } from 'react-native';
import { useClub } from '../data/ClubStore';
import { KNOWLEDGE_READ_DAY, KNOWLEDGE_UNCONFIRMED, KNOWLEDGE_WRITE_DAY, type KnowledgeAttempt } from '../data/knowledgeShelf/controller';
import { dispatchKnowledgeHandoff } from '../data/knowledgeShelf/handoff';
import { useSocial } from '../data/social/socialContext';
import { isApprovedMember } from '../domain/access';
import { formatAuDate } from '../domain/dates';
import { KIND_LABELS, stateLabel } from '../domain/documents';
import { KNOWLEDGE_CONCERNS, KNOWLEDGE_KIND_LABELS, type KnowledgeClientCommandResult, type KnowledgeCommand, type KnowledgeEntryRead, type KnowledgeRead, type KnowledgeRow, type KnowledgeSearchInput } from '../domain/knowledgeShelf';
import { knowledgeDestination, normaliseKnowledgeSearch } from '../domain/knowledgeShelfRules';
import { hasAgreedPostingRules } from '../domain/postingRules';
import { newClientRef } from '../domain/shopCart';
import type { RootScreen } from '../navigation/types';
import { colors, space, type } from '../theme';
import { Body, Button, Card, ConfirmButton, Field, H1, Notice, Screen, Small, Stack } from '../ui/primitives';
import { melbourneDate } from '../domain/rides';

type DayStatus = 'club_day_changed' | 'write_day';
type SubmittedSearch = Pick<KnowledgeSearchInput,'scope'|'kind'|'query'>;

/** Observe only completed source checks. Ordinary rows in a partial moderation queue retain their own authority. */
function observeShelfDay(port:KnowledgeAttempt, expire:(status:DayStatus, search?:SubmittedSearch)=>void):KnowledgeAttempt {
  let disposed=false;
  async function observe<T extends string | {status:string}>(result:Promise<T>, status:DayStatus='club_day_changed', search?:SubmittedSearch):Promise<T> {
    try {
      const value=await result;
      if(!disposed && typeof value!=='string' && value.status==='club_day_changed')expire(status,search);
      return value;
    } catch(error) {
      if(!disposed && error instanceof Error && error.message===KNOWLEDGE_READ_DAY)expire('club_day_changed');
      throw error;
    }
  }
  return {
    ...port,
    searchKnowledge:input=>observe(port.searchKnowledge(input),'club_day_changed',input),
    openKnowledgeDocument:(id,version)=>observe(port.openKnowledgeDocument(id,version)),
    openKnowledgeEntry:(id,revision)=>observe(port.openKnowledgeEntry(id,revision)),
    reviewKnowledgeReport:id=>observe(port.reviewKnowledgeReport(id)),
    resolveKnowledgeFile:id=>observe(port.resolveKnowledgeFile(id)),
    readFilePresentation:id=>observe(port.readFilePresentation(id)),
    openBoardFile:id=>observe(port.openBoardFile(id)),
    runKnowledgeCommand:(command,onDispatch)=>observe(port.runKnowledgeCommand(command,onDispatch),'write_day'),
    retryUnconfirmed:()=>observe(port.retryUnconfirmed(),'write_day'),
    discard(){disposed=true;port.discard();},
  };
}
interface Lifetime {
  recoveredSearch?:SubmittedSearch;
  current(): boolean;
  begin(stillChosen?:()=>boolean): KnowledgeAttempt;
  refresh(): void;
  rules(): void;
  watchAcknowledgement(): { finish(message?:string):void };
}
const LifetimeContext = createContext<Lifetime | null>(null);
export function useKnowledgeLifetime(): Lifetime {
  const scope = useContext(LifetimeContext);
  if (!scope) throw new Error('Open the knowledge shelf again.');
  return scope;
}
function visible() {
  return AppState.currentState === 'active' &&
    (Platform.OS !== 'web' || (typeof document !== 'undefined' && document.visibilityState === 'visible'));
}

/** Remount all private state, including forms and armed buttons, on a new source or focus lifetime. */
export function KnowledgeGate({ identity, children, recoverShelfSearch=false }: { identity: string; children: React.ReactNode; recoverShelfSearch?:boolean }) {
  const { knowledgeShelf } = useSocial();
  const { me, knowledgeShelfSource, mode } = useClub();
  const navigation = useNavigation<RootScreen<'Document'>['navigation']>();
  const focused = useIsFocused();
  const [snapshot,setSnapshot] = useState<{epoch:number;routeGeneration:number;visible:boolean;search?:SubmittedSearch}>(() => ({epoch:0,routeGeneration:0,visible:visible()}));
  const daySearch=useRef<SubmittedSearch|undefined>(undefined);
  const epoch = snapshot.epoch;
  const [dayHold,setDayHold]=useState<{status:DayStatus}|null>(null);
  const heldDay=useRef<typeof dayHold>(null);
  const [notice,setNotice] = useState<{text:string;identity:string;revision:number;generation:number} | null>(null);
  const serial = useRef(0);
  const showing = useRef(true);
  const routeGeneration = useRef(0);
  const host = useRef<React.ComponentRef<typeof View>>(null);
  const renew = useCallback((search?:SubmittedSearch) => {
    daySearch.current=undefined;
    serial.current++;
    const node = host.current as (React.ComponentRef<typeof View> & {style?:{visibility:string}}) | null;
    if (node?.style) node.style.visibility = 'hidden';
    else node?.setNativeProps?.({ style: { opacity: 0 } });
    setSnapshot({epoch:serial.current,routeGeneration:routeGeneration.current,visible:showing.current && visible(),search});
  }, []);
  const refresh=useCallback(()=>renew(),[renew]);
  useLayoutEffect(() => {
    const invalidate = () => { daySearch.current=undefined;routeGeneration.current++; serial.current++; };
    const retireRoute = () => { routeGeneration.current++; refresh(); };
    const blur = navigation.addListener('blur', retireRoute);
    const focus = navigation.addListener('focus', retireRoute);
    const app = AppState.addEventListener('change', retireRoute);
    const stop = knowledgeShelfSource.subscribe(refresh);
    const hide = () => { showing.current = false; retireRoute(); };
    const show = () => { showing.current = true; retireRoute(); };
    const windowBlur = Platform.OS === 'android' ? AppState.addEventListener('blur', hide) : undefined;
    const windowFocus = Platform.OS === 'android' ? AppState.addEventListener('focus', show) : undefined;
    const web = Platform.OS === 'web' && typeof document !== 'undefined';
    if (web) {
      window.addEventListener('pagehide', hide); window.addEventListener('pageshow', show);
      window.addEventListener('blur', hide); window.addEventListener('focus', show);
      document.addEventListener('visibilitychange', retireRoute);
    }
    return () => {
      invalidate(); blur(); focus(); app.remove(); windowBlur?.remove(); windowFocus?.remove(); stop();
      if (web) {
        window.removeEventListener('pagehide', hide); window.removeEventListener('pageshow', show);
        window.removeEventListener('blur', hide); window.removeEventListener('focus', show);
        document.removeEventListener('visibilitychange', retireRoute);
      }
    };
  }, [knowledgeShelfSource, navigation, refresh]);
  const revision = knowledgeShelf.revision;
  const bound = useRef({ identity, source: knowledgeShelfSource });
  useLayoutEffect(() => {
    if (bound.current.identity !== identity || bound.current.source !== knowledgeShelfSource) {
      bound.current = { identity, source: knowledgeShelfSource };
      heldDay.current=null;setDayHold(null);refresh();
    }
  }, [identity, knowledgeShelfSource, refresh]);
  const scope = useMemo<Lifetime>(() => {
    const capturedRoute = snapshot.routeGeneration;
    const routeCurrent = () => heldDay.current===null && routeGeneration.current === capturedRoute && bound.current.identity === identity && bound.current.source === knowledgeShelfSource &&
      navigation.isFocused() && visible() && showing.current;
    const current = () => serial.current === epoch && routeCurrent() && knowledgeShelfSource.revision() === revision;
    return { current, recoveredSearch:snapshot.search, begin: (stillChosen) => {
      const choiceCurrent=()=>!stillChosen || stillChosen();
      if (!current() || !choiceCurrent()) throw new Error('Open the knowledge shelf again.');
      // Keep the member's choice through getSession and the final SDK fetch. After its own commit,
      // the provider owns the new revision and finishes the checked refresh as the screen remounts.
      // Its revision guard rejects every other source change before any request can leave.
      const port=knowledgeShelf.begin(()=>routeCurrent() && (knowledgeShelfSource.revision()!==revision || choiceCurrent()));
      return observeShelfDay(port,(status,search)=>{
        if(!current() || !choiceCurrent())return;
        // Retain only the submitted controls for explicit Refresh. Any route or source retirement clears them.
        if(recoverShelfSearch && search)daySearch.current={scope:search.scope,kind:search.kind,query:search.query};
        const hold={status};
        heldDay.current=hold;routeGeneration.current++;setDayHold(hold);
      });
    }, refresh, watchAcknowledgement() {
      let changes=0, lastRevision=revision;
      const stop=knowledgeShelfSource.subscribe(()=>{changes++;lastRevision=knowledgeShelfSource.revision();});
      return {finish(message) {stop();
        if (message && routeCurrent() && changes===1 && lastRevision===knowledgeShelfSource.revision()) {
          setNotice({text:message,identity,revision:lastRevision,generation:capturedRoute});
        }
      }};
    }, rules() {
      if (current()) navigation.navigate(hasAgreedPostingRules(me) ? 'PostingRules' : 'PostingRulesGate');
    } };
    // The provider binding object is allocated on every render; its revision identifies the published source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epoch, identity, knowledgeShelfSource, me, navigation, refresh, revision, snapshot.routeGeneration, snapshot.search, recoverShelfSearch]);
  if (!isApprovedMember(me)) return <ReadStatus status="unavailable" />;
  if (!focused || !snapshot.visible || revision!==knowledgeShelfSource.revision()) return <ReadStatus status="checking" />;
  if(dayHold)return <ReadStatus status={dayHold.status} retry={()=>{
    if(heldDay.current!==dayHold || !navigation.isFocused() || !visible() || !showing.current)return;
    heldDay.current=null;setDayHold(null);renew(daySearch.current);
  }} />;
  return <View key={JSON.stringify([mode, me.id, identity, epoch, revision])} ref={host} style={{ flex: 1 }}>
    {notice?.identity===identity && notice.revision===revision && notice.generation===snapshot.routeGeneration ?
      <View accessibilityLiveRegion="polite" style={{paddingHorizontal:space.md}}><Small>{notice.text}</Small></View> : null}
    <LifetimeContext.Provider value={scope}>{children}</LifetimeContext.Provider>
  </View>;
}

type ReadState<T> = KnowledgeRead<T> | { status: 'changed' | 'checking' | 'failed' };
export function useKnowledgeRead<T>(load: (attempt: KnowledgeAttempt) => Promise<ReadState<T>>) {
  const life = useKnowledgeLifetime();
  const [display, setDisplay] = useState<{load: typeof load; state: ReadState<T>} | null>(null);
  const state: ReadState<T> = display?.load===load ? display.state : {status:'checking'};
  const version = useRef(0);
  const attempt = useRef<KnowledgeAttempt | null>(null);
  const [published, setPublished] = useState(-1);
  const read = useCallback(() => {
    const at = ++version.current;
    attempt.current?.discard();
    setDisplay(null);
    if (!life.current()) return;
    const next = life.begin(()=>at===version.current);
    attempt.current = next;
    void load(next).then(value => {
      if (at === version.current && life.current()) { setPublished(at); setDisplay({load,state:value}); }
    }, () => {
      if (at === version.current && life.current()) setDisplay({ load,state:{status:'failed'} });
    });
  }, [life, load]);
  useLayoutEffect(() => {
    const end = () => { version.current++; attempt.current?.discard(); };
    let live = true;
    void Promise.resolve().then(() => { if (live) read(); });
    return () => { live=false; end(); };
  }, [read]);
  const showDayChange=()=>{
    if (!life.current() || version.current!==published) return;
    attempt.current?.discard();version.current++;
    setDisplay({load,state:{status:'club_day_changed'}});
  };
  return { state, read, showDayChange, current: () => life.current() && version.current === published };
}

function useStatusAnnouncement(message:string) {
  useEffect(()=>{if (message && Platform.OS==='ios') AccessibilityInfo.announceForAccessibility(message);},[message]);
}
function ShelfStatus({message}:{message:string}) {
  useStatusAnnouncement(message);
  return <View accessibilityLiveRegion="polite" aria-live="polite"><Small>{message}</Small></View>;
}
export function ReadStatus({ status, retry, currentEntry }: { status: string; retry?: () => void; currentEntry?: () => void }) {
  const message = status==='write_day' ? KNOWLEDGE_WRITE_DAY : status === 'checking' ? 'Checking…' : status === 'changed' ? 'This entry has changed' :
    status === 'club_day_changed' ? KNOWLEDGE_READ_DAY : status === 'failed' ? 'Couldn’t load this information.' : 'Unavailable';
  useStatusAnnouncement(message);
  return <Screen><View accessibilityLiveRegion="polite" aria-live="polite"><Notice title={message} /></View>
    {status === 'changed' && currentEntry ? <Button label="Read current entry" onPress={currentEntry} /> : null}
    {retry && (status==='failed'||status==='club_day_changed'||status==='write_day') ? <Button label={status === 'failed' ? 'Retry' : 'Refresh'} onPress={retry} kind="secondary" /> : null}
  </Screen>;
}

export function commandMessage(result: KnowledgeClientCommandResult) {
  switch (result.status) {
    case 'applied': return '';
    case 'refused': return result.reason;
    case 'club_day_changed': return KNOWLEDGE_WRITE_DAY;
    case 'unconfirmed': return KNOWLEDGE_UNCONFIRMED;
    case 'conflict': return 'This entry has changed';
    case 'invalid': return 'Check the details and try again.';
    default: return 'Unavailable';
  }
}
/** A source which exhausted its day retry must wait for the member's explicit refresh. */
export function checkedDay<T extends {status:string}>(result:T):T {
  if (result.status==='club_day_changed') throw new Error(KNOWLEDGE_READ_DAY);
  return result;
}
export function useKnowledgeWrite() {
  const life = useKnowledgeLifetime();
  const pending = useRef(false);
  const retry = useRef<KnowledgeAttempt | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [canRetry,setCanRetry] = useState(false);
  useStatusAnnouncement(message);
  const retryOperation=useRef<KnowledgeCommand['operation']|null>(null);
  useLayoutEffect(() => () => { retry.current?.discard(); retry.current = null; }, []);
  async function submit(command?: KnowledgeCommand, preflight?: (a: KnowledgeAttempt) => Promise<boolean>, stillChosen:()=>boolean=()=>true) {
    if (!life.current() || pending.current || (command && retry.current)) return;
    const again = command === undefined;
    // A local Cancel can revoke the inspection until the provider actually issues this removal.
    // Its reply still belongs to the original route, source and session after the prompt closes.
    let removalSent = false;
    const choiceCurrent = () => removalSent || stillChosen();
    const onDispatch = command?.operation === 'remove' ? () => { removalSent = true; } : undefined;
    const port = again ? retry.current : life.begin(choiceCurrent);
    if (!port) return;
    pending.current = true; setBusy(true); setMessage(''); setCanRetry(false);
    const receipt = life.watchAcknowledgement();
    let success: string | undefined;
    try {
      const allowed = !preflight || await preflight(port);
      if (!life.current() || !stillChosen()) return;
      if (!allowed) { life.refresh(); return; }
      const result = command ? await port.runKnowledgeCommand(command,onDispatch) : await port.retryUnconfirmed();
      const op=command?.operation??retryOperation.current;
      if(result.status==='applied') success=op==='create'?'Shared with members.':op==='correct'?'Correction shared.':undefined;
      if (!life.current()) return;
      retryOperation.current=op;
      if (result.status === 'unconfirmed' && (again || (command && 'requestId' in command))) retry.current = port;
      else retry.current = null;
      setCanRetry(retry.current !== null); setMessage(commandMessage(result));
      if (result.status==='unavailable' || result.status==='conflict') life.refresh();
      return result;
    } catch {
      if (life.current() && choiceCurrent()) {
        setCanRetry(again && retry.current!==null);setMessage('Couldn’t complete this action. Try again.');
      }
    } finally {
      receipt.finish(success);
      if (retry.current !== port) port.discard();
      pending.current = false;
      if (life.current()) setBusy(false);
    }
  }
  return { submit, busy, message, retry: canRetry, setMessage };
}
export const atDate = (instant: string) => formatAuDate(melbourneDate(instant));
/** The shared choices use a wrapping row. Shelf choices add a visible keyboard focus ring on each option. */
export function KnowledgeChoices<T extends string>({label,options,value,onChange}:{
  label:string; options:{label:string;value:T}[];value:T;onChange:(next:T)=>void;
}) {
  return <Stack gap={space.xs}><Small>{label}</Small><View accessibilityRole="radiogroup" accessibilityLabel={label}
    style={{flexDirection:'row',flexWrap:'wrap',gap:space.sm}}>{options.map(option=>{
      const checked=option.value===value;
      return <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{checked}} aria-checked={checked}
        accessibilityLabel={option.label} onPress={()=>onChange(option.value)}
        style={({pressed,focused}:{pressed:boolean;focused?:boolean})=>[{minHeight:Platform.OS==='android'?48:44,maxWidth:'100%',
          paddingHorizontal:space.md,paddingVertical:space.xs,justifyContent:'center',borderRadius:4,borderWidth:1,
          backgroundColor:checked?colors.red:pressed?colors.steelHi:colors.steel,borderColor:checked?colors.redBright:colors.lineStrong},
          focused && {outlineWidth:2,outlineStyle:'solid',outlineColor:colors.redText} as ViewStyle]}>
        <Text style={[type.name,{color:checked?colors.bone:colors.boneDim}]}>{option.label}</Text></Pressable>;
    })}</View></Stack>;
}
function ShelfRow({ row, press }: { row: KnowledgeRow; press: () => void }) {
  const targetHeight = Platform.OS === 'android' ? 48 : 44;
  const subtitle = row.kind === 'document' ? [KIND_LABELS[row.documentKind], row.label, atDate(row.publishedAt),
    stateLabel(row.state, { commencesOn: row.stateCommencesOn })] :
    row.kind === 'board_file' ? ['Board file', row.folder, 'Added ' + atDate(row.addedAt)] :
    [KNOWLEDGE_KIND_LABELS[row.kind], row.authorLabel, 'Shared ' + atDate(row.sharedAt), row.correctedAt ? 'Corrected ' + atDate(row.correctedAt) : ''].filter(Boolean);
  return <Pressable accessibilityRole="button" accessibilityLabel={[row.title, ...subtitle].join(', ')} onPress={press}
    style={({ pressed, focused }: { pressed: boolean; focused?: boolean }) => [{ minHeight: targetHeight, padding: space.md, gap: 4,
      borderBottomWidth: 1, borderColor: colors.line, backgroundColor: pressed ? colors.steel : 'transparent' },
      focused && { outlineColor: colors.redText, outlineStyle: 'solid', outlineWidth: 2 } as ViewStyle]}>
    <Text style={type.name}>{row.title}</Text><Small>{subtitle.join(' · ')}</Small>
  </Pressable>;
}
export function KnowledgeShelfScreen({ route, navigation }: RootScreen<'KnowledgeShelf'>) {
  return <KnowledgeGate identity={route.key} recoverShelfSearch><Shelf navigation={navigation} /></KnowledgeGate>;
}
function Shelf({ navigation }: Pick<RootScreen<'KnowledgeShelf'>, 'navigation'>) {
  const life = useKnowledgeLifetime();
  const { me } = useClub();
  const [input, setInput] = useState(life.recoveredSearch?.query??''), [problem, setProblem] = useState('');
  const [search, setSearch] = useState<KnowledgeSearchInput>(()=>life.recoveredSearch??{ scope:'shelf', kind:'all', query:'' });
  const load = useCallback((a: KnowledgeAttempt) => a.searchKnowledge(search), [search]);
  const { state, current } = useKnowledgeRead(load);
  const page = state.status === 'ready' ? state.value : null;
  const apply = (next: KnowledgeSearchInput) => {
    if (!life.current()) return;
    const parsed = normaliseKnowledgeSearch(next);
    if (!parsed.valid) { setProblem('Enter 2 to 80 characters, or clear Find to browse.'); return; }
    setProblem(''); setSearch(parsed.value);
  };
  const reset = () => apply({ ...search, cursor: null });
  const swapScope = () => { setInput(''); apply({ scope: search.scope === 'mine' ? 'shelf' : 'mine', query: '', kind: 'all' }); };
  const open = (r: KnowledgeRow) => {
    if (!current()) return;
    if (r.kind === 'document') navigation.navigate('Document', { id:r.documentId, version:r.versionId, source:'knowledge' });
    else if (r.kind === 'board_file') navigation.navigate('KnowledgeFile', { fileId:r.fileId });
    else navigation.navigate('KnowledgeEntry', { entryId:r.entryId, expectedRevision:r.revision });
  };
  const options: { value: KnowledgeSearchInput['kind']; label: string }[] = [{value:'all',label:'All'}];
  if (search.scope === 'shelf') {
    options.push({value:'document',label:'Club documents'});
    if (page?.canReadBoardFiles) options.push({value:'board_file',label:'Board files'});
  }
  options.push({value:'tip',label:'Member tips'},{value:'reference',label:'Member references'});
  return <Screen onRefresh={async () => reset()}>
    <Field label="Find" returnKeyType="search" value={input} error={problem} onChangeText={setInput}
      onSubmitEditing={() => apply({ ...search, query:input, cursor:null })} />
    <Small>{page?.canReadBoardFiles ? 'Find document titles, versions and change notes, file names, and words in member tips and references.' :
      'Find document titles, versions and change notes, and words in member tips and references.'}</Small>
    <Button label="Find" kind="secondary" onPress={() => apply({ ...search, query:input, cursor:null })} />
    <KnowledgeChoices label="Source" options={options}
      value={search.kind} onChange={kind => apply({ ...search, kind, cursor:null })} />
    <Button label={search.scope === 'mine' ? 'Browse the shelf' : 'Your contributions'} kind="secondary" onPress={swapScope} />
    {search.scope === 'mine' ? <H1>Your contributions</H1> : null}
    {page ? <>
      <ShelfStatus message={page.rows.length ? 'Results' : search.query ? 'No matches' : 'Nothing to show yet'} />
      {page.rows.length ? <Card style={{padding:0,gap:0}}>{page.rows.map(r => <ShelfRow
        key={r.kind === 'document' ? r.versionId : r.kind === 'board_file' ? r.fileId : r.entryId} row={r} press={() => open(r)} />)}</Card> : null}
      {!page.rows.length && search.query ? <Button label="Clear search" onPress={() => {setInput('');apply({...search,query:'',cursor:null});}} /> : null}
      {page.nextCursor ? <Button label="More" kind="secondary" onPress={() => {if(current())apply({...search,cursor:page.nextCursor});}} /> : null}
    </> : <ShelfStatus message={state.status === 'checking' ? 'Checking…' : state.status === 'club_day_changed' ? KNOWLEDGE_READ_DAY :
      state.status === 'failed' ? 'Couldn’t load the shelf.' : 'Shelf unavailable'} />}
    <Button label={state.status === 'failed' ? 'Retry' : 'Refresh'} kind="secondary" onPress={reset} />
    {page && !hasAgreedPostingRules(me) ? <Button label="Read and agree to the posting rules" kind="secondary" onPress={life.rules} /> : null}
    {page && hasAgreedPostingRules(me) ? <Button label="Share a tip or reference" onPress={() => {if(current())navigation.navigate('KnowledgeContribution');}} /> : null}
    <Button label="Open the Club documents library" kind="quiet" onPress={() => {if(life.current())navigation.navigate('Documents');}} />
  </Screen>;
}

export function EntryWords({ entry, showUrl = false }: { entry: import('../domain/knowledgeShelf').KnowledgeAttributedEntry; showUrl?: boolean }) {
  return <Stack gap={space.sm}>
    <H1>{entry.title}</H1><Small selectable>{KNOWLEDGE_KIND_LABELS[entry.kind]} · {entry.authorLabel}</Small>
    <Small>Shared {atDate(entry.sharedAt)}</Small>
    {entry.kind === 'reference' && 'url' in entry ? <>
      <Body selectable>{entry.sourceLabel}</Body><Small selectable>{showUrl ? entry.url : knowledgeDestination(entry.url)?.domain}</Small>
      {entry.sourceDate ? <Small>Source dated {formatAuDate(entry.sourceDate)}</Small> : null}
    </> : null}
    {entry.note ? <Body selectable>{entry.note}</Body> : null}
    {entry.correctedAt ? <><Small>Corrected {atDate(entry.correctedAt)}</Small><Body selectable>{entry.latestExplanation}</Body></> : null}
  </Stack>;
}

function useHandoff(content:React.RefObject<React.ComponentRef<typeof View> | null>) {
  const life = useKnowledgeLifetime();
  const [state,setState] = useState<'source'|'away'|'failed'>('source');
  const active = useRef(false);
  const presentation = useRef(state);
  const replace = (next:'away'|'failed') => { presentation.current=next;setState(next); };
  const port = useRef<KnowledgeAttempt | null>(null);
  useLayoutEffect(() => () => { port.current?.discard(); }, []);
  async function open(current: () => boolean, resolve: (a: KnowledgeAttempt) => Promise<string | null>) {
    if (!current() || active.current) return;
    active.current = true;
    const a = life.begin(current); port.current = a;
    let consumed = false;
    try {
      const url = await resolve(a);
      if (!current()) return;
      if (!url) { life.refresh(); return; }
      dispatchKnowledgeHandoff(url, {
        consume() { if (consumed || !current()) return false; consumed = true; return true; },
        clear: () => {
          replace('away');
          content.current?.setNativeProps?.({style:{opacity:0}});
        }, current,
        failed: () => replace('failed'), returned: life.refresh,
      });
    } catch {
      if (current()) replace('failed');
    } finally {
      a.discard(); // Refresh or return creates a new source view and a new tap lifetime.
    }
  }
  const recover=()=>{if(life.current() && presentation.current==='failed')life.refresh();};
  return { open, state, recover, showsSource:()=>presentation.current==='source' };
}
export function KnowledgeEntryScreen({ route, navigation }: RootScreen<'KnowledgeEntry'>) {
  const {entryId, expectedRevision} = route.params ?? {};
  if (typeof entryId!=='string' || !Number.isInteger(expectedRevision) || expectedRevision<1) return <ReadStatus status="unavailable" />;
  return <KnowledgeGate identity={JSON.stringify([route.key,entryId,expectedRevision])}>
    <Entry entryId={entryId} expectedRevision={expectedRevision} navigation={navigation} />
  </KnowledgeGate>;
}
function Entry({ entryId, expectedRevision, navigation }: RootScreen<'KnowledgeEntry'>['route']['params'] & Pick<RootScreen<'KnowledgeEntry'>, 'navigation'>) {
  const life = useKnowledgeLifetime();
  const load = useCallback((a: KnowledgeAttempt): Promise<KnowledgeEntryRead> => a.openKnowledgeEntry(entryId, expectedRevision), [entryId,expectedRevision]);
  const {state,read,current,showDayChange} = useKnowledgeRead(load);
  const content=useRef<React.ComponentRef<typeof View>>(null);
  const write = useKnowledgeWrite(), handoff = useHandoff(content);
  const entryCurrent=()=>current() && handoff.showsSource();
  const readLatest = async () => {
    if (!current()) return;
    const attempt = life.begin(current);
    try {const r = await attempt.openKnowledgeEntry(entryId,null);
      if (current() && r.status === 'ready') navigation.setParams({ expectedRevision:r.value.revision });
      else if (r.status==='club_day_changed') showDayChange();
      else if (current()) read();
    } catch {if (current()) read();} finally {attempt.discard();}
  };
  if (handoff.state !== 'source') return <ReadStatus status={handoff.state==='away'?'checking':'failed'} retry={handoff.recover} />;
  if (state.status !== 'ready') return <ReadStatus status={state.status} retry={state.status==='checking'?undefined:read} currentEntry={readLatest} />;
  const entry = state.value;
  const verify = async (a:KnowledgeAttempt) => {
    const r = checkedDay(await a.openKnowledgeEntry(entryId, expectedRevision));
    return entryCurrent() && r.status === 'ready' && r.value.actions.canWithdraw;
  };
  return <View ref={content} style={{flex:1}}><Screen><EntryWords entry={entry} />
    {entry.kind === 'reference' ? <Button label="Open reference" onPress={() => handoff.open(current, async a => {
      const chosen = knowledgeDestination(entry.url), result = checkedDay(await a.openKnowledgeEntry(entryId, expectedRevision));
      if (result.status !== 'ready' || result.value.kind !== 'reference') return null;
      const latest = knowledgeDestination(result.value.url);
      return latest && latest.url === chosen?.url && latest.domain === chosen.domain ? latest.url : null;
    })} /> : null}
    {entry.actions.canCorrect ? <Button label="Correct" kind="secondary" onPress={() => {if(entryCurrent())navigation.navigate('KnowledgeContribution',{entryId,expectedRevision});}} /> : null}
    {entry.actions.canWithdraw && !entry.actions.canCorrect ? <Button label="Read and agree to the posting rules" kind="quiet" onPress={()=>{if(entryCurrent())life.rules();}} /> : null}
    {entry.actions.canWithdraw ? <ConfirmButton label="Withdraw" confirmLabel="Yes, withdraw" disabled={write.busy || write.retry}
      onConfirm={() => {if(entryCurrent())void write.submit({operation:'withdraw',requestId:newClientRef(),entryId,expectedRevision},verify,entryCurrent);}} /> : null}
    {entry.actions.canReport ? <Stack><Small>Report a concern</Small>{KNOWLEDGE_CONCERNS.map(concern => <Button key={concern} label={concern} kind="quiet" disabled={write.busy}
      onPress={() => {if(entryCurrent())void write.submit({operation:'report',entryId,expectedRevision,concern},undefined,entryCurrent);}} />)}</Stack> : null}
    {write.message ? <Notice title={write.message} /> : null}
    {write.retry ? <Button label="Retry this withdrawal" onPress={() => {if(entryCurrent())void write.submit();}} /> : null}
  </Screen></View>;
}
export function KnowledgeFileScreen({ route }: RootScreen<'KnowledgeFile'>) {
  const fileId = route.params?.fileId;
  return <KnowledgeGate identity={JSON.stringify([route.key,fileId])}><File fileId={fileId} /></KnowledgeGate>;
}
function File({ fileId }: { fileId:string }) {
  const content=useRef<React.ComponentRef<typeof View>>(null);
  const handoff = useHandoff(content);
  const load = useCallback((a: KnowledgeAttempt) => a.readFilePresentation(fileId), [fileId]);
  const {state,current,read} = useKnowledgeRead(load);
  if (handoff.state !== 'source') return <ReadStatus status={handoff.state==='away'?'checking':'failed'} retry={handoff.recover} />;
  if (state.status !== 'ready') return <ReadStatus status={state.status} retry={state.status==='checking'?undefined:read} />;
  return <View ref={content} style={{flex:1}}><Screen><H1>{state.value.name}</H1><Small selectable>Board file · {state.value.folder}</Small>
    <Small>Added {atDate(state.value.addedAt)}</Small>
    <Button label="Open file" onPress={() => handoff.open(current,a=>a.openBoardFile(fileId))} />
  </Screen></View>;
}
