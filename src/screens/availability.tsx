import React,{useCallback,useState} from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useClub } from '../data/clubContext';
import { useAvailability } from '../data/availabilityProvider';
import { isApprovedMember } from '../domain/access';
import { AVAILABILITY_KINDS,AVAILABILITY_LABELS,availabilityActive,availabilityProblem,type AvailabilityInput,type AvailabilityKind } from '../domain/availability';
import { displayName } from '../domain/profile';
import { Body,Button,Card,Choices,ConfirmButton,Field,H2,ListRow,Notice,Screen,Small,Stack } from '../ui/primitives';

export interface AvailabilityScreenProps {onMember:(memberId:string)=>void;onCatchUps:()=>void;onHelp:()=>void}
const expiryWords=(value:string)=>new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Melbourne',day:'2-digit',month:'2-digit',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value));
export function AvailabilityScreen(props:AvailabilityScreenProps){
 const availability=useAvailability();const {focus}=availability;
 useFocusEffect(useCallback(()=>{focus(true);return()=>focus(false);},[focus]));
 return <AvailabilitySession key={availability.sessionKey} {...props}/>;
}
function AvailabilitySession({onMember,onCatchUps,onHelp}:AvailabilityScreenProps){
 const {me,data}=useClub();const availability=useAvailability();
 const [kind,setKind]=useState<AvailabilityKind|null>(null);const [audience,setAudience]=useState<'chapter'|'club'|null>(null);
 const [duration,setDuration]=useState<'1'|'4'|'24'|null>(null);const [note,setNote]=useState('');const [error,setError]=useState<string|null>(null);const [busy,setBusy]=useState(false);
 const {refresh}=availability;
 const mine=availability.items.find(n=>n.ownerId===me?.id);const active=mine&&availabilityActive(mine,availability.now);
 const peers=availability.items.filter(n=>n.ownerId!==me?.id);
 const chapter=data.chapters.find(c=>c.id===me?.chapterId)?.name??'My chapter';
 const audienceWords=(id:string|null)=>id===null?'Whole club':data.chapters.find(c=>c.id===id)?.name??'Chapter';
 async function act(action:()=>Promise<unknown>){
  if(busy)return;const current=availability.capture();setBusy(true);setError(null);
  try{await action();if(current()){setNote('');setKind(null);setAudience(null);setDuration(null);await availability.refresh();}}
  catch(e){if(current())setError(e instanceof Error?e.message:'Availability could not be saved. Refresh and try again.');}
  finally{if(current())setBusy(false);}
 }
 const publish=()=>{
  if(!kind||!audience||!duration){setError('Choose what you are available for, who can see it and how long it lasts.');return;}
  const input:AvailabilityInput={kind,note,audienceChapterId:audience==='club'?null:me!.chapterId,durationHours:Number(duration)};
  const problem=availabilityProblem(me,input);if(problem){setError(problem);return;}
  void act(()=>availability.api().save(input,mine?.revision??0));
 };
 if(!isApprovedMember(me))return <Screen><Notice>Availability is for approved club members.</Notice></Screen>;
 return <Screen onRefresh={refresh}>
  <Body>Let members know you’re up for a ride, a hand in the shed or a catch-up. You choose who sees it and when it ends.</Body>
  <Small>A voluntary note, not live location or an emergency request. Keep contact details out of the note.</Small>
  {availability.error?<Notice tone="danger">{availability.error}</Notice>:null}
  {error?<Notice tone="danger">{error}</Notice>:null}
  {availability.loading?<Small>Loading availability…</Small>:availability.error?<Button label="Try again" kind="secondary" onPress={()=>void refresh()}/>:<>
   <H2>Your availability</H2>
   {active&&mine?<Stack>
    <H2>{AVAILABILITY_LABELS[mine.kind]}</H2><Body>{mine.note}</Body>
    <Small>{audienceWords(mine.audienceChapterId)} · Ends {expiryWords(mine.expiresAt)} (Melbourne)</Small>
    <ConfirmButton label="End now" confirmLabel="End my availability" confirmNote="Your note will disappear from other members’ availability lists." disabled={busy} onConfirm={()=>void act(()=>availability.api().end(mine.revision))}/>
   </Stack>:<Stack>
    {mine?<Small>{mine.endedAt?'Your last note ended.':'Your last note expired.'} Choose again to post a new note.</Small>:<Small>You haven’t shared your availability. Posting is your choice.</Small>}
    <Choices minChoiceHeight={48} label="I’m available for" value={kind} onChange={setKind} options={AVAILABILITY_KINDS.map(value=>({value,label:AVAILABILITY_LABELS[value]}))}/>
    <Field label="Short note" hint={`${[...note].length}/160 characters. Arrange a time and place privately.`} value={note} onChangeText={setNote} multiline editable={!busy}/>
    <Choices minChoiceHeight={48} label="Who can see it?" value={audience} onChange={setAudience} options={[{value:'chapter',label:chapter},{value:'club',label:'Whole club'}]}/>
    <Choices minChoiceHeight={48} label="Ends automatically after" value={duration} onChange={setDuration} options={[{value:'1',label:'1 hour'},{value:'4',label:'4 hours'},{value:'24',label:'24 hours'}]}/>
    <Button label="Share my availability" onPress={publish} busy={busy} disabled={!kind||!audience||!duration||!note.trim()||[...note.trim()].length>160}/>
   </Stack>}
   <H2>Members available</H2>
   {!peers.length?<Notice title="No availability notes right now">Members’ notes appear here only while they’re open to your audience. You can still suggest a catch-up or use Help.</Notice>:<Card style={{padding:0,gap:0}}>{peers.map((item,index)=>{
    const owner=data.members.find(m=>m.id===item.ownerId);const name=owner?displayName(owner):'Member';
    return <ListRow key={item.ownerId} title={`${name} · ${AVAILABILITY_LABELS[item.kind]}`} subtitle={`${item.note}\n${audienceWords(item.audienceChapterId)} · Ends ${expiryWords(item.expiresAt)} (Melbourne)\nView member to contact, block or report`} lines="all" last={index===peers.length-1} onPress={()=>onMember(item.ownerId)}/>;
   })}</Card>}
  </>}
  <Button label="Suggest a catch-up" kind="secondary" onPress={onCatchUps}/>
  <Button label="Requests and offers in Help" kind="quiet" onPress={onHelp}/>
 </Screen>;
}
