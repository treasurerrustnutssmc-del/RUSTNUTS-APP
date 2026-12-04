import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {Ionicons} from '@expo/vector-icons';
import {useChatMutes} from '../data/ChatMuteProvider';
import {useChat} from '../data/chat/ChatProvider';
import {useClub} from '../data/clubContext';
import {activeChatMute,CHAT_MUTE_CHOICES,type ChatMuteDuration} from '../domain/chatMute';
import {chatTitle,readProblem,hasTopics} from '../domain/chat';
import type {RootScreen} from '../navigation/types';
import {Body,Button,Card,Choices,H2,Notice,Row,Screen,Small,Stack} from '../ui/primitives';
import {colors} from '../theme';

export function ChatMuteScreen(props:RootScreen<'ChatMute'>){return <Settings key={props.route.params.chatId} {...props}/>;}
function Settings({route,navigation}:RootScreen<'ChatMute'>){
  const {chatId}=route.params;const {me,data}=useClub();const chat=useChat();const mutes=useChatMutes();const conv=chat.conversation(chatId);
  const [duration,setDuration]=useState<Exclude<ChatMuteDuration,'off'>|null>(null);const [error,setError]=useState<string|null>(null);
  const present=useRef(true);useEffect(()=>{present.current=true;return()=>{present.current=false;};},[]);
  const refreshMutes=mutes.refresh;
  useFocusEffect(useCallback(()=>{void refreshMutes();},[refreshMutes]));
  const denied=readProblem(me,conv,data);
  if(denied||!conv)return <Screen><Notice>{denied??'This chat is no longer available.'}</Notice></Screen>;
  const title=chat.list.find(s=>s.conversation.id===chatId)?.title??chatTitle(conv,me,data,data.rides.find(r=>r.id===conv.rideId)??null);
  const effective=mutes.effective(conv);
  const own=mutes.data?.mutes.find(m=>m.chatId===chatId&&activeChatMute(m,mutes.now));
  const parent=conv.parentId?mutes.data?.mutes.find(m=>m.chatId===conv.parentId&&activeChatMute(m,mutes.now)):null;
  const apply=async(value:ChatMuteDuration)=>{setError(null);try{await mutes.save(chatId,value);if(present.current)setDuration(null);}catch(e){if(present.current)setError(e instanceof Error?e.message:'Couldn’t save. Refresh to check.');}};
  return <Screen onRefresh={mutes.refresh}>
    <H2>{title}</H2>
    <Body>Mute messages and tags from this chat for you. Messages still arrive in the chat, and nobody else is told.</Body>
    {hasTopics(conv)?<Small>This also mutes this chat’s topics.</Small>:null}
    <Small>Ride safety alerts keep their own settings.</Small>
    {mutes.loading?<Small>Checking saved notification settings…</Small>:null}
    {mutes.error||error?<Notice tone="danger">{error??mutes.error}</Notice>:null}
    {!mutes.data?<Button label="Check again" kind="secondary" onPress={()=>void mutes.refresh()} disabled={mutes.loading||mutes.busy}/>:<>
      <Card><Stack>
        <Row><Ionicons name={effective?'notifications-off-outline':'notifications-outline'} size={22} color={colors.bone}/><Body>{effective?'Muted':'Not muted for this chat'}</Body></Row>
        {effective?<Small>{effective.forever?'Until you unmute':`Until ${new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Melbourne',day:'2-digit',month:'2-digit',year:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(effective.mutedUntil!))} (Melbourne time)`}</Small>:<Small>Your overall chat and tag notification settings still apply.</Small>}
        {parent?<><Small>A parent chat mute also keeps this topic quiet. Manage that mute in the parent chat.</Small><Button label="Parent chat notifications" kind="secondary" onPress={()=>navigation.navigate('ChatMute',{chatId:conv.parentId!})}/></>:null}
        {own?<Button label="Unmute this chat" kind="secondary" onPress={()=>void apply('off')} disabled={mutes.busy} busy={mutes.busy}/>:null}
      </Stack></Card>
      <Choices label={own?'Change mute duration':'Mute for'} options={[...CHAT_MUTE_CHOICES]} value={duration} onChange={setDuration} minChoiceHeight={48}/>
      <Button label={own?'Update mute':'Mute this chat'} icon="notifications-off-outline" disabled={!duration||mutes.busy||mutes.loading} busy={mutes.busy} onPress={()=>{if(duration)void apply(duration);}}/>
    </>}
  </Screen>;
}
