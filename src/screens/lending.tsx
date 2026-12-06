import React, { useState } from 'react';
import { View } from 'react-native';
import { useClub } from '../data/clubContext';
import { useLending, useLendingSubmission } from '../data/lending/LendingProvider';
import { ReminderEntryLink } from '../data/chosenRemindersContext';
import { defaultLendingDue, lendingDueProblem, LENDING_CONSENT, LENDING_REMOVE_COPY, terminalLoan, type LendingItemView, type LendingLoanView, type LoanAction } from '../domain/lending';
import { formatAuDate, parseAuDate, typeDate } from '../domain/dates';
import { melbourneDateShown, melbourneTime } from '../domain/rides';
import { displayName } from '../domain/profile';
import { postingRulesProblem } from '../domain/postingRules';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Card, Choices, ConfirmButton, Field, H2, KeyValue, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { ReportBox } from '../ui/ReportBox';
import { lendingActionLabel, lendingItemStatus, LENDING_CATEGORY_LABEL, loanWords, loanReturnReminder, primaryLoanAction } from './lendingUi';
import { colors, space } from '../theme';
import { useLendingRead, useLendingRetainedSource } from './lendingHooks';
import { LendingGate, LendingPaging, LendingPending, LendingReadMessage, LendingContact, useLendingAction } from './lendingBits';
import { LendingDateItem } from './lendingReservations';

