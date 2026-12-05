import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import { useSocial } from '../data/social/SocialProvider';
import { demoSession } from '../data/reviewMode';
import { isApprovedMember } from '../domain/access';
import { directProblem } from '../domain/chat';
import { addDays, formatAuDate, parseAuDate, typeDate } from '../domain/dates';
import { melbourneInstant } from '../domain/business';
import { melbourneDate } from '../domain/rides';
import { displayName } from '../domain/profile';
import { AGREE_FIRST } from '../domain/postingRules';
import { HELP_SKILLS, isAnyBoard, skillLabel, type HelpSkill } from '../domain/social/help';
import { defaultHelpExpiry, HELP_CATEGORIES, HELP_CATEGORY_LABEL, helpPostProblem, helpPostStatus,
  helpPostTransitionProblem, type HelpCategory, type HelpPost, type HelpPostAction, type HelpPostInput, type HelpPostPage } from '../domain/social/helpPosts';
import type { RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Card, Chip, Choices, ConfirmButton, Field, H2, KeyValue, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { ReportBox } from '../ui/ReportBox';
import { appendHelpPosts, createHelpRequestGuard, helpPostWords, loadHomeHelpRequests } from './helpPostsModel';

const emptyPage: HelpPostPage = { items: [], total: 0, nextCursor: null };

function useHelpNow() {
  const { isDemo } = useClub();
  const read = useCallback(() => isDemo ? demoSession.now().toISOString() : new Date().toISOString(), [isDemo]);
  const [now, setNow] = useState(read);
  useFocusEffect(useCallback(() => { setNow(read()); }, [read]));
  useEffect(() => {
    if (isDemo) return;
    const next = melbourneInstant(addDays(melbourneDate(now), 1), '00:00')!;
    const timer = setTimeout(() => setNow(read()), Math.max(1, Date.parse(next) - Date.now()));
    return () => clearTimeout(timer);
  }, [now, isDemo, read]);
  return now;
}
/** Includes access changes, not just identity, so an old response cannot reveal stale content. */
function useHelpAccessKey() {
  const { me, data, isDemo } = useClub();
  const { blocks } = useChat();
  const { myOpenReports, helpPostsRevision } = useSocial();
  return JSON.stringify([isDemo, me?.id, me?.approval, me?.status, me?.chapterId,
    data.members.map(m => [m.id,m.approval,m.status,m.chapterId]), blocks, myOpenReports, helpPostsRevision]);
}
function useHelpDetail(id: string | undefined) {
  const social = useSocial();
  const source = useRef(social);
  const key = `${useHelpAccessKey()}|${id ?? 'new'}`;
  const currentKey = useRef(key);
  useLayoutEffect(() => { source.current = social; currentKey.current = key; }, [social,key]);
  const guard = useRef(createHelpRequestGuard());
  const [state, setState] = useState<{ key: string; post: HelpPost | null; loading: boolean; error: string | null }>({ key: '', post: null, loading: true, error: null });
  const refresh = useCallback(async () => {
    const token = guard.current.begin(key,currentKey.current);
    if (token === null) return;
    setState({ key, post: null, loading: true, error: null });
    try {
      const post = id ? await source.current.loadHelpPost(id) : null;
      if (guard.current.current(token, currentKey.current)) setState({ key, post, loading: false, error: null });
    } catch (e) {
      if (guard.current.current(token, currentKey.current)) setState({ key, post: null, loading: false, error: (e as Error).message });
    }
  }, [id,key]);
  useFocusEffect(useCallback(() => { void refresh(); const active = guard.current; return () => active.cancel(); }, [refresh]));
  return { ...(state.key === key ? state : { post: null, loading: true, error: null }), refresh };
}

export function HomeHelpRequests({ onOpen }: { onOpen: (id: string) => void }) {
  const { me } = useClub();
  const { loadHelpPosts } = useSocial();
  const now = useHelpNow();
  const viewer = isApprovedMember(me) ? me?.id : undefined;
  const key = JSON.stringify([useHelpAccessKey(), melbourneDate(now)]);
  const source = useRef(loadHelpPosts);
  useLayoutEffect(() => { source.current = loadHelpPosts; }, [loadHelpPosts]);
  const [result, setResult] = useState<{ key: string; posts: HelpPost[] } | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    setResult(null);
    if (viewer) {
      loadHomeHelpRequests(source.current, viewer, now, () => active).then(
        posts => { if (active) setResult({ key, posts }); },
        () => { if (active) setResult(null); },
      );
    }
    return () => { active = false; };
  }, [key, viewer, now]));
  const posts = viewer && result?.key === key ? result.posts : [];
  if (!posts.length) return null;
  return <Stack gap={space.sm}>
    <H2>Members asking for help</H2>
    <Card style={{ padding: 0, gap: 0 }}>
      {posts.map((post, index) => <ListRow key={post.id} title={post.title}
        subtitle={HELP_CATEGORY_LABEL[post.category]} last={index === posts.length - 1}
        onPress={() => onOpen(post.id)} />)}
    </Card>
  </Stack>;
}

