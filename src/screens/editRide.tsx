// Rides made in the app: the form for making a ride or changing one, used by the people who run a
// ride's crew (the chapter's board or ride committee, or the NEC). Calendar rides are changed in the
// calendar. The rules and words are in src/domain/newRide.ts; the database applies the same ones.

import { primaryRideCategory, rideLabels, toggleRideLabel } from '../domain/rideLabels';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { formatAuDate, parseAuDate, typeDate, weekday } from '../domain/dates';
import { RIDE_CATEGORIES, RIDE_CATEGORY_LABEL } from '../domain/labels';
import {
  CALENDAR_RIDE, DATE_HINT, isAppRide, managesCategory, MAX_RIDE_LOCATION, MAX_RIDE_NOTES, MAX_RIDE_TITLE, readRideTime, RIDE_END, RIDE_START,
  rideEnd, rideStart, saveRideProblem, TIME_HINT, type RideInput,
} from '../domain/newRide';
import { melbourneHhmm } from '../domain/business';
import { lastDay, melbourneDate } from '../domain/rides';
import { legsOf, linkableRides, nextLegDraft, setLegsProblem, tripAfterSave } from '../domain/rideLegs';
import { typeTime } from '../domain/ridePlan';
import { repeatRideDraft, repeatRideProblem, repeatSourceProblem, type RepeatRideAttempt, type RepeatRideSource } from '../domain/repeatRide';
import { RepeatRideLoader, RepeatRideReview, RepeatedStops } from './repeatRide';
import { createRepeatSession, createRepeatSubmission, reviewedRepeat, type RepeatRideSession } from './repeatRideUi';
import type { RideCategory } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius, space } from '../theme';
import { useToast } from '../ui/Toast';
import { Button, Card, ConfirmButton, Field, Label, ListRow, Notice, Screen, Small, Toggle } from '../ui/primitives';

const nowIso = () => new Date().toISOString();

/** Runs a save with a busy flag and its refusal on screen. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>, after?: () => void) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await action();
      setBusy(false);
      after?.();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function EditRideScreen(props: RootScreen<'EditRide'>) {
  const repeatOf = props.route.params?.repeatOf;
  if (repeatOf) {
    if (props.route.params?.rideId || props.route.params?.nextLegOf) return <Screen><Notice tone="warn">Open Do this again from the original ride.</Notice></Screen>;
    return <RepeatRideEditor key={repeatOf} {...props} sourceId={repeatOf} />;
  }
  return <EditRideForm {...props} />;
}

/** The request survives source loading and authority presentation changes for this mounted screen. */
function RepeatRideEditor(props: RootScreen<'EditRide'> & { sourceId: string }) {
  const { me } = useClub();
  const [session] = useState(() => createRepeatSession(me?.id ?? null, props.sourceId));
  return <RepeatRideLoader rideId={props.sourceId}>{source => <EditRideForm {...props} repeatSource={source} repeatSession={session} />}</RepeatRideLoader>;
}

