import React, {useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {AppState, Platform} from 'react-native';
import {chosenReminderCapabilities} from '../domain/chosenReminders';
import {useClub} from './clubContext';
import {ChosenLiveDirectory, ChosenReminderSource, ChosenRemindersDemoContext, useChosenReminderSource, type ReminderSource} from './chosenRemindersContext';
import {createChosenRemindersApi} from './chosenRemindersApi';
import {SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL} from './config';
import {DemoHomeSafeLifetime, LiveHomeSafeLifetime} from './homeSafeLifetime';
import {observeGalleryWindowFocus} from './galleryList';
import {appMode, liveDataOn} from './reviewMode';
import {accountAuthStorage, supabase} from './supabase';

const noop = () => () => {};
const zero = () => 0;
const noDirectory = () => null;
export function useChosenReminders() {
  const value = useChosenReminderSource();
  if (!value) throw Error('Personal reminders need a current club source.');
  return value;
}
export function ChosenRemindersProvider({children}: {children: React.ReactNode}) {
  const club = useClub();
  const demo = useContext(DemoHomeSafeLifetime), live = useContext(LiveHomeSafeLifetime);
  const store = useContext(ChosenRemindersDemoContext);
  const directory = useContext(ChosenLiveDirectory);
  const fresh = useSyncExternalStore(directory?.subscribe ?? noop,directory?.get ?? noDirectory);
  const {me, isDemo} = club, owner = me?.id;
  const lifetime = isDemo ? demo : live;
  const identity = useSyncExternalStore(lifetime?.subscribeIdentity ?? noop, lifetime?.identityRevision ?? zero);
  const [visibility] = useState(() => ({generation:0, ended:false}));
  const [generation,setGeneration] = useState(0);
  const windowFocus = useMemo(() => Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null, []);
  const foreground = () => AppState.currentState === 'active' && (windowFocus?.focused() ?? true);
  useLayoutEffect(() => {
    const retire = () => { setGeneration(++visibility.generation); };
    const mode = appMode.onSwitch(() => { visibility.ended = true; retire(); });
    const state = AppState.addEventListener('change', retire);
    const focus = windowFocus?.subscribe(retire);
    return () => { mode(); state.remove(); focus?.(); };
  }, [visibility,windowFocus]);
  const stale = !!(club.loadError || club.refreshError || club.savedAt);
  const member = isDemo ? me : fresh?.member?.id === owner ? fresh?.member ?? null : null;
  const access = chosenReminderCapabilities(member, !!owner);
  const problem = club.loading ? 'Loading your club account…' : stale ? 'Reconnect and refresh your club data to check personal reminders.' :
    !isDemo && !fresh?.current() ? 'Waiting for current club data…' : !foreground() ? 'Return to Rustnuts to check your reminders.' :
    !access.service || club.needsApplication ? 'Personal reminders are unavailable for this account.' : null;
  const sessionRevision = !owner || isDemo ? identity : accountAuthStorage().sessionIdentity.revision();
  const sessionKey = JSON.stringify([isDemo, owner, sessionRevision]);
  const key = JSON.stringify([sessionKey, identity, generation, fresh?.generation, problem, access.borrowed, member?.postingRulesAcceptedOn]);
  const source = useMemo<ReminderSource & {activate(value:boolean):void}>(() => {
    const session = lifetime?.captureSessionIdentity(), sameIdentity = lifetime?.captureIdentity();
    const sameOwner = owner && (isDemo ? demo?.capturePersona(owner) : accountAuthStorage().sessionIdentity.capture(owner));
    const readMember = () => isDemo ? demo?.currentMember(me) ?? null : fresh?.current() ? live?.currentRecipient(fresh.member ?? undefined) ?? null : null;
    const active = {value:true};
    const current = () => active.value && !problem && !visibility.ended && visibility.generation === generation &&
      isDemo !== liveDataOn() && !!owner && !!sameOwner && sameOwner() && !!session?.() && !!sameIdentity?.() &&
      !!lifetime?.owns(owner) && foreground() && chosenReminderCapabilities(readMember(),true).service;
    return {key,sessionKey,problem,borrowed:access.borrowed,demo:isDemo,current,activate(value) { active.value = value; },
      bind(screenCurrent) {
        const guard = () => { if (!current() || !screenCurrent()) throw Error('Open your current reminder settings again.'); };
        guard();
        if (isDemo && store && owner) return store.bind({memberId:owner,guard,readActor:()=>({member:readMember(),hasAuth:true})});
        if (isDemo || !owner) throw Error('Personal reminders are unavailable.');
        return createChosenRemindersApi({url:SUPABASE_URL,key:SUPABASE_PUBLISHABLE_KEY,memberId:owner,guard,
          auth:supabase().auth,storage:accountAuthStorage()});
      }};
    // A new directory object with the same relevant fields keeps the displayed command and its authority.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lifetime, store, demo, live, visibility, windowFocus]);
  useLayoutEffect(() => {
    source.activate(true);
    return () => { source.activate(false); };
  }, [source]);
  return <ChosenReminderSource.Provider value={source}>{children}</ChosenReminderSource.Provider>;
}
