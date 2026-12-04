import React, { useCallback, useRef, useState } from 'react';
import type { KnowledgeAttempt } from '../data/knowledgeShelf/controller';
import type { RootScreen } from '../navigation/types';
import { Button, Notice, Screen, Small } from '../ui/primitives';
import { EntryWords, KnowledgeGate, ReadStatus, useKnowledgeLifetime, useKnowledgeRead, useKnowledgeWrite } from './knowledgeShelf';

const dismissalScope = 'Dismissing closes all open reports about this entry. The entry stays up.';

export function KnowledgeReportScreen({ route }: RootScreen<'KnowledgeReport'>) {
  const reportId = route.params?.reportId;
  return <KnowledgeGate identity={JSON.stringify([route.key,reportId])}><Review reportId={reportId} /></KnowledgeGate>;
}
function Review({ reportId }: {reportId:string}) {
  const life = useKnowledgeLifetime(), write = useKnowledgeWrite();
  type Inspection={revision:number};
  const [inspected,setInspected] = useState<Inspection|null>(null);
  const active=useRef<Inspection|null>(null), submitted=useRef<Inspection|null>(null);
  const load = useCallback((a:KnowledgeAttempt)=>a.reviewKnowledgeReport(reportId),[reportId]);
  const {state,current,read} = useKnowledgeRead(load);
  const fresh = () => {active.current=null;setInspected(null);read();};
  if (state.status !== 'ready') return <ReadStatus status={state.status} retry={state.status==='checking'?undefined:fresh} />;
  const review=state.value;
  const inspect=async () => {
    if (!current() || review.state!=='active') return;
    const selected={revision:review.currentRevision};
    active.current=selected;
    const a=life.begin(()=>active.current===selected);
    try {
      const now=await a.reviewKnowledgeReport(reportId);
      if (!current() || active.current!==selected) return;
      if (now.status==='ready' && now.value.state==='active' && now.value.currentRevision===review.currentRevision) setInspected(selected);
      else fresh();
    } catch { if(current() && active.current===selected)fresh(); } finally {a.discard();}
  };
  const remove=async () => {
    if (!current() || !inspected || active.current!==inspected || submitted.current===inspected || review.state!=='active' || inspected.revision!==review.currentRevision) return;
    submitted.current=inspected;
    await write.submit({operation:'remove',reportId,expectedRevision:inspected.revision},async a=>{
      const now=await a.reviewKnowledgeReport(reportId);
      return now.status==='ready' && now.value.state==='active' && now.value.currentRevision===inspected.revision;
    },()=>active.current===inspected);
    if(current() && active.current===inspected){active.current=null;setInspected(null);}
  };
  return <Screen>
    {review.state==='active' ? <>
      <Small>Reported revision {review.reportedRevision} · Current revision {review.currentRevision}</Small>
      <EntryWords entry={review.entry} showUrl />
      {inspected?.revision===review.currentRevision ? <>
        <Notice title="Remove this entry for all members?" />
        <Button label="Confirm removal" kind="danger" disabled={write.busy} onPress={remove} />
        <Button label="Cancel" kind="quiet" onPress={()=>{if(active.current===inspected){active.current=null;setInspected(null);}}} />
      </> : <Button label="Remove entry" kind="danger" disabled={write.busy} onPress={inspect} />}
    </> : <Notice title="Entry unavailable" />}
    <Small>{dismissalScope}</Small>
    <Button label="Dismiss report" accessibilityLabel={'Dismiss report. '+dismissalScope} kind="secondary" disabled={write.busy} onPress={()=>{if(current())void write.submit({operation:'dismiss',reportId},
      async a=>(await a.reviewKnowledgeReport(reportId)).status==='ready');}} />
    {write.message ? <Notice title={write.message} /> : null}
  </Screen>;
}
