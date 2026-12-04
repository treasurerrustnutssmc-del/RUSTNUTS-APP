import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform, View } from 'react-native';
import { observeGalleryWindowFocus } from '../data/galleryList';
import { DemoHomeSafeLifetime } from '../data/homeSafeLifetime';
import { OfficerPracticeContext, type OfficerPracticeFocus, type OfficerPracticeScenario } from '../data/officerPractice';
import { melbourneDateShown } from '../domain/rides';
import { ruleLine } from '../domain/votes';
import type { RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Card, H1, Notice, Screen, SectionTitle, Stack } from '../ui/primitives';

const exercises = [
  { key: 'meeting', label: 'Practise a meeting' },
  { key: 'election', label: 'Open a seat vote' },
  { key: 'event', label: 'Prepare an event' },
] as const;
const noSubscription = () => () => {};
const zero = () => 0;
const windowFocus = Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null;
type ResetPrompt = Readonly<{ focus: OfficerPracticeFocus; stamp: NonNullable<ReturnType<OfficerPracticeFocus['read']>>['stamp'] }>;

export function OfficerPracticeScreen({ navigation }: RootScreen<'OfficerPractice'>) {
  const practice = useContext(OfficerPracticeContext);
  const lifetime = useContext(DemoHomeSafeLifetime);
  const personaRevision = useSyncExternalStore(lifetime?.subscribeIdentity ?? noSubscription, lifetime?.identityRevision ?? zero);
  useSyncExternalStore(practice?.subscribe ?? noSubscription, practice?.version ?? zero);
  const [focus, setFocus] = useState<OfficerPracticeFocus | null>(null);
  const view = focus?.read() ?? null;
  const restoreFocus = useRef<(() => void) | null>(null);
  const leavingFocus = useRef<OfficerPracticeFocus | null>(null);
  const currentPrompt = useRef<ResetPrompt | null>(null);
  const [confirmation, setConfirmation] = useState<ResetPrompt | null>(null);
  const [, checkTime] = useState(0);
  const available = practice?.available() === true;

  useFocusEffect(useCallback(() => {
    if (!available || !practice || !lifetime) return;
    let present = true;
    let session: OfficerPracticeFocus | null = null;
    const visible = () => present && windowFocus?.focused() !== false && navigation.isFocused() && AppState.currentState === 'active' &&
      lifetime.identityRevision() === personaRevision;
    const sync = () => {
      if (!visible()) {
        session?.detach();
        session = null;
      } else if (!session || (session !== leavingFocus.current && !session.read())) {
        session = practice.prepareFocus()?.(visible) ?? null;
      }
      setFocus(session);
    };
    restoreFocus.current = sync;
    const state = AppState.addEventListener('change', sync);
    const offWindow = windowFocus?.subscribe(sync);
    sync();
    return () => {
      present = false;
      if (restoreFocus.current === sync) restoreFocus.current = null;
      state.remove(); offWindow?.();
      session?.detach();
      setFocus(current => current === session ? null : current);
    };
  }, [available, lifetime, navigation, personaRevision, practice]));

  const focusRetired = focus !== null && view === null;
  useEffect(() => {
    // The accepted store may retire the lease while role loss and restoration share one render.
    if (focusRetired) restoreFocus.current?.();
  }, [focusRetired]);

  const remaining = view?.progress?.millisecondsLeft;
  useEffect(() => {
    if (remaining == null) return;
    const timer = setTimeout(() => checkTime(value => value + 1), remaining);
    return () => clearTimeout(timer);
  }, [remaining]);

  if (!practice) return <Screen><Notice title="Practice is available in the fictional demo" /></Screen>;
  if (!available) return <Screen><H1>Officer practice</H1><Body>Choose National in the Demo strip to practise as Rusty.</Body></Screen>;

  const choose = (scenario: OfficerPracticeScenario) => { if (view) focus?.apply(view.stamp, { choose: scenario }); };
  const advance = () => { if (view) focus?.apply(view.stamp, 'step'); };
  const prompt = confirmation && confirmation.focus === focus && confirmation.stamp === view?.stamp ? confirmation : null;
  const dismissPrompt = (shown: ResetPrompt) => {
    if (currentPrompt.current !== shown || shown.focus.read()?.stamp !== shown.stamp) return false;
    currentPrompt.current = null;
    setConfirmation(null);
    return true;
  };
  const selected = exercises.find(exercise => exercise.key === view?.scenario);
  const progress = view?.progress;
  const vote = progress?.vote;
  const waitingForVoter = vote?.electorIds.some(id => !vote.votedIds.includes(id));

  return (
    <Screen>
      <Stack gap={space.xs}>
        <H1>Officer practice</H1>
        <Body>Fictional club · Rusty, National</Body>
      </Stack>
      {view && selected && progress ? (
        <Card>
          <SectionTitle title={selected.label} />
          <View accessibilityLiveRegion="polite" aria-live="polite">
            <Stack gap={space.xs}>
              {view.scenario === 'meeting' && (progress.meeting ? <>
                <Body strong>Meeting scheduled</Body>
                <Body>West board · {melbourneDateShown(progress.meeting.startsAt)}</Body>
                <Body>Agenda · Plan volunteer day</Body>
                {progress.action ? <Body strong>Action assigned to Torque</Body> : null}
                {progress.action ? <Body>Book the meeting room</Body> : null}
              </> : !progress.changed ? <Body>Put “Plan volunteer day” on the West board meeting agenda.</Body> : null)}
              {view.scenario === 'election' && (vote ? <>
                <Body strong>{waitingForVoter ? 'Vote open. The eligible chapter voter still needs to vote.' : 'Vote open.'}</Body>
                <Body>Torque · National Secretary</Body>
                <Body>{ruleLine(vote)}</Body>
                <Body>Closes {melbourneDateShown(vote.closesAt)}</Body>
                <Body>{progress.ballotProblem ?? 'Rusty is eligible to cast a ballot.'}</Body>
              </> : !progress.changed ? <Body>Open a secret NEC vote for Torque to stand for National Secretary.</Body> : null)}
              {view.scenario === 'event' && (progress.ride ? <>
                <Body strong>Unpublished West event created</Body>
                <Body>{melbourneDateShown(progress.ride.startsAt)}</Body>
                {progress.crew ? <Body strong>Spanner assigned as Tail Gunner</Body> : null}
                {progress.crew ? <Body>Going response recorded.</Body> : null}
              </> : !progress.changed ? <Body>Create a West volunteer day with website publication off.</Body> : null)}
            </Stack>
          </View>
          {progress.changed ? <Notice title="The practice records changed">Start again to continue.</Notice> : null}
          {view.error && !progress.changed ? <Notice title="Couldn’t complete this step">{view.error}</Notice> : null}
          {!progress.complete && !progress.changed ? <Button label={view.scenario === 'meeting'
            ? progress.meeting ? 'Assign action to Torque' : 'Schedule a West board meeting'
            : view.scenario === 'election' ? 'Open National Secretary vote'
              : progress.ride ? 'Assign Spanner as Tail Gunner' : 'Create unpublished West event'} onPress={advance} /> : null}
        </Card>
      ) : null}
      {view && !selected ? <Body>Choose an exercise to practise with fictional records.</Body> : null}
      {view && selected && prompt ? (
        <Stack gap={space.sm}>
          <View accessibilityLiveRegion="polite" aria-live="polite"><Body strong>Only this fictional exercise’s records will be cleared.</Body></View>
          <Button label="Clear and start again" kind="danger" onPress={() => {
            if (dismissPrompt(prompt)) prompt.focus.apply(prompt.stamp, 'reset');
          }} />
          <Button label="Cancel" kind="quiet" onPress={() => { dismissPrompt(prompt); }} />
        </Stack>
      ) : view && selected ? <Button label="Start again" kind="secondary" onPress={() => {
        if (!focus || focus.read()?.stamp !== view.stamp || currentPrompt.current?.stamp === view.stamp) return;
        const shown = { focus, stamp: view.stamp };
        currentPrompt.current = shown;
        setConfirmation(shown);
      }} /> : null}
      {view ? <Stack gap={space.sm}>
        {selected ? <SectionTitle title="Change exercise" /> : null}
        {exercises.filter(exercise => exercise !== selected).map(exercise => (
          <Button key={exercise.key} label={exercise.label} kind="secondary" onPress={() => choose(exercise.key)} />
        ))}
        <Button label="Leave practice" kind="quiet" onPress={() => {
          if (!focus || focus.read()?.stamp !== view.stamp) return;
          leavingFocus.current = focus;
          if (focus.apply(view.stamp, 'leave')) navigation.goBack();
          else leavingFocus.current = null;
        }} />
      </Stack> : null}
    </Screen>
  );
}
