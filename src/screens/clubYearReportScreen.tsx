import {ArchiveYearbookScreen} from './archiveYearbook';
import React,{useCallback,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {AppState,Platform} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useClub} from '../data/ClubStore';
import {useSocial} from '../data/social/SocialProvider';
import {supabase} from '../data/supabase';
import {createPlanAuthority} from '../data/social/informalPlansLive';
import {createClubYearReportController} from '../data/clubYearReportController';
import {createClubYearReportDemoSource} from '../data/clubYearReportDemoSource';
import {createClubYearReportLiveSource} from '../data/clubYearReportLiveSource';
import {clubYearReportTransport} from '../data/clubYearReportTransport';
import {clubYearReportAllowed,clubYearReportYear,CLUB_YEAR_REPORT_SCOPE} from '../domain/clubYearReport';
import {formatAuDate} from '../domain/dates';
import type {Member} from '../domain/types';
import {Body,Button,Card,Field,H2,Label,Notice,Screen,Small} from '../ui/primitives';

export interface HistoryYearReportScreenProps {route:{params?:{year?:number}}}
export function HistoryYearReportScreen({route}:HistoryYearReportScreenProps){
 const club=useClub();
 if(!club.me||!clubYearReportAllowed(club.me,club.data.positions))return <Screen><Notice>Only current history keepers can prepare a Club year report.</Notice></Screen>;
 return <ClubYearReportMode key={`${club.mode}:${club.me.id}:${club.me.approval}:${club.me.status}:${club.today}`} member={club.me} initialYear={route.params?.year}/>;
}

