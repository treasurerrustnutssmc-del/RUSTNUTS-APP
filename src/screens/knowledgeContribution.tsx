import { useNavigation } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { KNOWLEDGE_READ_DAY, KNOWLEDGE_WRITE_DAY, type KnowledgeAttempt } from '../data/knowledgeShelf/controller';
import { formatAuDate, parseAuDate, typeDate } from '../domain/dates';
import type { KnowledgeDraft, KnowledgeEntryDetail, KnowledgeRead } from '../domain/knowledgeShelf';
import { knowledgeDestination, validateKnowledgeDraft } from '../domain/knowledgeShelfRules';
import { hasAgreedPostingRules } from '../domain/postingRules';
import { displayName } from '../domain/profile';
import { newClientRef } from '../domain/shopCart';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, Field, H1, Notice, Screen, Small } from '../ui/primitives';
import { checkedDay, KnowledgeChoices, KnowledgeGate, ReadStatus, useKnowledgeLifetime, useKnowledgeRead, useKnowledgeWrite } from './knowledgeShelf';

type Params = RootScreen<'KnowledgeContribution'>['route']['params'];
export function KnowledgeContributionScreen({ route }: RootScreen<'KnowledgeContribution'>) {
  if (route.params !== undefined && (!route.params || typeof route.params.entryId!=='string' || !Number.isInteger(route.params.expectedRevision) || route.params.expectedRevision<1)) return <ReadStatus status="unavailable" />;
  return <KnowledgeGate identity={JSON.stringify([route.key,route.params?.entryId,route.params?.expectedRevision])}>
    <CheckedForm params={route.params} />
  </KnowledgeGate>;
}
function CheckedForm({ params }: {params:Params}) {
  const life = useKnowledgeLifetime(), {me} = useClub();
  const navigation=useNavigation<RootScreen<'KnowledgeContribution'>['navigation']>();
  const load = useCallback(async (a:KnowledgeAttempt):Promise<KnowledgeRead<KnowledgeEntryDetail | null> | {status:'changed'}> => {
    if (params) return a.openKnowledgeEntry(params.entryId,params.expectedRevision);
    const result = await a.searchKnowledge({scope:'mine',query:'',kind:'all',limit:1});
    return result.status === 'ready' ? {status:'ready',value:null} : result;
  }, [params]);
  const {state,read,current,showDayChange} = useKnowledgeRead(load);
  const readCurrent = async () => {
    if (!params || !current()) return;
    const a=life.begin();
    try {const result=await a.openKnowledgeEntry(params.entryId,null);
      if(current() && result.status==='ready')navigation.replace('KnowledgeEntry',{entryId:params.entryId,expectedRevision:result.value.revision});
      else if(result.status==='club_day_changed')showDayChange();
      else if(current())read();
    } catch {if(current())read();} finally {a.discard();}
  };
  if (state.status !== 'ready' || !me) return <ReadStatus status={state.status} retry={state.status==='checking'?undefined:read} currentEntry={readCurrent} />;
  if (!hasAgreedPostingRules(me)) return <Screen><Notice title="Agree to the posting rules before sharing or correcting an entry." />
    <Button label="Read and agree to the posting rules" onPress={life.rules} /></Screen>;
  if (state.value && !state.value.actions.canCorrect) return <ReadStatus status="unavailable" />;
  return <Form entry={state.value} author={state.value?.authorLabel ?? displayName(me)} current={current} />;
}
function Form({entry,author,current}:{entry:KnowledgeEntryDetail|null; author:string;current:()=>boolean}) {
  const life=useKnowledgeLifetime(), write=useKnowledgeWrite();
  const [kind,setKind]=useState<'tip'|'reference'>(entry?.kind??'tip');
  const [title,setTitle]=useState(entry?.title??''),[note,setNote]=useState(entry?.note??'');
  const reference=entry?.kind==='reference'?entry:null;
  const [source,setSource]=useState(reference?.sourceLabel??''),[url,setUrl]=useState(reference?.url??'');
  const [date,setDate]=useState(formatAuDate(reference?.sourceDate)),[explanation,setExplanation]=useState('');
  const [preview,setPreview]=useState<KnowledgeDraft|null>(null),[error,setError]=useState('');
  const choice=useRef<{draft:KnowledgeDraft;submitted:boolean}|null>(null);
  const prepare=()=>{
    if (!current() || choice.current) return;
    const sourceDate = date ? parseAuDate(date)?.padStart(10,'0') ?? null : null;
    const draft = validateKnowledgeDraft(kind==='tip'?{kind,title,note}:{kind,title,note,sourceLabel:source,url:url.trim(),sourceDate});
    if (!draft.valid || (kind==='reference' && date && !sourceDate) || (entry && (!explanation.trim() || Array.from(explanation.trim()).length>240))) {
      setError('Check the title and note, any reference details, and your correction explanation.');return;
    }
    choice.current={draft:draft.value,submitted:false};setError('');setPreview(draft.value);
  };
  const edit=()=>{
    if (!current() || !preview || choice.current?.draft!==preview || choice.current.submitted) return;
    choice.current=null;setPreview(null);write.setMessage('');
  };
  const finish=(selected:NonNullable<typeof choice.current>,result:Awaited<ReturnType<typeof write.submit>>)=>{
    if (current() && choice.current===selected && result?.status!=='unconfirmed' && result?.status!=='applied') {
      choice.current=null;setPreview(null);
    }
  };
  const retry=async()=>{
    const selected=choice.current;
    if(!current() || !selected?.submitted)return;
    const result=await write.submit();
    if(result)finish(selected,result);
  };
  const share=async()=>{
    const selected=choice.current;
    if (!current() || !preview || selected?.draft!==preview || selected.submitted) return;
    selected.submitted=true;
    const result=entry ? await write.submit({operation:'correct',requestId:newClientRef(),entryId:entry.entryId,expectedRevision:entry.revision,draft:preview,explanation},
      async a=>{const r=checkedDay(await a.openKnowledgeEntry(entry.entryId,entry.revision));return current() && r.status==='ready' && r.value.actions.canCorrect;})
      : await write.submit({operation:'create',requestId:newClientRef(),draft:preview});
    finish(selected,result);
  };
  if(write.message===KNOWLEDGE_WRITE_DAY || write.message===KNOWLEDGE_READ_DAY) return <ReadStatus status={write.message===KNOWLEDGE_WRITE_DAY?'write_day':'club_day_changed'} retry={life.refresh} />;
  return <Screen>
    {!preview ? <>
      {entry ? <Small>{kind==='tip'?'Member tip':'Member reference'}</Small> :
        <KnowledgeChoices label="What are you sharing?" value={kind}
          options={[{value:'tip',label:'Member tip'},{value:'reference',label:'Member reference'}]} onChange={setKind} />}
      <Field label="Title" value={title} onChangeText={setTitle} />
      <Field label={kind==='tip'?'Your note':'Your note (optional)'} value={note} multiline onChangeText={setNote} />
      {kind==='reference' ? <>
        <Field label="Source or publisher" value={source} onChangeText={setSource} />
        <Field label="HTTPS link" value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" />
        <Field label="Source dated (optional)" hint="DD/MM/YYYY" value={date} keyboardType="number-pad" onChangeText={v=>setDate(typeDate(v))} />
      </> : null}
      {entry ? <Field label="What did you correct?" hint="Give a short explanation, up to 240 characters." value={explanation} multiline onChangeText={setExplanation} /> : null}
      {error || write.message ? <Notice title={error || write.message} /> : null}
      <Button label={entry?'Review correction':'Review before sharing'} onPress={prepare} />
    </> : <>
      <H1>{preview.title}</H1><Small selectable>{kind==='tip'?'Member tip':'Member reference'} · {author}</Small>
      <Small>Shared with approved club members</Small>
      {preview.note ? <Body selectable>{preview.note}</Body> : null}
      {preview.kind==='reference' ? <Card><Body selectable>{preview.sourceLabel}</Body><Body selectable>{knowledgeDestination(preview.url)?.domain}</Body>
        {preview.sourceDate ? <Small>Source dated {formatAuDate(preview.sourceDate)}</Small> : null}</Card> : null}
      {entry ? <Body selectable>{explanation}</Body> : null}
      <Button label="Chat and posting rules" kind="quiet" onPress={life.rules} />
      {write.message ? <Notice title={write.message} /> : null}
      {write.retry ? <Button label="Retry this attempt" disabled={write.busy} onPress={retry} /> :
        <Button label={entry?'Confirm correction':'Share with members'} disabled={write.busy} onPress={share} />}
      {!write.retry ? <Button label="Edit" kind="secondary" disabled={write.busy} onPress={edit} /> : null}
    </>}
  </Screen>;
}