export function HelpPostsScreen({ navigation }: RootScreen<'HelpPosts'>) {
  const { me, data } = useClub();
  const social = useSocial();
  const source = useRef(social);
  const now = useHelpNow();
  const [scope, setScope] = useState<'open' | 'mine'>('open');
  const [category, setCategory] = useState<HelpCategory | 'all'>('all');
  const key = `${useHelpAccessKey()}|${scope}|${category}|${melbourneDate(now)}`;
  const currentKey = useRef(key);
  useLayoutEffect(() => { source.current = social; currentKey.current = key; }, [social,key]);
  const guard = useRef(createHelpRequestGuard());
  const [state, setState] = useState({ key: '', page: emptyPage, loading: true, error: null as string | null });
  const visible = state.key === key ? state : { page: emptyPage, loading: true, error: null };
  const load = useCallback(async (cursor: string | null = null) => {
    const token = guard.current.begin(key,currentKey.current);
    if (token === null) return;
    setState(old => ({ key, page: cursor && old.key === key ? old.page : emptyPage, loading: true, error: null }));
    try {
      const page = await source.current.loadHelpPosts({ scope, category: category === 'all' ? null : category, cursor });
      if (guard.current.current(token,currentKey.current)) setState(old => ({ key, page: { ...page, items: cursor ? appendHelpPosts(old.page.items,page.items) : page.items }, loading: false, error: null }));
    } catch (e) {
      if (guard.current.current(token,currentKey.current)) setState(old => ({ ...old, loading: false, error: (e as Error).message }));
    }
  }, [key,scope,category]);
  useFocusEffect(useCallback(() => { void load(); const active = guard.current; return () => active.cancel(); }, [load]));
  if (!isApprovedMember(me)) return <Screen><Notice>Only approved members can see requests and offers.</Notice></Screen>;
  return <Screen onRefresh={() => load()}>
    <Body>Need a hand, or have something to lend? Post it here and close it when it’s sorted.</Body>
    <Button label="Post a request or offer" icon="add" onPress={() => navigation.navigate('HelpPostEdit', {})} />
    <Choices label="Show" value={scope} onChange={setScope} options={[{ value:'open',label:'Open' },{ value:'mine',label:'My posts' }]} />
    <Choices label="Help with" value={category} onChange={setCategory} options={[{ value:'all',label:'All' }, ...HELP_CATEGORIES.map(value => ({ value,label:HELP_CATEGORY_LABEL[value] }))]} />
    {visible.error ? <Notice tone="danger">{visible.error}</Notice> : null}
    {visible.loading && !visible.page.items.length ? <Small>Loading requests and offers…</Small> : <Small>{visible.page.total} {visible.page.total === 1 ? 'post' : 'posts'}</Small>}
    {!visible.loading && !visible.error && !visible.page.items.length ? <Notice title={scope === 'mine' ? 'Your posts stay here' : 'No open posts'}>{scope === 'mine' ? 'Requests and offers you post, including answered and expired ones, will appear here.' : 'Nothing open in this category. Try All, or post what you need.'}</Notice> : null}
    {visible.page.items.length ? <Card style={{ padding:0,gap:0 }}>{visible.page.items.map((p,i) => {
      const words = helpPostWords(p,now);
      const owner = data.members.find(m => m.id === p.ownerId);
      const name = owner ? displayName(owner) : 'Member';
      const audience = p.audienceChapterId ? data.chapters.find(c => c.id === p.audienceChapterId)?.name ?? 'Chapter' : 'Whole club';
      const summary = `${words.kind} · ${words.category} · ${name} · ${audience}\n${words.status} · ${words.expiry}`;
      return <ListRow key={p.id} title={p.title} subtitle={summary} lines="all" last={i===visible.page.items.length-1}
        accessibilityLabel={`${p.title}. ${summary.replace(/\n/g,'. ')}`} onPress={() => navigation.navigate('HelpPostDetail',{ id:p.id })} />;
    })}</Card> : null}
    {visible.page.nextCursor ? <Button label="Load more" kind="secondary" busy={visible.loading} onPress={() => { if (!visible.loading) void load(visible.page.nextCursor); }} /> : null}
    {visible.error ? <Button label="Try again" kind="secondary" onPress={() => void load()} /> : null}
    <Button label="Wanted parts? Swap and sell" kind="quiet" onPress={() => navigation.navigate('SwapSell')} />
  </Screen>;
}