function ClubYearReportMode({member,initialYear}:{member:Member;initialYear?:number}){
 const [yearbook,setYearbook]=useState<number|null>(null);const [lastYear,setLastYear]=useState(initialYear);
 if(yearbook!==null)return <ArchiveYearbookScreen year={yearbook} onExit={()=>setYearbook(null)}/>;
 return <ClubYearReportPreview member={member} initialYear={lastYear} onIllustrate={year=>{setLastYear(year);setYearbook(year);}}/>;
}
function previewContext(club:ReturnType<typeof useClub>,social:ReturnType<typeof useSocial>){
 let value={club,social};return {read:()=>value,update:(club:ReturnType<typeof useClub>,social:ReturnType<typeof useSocial>)=>{value={club,social};}};
}
function ClubYearReportPreview({member,initialYear,onIllustrate}:{member:Member;initialYear?:number;onIllustrate:(year:number)=>void}){
 const club=useClub();const social=useSocial();const [context]=useState(()=>previewContext(club,social));
 const [authority]=useState(()=>createPlanAuthority(member.id));
 const [identity]=useState(()=>authority.capture(()=>{
  const value=context.read().club;
  return value.me?.id===member.id&&clubYearReportAllowed(value.me,value.data.positions);
 }));
 const [controller]=useState(()=>createClubYearReportController({
  source:club.mode==='live'?createClubYearReportLiveSource(member):createClubYearReportDemoSource(member.id,()=>{
   const value=context.read();return {me:value.club.me,positions:value.club.data.positions,members:value.club.data.members,history:value.social.history,honours:value.social.honours,ready:value.social.ready&&!value.club.loading};
  }),
  current:identity,today:()=>context.read().club.today,transport:clubYearReportTransport,
 }));
 const state=useSyncExternalStore(controller.subscribe,controller.snapshot,controller.snapshot);
 const [year,setYear]=useState(()=>String(initialYear??Number(club.today.slice(0,4))));const selected=useRef(year);
 const [entryLimit,setEntryLimit]=useState(20);const [honourLimit,setHonourLimit]=useState(20);
 const [foreground,setForeground]=useState(true);const [accountChanged,setAccountChanged]=useState(false);
 useLayoutEffect(()=>{context.update(club,social);},[club,social,context]);
 useLayoutEffect(()=>{
  if(club.mode!=='live')return()=>{authority.invalidate();controller.cancel();};
  const {data}=supabase().auth.onAuthStateChange((_event,session)=>{
   authority.session(session?.user.id??null);
   if(session?.user.id!==member.id){controller.cancel();setAccountChanged(true);}
  });
  return()=>{data.subscription.unsubscribe();authority.invalidate();controller.cancel();};
 },[authority,club.mode,controller,member.id]);
 const load=useCallback(async()=>{
  const chosen=clubYearReportYear(selected.current,context.read().club.today);
  if(chosen!==null){setEntryLimit(20);setHonourLimit(20);await controller.load(chosen);}
 },[controller,context]);
 useFocusEffect(useCallback(()=>{
  void load();const subscription=AppState.addEventListener('change',next=>{
   setForeground(next==='active');
   if(controller.snapshot().phase==='sharing')return;
   if(next==='active')void load();else controller.cancel();
  });
  return()=>{subscription.remove();controller.cancel();};
 },[controller,load]));
 const busy=state.phase==='loading'||state.phase==='exporting'||state.phase==='sharing';
 const validYear=clubYearReportYear(year,club.today)!==null;const report=state.report;
 if(accountChanged)return <Screen><Notice>Your account changed. Leave this screen and open the report again.</Notice></Screen>;
 if(!foreground)return <Screen><Small>Return to the app to view the Club year report.</Small></Screen>;
 return <Screen onRefresh={async()=>{if(!busy)await load();}}>
  <Body>Choose a calendar year to review its recorded stories and honours.</Body>
  <Field label="Year" value={year} keyboardType="number-pad" maxLength={4} editable={!busy} hint={`2019 to ${club.today.slice(0,4)}`} error={!validYear?'Choose a year from 2019 through the current year.':null} onChangeText={value=>{selected.current=value;setYear(value);controller.cancel();}}/>
  <Button label={report?'Refresh preview':'Preview year'} kind={report?'secondary':'primary'} busy={state.phase==='loading'} disabled={busy||!validYear} onPress={()=>void load()}/>
  {validYear?<Button label="Illustrated yearbook" icon="images-outline" kind="secondary" disabled={busy} onPress={()=>{const chosen=clubYearReportYear(selected.current,context.read().club.today);if(chosen!==null)onIllustrate(chosen);}}/>:null}
  {state.phase==='loading'?<Notice title="Preparing preview">Reading this year’s current history entries and honours…</Notice>:null}
  {state.error?<Notice tone="danger">{state.error}</Notice>:null}
  {state.message?<Notice>{state.message}</Notice>:null}
  {report?<>
   <H2>{report.year} report</H2>
   <Body>{report.entries.length} history {report.entries.length===1?'entry':'entries'} · {report.honours.length} {report.honours.length===1?'honour':'honours'}</Body>
   <Small>Preview prepared {formatAuDate(report.preparedOn)}</Small>
   <Notice title="Choose who gets a copy">{`${CLUB_YEAR_REPORT_SCOPE} Review the recorded stories and notes before sharing.`}</Notice>
   <Button label={Platform.OS==='web'?'Print / save PDF':'Share PDF'} icon={Platform.OS==='web'?'print-outline':'share-outline'} busy={state.phase==='exporting'||state.phase==='sharing'} disabled={busy} onPress={()=>void controller.export()}/>
   <Small>{Platform.OS==='web'?'Opens the browser’s print window. Choose Save as PDF if offered.':'Opens your phone’s share sheet. The temporary app copy is removed afterwards.'}</Small>
   <H2>History</H2>
   {!report.entries.length?<Small>No history entries recorded for {report.year}. This does not mean nothing happened.</Small>:null}
   {report.entries.slice(0,entryLimit).map(entry=><Card key={entry.id}><Small>{entry.date}</Small><Label>{entry.title}</Label>{entry.story?<Body selectable>{entry.story}</Body>:null}{entry.recordedBy?<Small>Recorded by {entry.recordedBy}</Small>:null}</Card>)}
   {report.entries.length>entryLimit?<><Small>Showing {entryLimit} of {report.entries.length}. The PDF includes every entry.</Small><Button label="Show more history" kind="secondary" onPress={()=>setEntryLimit(n=>n+20)}/></>:null}
   <H2>Honours</H2>
   {!report.honours.length?<Small>No honours recorded for {report.year}.</Small>:null}
   {report.honours.slice(0,honourLimit).map(honour=><Card key={honour.id}><Label>{honour.honour}</Label><Body>{honour.recipient}</Body>{honour.note?<Body selectable>{honour.note}</Body>:null}{honour.recordedBy?<Small>Recorded by {honour.recordedBy}</Small>:null}</Card>)}
   {report.honours.length>honourLimit?<><Small>Showing {honourLimit} of {report.honours.length}. The PDF includes every honour.</Small><Button label="Show more honours" kind="secondary" onPress={()=>setHonourLimit(n=>n+20)}/></>:null}
   <Small>Dates retain the recorded day, month or year. This report covers these records, not everything that happened in the club.</Small>
  </>:<Small>{CLUB_YEAR_REPORT_SCOPE}</Small>}
 </Screen>;
}