function EditRideForm({ route: nav, navigation, repeatSource, repeatSession }: RootScreen<'EditRide'> & { repeatSource?: RepeatRideSource; repeatSession?: RepeatRideSession }) {
  const { me, data, saveRide, setRideLegs, repeatRide, refresh } = useClub();
  const toast = useToast();
  const rideId = nav.params?.rideId;
  const ride = rideId ? data.rides.find((r) => r.id === rideId) : undefined;
  // Start the next leg: a new ride filled in from the trip it follows, linked as its next leg on save.
  const nextLegOf = !rideId ? nav.params?.nextLegOf : undefined;
  const draft = nextLegOf && data.rides.some((r) => r.id === nextLegOf) ? nextLegDraft(nextLegOf, data) : null;
  const repeated = repeatSource ? repeatRideDraft(repeatSource) : null;
  const allowed = RIDE_CATEGORIES.filter((c) => managesCategory(me, c, data));
  const ownSlug = data.chapters.find((c) => c.id === me?.chapterId)?.slug;
  const firstCategory: RideCategory =
    repeated?.category ?? (draft && allowed.includes(draft.category) ? draft.category : null) ?? allowed.find((c) => c === ownSlug) ?? allowed[0] ?? 'club';

  const [title, setTitle] = useState(ride?.title ?? repeated?.title ?? draft?.title ?? '');
  const [allDay, setAllDay] = useState(ride?.allDay ?? false);
  const [dateText, setDateText] = useState(ride ? formatAuDate(melbourneDate(ride.startsAt)) : draft?.dateIso ? formatAuDate(draft.dateIso) : '');
  const [timeText, setTimeText] = useState(ride && !ride.allDay ? melbourneHhmm(ride.startsAt) : '');
  const [hasEnd, setHasEnd] = useState(!!ride?.endsAt);
  const [endDateText, setEndDateText] = useState(ride?.endsAt ? formatAuDate(ride.allDay ? lastDay(ride) : melbourneDate(ride.endsAt)) : '');
  const [endTimeText, setEndTimeText] = useState(ride?.endsAt && !ride.allDay ? melbourneHhmm(ride.endsAt) : '');
  const [labels, setLabels] = useState<RideCategory[]>(ride ? rideLabels(ride) : repeated?.labels ?? draft?.labels ?? [firstCategory]);
  const category = primaryRideCategory(labels) ?? firstCategory;
  const [guestsWelcome, setGuestsWelcome] = useState(ride?.guestsWelcome ?? repeated?.guestsWelcome ?? draft?.guestsWelcome ?? false);
  const [location, setLocation] = useState(ride?.location ?? repeated?.location ?? '');
  const [notes, setNotes] = useState(ride?.notes ?? repeated?.notes ?? '');
  const [website, setWebsite] = useState(ride?.website ?? repeated?.website ?? true);
  const [copyRoute, setCopyRoute] = useState(false);
  const [copyStops, setCopyStops] = useState(false);
  const [review, setReview] = useState<RepeatRideAttempt | null>(() => repeatSession?.submission.state.attempt ?? null);
  const [submission] = useState(() => repeatSession?.submission ?? createRepeatSubmission());
  const [repeatBusy, setRepeatBusy] = useState(false);
  const { busy, error, setError, run } = useAction();
  const savedRideId = submission.state.savedId;
  const repeatProblem = repeatSource && repeatSession ? repeatSession.accessProblem(me, repeatSource, data) : null;
  useEffect(() => {
    const savedRide = savedRideId ? data.rides.find(r => r.id === savedRideId) : undefined;
    if (savedRide && !repeatProblem && repeatSourceProblem(me, savedRide, data) === null) navigation.replace('RideDetail', { rideId: savedRide.id });
  }, [savedRideId, repeatProblem, me, data, navigation]);

  // Keep hooks, review and the submission session mounted while access is absent. No private draft is rendered.
  if (repeatProblem) return <Screen><Notice tone="warn">{repeatProblem}</Notice>
    <Small>This draft stays on this screen. If creation has started, its request is kept until access is restored.</Small></Screen>;
  if (!me) return null;
  if (rideId && !ride) {
    return (
      <Screen>
        <Notice tone="warn" title="Ride not found">It may have come off the club calendar.</Notice>
      </Screen>
    );
  }
  if (ride && !isAppRide(ride)) {
    return (
      <Screen>
        <Notice tone="warn" title="From the club calendar">{CALENDAR_RIDE}</Notice>
      </Screen>
    );
  }

  const set = <T,>(fn: (v: T) => void) => (v: T) => { setError(null); fn(v); };
  const dateTyped = dateText.trim();
  const dateIso = dateTyped ? parseAuDate(dateTyped) : null;
  const dateError = dateTyped.length >= 10 && !dateIso ? DATE_HINT : null;
  const timeTyped = timeText.trim();
  const time = timeTyped ? readRideTime(timeTyped) : null;
  const timeError = !allDay && timeTyped.length >= 4 && !time ? TIME_HINT : null;
  const endDateTyped = endDateText.trim();
  const endDateIso = endDateTyped ? parseAuDate(endDateTyped) : null;
  const endDateError = hasEnd && endDateTyped.length >= 10 && !endDateIso ? DATE_HINT : null;
  const endTimeTyped = endTimeText.trim();
  const endTime = endTimeTyped ? readRideTime(endTimeTyped) : null;
  const endTimeError = hasEnd && !allDay && endTimeTyped.length >= 4 && !endTime ? TIME_HINT : null;

  const input = (): RideInput => {
    if (!dateIso || (!allDay && !time)) throw new Error(RIDE_START);
    const startsAt = rideStart(dateIso, time, allDay);
    if (!startsAt) throw new Error(RIDE_START);
    let endsAt: string | null = null;
    if (hasEnd) {
      // A half-typed end is refused, never saved as no end; an all-day end on an earlier day too.
      if (!endDateIso || (!allDay && !endTime)) throw new Error(RIDE_END);
      if (allDay && endDateIso < dateIso) throw new Error(RIDE_END);
      endsAt = rideEnd(endDateIso, endTime, allDay);
      if (!endsAt) throw new Error(RIDE_END);
    }
    return { title, startsAt, endsAt, allDay, category, labels, guestsWelcome, location, notes, website };
  };

  const save = () =>
    run(async () => {
      const built = input();
      const problem = saveRideProblem(me, ride, built, data, nowIso());
      if (problem) throw new Error(problem);
      const id = await saveRide(built, ride?.id);
      if (!ride && nextLegOf) {
        // Saved; linking it is a second step, so a refusal there still opens the new ride, and says so.
        try {
          await setRideLegs(tripAfterSave(nextLegOf, id, data));
        } catch (e) {
          toast(`The ride is saved, but it isn’t linked as the next leg: ${(e as Error).message}`);
        }
      }
      if (!ride) navigation.replace('RideDetail', { rideId: id });
    }, () => { if (ride) navigation.goBack(); });

  const reviewDraft = () => {
    if (!repeatSource) return;
    setError(null);
    try {
      const built = input();
      const choices = { routeId: copyRoute ? repeatSource.routeId : null, copyStops, planUpdatedAt: copyStops ? repeatSource.planUpdatedAt : null };
      const problem = repeatRideProblem(me, repeatSource, built, choices, data, nowIso());
      if (problem) throw new Error(problem);
      setReview(reviewedRepeat(repeatSource, built, choices));
    } catch (e) { setError((e as Error).message); }
  };
  const createRepeated = async () => {
    if (!review || repeatBusy || submission.state.busy) return;
    setRepeatBusy(true); setError(null);
    try {
      const id = await submission.submit(review, repeatRide);
      if (id) await refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setRepeatBusy(false); }
  };
  if (repeatSource && review) return <RepeatRideReview source={repeatSource} attempt={review}
    busy={repeatBusy} uncertain={submission.state.uncertain} savedId={savedRideId} error={error}
    onCreate={() => void createRepeated()} onEdit={() => { setReview(null); setError(null); }} />;

  return (
    <Screen key="draft">
      {repeatSource ? <Notice title={`New ride from ${repeatSource.ride.title}`}>
        Set a new date and time, then review the details. The original ride stays as it is. Leaving this screen discards this draft.
      </Notice> : null}
      {draft && nextLegOf ? (
        <Notice title={`Leg ${draft.legNo}`}>
          {`Once saved, this ride becomes leg ${draft.legNo}, after ${draft.after}. Check the date and set the start time.`}
        </Notice>
      ) : null}
      <Card>
        <Field
          label="Title"
          value={title}
          onChangeText={set(setTitle)}
          placeholder="West breakfast run"
          maxLength={MAX_RIDE_TITLE + 20}
          hint={`3 to ${MAX_RIDE_TITLE} characters.`}
        />
        <Field
          label="Date"
          value={dateText}
          onChangeText={(t) => { setError(null); setDateText(typeDate(t)); }}
          placeholder="DD/MM/YYYY"
          inputMode="numeric"
          maxLength={10}
          error={dateError}
          hint="Today or later."
        />
        <Toggle label="All day" value={allDay} onChange={set(setAllDay)} />
        {allDay ? null : (
          <Field
            label="Start time"
            value={timeText}
            onChangeText={(t) => { setError(null); setTimeText(typeTime(t)); }}
            placeholder="09:30"
            inputMode="numeric"
            keyboardType="number-pad"
            maxLength={5}
            error={timeError}
            hint="24-hour, Melbourne time."
          />
        )}
        <Toggle label={allDay ? 'Ends on another day' : 'Has an end time'} value={hasEnd} onChange={set(setHasEnd)} />
        {hasEnd ? (
          <View style={styles.pair}>
            <View style={styles.half}>
              <Field
                label={allDay ? 'Last day' : 'End date'}
                value={endDateText}
                onChangeText={(t) => { setError(null); setEndDateText(typeDate(t)); }}
                placeholder="DD/MM/YYYY"
                inputMode="numeric"
                maxLength={10}
                error={endDateError}
              />
            </View>
            {allDay ? null : (
              <View style={styles.half}>
                <Field
                  label="End time"
                  value={endTimeText}
                  onChangeText={(t) => { setError(null); setEndTimeText(typeTime(t)); }}
                  placeholder="13:00"
                  inputMode="numeric"
                  keyboardType="number-pad"
                  maxLength={5}
                  error={endTimeError}
                />
              </View>
            )}
          </View>
        ) : null}
        <View style={{ gap: space.sm }}>
          <Label>Host chapter and ride labels</Label>
          <Small>Choose one host chapter and any labels that apply. Whole club shows the ride to both chapters. Supported means we’re supporting another club’s event.</Small>
          <View style={styles.labels}>
            {allowed.map(label => {
              const selected = labels.includes(label);
              return (
                <Pressable key={label} accessibilityRole="checkbox" accessibilityState={{ checked: selected }} aria-checked={selected}
                  onPress={() => { setError(null); setLabels(current => toggleRideLabel(current, label)); }}
                  style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && !selected && { backgroundColor: colors.steelHi }]}>
                  <Text style={[styles.choiceText, selected && { color: colors.bone }]}>{label === 'club' ? 'Whole club' : RIDE_CATEGORY_LABEL[label]}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <Toggle label="Guests welcome" description="Non-members are welcome. Ride sign-in and safety requirements still apply."
          value={guestsWelcome} onChange={set(setGuestsWelcome)} />
        <Field
          label="Meeting place"
          value={location}
          onChangeText={set(setLocation)}
          placeholder="Caltex Laverton North"
          maxLength={MAX_RIDE_LOCATION + 20}
          hint={`Optional. ${MAX_RIDE_LOCATION} characters at most. Opens in maps from the ride.`}
        />
        <Field
          label="Notes"
          value={notes}
          onChangeText={set(setNotes)}
          multiline
          placeholder="KSU 8:30. Breakfast at Daylesford, home by lunch."
          hint={repeatSource ? `Check old dates and instructions before reusing these notes. ${MAX_RIDE_NOTES} characters at most. Members only.` : `Optional. ${MAX_RIDE_NOTES} characters at most. Members only.`}
        />
        <Toggle
          label="Show on the website"
          description="The site shows the title, when, host, meeting place and guest welcome. Notes stay in the app."
          value={website}
          onChange={set(setWebsite)}
        />
      </Card>
      {repeatSource ? <Card>
        <Label>Route and planned stops</Label>
        {repeatSource.route && !repeatSource.route.archivedAt ? <Toggle label="Use this route" description={repeatSource.route.name} value={copyRoute} onChange={set(setCopyRoute)} /> :
          <Small>{repeatSource.route?.archivedAt ? `${repeatSource.route.name} has been archived. Choose a current route after creating the ride.` : repeatSource.routeId ? 'The old route is unavailable. Choose a route after creating the ride.' : 'This ride has no route to reuse.'}</Small>}
        {repeatSource.stops.length ? <>
          <Toggle label="Copy planned stops" description={`${repeatSource.stops.length} planned ${repeatSource.stops.length === 1 ? 'stop' : 'stops'}. Times start blank.`} value={copyStops} onChange={set(setCopyStops)} />
          {copyStops ? <RepeatedStops source={repeatSource} /> : null}
        </> : <Small>No planned stops to copy.</Small>}
      </Card> : null}
      <View accessibilityLiveRegion="polite" role="alert">
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
      <Button label={repeatSource ? 'Review new ride' : ride ? 'Save changes' : 'Create ride'} icon="checkmark" busy={busy} onPress={repeatSource ? reviewDraft : save} />
      {ride ? null : <Small style={{ textAlign: 'center' }}>{repeatSource ? 'Nothing is created until you review and choose Create ride.' : 'Members see it in Rides straight away. Those who asked for new-ride alerts hear about it.'}</Small>}
    </Screen>
  );
}

/** Rides ridden in legs: tick the rides that make up the trip; they're numbered in start order. */
export function RideLegsScreen({ route: nav, navigation }: RootScreen<'RideLegs'>) {
  const { me, data, setRideLegs } = useClub();
  const rideId = nav.params.rideId;
  const now = nowIso();
  const choices = linkableRides(me, rideId, data, now);
  const current = legsOf(rideId, data);
  const [picked, setPicked] = useState<string[]>(current ? current.map((r) => r.id) : [rideId]);
  const { busy, error, setError, run } = useAction();
  if (!me) return null;
  const toggle = (id: string) => {
    setError(null);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  // Numbered in start order, the way riders ride them.
  const ordered = choices.filter((r) => picked.includes(r.id)).map((r) => r.id);
  const save = (ids: string[]) =>
    run(async () => {
      const problem = setLegsProblem(me, ids, data, now);
      if (problem) throw new Error(problem);
      await setRideLegs(ids);
    }, () => navigation.goBack());
  return (
    <Screen>
      <Small>Tick the rides that make up the trip. They’re numbered by when they start. Each leg keeps its own route, crew, chat and ride comms.</Small>
      <Card style={{ padding: 0, gap: 0 }}>
        {choices.map((r, i) => {
          const day = melbourneDate(r.startsAt);
          const on = picked.includes(r.id);
          const no = ordered.indexOf(r.id);
          return (
            <ListRow
              key={r.id}
              checked={on}
              left={<Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? colors.redText : colors.boneMute} />}
              last={i === choices.length - 1}
              title={r.title}
              subtitle={`${on && ordered.length >= 2 ? `Leg ${no + 1} · ` : ''}${weekday(day)} ${formatAuDate(day)}${r.allDay ? '' : ` · ${melbourneHhmm(r.startsAt)}`}`}
              onPress={() => toggle(r.id)}
            />
          );
        })}
      </Card>
      <View accessibilityLiveRegion="polite" role="alert">
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
      <Button
        label={ordered.length >= 2 ? `Save ${ordered.length} legs` : 'Tick two or more rides'}
        icon="checkmark"
        busy={busy}
        disabled={ordered.length < 2}
        onPress={() => save(ordered)}
      />
      {current ? (
        <ConfirmButton
          label="Unlink the legs"
          confirmLabel="Yes, unlink them"
          confirmNote="The rides stay as they are; they just stop being one trip."
          kind="quiet"
          disabled={busy}
          onConfirm={() =>
            run(async () => {
              // One ride out at a time; the trip ends when one is left.
              for (const leg of current.slice(0, -1)) await setRideLegs([leg.id]);
            }, () => navigation.goBack())
          }
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: space.md },
  half: { flex: 1 },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  choice: { minHeight: 48, paddingHorizontal: space.md, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.steel, justifyContent: 'center' },
  choiceSelected: { backgroundColor: colors.red, borderColor: colors.redBright },
  choiceText: { fontFamily: fonts.stencil, fontSize: 15, letterSpacing: 0.4, color: colors.boneDim },
});