export function HelpPostDetailScreen({ route, navigation }: RootScreen<'HelpPostDetail'>) {
  const { me,data } = useClub();
  const social = useSocial();
  const chat = useChat();
  const { post:p,loading,error:readError,refresh } = useHelpDetail(route.params.id);
  const now = useHelpNow();
  const [error,setError] = useState<string | null>(null);
  const [busy,setBusy] = useState(false);
  const busyRef = useRef(false);
  const [reopening,setReopening] = useState(false);
  const [expiry,setExpiry] = useState(() => formatAuDate(defaultHelpExpiry(now)));
  const [audience,setAudience] = useState<'chapter'|'club'>('chapter');
  const act = async (job: () => Promise<unknown>) => {
    if (busyRef.current) return;
    busyRef.current=true; setBusy(true); setError(null);
    // Mutations advance helpPostsRevision, which starts exactly one current detail read.
    try { await job(); setReopening(false); } catch(e) { setError((e as Error).message); }
    finally { busyRef.current=false; setBusy(false); }
  };
  if (loading) return <Screen><Small>Loading post…</Small></Screen>;
  if (readError || !p || !me || !isApprovedMember(me)) return <Screen><Notice>{readError ?? 'That post is no longer available.'}</Notice><Button label="Refresh" kind="secondary" onPress={() => void refresh()} /></Screen>;
  const owner = data.members.find(m => m.id===p.ownerId);
  const mine = p.ownerId===me.id;
  const status = helpPostStatus(p,now);
  const words = helpPostWords(p,now);
  const contactProblem = directProblem(me,owner,chat.blocks);
  const change = (action:HelpPostAction) => act(() => social.setHelpPostStatus(p.id,action));
  return <Screen onRefresh={refresh}>
    <Card><H2>{p.title}</H2><View style={{ flexDirection:'row',flexWrap:'wrap',gap:space.sm }}><Chip label={words.kind} tone="bone"/><Chip label={words.category}/><Chip label={words.status}/></View>
      {p.details ? <Body selectable>{p.details}</Body> : null}
      <KeyValue label="Posted by" value={owner ? displayName(owner) : 'Member'} />
      {p.area ? <KeyValue label="Area" value={p.area}/> : null}
      {p.skill ? <KeyValue label="Skill" value={skillLabel(p.skill)}/> : null}
      <KeyValue label="Who can see it" value={p.audienceChapterId ? data.chapters.find(c=>c.id===p.audienceChapterId)?.name ?? 'Chapter' : 'Whole club'}/>
      <Small>{words.expiry}</Small>
      {p.category==='lift' ? <Body>Arrange the lift privately with the member.</Body> : null}
    </Card>
    {error ? <Notice tone="danger">{error}</Notice> : null}
    {status==='removed' ? <Notice>This post was taken down. It stays in your history and cannot be reopened.</Notice> : mine ? <Stack>
      <Button label="Edit" kind="secondary" disabled={busy} onPress={()=>navigation.navigate('HelpPostEdit',{ id:p.id })}/>
      {status!=='answered' ? <Button label={words.answeredAction} kind="secondary" busy={busy} onPress={()=>void change('answered')}/> : null}
      {status!=='closed' ? <ConfirmButton label="Close" confirmLabel="Yes, close" confirmNote="Close this post and keep it in My posts." disabled={busy} onConfirm={()=>void change('closed')}/> : null}
      {status!=='open' && !reopening ? <Button label="Reopen" kind="secondary" disabled={busy} onPress={()=>{ setExpiry(formatAuDate(defaultHelpExpiry(now))); setAudience(p.audienceChapterId===null?'club':'chapter'); setReopening(true); }}/>:null}
      {reopening ? <Stack>
        <Choices label="Who can see it" value={audience} onChange={setAudience} options={[{value:'chapter',label:'My chapter'},{value:'club',label:'Whole club'}]}/>
        <Field label="Open until (Melbourne)" value={expiry} onChangeText={v=>setExpiry(typeDate(v))} placeholder="DD/MM/YYYY" inputMode="numeric" maxLength={10}/>
        <Button label="Reopen post" busy={busy} onPress={()=>{ const date=parseAuDate(expiry)??''; const chapter=audience==='chapter'?me.chapterId:null;
          const problem=helpPostTransitionProblem(me,p,'reopen',date,chapter,now); if(problem){setError(problem);return;} void act(()=>social.setHelpPostStatus(p.id,'reopen',date,chapter)); }}/>
        <Button label="Cancel" kind="quiet" disabled={busy} onPress={()=>setReopening(false)}/>
      </Stack>:null}
    </Stack> : <Stack>
      {!contactProblem ? <Button label={`Message ${owner ? displayName(owner) : 'member'}`} icon="chatbubble-outline" busy={busy} onPress={()=>void act(async()=>{const chatId=await chat.openDirect(p.ownerId); navigation.navigate('Chat',{chatId});})}/>:<><Small>{contactProblem}</Small><Button label="View member" kind="secondary" onPress={()=>navigation.navigate('MemberDetail',{memberId:p.ownerId})}/></>}
      <ReportBox kind="help_post" targetId={p.id} authorId={p.ownerId}/>
    </Stack>}
    {status!=='removed' && isAnyBoard(me,data.positions) ? <ConfirmButton label="Take down" confirmLabel="Yes, take down" confirmNote="Remove this post from members’ view. Its record is kept." disabled={busy} onConfirm={()=>void act(()=>social.takeDownHelpPost(p.id))}/>:null}
    {error===AGREE_FIRST ? <Button label="Read and agree to the rules" kind="secondary" onPress={()=>navigation.navigate('PostingRulesGate')}/>:null}
  </Screen>;
}