export function LendingLibraryScreen(props:RootScreen<'LendingLibrary'>) {
  const {actor,mode}=useLending();return <LendingGate><Library key={JSON.stringify([mode,actor])} {...props}/></LendingGate>;
}
function Library({navigation}:RootScreen<'LendingLibrary'>) {
  const [scope,setScope]=useState<'available'|'mine'>('available');const [cursors,setCursors]=useState<(string|null)[]>([null]);
  const query={scope,cursor:cursors.at(-1),limit:30};const read=useLendingRead(JSON.stringify(query),api=>api.listItems(query));
  return <Screen onRefresh={read.refresh}>
    <H2>Borrow gear</H2><Body>A member’s tool, trailer or camping kit. Ask first, agree the condition, and record when it comes back.</Body>
    <Button label="Choose dates" kind="secondary" onPress={()=>navigation.navigate('LendingDates')}/>
    <Button label="My borrowing & lending" kind="secondary" onPress={()=>navigation.navigate('MyLoans')}/>
    <LendingPending/>
    <Choices minChoiceHeight={48} label="Show" options={[{value:'available',label:'Available'},{value:'mine',label:'My items'}]} value={scope} onChange={v=>{setScope(v);setCursors([null]);}}/>
    {scope==='mine'?<Button label="Offer an item" onPress={()=>navigation.navigate('EditLendingItem',{})}/>:null}
    <LendingReadMessage {...read}/>
    {!read.loading&&!read.error&&read.data?.items.length===0?<Notice>{scope==='mine'?'No items yet. Offer one item or a complete kit you own.':'No gear available to you right now. Check back later or ask in Requests and offers.'}</Notice>:null}
    {read.data?.items.length?<Card style={{padding:0,gap:0}}>{read.data.items.map((item,index)=><ListRow key={item.id} lines="all" title={item.title}
      subtitle={`${LENDING_CATEGORY_LABEL[item.category]}${item.area?` · ${item.area}`:''}\n${lendingItemStatus(item)}`} onPress={()=>navigation.navigate('LendingItem',{id:item.id})} last={index===read.data!.items.length-1}/>)}</Card>:null}
    {read.data?<LendingPaging next={read.data.nextCursor} cursors={cursors} setCursors={setCursors}/>:null}
  </Screen>;
}
export function MyLoansScreen(props:RootScreen<'MyLoans'>) {const {actor,mode}=useLending();return <LendingGate><MyLoans key={JSON.stringify([mode,actor])} {...props}/></LendingGate>;}
function MyLoans({navigation}:RootScreen<'MyLoans'>) {
  const {today}=useClub();
  const [scope,setScope]=useState<'current'|'history'>('current');const [cursors,setCursors]=useState<(string|null)[]>([null]);
  const query={scope,cursor:cursors.at(-1),limit:30};const read=useLendingRead(JSON.stringify(query),api=>api.listMyLoans(query));
  return <Screen onRefresh={read.refresh}><H2>My borrowing & lending</H2><Small>Your requests, items lent out and private return records.</Small><LendingPending/>
    <Button label="Date reservations" kind="secondary" onPress={()=>navigation.navigate('MyLendingReservations')}/>
      <ReminderEntryLink>{current => <Button label="Personal reminders" kind="secondary" onPress={() => {
        if (current() && navigation.isFocused()) navigation.navigate('ChosenReminders', {entry:'direct'});
      }}/>}</ReminderEntryLink>
    <Choices minChoiceHeight={48} options={[{value:'current',label:'Current'},{value:'history',label:'History'}]} value={scope} onChange={v=>{setScope(v);setCursors([null]);}}/>
    <LendingReadMessage {...read}/>
    {!read.loading&&!read.error&&!read.data?.items.length?<Notice>{scope==='current'?'No current requests or loans.':'No loan history to show.'}</Notice>:null}
    {read.data?.items.length?<Card style={{padding:0,gap:0}}>{read.data.items.map((loan,index)=>{
      const reminder=loanReturnReminder(loan,today);
      return <ListRow key={loan.id} lines="all" title={loan.terms?.title??loan.itemTitle}
        subtitle={<Stack gap={space.xs}>
          <Small>{loan.role==='owner'?'Lending':'Borrowing'} · {loanWords(loan).status}</Small>
          <Small>Return by {formatAuDate(loan.dueOn)}</Small>
          {reminder?<Small style={{color:reminder.tone==='danger'?colors.danger:reminder.tone==='warn'?colors.warn:colors.boneDim}}>{reminder.text}</Small>:null}
        </Stack>} onPress={()=>navigation.navigate('LendingLoan',{id:loan.id})} last={index===read.data!.items.length-1}/>;
    })}</Card>:null}
    {read.data?<LendingPaging next={read.data.nextCursor} cursors={cursors} setCursors={setCursors}/>:null}
  </Screen>;
}
export function LendingItemScreen(props:RootScreen<'LendingItem'>) {
  const {actor,mode}=useLending();
  const {id,dates}=props.route.params;
  return dates?<LendingDateItem key={JSON.stringify([props.route.key,id,dates.pickupOn,dates.dueOn])} id={id} dates={dates} navigation={props.navigation}/>:
    <Item key={JSON.stringify([mode,actor,id])} {...props}/>;
}
function Item({route,navigation}:RootScreen<'LendingItem'>) {
  const read=useLendingRead(`item:${route.params.id}`,api=>api.getItem(route.params.id));
  const {allowed}=useLending();const item=useLendingRetainedSource(read);
  return <Screen onRefresh={read.refresh}>{allowed?<><LendingPending/><LendingReadMessage {...read} missing={!read.data}/></>:<LendingGate>{null}</LendingGate>}{item?<ItemContent item={item} ready={allowed&&!read.loading&&!read.error} navigation={navigation}/>:null}</Screen>;
}
function ItemContent({item,navigation,ready=true}:{item:LendingItemView;ready?:boolean;navigation:RootScreen<'LendingItem'>['navigation']}) {
  const {decisionDay,decisionInstant}=useLending();
  const {me,data}=useClub();const mine=item.ownerId===me?.id;const state=useLendingSubmission();const locked=['saving','uncertain','complete'].includes(state.phase);
  const {run,error}=useLendingAction();const owner=data.members.find(m=>m.id===item.ownerId);
  const [due,setDue]=useState(()=>formatAuDate(defaultLendingDue(decisionInstant().at)));
  const parsed=parseAuDate(due);const [consent,setConsent]=useState<'yes'|'no'>('no');
  const [baseRevision,setBaseRevision]=useState(item.revision);const changed=baseRevision!==item.revision;
  const rules=postingRulesProblem(me);
  const dueError=due.trim() ? lendingDueProblem(parsed,decisionDay) : 'Enter a return date in DD/MM/YYYY format.';
  const canRequest=!changed && consent==='yes' && !dueError && !rules;
  if(!ready)return null;
  return <>
    <Card><H2>{item.title}</H2><Body strong>{lendingItemStatus(item)}</Body><KeyValue label="Category" value={LENDING_CATEGORY_LABEL[item.category]}/>
      {item.description?<Body selectable>{item.description}</Body>:null}{item.area?<KeyValue label="Area" value={item.area}/>:null}
      <KeyValue label="Owner" value={owner?displayName(owner):'Member'}/><KeyValue label="Visible to" value={item.audienceChapterId?data.chapters.find(c=>c.id===item.audienceChapterId)?.name??'Chapter':'Whole club'}/>
    </Card>
    {error?<Notice tone="danger">{error}</Notice>:null}
    {mine?<Stack><Button label="View my requests & loans" kind="secondary" onPress={()=>navigation.navigate('MyLoans')}/>
      {item.state!=='archived'&&!item.takenDownAt?<>
        <Button label="Edit item details" kind="secondary" disabled={locked} onPress={()=>navigation.navigate('EditLendingItem',{id:item.id})}/>
        {item.state==='listed'?<Button label="Pause new requests" kind="secondary" disabled={locked} onPress={()=>void run({operation:'set_item_state',itemId:item.id,expectedRevision:item.revision,input:{state:'paused'}})}/>:
          <Button label="List as available" disabled={locked||!!rules} onPress={()=>void run({operation:'set_item_state',itemId:item.id,expectedRevision:item.revision,input:{state:'listed'}})}/>}
        <Small>Pausing stops new requests. An agreed collection can still go ahead. Archive cancels uncollected arrangements; a current loan remains on record.</Small>
        <ConfirmButton label="Archive item" confirmLabel="Yes, archive item" confirmNote="This cannot be relisted. Current loans still need to be settled." disabled={locked} onConfirm={()=>void run({operation:'set_item_state',itemId:item.id,expectedRevision:item.revision,input:{state:'archived'}})}/>
      </>:<Notice>This item cannot be listed again. Current custody and your private records remain in My borrowing & lending.</Notice>}
    </Stack>:<>
      {item.available&&!locked?<Stack><H2>Ask to borrow</H2><Small>The owner must accept. Collection is arranged separately; no future booking is made here.</Small>
        {changed?<><Notice>The item changed while you were preparing this request. Review its current details before agreeing again.</Notice><ConfirmButton label="Review current record" confirmLabel="Review these details" confirmNote="Your proposed return date stays. Read the current item details, then agree again." onConfirm={()=>{setConsent('no');setBaseRevision(item.revision);}}/></>:null}
        <Field label="Return by" error={dueError} accessibilityHint={dueError ?? 'Enter today or a later date, day, month and four-digit year.'} hint="DD/MM/YYYY · today or a future date" value={due} onChangeText={v=>setDue(typeDate(v))} keyboardType="number-pad" maxLength={10}/>
        <Body>{LENDING_CONSENT}</Body><Choices minChoiceHeight={48} label="Keep a private loan record?" value={consent} options={[{value:'no',label:'Not yet'},{value:'yes',label:'I understand'}]} onChange={setConsent}/>
        <View accessibilityLiveRegion="polite" aria-live="polite">
          {consent==='no' ? <Small>Choose “I understand” to agree to the private loan record.</Small> : null}
        </View>
        <Button label="Request to borrow" disabled={!canRequest} onPress={()=>{
          if(!canRequest || !parsed || lendingDueProblem(parsed,decisionInstant().day))return;
          void run({operation:'request_loan',itemId:item.id,input:{dueOn:parsed,expectedItemRevision:baseRevision}});
        }}/>
      </Stack>:!item.available?<Notice>Already accepted or on loan. A cancellation before handover can release it. After handover, the owner must confirm receipt and list it again.</Notice>:null}
      {owner?<LendingContact key={owner.id} id={owner.id} name={displayName(owner)}/>:null}
      <ReportBox key={`${me?.id}:${item.id}`} kind="lending_item" targetId={item.id} authorId={item.ownerId}/>
    </>}
    {rules?<><Notice>{rules}</Notice><Button label="Read and agree to the rules" kind="secondary" onPress={()=>navigation.navigate('PostingRulesGate')}/></>:null}
  </>;
}
export function LendingLoanScreen(props:RootScreen<'LendingLoan'>) {const {actor,mode}=useLending();return <Loan key={JSON.stringify([mode,actor,props.route.params.id])} {...props}/>;}
function Loan({route}:RootScreen<'LendingLoan'>) {
  const read=useLendingRead(`loan:${route.params.id}`,api=>api.getLoan(route.params.id));
  const {allowed}=useLending();const loan=useLendingRetainedSource(read);
  const pickup=useLendingRead(`loan pickup:${route.params.id}`,api=>api.getReservation(route.params.id),
    {enabled:!!read.data?.handedOverAt});
  const planned=pickup.data?.kind==='loan'&&pickup.data.loanId===route.params.id&&pickup.data.dueOn===loan?.dueOn
    ?pickup.data.pickupOn:undefined;
  return <Screen onRefresh={()=>{void pickup.refresh();return read.refresh();}}>
    {allowed?<><LendingPending/><LendingReadMessage {...read} missing={!read.data}/></>:<LendingGate>{null}</LendingGate>}
    {loan?<LoanContent loan={loan} ready={allowed&&!read.loading&&!read.error} plannedPickup={planned}/>:null}
  </Screen>;
}
function LoanContent({loan,ready=true,plannedPickup}:{loan:LendingLoanView;ready?:boolean;plannedPickup?:string}) {
  const {me}=useClub();const state=useLendingSubmission();const {run,error}=useLendingAction();const [note,setNote]=useState('');const words=loanWords(loan);
  const [baseRevision,setBaseRevision]=useState(loan.revision);const changed=baseRevision!==loan.revision;
  const primary=primaryLoanAction(loan);const takesNote=primary&&['accept','claim_return','confirm_return'].includes(primary);const locked=['saving','uncertain','complete'].includes(state.phase);
  const act=(action:LoanAction)=>{if(!changed)return run({operation:action,loanId:loan.id,expectedRevision:baseRevision,input:['accept','claim_return','confirm_return'].includes(action)?{conditionNote:note}:{}});};
  const confirmNote=(action:LoanAction)=>action==='remove_my_history'?terminalLoan(loan)?LENDING_REMOVE_COPY:'The owner’s account is gone. Return remains unconfirmed. This removes your view and notes without recording an owner-confirmed return.':action==='handover'?'Only confirm after physically giving the complete item to the borrower.':action==='confirm_return'?'Only confirm once the complete item is physically back. A listed or paused item will be paused; an archived or taken-down item stays unavailable.':action==='cancel'?'Cancel this collection before handover. No physical return is recorded.':undefined;
  if(!ready)return null;
  return <>
    <Card><H2>{loan.terms?.title??loan.itemTitle}</H2><Body strong>{words.status}</Body><KeyValue label={loan.role==='owner'?'Borrower':'Owner'} value={loan.counterparty?.name??'Other participant'}/>
      {plannedPickup&&loan.handedOverAt?<><KeyValue label="Planned pickup" value={formatAuDate(plannedPickup)}/>
        <KeyValue label="Handed over" value={melbourneDateShown(loan.handedOverAt)+' · '+melbourneTime(loan.handedOverAt)}/></>:null}
      <KeyValue label="Return by" value={formatAuDate(loan.dueOn)}/><Body>{words.next}</Body>
      {loan.visibility==='settlement'?<Notice>Only settlement details are available. The other participant’s profile and private notes are hidden. Collection cannot proceed here.</Notice>:null}
      {loan.endedReason?<Small>{loan.endedReason}</Small>:null}
    </Card>
    {loan.terms?<Stack><H2>Agreed item</H2><Body strong>{loan.terms.title}</Body>{loan.terms.description?<Body>{loan.terms.description}</Body>:null}<Small>{LENDING_CATEGORY_LABEL[loan.terms.category]}{loan.terms.area?` · ${loan.terms.area}`:''}</Small></Stack>:null}
    {loan.acceptedCondition?<Stack><H2>Owner’s collection condition</H2><Body selectable>{loan.acceptedCondition}</Body></Stack>:null}
    {loan.returnCondition?<Stack><H2>Borrower’s return note</H2><Body selectable>{loan.returnCondition}</Body></Stack>:null}
    {loan.receiptCondition?<Stack><H2>Owner’s receipt note</H2><Body selectable>{loan.receiptCondition}</Body></Stack>:null}
    {loan.state==='reserved'&&!loan.acceptedCondition&&loan.visibility==='participant'?<Small>No collection condition note was recorded.</Small>:null}
    {error?<Notice tone="danger">{error}</Notice>:null}
    {!locked?<Stack>
      {changed?<><Notice>This loan changed while you were preparing an update. Review the current record before continuing.</Notice><ConfirmButton label="Review current record" confirmLabel="Review and clear my note" confirmNote="This clears your unsubmitted condition note. Check the current state and details before choosing the next action." onConfirm={()=>{setNote('');setBaseRevision(loan.revision);}}/></>:null}
      {takesNote?<Field label={primary==='accept'?'Condition before collection (optional)':primary==='claim_return'?'Condition when returned (optional)':'Condition received back (optional)'} hint="Visible only in the permitted private loan record. No addresses or contact details." value={note} onChangeText={setNote} multiline maxLength={500}/>:null}
      {primary==='acknowledge'?<Body>By choosing Agree to collect, you accept the item details, owner’s condition note and return date shown above. This does not record a handover.</Body>:null}
      {primary==='accept'?<Small>Accepting holds this item for this borrower. They must agree to the condition before you can record handover.</Small>:null}
      {primary?<ConfirmButton kind="primary" label={lendingActionLabel(primary,loan)} confirmLabel={lendingActionLabel(primary,loan)} confirmNote={confirmNote(primary)??(primary==='claim_return'?'The owner still needs to confirm receipt.':primary==='accept'?LENDING_CONSENT:'Confirm the item, condition and return date above.')} disabled={changed||!!note.trim()&&!!postingRulesProblem(me)} onConfirm={()=>void act(primary)}/>:null}
      {loan.actions.filter(a=>a!==primary).map(action=><ConfirmButton key={action} label={lendingActionLabel(action,loan)} confirmLabel={`Yes, ${lendingActionLabel(action,loan).toLowerCase()}`} confirmNote={confirmNote(action)} disabled={changed} onConfirm={()=>void act(action)}/>)}
      {note.trim()&&postingRulesProblem(me)?<Notice>{postingRulesProblem(me)}</Notice>:null}
    </Stack>:null}
    {loan.counterparty?<LendingContact key={loan.counterparty.id} {...loan.counterparty}/>:null}
  </>;
}
