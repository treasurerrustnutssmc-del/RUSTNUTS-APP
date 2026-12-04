import React, {useCallback, useLayoutEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Platform, View} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import type {Category, ChoiceChange, ChoiceSnapshot} from '../domain/chosenReminders';
import {chosenReminderEntry} from '../domain/notifications';
import {useChosenReminders} from '../data/chosenRemindersProvider';
import type {ReminderSource} from '../data/chosenRemindersContext';
import type {RootScreen} from '../navigation/types';
import {Body, Button, Card, H2, Notice, Screen, Small} from '../ui/primitives';

const changed = 'Your choices changed. Check them before making another change.';
const labels: Record<Category,string> = {service:'Service tasks due today',borrowed:'Borrowed gear due back today'};
type SettingsView = {
  phase:'loading'|'ready'|'unavailable'|'error'|'saving'|'uncertain'|'retry';
  snapshot?:ChoiceSnapshot; command?:ChoiceChange; message?:string;
};
export function ChosenRemindersScreen({navigation,route}: RootScreen<'ChosenReminders'>) {
  const source = useChosenReminders();
  const entry = chosenReminderEntry(route.params);
  return <SettingsEntry key={JSON.stringify([route.key,source.sessionKey,entry])} source={source} entry={entry} navigation={navigation}/>;
}
type SettingsNavigation = RootScreen<'ChosenReminders'>['navigation'];
function createRecovery() {
  let command: ChoiceChange | undefined;
  return {
    get: () => command,
    remember(value:ChoiceChange | undefined) { command = value; },
  };
}
function SettingsEntry({source,entry,navigation}:{
  source:ReminderSource; entry:ReturnType<typeof chosenReminderEntry>; navigation:SettingsNavigation;
}) {
  // Only the unresolved intent survives a directory refresh. A snapshot and its callbacks never do.
  const [pending] = useState(createRecovery);
  const focused = useIsFocused();
  if (source.problem || !focused || !source.current())
    return <Screen><Notice>{source.problem ?? 'Open personal reminders again to check your choices.'}</Notice></Screen>;
  const direct = () => { if (focused && navigation.isFocused() && source.current()) navigation.navigate('ChosenReminders',{entry:'direct'}); };
  if (entry.entry === 'invalid') return <Unavailable direct={direct}/>;
  const openKey = entry.entry === 'key' ? entry.openKey : null;
  return <Settings key={source.key} source={source} openKey={openKey} navigation={navigation} direct={direct} pending={pending}/>;
}
function Unavailable({direct}:{direct:()=>void}) {
  const present = useRef(false);
  useLayoutEffect(() => { present.current = true; return () => {present.current = false;}; },[]);
  return <Screen><Notice>This reminder is no longer available.</Notice>
    <Button label="Open my reminder settings" kind="secondary" onPress={()=>{if (present.current) direct();}}/></Screen>;
}
function Settings({source,openKey,navigation,direct,pending}:{
  source:ReminderSource; openKey:string|null; navigation:SettingsNavigation; direct:()=>void; pending:ReturnType<typeof createRecovery>;
}) {
  const [view,setView] = useState<SettingsView>({phase:'loading'});
  const latest = useRef(view), lifetime = useRef({generation:0,mounted:false});
  const show = useCallback((next:SettingsView) => { latest.current=next; setView(next); },[]);
  const current = useCallback((generation:number) => lifetime.current.mounted && generation === lifetime.current.generation &&
    navigation.isFocused() && source.current(),[navigation,source]);
  const read = useCallback(async() => {
    const command = pending.get();
    const generation = ++lifetime.current.generation;
    const valid = () => current(generation);
    if (!valid()) return;
    show({phase:'loading',command});
    try {
      const data = await source.bind(valid).read(openKey);
      if (!valid()) return;
      if (data.tap === 'unavailable') {show({phase:'unavailable'});return;}
      if (command && command.expectedEpoch === data.consentEpoch && command.expectedRevision === data.revision) {
        const direction = command.enabled ? 'on' : 'off';
        const category = labels[command.category].toLowerCase();
        show({phase:'retry',snapshot:data,command,message:`Your change is still unconfirmed. Retry turning ${direction} reminders for ${category}.`});
      } else {
        pending.remember(undefined);
        show({phase:'ready',snapshot:data,message:command ? changed : undefined});
      }
    } catch (error) {
      if (valid()) show({phase:command?'uncertain':'error',command,message:command ? 'Couldn’t confirm the change.' :
        error instanceof Error && error.message.includes('next update') ? error.message : 'Couldn’t check your reminders. Check your connection and try again.'});
    }
  },[current,openKey,source,show,pending]);
  useLayoutEffect(() => {
    const scope = lifetime.current;
    scope.mounted = true;
    const at = scope.generation;
    queueMicrotask(() => { if (current(at)) void read(); });
    let blurred = false;
    const blur = navigation.addListener('blur', () => { blurred = true; scope.generation++; show({phase:'loading'}); });
    const focus = navigation.addListener('focus', () => { if (blurred) {blurred = false; void read();} });
    return () => { scope.mounted = false; scope.generation++; blur(); focus(); };
  },[read,navigation,show,current]);
  const save = async(command:ChoiceChange) => {
    if (latest.current !== view || !current(lifetime.current.generation) || !['ready','retry'].includes(view.phase)) return;
    const generation = ++lifetime.current.generation;
    const valid = () => current(generation);
    pending.remember(command);
    show({phase:'saving',snapshot:view.snapshot});
    try {
      const reply = await source.bind(valid).set(command);
      if (!valid()) return;
      pending.remember(undefined);
      const message = reply.outcome === 'conflict' ? changed : 'Choice saved.';
      show({phase:'ready',snapshot:reply.snapshot,message});
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
    } catch {
      if (valid()) show({phase:'uncertain',command,message:'Couldn’t confirm the change.'});
    }
  };
  const act = (action:()=>void) => {if (latest.current === view && current(lifetime.current.generation)) action();};
  if (view.phase === 'unavailable') return <Unavailable direct={()=>act(direct)}/>;
  const snapshot = view.snapshot;
  return <Screen>
    {view.message ? <View accessibilityLiveRegion="polite" aria-live="polite"><Notice>{view.message}</Notice></View> : null}
    {view.phase === 'loading' ? <Small>Checking your reminder choices…</Small> : null}
    {view.phase === 'saving' ? <Small>Saving your choice…</Small> : null}
    {view.phase === 'error' || view.phase === 'uncertain' ? <Button label="Check again" kind="secondary" onPress={()=>act(()=>void read())}/> : null}
    {view.phase === 'retry' && view.command ? <Button label="Retry the same choice" onPress={()=>act(()=>void save(view.command!))}/> : null}
    {snapshot ? <>
      {openKey !== null ? <Body>Open a list to check what’s due today.</Body> : <>
        <Body>Choose what to check around 9 am Melbourne time. If something is due, Rustnuts can try once that day to notify your account, using up to five of its registered phones.</Body>
        <Small>Only items dated today count.</Small>
      </>}
      {(source.borrowed ? ['service','borrowed'] as const : ['service'] as const).map(category => <Card key={category}>
        <H2>{labels[category]}</H2>
        <Body>{snapshot[category] ? 'On' : 'Off'}</Body>
        {openKey === null ? <Button label={snapshot[category] ? 'Turn off' : 'Turn on'}
          accessibilityLabel={labels[category]+(snapshot[category] ? ', on. Turn off' : ', off. Turn on')}
          style={{minHeight:48}} kind="secondary" disabled={view.phase !== 'ready'}
          onPress={()=>act(()=>void save({category,enabled:!snapshot[category],expectedEpoch:snapshot.consentEpoch,expectedRevision:snapshot.revision}))}/> : null}
        {view.phase === 'ready' ? <Button label={category === 'service' ? 'Open service reminders' : 'Open my borrowing & lending'} kind="quiet"
          onPress={()=>act(()=>navigation.navigate(category === 'service' ? 'ServiceReminders' : 'MyLoans'))}/> : null}
      </Card>)}
      {openKey !== null ? <Button label="Open my reminder settings" kind="secondary" onPress={()=>act(direct)}/> : null}
      {source.demo ? <Small>These choices apply to this demo session. The demo sends no phone notifications.</Small> : <>
        {snapshot.delivery === 'held' ? <Notice>Choices can be saved. Phone delivery hasn’t started.</Notice> : null}
        <Small>{Platform.OS === 'web' ? 'This browser can save choices for your registered phones.' : 'To receive reminders, allow notifications for Rustnuts in your phone settings.'}</Small>
      </>}
    </> : null}
  </Screen>;
}
