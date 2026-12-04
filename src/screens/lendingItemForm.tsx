import React, { useState } from 'react';
import { useClub } from '../data/clubContext';
import { useLending, useLendingSubmission } from '../data/lending/LendingProvider';
import { itemProblem, LENDING_CATEGORIES, type LendingItemInput, type LendingItemView } from '../domain/lending';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Choices, ConfirmButton, Field, H2, Notice, Screen, Small, Stack } from '../ui/primitives';
import { LendingGate, LendingPending, LendingReadMessage, useLendingAction } from './lendingBits';
import { useLendingRead, useLendingRetainedSource } from './lendingHooks';
import { LENDING_CATEGORY_LABEL } from './lendingUi';

export function EditLendingItemScreen(props:RootScreen<'EditLendingItem'>) {
  const {actor}=useLending();return <Editor key={`${actor}:${props.route.params.id??'new'}`} {...props}/>;
}
function Editor({route,navigation}:RootScreen<'EditLendingItem'>) {
  const id=route.params.id;const read=useLendingRead(`edit:${id??'new'}`,api=>id?api.getItem(id):Promise.resolve(null));
  const {me}=useClub();const {allowed}=useLending();const item=useLendingRetainedSource(read);const ready=allowed&&!read.loading&&!read.error;
  return <Screen>{allowed?<><LendingPending/><LendingReadMessage {...read} missing={!!id&&!read.data}/></>:<LendingGate>{null}</LendingGate>}
    {(!id||item?.ownerId===me?.id)?<ItemForm item={item} ready={ready} navigation={navigation}/>:null}
    {ready&&read.data&&read.data.ownerId!==me?.id?<Notice>Only the owner can edit this item.</Notice>:null}
  </Screen>;
}
function ItemForm({item,navigation,ready=true}:{item:LendingItemView|null;ready?:boolean;navigation:RootScreen<'EditLendingItem'>['navigation']}) {
  const {me,data,today}=useClub();const state=useLendingSubmission();const {run,error}=useLendingAction();const [attempted,setAttempted]=useState(false);
  const [input,setInput]=useState<LendingItemInput>(()=>item?{category:item.category,title:item.title,description:item.description,area:item.area,audienceChapterId:item.audienceChapterId,state:item.state}:
    {category:'tools',title:'',description:'',area:'',audienceChapterId:me!.chapterId,state:'paused'});
  const [baseRevision,setBaseRevision]=useState(item?.revision??null);const changed=baseRevision!==(item?.revision??null);
  const field=<K extends keyof LendingItemInput>(key:K,value:LendingItemInput[K])=>setInput(old=>({...old,[key]:value}));
  const problem=itemProblem({me,members:data.members,authIds:data.members.map(m=>m.id),today,blocks:[],reports:[]},input,item??undefined);
  const locked=['saving','uncertain','complete'].includes(state.phase);
  if(!ready)return null;
  if(item?.state==='archived'||item?.takenDownAt)return <Notice>This item is archived or taken down and cannot be edited.</Notice>;
  if(locked)return <Small>The saved or pending action above holds the submitted details. Check it before starting another change.</Small>;
  return <Stack><H2>{item?'Edit item':'Offer an item'}</H2><Body>One item or a complete kit you own. A kit travels and returns together.</Body>
    {changed&&item?<><Notice>This item changed while you were editing. Review the current record before making another change.</Notice><ConfirmButton label="Review current record" confirmLabel="Replace my draft" confirmNote="This replaces your unsubmitted changes with the current item details." onConfirm={()=>{setInput({category:item.category,title:item.title,description:item.description,area:item.area,audienceChapterId:item.audienceChapterId,state:item.state});setBaseRevision(item.revision);setAttempted(false);}}/></>:null}
    <Field label="Item name" value={input.title} onChangeText={v=>field('title',v)} maxLength={80} placeholder="e.g. Torque wrench and socket kit"/>
    <Choices minChoiceHeight={48} label="Category" options={LENDING_CATEGORIES.map(value=>({value,label:LENDING_CATEGORY_LABEL[value]}))} value={input.category} onChange={v=>field('category',v)}/>
    <Field label="Description (optional)" hint="What is included and anything a borrower should know. Keep collection addresses and private details out of the catalogue." value={input.description} onChangeText={v=>field('description',v)} maxLength={1000} multiline/>
    <Field label="General area (optional)" hint="Suburb or town only, not a street address." value={input.area} onChangeText={v=>field('area',v)} maxLength={60}/>
    <Choices minChoiceHeight={48} label="Who can see the offer?" options={[{value:'chapter',label:'My chapter'},{value:'club',label:'Whole club'}]} value={input.audienceChapterId?'chapter':'club'} onChange={v=>field('audienceChapterId',v==='chapter'?me!.chapterId:null)}/>
    {!item?<Choices minChoiceHeight={48} label="Availability" options={[{value:'paused',label:'Keep paused'},{value:'listed',label:'List as available'}]} value={input.state as 'paused'|'listed'} onChange={v=>field('state',v)}/>:<Small>Use the item’s availability controls to pause or archive it. Settle any accepted or current loan before changing its description.</Small>}
    {attempted&&problem||error?<Notice tone="danger">{error??problem}</Notice>:null}
    <Button label={item?'Save changes':'Save item'} disabled={changed} onPress={()=>{setAttempted(true);if(!problem&&!changed)void run(item?{operation:'update_item',itemId:item.id,expectedRevision:baseRevision!,input:{...input}}:{operation:'create_item',input:{...input}});}}/>
    {me?.postingRulesAcceptedOn===null?<Button label="Read and agree to the rules" kind="secondary" onPress={()=>navigation.navigate('PostingRulesGate')}/>:null}
    <Small>Member-only catalogue. No website listing, payment or future reservation is created.</Small>
  </Stack>;
}
