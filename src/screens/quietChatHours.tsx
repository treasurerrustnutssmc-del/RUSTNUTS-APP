import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useClub} from '../data/clubContext';
import {useQuietChatHours} from '../data/quietChatHoursProvider';
import {isQuietChatTime,quietChatHoursOwnerProblem,quietChatHoursProblem,validQuietChatHours,type QuietChatHours} from '../domain/quietChatHours';
import {Body,Button,Card,Choices,Field,H2,Notice,Screen,Small,Stack} from '../ui/primitives';

export function QuietChatHoursScreen(){
 const {me}=useClub();const hours=useQuietChatHours();
 const [draft,setDraft]=useState<QuietChatHours|null>(null);const [attempted,setAttempted]=useState(false);
 const present=useRef(true);useEffect(()=>{present.current=true;return()=>{present.current=false;};},[]);
 const refresh=hours.refresh;useFocusEffect(useCallback(()=>{void refresh();},[refresh]));
 const denied=quietChatHoursOwnerProblem(me);
 if(denied)return <Screen><Notice>{denied}</Notice></Screen>;
 const settings=draft??hours.data?.settings;const locked=hours.busy||hours.loading;
 const problem=settings?quietChatHoursProblem(me,settings):null;
 const change=(patch:Partial<QuietChatHours>)=>{if(settings&&!locked){setDraft({...settings,...patch});setAttempted(false);}};
 const save=async()=>{
  setAttempted(true);if(!settings||problem||locked)return;
  try{await hours.save(settings);if(present.current){setDraft(null);setAttempted(false);}}catch{/* Provider keeps the unconfirmed outcome and recovery action. */}
 };
 const check=()=>{setDraft(null);setAttempted(false);void refresh();};
 return <Screen onRefresh={refresh}>
  <H2>Quiet chat hours</H2>
  <Body>Choose a daily break from chat notifications and tags. Your messages and unread counts stay in the app.</Body>
  <Small>Every day · Melbourne club time (Australia/Melbourne), including daylight saving.</Small>
  <Small>Emergency and live ride alerts keep their existing settings. Your chat mutes and notification choices still apply outside these hours.</Small>
  {hours.loading?<Small>Checking saved quiet hours…</Small>:null}
  {hours.busy?<Small>Saving quiet hours…</Small>:null}
  {hours.error?<Notice tone="danger">{hours.error}</Notice>:null}
  {hours.data?<Card><Stack>
   <Body strong>{hours.data.settings.enabled?(isQuietChatTime(hours.data.settings,hours.now)?'Saved · quiet now':'Saved · daily quiet hours on'):'Saved · quiet hours off'}</Body>
   {hours.data.settings.enabled?<Small>{hours.data.settings.start} to {hours.data.settings.end}{hours.data.settings.start>hours.data.settings.end?' the next day':''}, Melbourne time.</Small>:<Small>Quiet hours start off. Turn them on only if you want a daily window.</Small>}
  </Stack></Card>:null}
  {hours.data&&settings?<>
   <Choices label="Daily quiet hours" value={settings.enabled?'on':'off'} options={[{value:'off',label:'Off'},{value:'on',label:'On'}]} onChange={value=>change({enabled:value==='on',...(value==='off'&&!validQuietChatHours({...settings,enabled:true})?{start:'',end:''}:{})})} minChoiceHeight={48}/>
   {settings.enabled?<>
    <Field label="Start (HH:mm)" hint="24-hour time, for example 22:00" value={settings.start} onChangeText={start=>change({start})} maxLength={5} autoCapitalize="none" autoCorrect={false} editable={!locked}/>
    <Field label="End (HH:mm)" hint="24-hour time, for example 07:00" value={settings.end} onChangeText={end=>change({end})} maxLength={5} autoCapitalize="none" autoCorrect={false} editable={!locked}/>
    <Small>Quiet starts at the start time and stops at the end time. An earlier end is the next day. Repeated daylight-saving minutes are quiet both times; skipped minutes never occur.</Small>
   </>:null}
   <Small>Chat alerts skipped during quiet hours won’t be sent as a backlog afterwards.</Small>
   {attempted&&problem?<Notice tone="danger">{problem}</Notice>:null}
   <Button label="Save quiet hours" onPress={()=>void save()} disabled={locked||!draft} busy={hours.busy}/>
  </>:null}
  {!hours.data&&!locked?<Button label="Check saved settings" kind="secondary" onPress={check}/>:null}
 </Screen>;
}