export function HelpPostEditScreen(props: RootScreen<'HelpPostEdit'>) {
  const { me } = useClub();
  const { post,loading,error,refresh } = useHelpDetail(props.route.params?.id);
  if (loading) return <Screen><Small>Loading post…</Small></Screen>;
  if (error) return <Screen onRefresh={refresh}><Notice tone="danger">{error}</Notice><Button label="Try again" kind="secondary" onPress={() => void refresh()} /></Screen>;
  if (!isApprovedMember(me) || props.route.params?.id && (!post || post.ownerId!==me?.id || post.takenDownAt)) return <Screen><Notice>That post cannot be edited.</Notice></Screen>;
  return <HelpPostForm key={`${me!.id}:${post?.id??'new'}:${post?.updatedAt??''}`} {...props} existing={post}/>;
}
function HelpPostForm({ navigation,existing }: RootScreen<'HelpPostEdit'> & { existing:HelpPost|null }) {
  const { me } = useClub();
  const social=useSocial();
  const now=useHelpNow();
  const [kind,setKind]=useState<'request'|'offer'>(existing?.kind??'request');
  const [category,setCategory]=useState<HelpCategory>(existing?.category??'skill');
  const [skill,setSkill]=useState<HelpSkill|'any'>(existing?.skill??'any');
  const [title,setTitle]=useState(existing?.title??'');
  const [details,setDetails]=useState(existing?.details??'');
  const [area,setArea]=useState(existing?.area??'');
  const [audience,setAudience]=useState<'chapter'|'club'>(existing?.audienceChapterId===null?'club':'chapter');
  const [expiry,setExpiry]=useState(formatAuDate(existing?.expiresOn??defaultHelpExpiry(now)));
  const [error,setError]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const expired=!!existing&&helpPostStatus(existing,now)==='expired';
  const save=async()=>{
    if(busyRef.current||!me)return;
    const input:HelpPostInput={ id:existing?.id??null,kind,category,skill:category==='skill'&&skill!=='any'?skill:null,title,details,area,audienceChapterId:audience==='chapter'?me.chapterId:null,expiresOn:parseAuDate(expiry)??'' };
    const problem=helpPostProblem(me,input,existing??undefined,now); if(problem){setError(problem);return;}
    busyRef.current=true;setBusy(true);setError(null);
    try{const id=await social.saveHelpPost(input);navigation.replace('HelpPostDetail',{id});}catch(e){setError((e as Error).message);}finally{busyRef.current=false;setBusy(false);}
  };
  return <Screen scrollToTopKey={error}>
    <Choices label="I’m posting" value={kind} onChange={setKind} options={[{value:'request',label:'Need a hand'},{value:'offer',label:'Can help'}]}/>
    <Choices label="Help with" value={category} onChange={setCategory} options={HELP_CATEGORIES.map(value=>({value,label:HELP_CATEGORY_LABEL[value]}))}/>
    {category==='skill'?<Choices label="Skill (optional)" value={skill} onChange={setSkill} options={[{value:'any',label:'General help'},...HELP_SKILLS.map(value=>({value,label:skillLabel(value)}))]}/>:null}
    {category==='lift'?<Small>Arrange the lift privately with the member.</Small>:null}
    <Field label="Title" value={title} onChangeText={setTitle} maxLength={160} placeholder="What do you need, or what can you offer?"/>
    <Field label="Details" value={details} onChangeText={setDetails} multiline maxLength={2000} hint="What’s involved and when? Up to 1,000 characters."/>
    <Field label="Suburb or area (optional)" value={area} onChangeText={setArea} maxLength={120} hint="A suburb or public meeting area. Agree on the details privately."/>
    <Choices label="Who can see it" value={audience} onChange={setAudience} options={[{value:'chapter',label:'My chapter'},{value:'club',label:'Whole club'}]}/>
    <Field label="Open until (Melbourne)" value={expiry} onChangeText={v=>setExpiry(typeDate(v))} placeholder="DD/MM/YYYY" inputMode="numeric" maxLength={10} editable={!expired} hint={expired?'Use Reopen on the post to give it a new date.':'Closes after this day, up to 90 days ahead.'}/>
    {error?<Notice tone="danger">{error}</Notice>:null}
    {error===AGREE_FIRST?<Button label="Read and agree to the rules" kind="secondary" onPress={()=>navigation.navigate('PostingRulesGate')}/>:null}
    <Button label={existing?'Save changes':'Post'} busy={busy} onPress={()=>void save()}/>
    <Button label="Wanted parts? Swap and sell" kind="quiet" onPress={()=>navigation.navigate('SwapSell')}/>
  </Screen>;
}
