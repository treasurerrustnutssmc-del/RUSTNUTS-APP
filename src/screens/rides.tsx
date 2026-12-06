// The ride calendar: the club website's rides by month, filtered by colour, and one ride with
// Going / Maybe / Can't make it, its route and its crew. Rides come from the calendar sync, or are made in the
// app by the people who run them (src/screens/editRide.tsx); only app rides change here.

import { rideLabelText } from '../domain/rideLabels';
import { RecentRideIncidents } from './rideIncidents';
import { PastParticipationDesks } from './participationDesk';
import { repeatSourceProblem } from '../domain/repeatRide';
import { canPrepareRide } from '../domain/ridePreparation';
import { rideDaySheetAllowed } from '../domain/rideDaySheet';
import { canRecordRideIncident } from '../domain/rideIncidents';
import React, { useId, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { briefingOf, editBriefingProblem, hazardSummary, moreLabel, readCount, readCountLine, readState } from '../domain/briefings';
import { homeSafeOwnerProblem } from '../domain/homeSafe';
import { formatAuDate, weekday } from '../domain/dates';
import { placeSearchUrl } from '../domain/rideMap';
import { canVolunteer, crewChangeProblem, crewRows, leaveProblem, managesRide, showsCrewNeeded, spotOf } from '../domain/crew';
import type { CrewRowSlot } from '../domain/crew';
import { RIDE_CATEGORIES, RIDE_CATEGORY_LABEL, ROLE_LABEL, ROLE_SHORT, RSVP_LABEL } from '../domain/labels';
import { displayName, initials, memberName } from '../domain/profile';
import { libraryFor, rideRouteProblem, routeOf } from '../domain/routes';
import { mustSignFirst, roadRulesStatus, showsRoadRulesNudge, signToGoText } from '../domain/roadRules'; // Road Rules
import { RIDE_BUS_BUSY, busChipLabel, busChipTone, busForRide, busOverRide, busRowLine, canBookBus } from '../domain/bus'; // Rusty Bus
import {
  calendarFreshness,
  defaultCategories,
  lastDay,
  melbourneDate,
  melbourneTime,
  nextRide,
  rsvpCounts,
  rsvpProblem,
  rsvpToast,
  upcomingByMonth,
} from '../domain/rides';
import type { ClubData, CrewRole, Member, Ride, RideCall, RideCategory, RsvpAnswer } from '../domain/types';
import { rideColourLegend } from '../domain/glossary';
import { RIDE_TOOLS } from '../domain/ridesLayout';
import { quickAnswerReason } from '../domain/quickAnswer';
import { useToast } from '../ui/Toast';
import { useSavedFilters } from '../data/savedFilters';
import { isConnectionProblem } from '../data/friendlyError';
import { COLOUR_NOTE_TEXT, colourNote } from '../domain/savedFilters';
import { activeCall, callTitle } from '../domain/rideCalls'; // Ride planning extras
import type { RootScreen, TabScreen } from '../navigation/types';
// Lane E: live ride
import { LiveRideCard, useHomeLiveRide } from './liveRide';
// Lane E: share
import { ShareRideButton } from './shareRide';
import { HubSection, RideCallBanner, RidePlanSection, SwapSection } from './ridePlanning'; // Ride planning extras
import { CharitySection } from './charity'; // Charity ride sign-ups
import { isCharityRide } from '../domain/charity'; // Charity ride sign-ups
import { callOffProblem, isAppRide, managesAnyCategory, putBackProblem, RIDE_OVER, saveRideProblem, takeOverProblem } from '../domain/newRide';
import { legLabel, legsOf, linkableRides } from '../domain/rideLegs'; // Rides ridden in legs
// Stage 3 (lane B): ride chat and wall
import { RideChatRows } from './chat';
import { colors, fonts, radius, rideColors, space, type } from '../theme';
import { RideCheckinCard } from './checkin'; // Stage 4
import { Big4Card } from './attendance'; // Attendance rules and Big 4 rides
import { big4GoingProblem, isBig4 } from '../domain/big4';
import { isApprovedMember, isFamily } from '../domain/access';
import { RideWeatherSection, useRideWeatherChip } from './rideWeather'; // Ride weather
import {
  Avatar,
  Body,
  Button,
  Card,
  Chip,
  ConfirmButton,
  Disclosure,
  H1,
  IconBadge,
  Ionicons,
  ListRow,
  Notice,
  Row,
  Screen,
  SectionTitle,
  Small,
  Stack,
  type IconName,
} from '../ui/primitives';
import { ChapterChip, FollowRoutePanel, RouteFacts, StopList } from '../ui/RouteBits';
import { RideMap } from '../ui/RideMap';
import { canReplay } from '../domain/rideReplay'; // Ride replay
import { OtherClubsRow, RideInvitesSection } from './invites'; // Invites to and from other clubs
import { useEquipmentEntry } from './clubAssets';

/** "7:30 am", "All day", or "All day, to 31/01/2027". */
function startLabel(ride: Ride): string {
  if (!ride.allDay) return melbourneTime(ride.startsAt);
  const last = lastDay(ride);
  return last > melbourneDate(ride.startsAt) ? `All day, to ${formatAuDate(last)}` : 'All day';
}

/** "7:30 am – 12:00 pm", or the end's date too when it finishes on another day. */
export function timeRange(ride: Ride): string {
  if (ride.allDay || !ride.endsAt) return startLabel(ride);
  const sameDay = melbourneDate(ride.endsAt) === melbourneDate(ride.startsAt);
  const end = sameDay ? melbourneTime(ride.endsAt) : `${formatAuDate(melbourneDate(ride.endsAt))} ${melbourneTime(ride.endsAt)}`;
  return `${melbourneTime(ride.startsAt)} – ${end}`;
}

const ANSWER_ICON: Record<RsvpAnswer, IconName> = { going: 'checkmark-circle', maybe: 'help-circle', no: 'close-circle' };
const ANSWER_TONE = { going: 'ok', maybe: 'warn', no: 'steel' } as const;

/** A category colour chip, in the website's colours. */
export function RideChip({ category, labels }: { category: RideCategory; labels?: RideCategory[] | null }) {
  const c = rideColors[category];
  return (
    <View style={[styles.rideChip, { backgroundColor: c.bg, borderColor: c.bg }]}>
      <Text style={[styles.chipText, { color: c.fg }]}>{rideLabelText({ category, labels })}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Rides tab
// ---------------------------------------------------------------------------

export function RidesScreen({ navigation }: TabScreen<'Rides'>) {
  const { me, data, today, isDemo, refresh } = useClub();
  const canOpenEquipment = useEquipmentEntry();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(true);
  const saved = useSavedFilters();
  if (!me) return null;
  const usual = defaultCategories(me, data.chapters);
  const categories = saved.filters.rideColours ?? usual;
  const note = colourNote(categories, usual);
  const activeLabels = RIDE_CATEGORIES.filter(c => categories.includes(c)).map(c => RIDE_CATEGORY_LABEL[c]);
  const colourSummary = activeLabels.length ? activeLabels.join(', ') : 'No colours selected';
  const months = upcomingByMonth(data.rides, categories, today);
  const filteredEmpty = months.length === 0 && upcomingByMonth(data.rides, RIDE_CATEGORIES, today).length > 0;
  const canRestoreUsual = filteredEmpty && note !== null && upcomingByMonth(data.rides, usual, today).length > 0;
  const freshness = isDemo ? null : calendarFreshness(data.ridesSyncedAt ?? null, data.rides.length > 0, new Date().toISOString());
  const saveColours = (rideColours: RideCategory[]) => saved.save({ rideColours });
  const toggle = (c: RideCategory) => {
    saveColours(categories.includes(c) ? categories.filter(current => current !== c) : [...categories, c]);
  };
  const colourControls = (
    <Stack>
      <SectionTitle title="Show rides by colour" />
      <View style={styles.filters} accessibilityLabel="Colour buttons">
        {RIDE_CATEGORIES.map((c) => {
          const on = categories.includes(c);
          const col = rideColors[c];
          return (
            <Pressable
              key={c}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={`${RIDE_CATEGORY_LABEL[c]} rides`}
              onPress={() => toggle(c)}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.filter,
                on ? { backgroundColor: col.bg, borderColor: col.bg } : (pressed || hovered) && { backgroundColor: colors.steel },
              ]}
            >
              {on ? (
                <Ionicons name="checkmark" size={14} color={col.fg} />
              ) : (
                <View style={[styles.swatch, { backgroundColor: col.bg }]} />
              )}
              <Text style={[styles.filterText, { color: on ? col.fg : colors.boneDim }]}>{RIDE_CATEGORY_LABEL[c]}</Text>
            </Pressable>
          );
        })}
      </View>

      <Small>{rideColourLegend()}</Small>
      {note && !canRestoreUsual ? (
        <Row style={{ gap: space.sm, alignItems: 'center' }}>
          <Small style={{ flex: 1 }}>{COLOUR_NOTE_TEXT[note]}</Small>
          <Button
            label="Show my usual"
            kind="quiet"
            onPress={() => saveColours(usual)}
          />
        </Row>
      ) : null}
    </Stack>
  );

  const routeCount = libraryFor(data, 'all').length;

  return (
    <Screen onRefresh={isDemo ? undefined : refresh}>
      {/* Jeff, 21 Nov 2026: the ride calendar first, then the colour filters under it, then the ride tools. */}
      {freshness?.stale ? <Notice tone="warn">{freshness.text}</Notice> : null}

      <Disclosure title="Change ride colours" summary={colourSummary} open={filtersOpen} onToggle={() => setFiltersOpen(open => !open)}>
        {colourControls}
      </Disclosure>

      {months.length === 0 ? (
        filteredEmpty ? (
          <Stack gap={space.sm}>
            <Notice title="No rides match these colours">Other colours have upcoming rides.</Notice>
            <Button label={canRestoreUsual ? 'Show my usual rides' : 'Show all ride colours'} kind="secondary"
              onPress={() => saveColours(canRestoreUsual ? usual : RIDE_CATEGORIES)} />
          </Stack>
        ) : (
          <Notice title="No rides coming up.">New rides show up here once they’re on the club calendar or made in the app.</Notice>
        )
      ) : null}

      {months.map((g) => (
        <Stack key={g.month} gap={space.sm}>
          <SectionTitle title={g.month} />
          <Card style={{ padding: 0, gap: 0 }}>
            {g.rides.map((ride, i) => (
              <RideRow
                key={ride.id}
                ride={ride}
                going={rsvpCounts(ride.id, data.rsvps).going}
                mine={data.rsvps.find((r) => r.rideId === ride.id && r.memberId === me.id)?.answer ?? null}
                spot={spotOf(ride.id, me.id, data.crew)}
                crewNeeded={showsCrewNeeded(me, ride, data, today)}
                big4={isBig4(ride.id, data)}
                call={activeCall(ride.id, data)}
                charity={isCharityRide(ride.id, data)}
                leg={legLabel(ride.id, data)}
                last={i === g.rides.length - 1}
                onPress={() => navigation.navigate('RideDetail', { rideId: ride.id })}
              />
            ))}
          </Card>
        </Stack>
      ))}

      {freshness && !freshness.stale ? <Small style={{ textAlign: 'center' }}>{freshness.text}</Small> : null}

      {me && me.status !== 'family' ? <>
        <RecentRideIncidents />
        <PastParticipationDesks onOpen={rideId => navigation.navigate('ParticipationDesk', { rideId })} />
      </> : null}

      {filtersOpen ? null : colourControls}

      {/* Family view: no route library or Rusty Bus for Family */}
      {me.approval === 'approved' && !isFamily(me) ? (
        <>
          {/* Rides made in the app: for the people who run them */}
          {managesAnyCategory(me, data) ? (
            <Card style={{ padding: 0, gap: 0 }}>
              <ListRow
                left={<IconBadge icon="add-circle-outline" tone="red" />}
                title="New ride"
                subtitle={<Text style={styles.metaTime}>Put a ride on, for members and the website</Text>}
                onPress={() => navigation.navigate('EditRide')}
              />
              <ListRow last left={<IconBadge icon="repeat-outline" />} title="Past rides" subtitle="Choose a ride to do again"
                onPress={() => navigation.navigate('PastRides')} />
            </Card>
          ) : null}
          <Disclosure title={RIDE_TOOLS.title} summary={RIDE_TOOLS.summary} open={toolsOpen} onToggle={() => setToolsOpen((o) => !o)}>
            <Card style={{ padding: 0, gap: 0 }}>
              <ListRow
                left={<IconBadge icon="map-outline" />}
                title="Route library"
                subtitle={
                  <Text style={styles.metaTime}>
                    {routeCount === 0 ? 'GPX routes for OsmAnd and MyRoute' : `${routeCount} ${routeCount === 1 ? 'route' : 'routes'} for OsmAnd and MyRoute`}
                  </Text>
                }
                onPress={() => navigation.navigate('Routes')}
              />
              {/* The Rusty Bus: free or out today, and for the board, how many are waiting for a yes. */}
              <ListRow
                left={<IconBadge icon="bus-outline" />}
                title="Rusty Bus"
                subtitle={<Text style={styles.metaTime}>{busRowLine(me, data, today)}</Text>}
                onPress={() => navigation.navigate('Bus')}
              />
              {isApprovedMember(me) && <ListRow left={<IconBadge icon="construct-outline" />} title="Club equipment"
                subtitle="Custody, handovers and service" onPress={() => { if (canOpenEquipment()) navigation.navigate('ClubAssets'); }} />}
              <OtherClubsRow last />
            </Card>
          </Disclosure>
        </>
      ) : null}
    </Screen>
  );
}

/** Home: the next ride in your colours, as it looks on the Rides tab, with what you've answered. Opens the ride. */
export function HomeNextRideCard({ onOpen }: { onOpen: (rideId: string) => void }) {
  const { me, data, today, setRsvp } = useClub();
  const toast = useToast();
  const [busy, setBusy] = useState<RsvpAnswer | null>(null);
  // True while an answer is being saved. A ref, so a Retry from an older toast sees it too.
  const saving = useRef(false);
  // The ride the Live ride card above shows (same look, saved share included), so this card moves on
  // to the ride after it rather than showing it twice.
  const { ride: live } = useHomeLiveRide();
  if (!me || me.approval !== 'approved') return null;
  const cats = defaultCategories(me, data.chapters);
  const ride = nextRide(live ? data.rides.filter((r) => r.id !== live.id) : data.rides, cats, today);
  if (!ride) return null;
  const mine = data.rsvps.find((r) => r.rideId === ride.id && r.memberId === me.id)?.answer ?? null;
  // One tap here only when the ride screen would allow Going too; otherwise the card opens the ride, which says why.
  const whyNot = quickAnswerReason(me, ride, data, today, new Date().toISOString());
  const quick = whyNot === null;
  const answer = async (a: RsvpAnswer) => {
    // The answer being saved stays lit (see the buttons below), so another tap, or a Retry from an older
    // toast, does nothing until this save has finished.
    if (saving.current) return;
    saving.current = true;
    setBusy(a);
    try {
      await setRsvp(ride.id, a);
      const t = rsvpToast(mine, a);
      toast(t.text, t.undoTo ? { label: 'Undo', onPress: () => void setRsvp(ride.id, t.undoTo!).catch((e: Error) => toast(e.message)) } : undefined);
    } catch (e) {
      const err = e as Error;
      toast(err.message, isConnectionProblem(err) ? { label: 'Retry', onPress: () => void answer(a) } : undefined);
    } finally {
      saving.current = false;
      setBusy(null);
    }
  };
  return (
    <Stack gap={space.sm}>
      <SectionTitle title="Next ride" />
      <Card style={{ padding: 0, gap: 0 }}>
        <RideRow
          ride={ride}
          going={rsvpCounts(ride.id, data.rsvps).going}
          mine={mine}
          spot={spotOf(ride.id, me.id, data.crew)}
          crewNeeded={showsCrewNeeded(me, ride, data, today)}
          big4={isBig4(ride.id, data)}
          call={activeCall(ride.id, data)}
          charity={isCharityRide(ride.id, data)}
          leg={legLabel(ride.id, data)}
          last={!quick}
          onPress={() => onOpen(ride.id)}
        />
        {quick ? (
          <Row style={{ gap: space.sm, padding: space.md }}>
            {(['going', 'maybe', 'no'] as RsvpAnswer[]).map((a) => (
              <Button
                key={a}
                // "Can't make it" wrapped to three lines in a third of the width; the full words are on the ride.
                label={a === 'no' ? 'Can’t go' : RSVP_LABEL[a]}
                accessibilityLabel={RSVP_LABEL[a]}
                // While an answer saves it shows as chosen and the other two dim, as on the ride screen.
                // No spinner here: beside the label it takes 28pt, which pushes "Can’t go" onto a second
                // line and makes the whole row jump taller for as long as the save takes.
                kind={(busy ?? mine) === a ? 'primary' : 'secondary'}
                disabled={busy !== null && busy !== a}
                onPress={() => answer(a)}
                // Slim sides so "Can’t go" (about 91pt wide) fits on one line in a third of a phone about
                // 380pt or wider; stretched so the three stay the same height where it still wraps (375pt
                // and 360pt phones, or large text). The label is centred, so only its gap to the edge shrinks.
                style={{ flex: 1, alignSelf: 'stretch', paddingHorizontal: space.xs }}
              />
            ))}
          </Row>
        ) : (
          <View style={{ paddingHorizontal: space.md, paddingBottom: space.md }}>
            <Small>{whyNot} Open the ride to answer.</Small>
          </View>
        )}
      </Card>
    </Stack>
  );
}

export function RideRow({
  ride,
  going,
  mine,
  spot,
  crewNeeded,
  big4,
  call,
  charity,
  leg,
  last,
  onPress,
}: {
  ride: Ride;
  going: number;
  mine: RsvpAnswer | null;
  /** Your own spot on the crew, if any. */
  spot: CrewRole | null;
  /** Shown to crew managers when the RC or TG spot is open and the ride is close. */
  crewNeeded: boolean;
  /** The NEC made it a Big 4 (5.11). */
  big4: boolean;
  /** The ride's Off or Postponed call, if any. */
  call: RideCall | null;
  /** Takes charity sign-ups. */
  charity?: boolean;
  /** "Leg 2 of 3" for a ride ridden in legs. */
  leg?: string | null;
  last: boolean;
  onPress: () => void;
}) {
  const date = melbourneDate(ride.startsAt);
  const cancelled = !!ride.cancelledAt;
  const weather = useRideWeatherChip(ride);
  const label = [
    ride.title,
    cancelled ? 'cancelled' : null,
    !cancelled && call ? callTitle(call) : null,
    `${weekday(date)} ${formatAuDate(date)}`,
    startLabel(ride),
    ride.location,
    rideLabelText(ride),
    big4 ? 'Big 4' : null,
    charity ? 'charity ride' : null,
    leg ?? null,
    !cancelled && going > 0 ? `${going} going` : null,
    !cancelled && mine ? `you: ${RSVP_LABEL[mine]}` : null,
    !cancelled && spot ? `you’re crew: ${ROLE_LABEL[spot]}` : null,
    !cancelled && crewNeeded ? 'crew needed' : null,
    !cancelled && weather ? weather.accessibilityLabel : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.rideRow,
        last && { borderBottomWidth: 0 },
        (pressed || hovered) && { backgroundColor: colors.steel },
      ]}
    >
      <View style={[styles.dateBlock, { borderTopColor: rideColors[ride.category].bg }, cancelled && styles.faded]}>
        <Text style={styles.dateDay}>{Number(date.slice(8, 10))}</Text>
        <Text style={styles.dateWeekday}>{weekday(date)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.name, cancelled && styles.struck]}>
          {ride.title}
        </Text>
        <Text numberOfLines={2} style={[styles.meta, cancelled && styles.faded]}>
          <Text style={styles.metaTime}>{startLabel(ride)}</Text>
          {ride.location ? ` · ${ride.location}` : ''}
        </Text>
        <Row style={{ gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
          <RideChip category={ride.category} labels={ride.labels} />
          {big4 ? <Chip label="Big 4" tone="red" icon="trophy" /> : null}
          {leg ? <Chip label={leg} tone="bone" icon="git-commit-outline" /> : null}
          {charity ? <Chip label="Charity" tone="bone" icon="heart" /> : null}
          {cancelled ? (
            <Chip label="Cancelled" tone="danger" />
          ) : (
            <>
              {call ? <Chip label={callTitle(call)} tone={call.state === 'off' ? 'danger' : 'warn'} icon="rainy" /> : null}
              {going > 0 ? <Chip label={`${going} going`} tone="bone" /> : null}
              {mine ? <Chip label={`You: ${RSVP_LABEL[mine]}`} tone={ANSWER_TONE[mine]} icon={ANSWER_ICON[mine]} /> : null}
              {spot ? <Chip label={ROLE_SHORT[spot]} tone="bone" icon="shield-half" /> : null}
              {crewNeeded ? <Chip label="Crew needed" tone="warn" icon="person-add" /> : null}
              {weather ? <Chip label={weather.label} tone="bone" icon={weather.icon} /> : null}
            </>
          )}
        </Row>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.boneMute} />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// One ride
// ---------------------------------------------------------------------------

const ANSWERS: RsvpAnswer[] = ['going', 'maybe', 'no'];

export function RideDetailScreen({ route, navigation }: RootScreen<'RideDetail'>) {
  const { me, data, today, setRsvp, setRideCalledOff, takeOverRide } = useClub();
  const [busy, setBusy] = useState<RsvpAnswer | null>(null);
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  // Rides made in the app: calling off and putting back on
  const [offBusy, setOffBusy] = useState(false);
  const [offError, setOffError] = useState<string | null>(null);
  // Rides ridden in legs: Going to every leg
  const [allBusy, setAllBusy] = useState(false);
  // The Going gate prompt's sentence, which the turned-off Going points to. Unique per screen,
  // since the web keeps earlier screens mounted.
  const signToGoId = useId();
  const big4BlockId = useId();
  const ride = data.rides.find((r) => r.id === route.params.rideId);

  if (!ride || !me) {
    return (
      <Screen>
        <Notice tone="warn" title="Ride not found">It may have come off the club calendar.</Notice>
      </Screen>
    );
  }

  const date = melbourneDate(ride.startsAt);
  const cancelled = !!ride.cancelledAt;
  const problem = rsvpProblem(me, ride, new Date().toISOString());
  const mine = data.rsvps.find((r) => r.rideId === ride.id && r.memberId === me.id)?.answer ?? null;
  // The Going gate: while the ride takes answers, an unsigned or expired member gets the prompt
  // above the answers in place of the nudge, and Going is off until they sign.
  const mustSign = !problem && mustSignFirst(me, data, today);
  // On a Big 4, Going is only for FNGs, Full Members and Nomads who meet 5.4 (or were excused).
  const big4Block = !problem && !mustSign ? big4GoingProblem(me, ride.id, 'going', data, today) : null;
  const counts = rsvpCounts(ride.id, data.rsvps);
  const people = (answer: RsvpAnswer) =>
    data.rsvps
      .filter((r) => r.rideId === ride.id && r.answer === answer)
      .map((r) => data.members.find((m) => m.id === r.memberId))
      .filter((m): m is Member => !!m)
      .sort((a, b) => displayName(a).localeCompare(displayName(b)));

  const going = people('going');
  const maybe = people('maybe');
  const mySpot = spotOf(ride.id, me.id, data.crew);
  const call = activeCall(ride.id, data);
  // Rusty Bus: the booking on this ride, and a Book link for its writers (crew managers) while it's still to come.
  // When another Booked booking already holds the bus on its days, they see that instead of the link.
  const bus = busForRide(ride.id, data);
  const mayBookBus = !bus && !cancelled && lastDay(ride) >= today && managesRide(me, ride, data) && canBookBus(me, data);
  const busElsewhere = mayBookBus ? busOverRide(ride, data) : undefined;
  const booksBus = mayBookBus && !busElsewhere;
  // On a cancelled ride, the chip opens the booking itself, which says the ride was called off or
  // moved and how to free the bus; otherwise the Bus screen.
  const busChip = bus
    ? {
        label: busChipLabel(bus, ride),
        tone: busChipTone(bus, ride),
        open: cancelled ? () => navigation.navigate('BusBooking', { bookingId: bus.id }) : () => navigation.navigate('Bus'),
        see: cancelled ? 'see the booking' : 'see the Rusty Bus',
      }
    : busElsewhere
      ? { label: RIDE_BUS_BUSY, tone: 'steel' as const, open: () => navigation.navigate('Bus'), see: 'see the Rusty Bus' }
      : null;

  const answer = async (a: RsvpAnswer) => {
    setError(null);
    setBusy(a);
    try {
      await setRsvp(ride.id, a);
      const t = rsvpToast(mine, a);
      toast(t.text, t.undoTo ? { label: 'Undo', onPress: () => void setRsvp(ride.id, t.undoTo!).catch((e: Error) => setError(e.message)) } : undefined);
    } catch (e) {
      const err = e as Error;
      setError(err.message);
      if (isConnectionProblem(err)) toast(err.message, { label: 'Retry', onPress: () => void answer(a) });
    } finally {
      setBusy(null);
    }
  };

  // Rides made in the app: who ran it, and the manager's controls while it can still change.
  const appRide = isAppRide(ride);
  const nowIso = new Date().toISOString();
  const mayChange = appRide && saveRideProblem(me, ride, { ...ride, notes: ride.notes ?? '' }, data, nowIso) === null;
  const mayCallOff = appRide && callOffProblem(me, ride, data, nowIso) === null;
  const mayPutBack = appRide && putBackProblem(me, ride, data, nowIso) === null;
  const rideOver = appRide && managesRide(me, ride, data) && lastDay(ride) < today;
  // Rides ridden in legs: this ride's trip, and what a manager can do with it.
  const legs = legsOf(ride.id, data);
  const legText = legLabel(ride.id, data);
  const runsLegs = managesRide(me, ride, data) && lastDay(ride) >= today;
  const mayStartNextLeg = runsLegs && managesAnyCategory(me, data);
  const mayLinkLegs = runsLegs && linkableRides(me, ride.id, data, nowIso).length >= 2;
  // One tap for Going on every leg still to come that you haven't said Going to.
  const legsToGo = (legs ?? []).filter(
    (l) =>
      !l.cancelledAt &&
      l.startsAt > nowIso &&
      data.rsvps.find((r) => r.rideId === l.id && r.memberId === me.id)?.answer !== 'going' &&
      rsvpProblem(me, l, nowIso) === null &&
      !mustSignFirst(me, data, today) &&
      big4GoingProblem(me, l.id, 'going', data, today) === null,
  );
  const goingToAll = me.approval === 'approved' && !isFamily(me) && legsToGo.length >= 2;
  const goAll = async () => {
    setAllBusy(true);
    try {
      for (const l of legsToGo) await setRsvp(l.id, 'going');
      toast(legsToGo.length === (legs?.length ?? 0) ? `You’re going to all ${legsToGo.length} legs.` : `You’re going to ${legsToGo.length} more legs.`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setAllBusy(false);
    }
  };
  // A calendar ride a manager can take over, so it changes here instead of in the calendar.
  const mayTakeOver = !appRide && takeOverProblem(me, ride, data, nowIso) === null;
  const takeOver = async () => {
    setOffError(null);
    setOffBusy(true);
    try {
      await takeOverRide(ride.id);
      navigation.navigate('EditRide', { rideId: ride.id });
    } catch (e) {
      setOffError((e as Error).message);
    } finally {
      setOffBusy(false);
    }
  };
  const switchOff = async (off: boolean) => {
    setOffError(null);
    setOffBusy(true);
    try {
      await setRideCalledOff(ride.id, off);
    } catch (e) {
      setOffError((e as Error).message);
    } finally {
      setOffBusy(false);
    }
  };

  const location = ride.location;
  const openMap = () => {
    if (location) Linking.openURL(placeSearchUrl(location, Platform.OS)).catch(() => {});
  };

  const list = (title: string, members: Member[]) => (
    <Stack gap={space.sm}>
      <SectionTitle title={title} action={<Text style={styles.count}>{members.length}</Text>} />
      <Card style={{ padding: 0, gap: 0 }}>
        {members.length === 0 ? (
          <View style={{ padding: space.lg }}>
            <Small>Nobody yet.</Small>
          </View>
        ) : (
          members.map((m, i) => (
            <ListRow
              key={m.id}
              last={i === members.length - 1}
              left={<Avatar text={initials(m)} size={40} />}
              title={displayName(m)}
              subtitle={m.fullName !== displayName(m) ? m.fullName : undefined}
              onPress={() => navigation.navigate('MemberDetail', { memberId: m.id })}
            />
          ))
        )}
      </Card>
    </Stack>
  );

  return (
    <Screen>
      <Card>
        <Row style={{ gap: 6, flexWrap: 'wrap' }}>
          <RideChip category={ride.category} labels={ride.labels} />
          {isBig4(ride.id, data) ? <Chip label="Big 4" tone="red" icon="trophy" /> : null}
          {legText ? <Chip label={legText} tone="bone" icon="git-commit-outline" /> : null}
          {isCharityRide(ride.id, data) ? <Chip label="Charity" tone="bone" icon="heart" /> : null}
          {cancelled ? <Chip label="Cancelled" tone="danger" /> : null}
          {!cancelled && call ? <Chip label={callTitle(call)} tone={call.state === 'off' ? 'danger' : 'warn'} icon="rainy" /> : null}
          {busChip ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${busChip.label}, ${busChip.see}`}
              hitSlop={{ top: 12, bottom: 12 }}
              onPress={busChip.open}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.busChip,
                (pressed || hovered) && { backgroundColor: colors.steel },
              ]}
            >
              {({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => (
                <Chip label={busChip.label} tone={busChip.tone} icon="bus" active={pressed || !!hovered} />
              )}
            </Pressable>
          ) : null}
        </Row>
        <H1 style={cancelled ? styles.struck : undefined}>{ride.title}</H1>
        {ride.guestsWelcome ? <Small>Guests welcome</Small> : null}
        <Small>{appRide ? (ride.website ? 'Made in the app · on the website' : 'Made in the app · members only') : 'From the club calendar'}</Small>
        <Stack gap={space.sm}>
          <Row style={styles.fact}>
            <Ionicons name="calendar-outline" size={18} color={colors.boneMute} />
            <Text style={styles.factText}>{`${weekday(date)} ${formatAuDate(date)}`}</Text>
          </Row>
          <Row style={styles.fact}>
            <Ionicons name="time-outline" size={18} color={colors.boneMute} />
            <Text style={styles.factText}>{timeRange(ride)}</Text>
          </Row>
          {location ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${location}, open in maps`}
              onPress={openMap}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.place,
                (pressed || hovered) && { backgroundColor: colors.steel },
              ]}
            >
              <Ionicons name="location-outline" size={18} color={colors.redText} />
              <Text style={[styles.factText, { flex: 1, color: colors.bone }]}>{location}</Text>
              <Ionicons name="open-outline" size={16} color={colors.boneMute} />
            </Pressable>
          ) : null}
        </Stack>
        {isApprovedMember(me) ? (
          <Button label="Ride in together" accessibilityLabel="Ride in together" icon="people-outline" kind="secondary" onPress={() => navigation.navigate('RideInTogether', { rideId: ride.id })} />
        ) : null}
        {ride.notes ? <Body selectable>{ride.notes}</Body> : null}
        {repeatSourceProblem(me, ride, data) === null ? <Button label="Do this again" icon="repeat-outline" kind="secondary"
          onPress={() => navigation.navigate('EditRide', { repeatOf: ride.id })} /> : null}
        {/* Rides made in the app: Change, Call it off, Put it back on */}
        {mayChange || mayCallOff || mayPutBack ? (
          <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
            {mayChange ? <Button label="Change" icon="create-outline" kind="secondary" size="small" onPress={() => navigation.navigate('EditRide', { rideId: ride.id })} /> : null}
            {mayCallOff ? (
              <ConfirmButton label="Call it off" confirmLabel="Yes, call it off" size="small" disabled={offBusy} onConfirm={() => switchOff(true)} />
            ) : null}
            {mayPutBack ? (
              <ConfirmButton label="Put it back on" confirmLabel="Yes, it’s on" kind="secondary" size="small" disabled={offBusy} onConfirm={() => switchOff(false)} />
            ) : null}
          </Row>
        ) : null}
        {mayTakeOver ? (
          <ConfirmButton
            label="Change it in the app"
            confirmLabel="Yes, take it over"
            confirmNote="The club calendar won’t change this ride any more. Change it here from now on."
            icon="create-outline"
            kind="secondary"
            size="small"
            disabled={offBusy}
            style={{ alignSelf: 'flex-start' }}
            onConfirm={() => void takeOver()}
          />
        ) : null}
        {rideOver ? <Small>{RIDE_OVER}</Small> : null}
        {offError ? <Notice tone="danger">{offError}</Notice> : null}
        {booksBus ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Book the Rusty Bus for this ride"
            onPress={() => navigation.navigate('BookBus', { rideId: ride.id })}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
              styles.place,
              { alignSelf: 'flex-start' },
              (pressed || hovered) && { backgroundColor: colors.steel },
            ]}
          >
            <Ionicons name="bus-outline" size={18} color={colors.redText} />
            <Text style={styles.busLink}>Book the Rusty Bus</Text>
          </Pressable>
        ) : null}
      </Card>

      {/* Rides ridden in legs: the trip's legs in order, and the manager's buttons */}
      {legs || mayStartNextLeg || mayLinkLegs ? (
        <Stack gap={space.sm}>
          <SectionTitle title={legs ? 'The legs' : 'Ridden in legs?'} />
          <Card style={{ padding: 0, gap: 0 }}>
            {legs
              ? legs.map((leg, i) => {
                  const day = melbourneDate(leg.startsAt);
                  const here = leg.id === ride.id;
                  return (
                    <ListRow
                      key={leg.id}
                      left={<Text style={[styles.legNo, here && styles.legNoHere]}>{i + 1}</Text>}
                      title={leg.title}
                      subtitle={[`${weekday(day)} ${formatAuDate(day)}`, startLabel(leg), leg.location, leg.cancelledAt ? 'cancelled' : null].filter(Boolean).join(' · ')}
                      right={here ? <Chip label="This leg" tone="bone" /> : undefined}
                      accessibilityLabel={`Leg ${i + 1} of ${legs.length}, ${leg.title}${here ? ', this leg' : ''}`}
                      onPress={here ? undefined : () => navigation.push('RideDetail', { rideId: leg.id })}
                    />
                  );
                })
              : (
                <View style={{ padding: space.lg }}>
                  <Small>Start the next leg from here, or link rides already made as the legs of one trip.</Small>
                </View>
              )}
            {legs && goingToAll ? (
              <View style={{ padding: space.lg, paddingBottom: mayStartNextLeg || mayLinkLegs ? 0 : space.lg }}>
                <Button label="Going to every leg" icon="checkmark-done" kind="secondary" size="small" disabled={allBusy} onPress={() => void goAll()} />
              </View>
            ) : null}
            {mayStartNextLeg || mayLinkLegs ? (
              <Row style={{ gap: space.sm, flexWrap: 'wrap', padding: space.lg }}>
                {mayStartNextLeg ? (
                  <Button label="Start the next leg" icon="add" kind="secondary" size="small" onPress={() => navigation.navigate('EditRide', { nextLegOf: ride.id })} />
                ) : null}
                {mayLinkLegs ? (
                  <Button label={legs ? 'Change the legs' : 'Link legs'} icon="git-merge-outline" kind="quiet" size="small" onPress={() => navigation.navigate('RideLegs', { rideId: ride.id })} />
                ) : null}
              </Row>
            ) : null}
          </Card>
        </Stack>
      ) : null}

      {/* Ride planning extras: the ride's off or postponed */}
      <RideCallBanner ride={ride} me={me} data={data} />

      {/* Lane E: live ride */}
      {/* Not while the ride's off or postponed: the banner above says so */}
      {!call ? <LiveRideCard ride={ride} onOpen={() => navigation.navigate('LiveRide', { rideId: ride.id })} /> : null}
      {/* Lane E: share */}
      <ShareRideButton ride={ride} />
      {!homeSafeOwnerProblem(me) ? (
        <Button label="I'm home safe" kind="quiet" icon="chatbubble-outline"
          onPress={() => navigation.navigate('HomeSafe', { sourceRideId: ride.id })} />
      ) : null}

      {/* Ride weather: before the answers, so riders see it before they say Going */}
      <RideWeatherSection ride={ride} />

      {/* Road Rules: the nudge, when the ride isn't taking answers (the prompt above the answers covers the rest). */}
      {!mustSign && showsRoadRulesNudge(me, ride, data, today) ? (
        <RoadRulesNudge me={me} data={data} today={today} onOpen={() => navigation.navigate('RoadRules')} />
      ) : null}

      <Stack gap={space.sm}>
        <SectionTitle title="Your answer" />
        {problem ? <Notice tone={cancelled ? 'danger' : 'info'}>{problem}</Notice> : null}
        {mySpot && !problem ? (
          <Notice>{`You’re on the crew as ${ROLE_LABEL[mySpot]}. Changing your answer takes you off it.`}</Notice>
        ) : null}
        {mustSign ? (
          <SignToGoPrompt
            id={signToGoId}
            me={me}
            data={data}
            today={today}
            mine={mine}
            onOpen={() => navigation.navigate('RoadRules')}
          />
        ) : null}
        {big4Block ? (
          <View nativeID={big4BlockId}>
            <Notice tone="warn" title="Going is off for this Big 4">{big4Block}</Notice>
          </View>
        ) : null}
        <View style={styles.answers}>
          {ANSWERS.map((a) => {
            // While an answer saves, it shows as chosen with a spinner and the others dim.
            const saving = busy === a;
            const selected = busy ? saving : mine === a;
            const gated = (mustSign || !!big4Block) && a === 'going';
            const disabled = !!problem || busy !== null || gated;
            return (
              <Pressable
                key={a}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled, busy: saving }}
                aria-checked={selected}
                aria-disabled={disabled}
                aria-busy={saving}
                accessibilityLabel={RSVP_LABEL[a]}
                accessibilityHint={gated ? (mustSign ? GOING_HINT : big4Block ?? undefined) : undefined}
                aria-describedby={gated ? (mustSign ? signToGoId : big4BlockId) : undefined}
                disabled={disabled}
                onPress={() => answer(a)}
                style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                  styles.answer,
                  selected && styles.answerSelected,
                  !selected && !disabled && (pressed || hovered) && { backgroundColor: colors.steelHi },
                  // A Going given before the sign-off lapsed stays, at full strength; it's only off to tap.
                  (!!problem || (gated && !selected) || (busy !== null && !saving)) && styles.disabled,
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={colors.bone} style={{ height: 22 }} />
                ) : (
                  <Ionicons
                    name={selected ? ANSWER_ICON[a] : (`${ANSWER_ICON[a]}-outline` as IconName)}
                    size={22}
                    color={selected ? colors.bone : colors.boneDim}
                  />
                )}
                <Text numberOfLines={2} style={[styles.answerText, selected && { color: colors.bone }]}>
                  {RSVP_LABEL[a]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View accessibilityLiveRegion="polite" role="alert">
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </View>
        {counts.no > 0 ? <Small>{`${counts.no} can’t make it.`}</Small> : null}
      </Stack>

      <Big4Card ride={ride} />
      <RideCheckinCard ride={ride} />
      <RouteSection
        ride={ride}
        me={me}
        data={data}
        onOpen={(routeId) => navigation.navigate('Route', { routeId })}
        onChoose={() => navigation.navigate('PickRoute', { rideId: ride.id })}
        onReplay={() => navigation.navigate('RideReplay', { rideId: ride.id })}
      />

      {canPrepareRide(me, ride, data) ? <Button label="Ride preparation" kind="secondary" icon="list-outline"
        onPress={() => navigation.navigate('RidePreparation', { rideId: ride.id })} /> : null}
      <Button label="Ride jobs" kind="secondary" icon="checkbox-outline"
        onPress={() => navigation.navigate('RideJobs', { rideId: ride.id })} />
      {rideDaySheetAllowed(me) ? <Button label="Ride day sheet" kind="secondary" icon="document-text-outline"
        onPress={() => navigation.navigate('RideDaySheet', { rideId: ride.id })} /> : null}
      {isApprovedMember(me) ? <Button label="Lost & found" kind="secondary" icon="search-outline"
        onPress={() => navigation.navigate('LostProperty', { rideId: ride.id })} /> : null}

      <BriefingSection
        ride={ride}
        me={me}
        data={data}
        onOpen={() => navigation.navigate('Briefing', { rideId: ride.id })}
        onWrite={() => navigation.navigate('EditBriefing', { rideId: ride.id })}
      />

      {canRecordRideIncident(me, ride, data, today) ? (
        <Button label="Report an incident" kind="secondary" icon="document-text-outline"
          onPress={() => navigation.navigate('RideIncidents', { rideId: ride.id })} />
      ) : null}
      {/* Ride planning extras: stops and fuel, the hub, crew swaps */}
      <RidePlanSection
        ride={ride}
        me={me}
        data={data}
        onPlan={() => navigation.navigate('PlanRide', { rideId: ride.id })}
        onCall={() => navigation.navigate('CallRide', { rideId: ride.id })}
      />
      <HubSection
        ride={ride}
        me={me}
        data={data}
        today={today}
        onOpen={() => navigation.navigate('Hub', { rideId: ride.id })}
        onEdit={() => navigation.navigate('EditHub', { rideId: ride.id })}
      />
      {/* Charity ride sign-ups */}
      <CharitySection
        ride={ride}
        me={me}
        data={data}
        today={today}
        onOpen={() => navigation.navigate('Charity', { rideId: ride.id })}
        onEdit={() => navigation.navigate('EditCharity', { rideId: ride.id })}
      />

      <CrewSection ride={ride} me={me} data={data} onPick={(role) => navigation.navigate('PickCrew', { rideId: ride.id, role })} />
      <SwapSection ride={ride} me={me} data={data} onAsk={() => navigation.navigate('AskSwap', { rideId: ride.id })} />
      <RideInvitesSection
        ride={ride}
        onInvite={() => navigation.navigate('InviteClub', { rideId: ride.id })}
        onOpen={(inviteId) => navigation.navigate('Invite', { inviteId })}
      />
      {/* Stage 3 (lane B): the ride's chat and photo wall */}
      <RideChatRows
        rideId={ride.id}
        onOpenChat={(chatId) => navigation.navigate('Chat', { chatId })}
        onOpenWall={() => navigation.navigate('RideWall', { rideId: ride.id })}
      />

      {/* On a cancelled ride, only show who had said yes, so they can be told. */}
      {!cancelled || going.length > 0 ? list('Going', going) : null}
      {!cancelled || maybe.length > 0 ? list('Maybe', maybe) : null}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Road Rules
// ---------------------------------------------------------------------------

/** The Going button's hint while the gate is on. On the web it also points to the prompt's sentence. */
const GOING_HINT = 'Off until you sign the Road Rules.';

/**
 * The Going gate's prompt, right above the answers: "Sign the Road Rules to say Going." (or, when a
 * Going already stands, "Sign the Road Rules before you ride.") and a big Read and sign. It's the
 * screen's red unless an answer is already chosen (that answer has the red).
 */
function SignToGoPrompt({
  id,
  me,
  data,
  today,
  mine,
  onOpen,
}: {
  /** The sentence's id, which the turned-off Going points to. */
  id: string;
  me: Member;
  data: ClubData;
  today: string;
  mine: RsvpAnswer | null;
  onOpen: () => void;
}) {
  const text = signToGoText(roadRulesStatus(me, data, today), mine);
  return (
    <Notice tone="warn">
      <Stack gap={space.md}>
        <Stack gap={space.xs}>
          <Text nativeID={id} style={[type.body, { color: colors.bone }]}>
            {text.lead}
          </Text>
          {text.notes.map((note) => (
            <Small key={note} style={{ color: colors.boneDim }}>
              {note}
            </Small>
          ))}
        </Stack>
        <Button
          label="Read and sign"
          icon="document-text-outline"
          kind={mine !== null ? 'secondary' : 'primary'}
          onPress={onOpen}
          style={styles.signToGo}
        />
      </Stack>
    </Notice>
  );
}

/** "Sign the Road Rules before you ride", for a rider who's unsigned or whose sign-off ran out. */
function RoadRulesNudge({ me, data, today, onOpen }: { me: Member; data: ClubData; today: string; onOpen: () => void }) {
  const status = roadRulesStatus(me, data, today);
  return (
    <Notice tone="warn" title="Sign the Road Rules before you ride">
      <Stack gap={space.md}>
        <Small style={{ color: colors.boneDim }}>
          {status.state === 'expired'
            ? `Your sign-off ran out on ${formatAuDate(status.goodUntil)}. Read them again and sign.`
            : 'You haven’t signed the current Road Rules yet. They’re how the club rides together.'}
        </Small>
        <Button label="Read and sign" icon="document-text-outline" kind="secondary" onPress={onOpen} style={{ alignSelf: 'flex-start' }} />
      </Stack>
    </Notice>
  );
}

// ---------------------------------------------------------------------------
// The ride's route
// ---------------------------------------------------------------------------

/**
 * The ride's route: its shape, distance, climb and stops, and the hand-off to a maps app. Crew
 * managers choose, change or remove it until the ride day is over. Hidden when there's no route
 * and nothing this viewer can do about it.
 */
function RouteSection({
  ride,
  me,
  data,
  onOpen,
  onChoose,
  onReplay,
}: {
  ride: Ride;
  me: Member;
  data: ClubData;
  onOpen: (routeId: string) => void;
  onChoose: () => void;
  onReplay: () => void;
}) {
  const { setRideRoute } = useClub();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const route = routeOf(ride.id, data);
  // Managers inside the window; after the ride day (or on a cancelled ride) the route is a record.
  const canChange = rideRouteProblem(me, ride, null, data, new Date().toISOString()) === null;
  if (!route && !canChange) return null;

  const remove = async () => {
    setError(null);
    setRemoving(true);
    try {
      await setRideRoute(ride.id, null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Stack gap={space.sm}>
      <SectionTitle title="Route" />
      <Card>
        {route ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${route.name}, see the route`}
              onPress={() => onOpen(route.id)}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.place,
                (pressed || hovered) && { backgroundColor: colors.steel },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 4, paddingVertical: space.xs }}>
                <Text style={type.name}>{route.name}</Text>
                <Row style={{ gap: 6 }}>
                  <ChapterChip chapterId={route.chapterId} data={data} />
                  {route.archivedAt ? <Chip label="Archived" tone="warn" /> : null}
                </Row>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.boneMute} />
            </Pressable>
            <RideMap route={route} />
            <RouteFacts route={route} />
            {route.stops.length > 0 ? (
              <Stack gap={space.xs}>
                <Text style={styles.crewRole}>{route.stops.length === 1 ? '1 STOP' : `${route.stops.length} STOPS`}</Text>
                <StopList stops={route.stops} flat />
              </Stack>
            ) : null}
            <FollowRoutePanel route={route} />
            {/* Ride replay */}
            {canReplay(route) ? (
              <Button label="Ride replay" icon="film-outline" kind="secondary" accessibilityLabel="Play the ride replay and share it as a video" onPress={onReplay} />
            ) : null}
            {canChange ? (
              <Row style={styles.crewActions}>
                {removing ? (
                  <Button label="Remove" kind="secondary" busy onPress={() => {}} />
                ) : (
                  <>
                    <Button label="Change" kind="secondary" accessibilityLabel="Change the route" onPress={onChoose} />
                    <ConfirmButton
                      label="Remove"
                      confirmLabel="Yes, remove"
                      kind="secondary"
                      accessibilityLabel="Remove the route from this ride"
                      onConfirm={remove}
                    />
                  </>
                )}
              </Row>
            ) : null}
          </>
        ) : (
          <>
            <Body>No route yet. Choose one from the club’s library, so riders can load it before the day.</Body>
            <Button label="Choose route" icon="map-outline" kind="secondary" onPress={onChoose} />
          </>
        )}
      </Card>
      <View accessibilityLiveRegion="polite" role="alert">
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// The ride's briefing
// ---------------------------------------------------------------------------

/**
 * The briefing in short: the first hazard and how many more, the read count, and the way into the
 * card. With no briefing, its writers get Write briefing (until the ride day is over); everyone
 * else, and anyone not yet approved, sees nothing.
 */
function BriefingSection({
  ride,
  me,
  data,
  onOpen,
  onWrite,
}: {
  ride: Ride;
  me: Member;
  data: ClubData;
  onOpen: () => void;
  onWrite: () => void;
}) {
  if (me.approval !== 'approved') return null;
  const briefing = briefingOf(ride.id, data);
  const canWrite = editBriefingProblem(me, ride, data, new Date().toISOString()) === null;
  if (!briefing && !canWrite) return null;

  if (!briefing) {
    return (
      <Stack gap={space.sm}>
        <SectionTitle title="Briefing" />
        <Card>
          <Text style={type.name}>No briefing yet</Text>
          <Body>Hazards, any changes to the Road Rules, and anything else riders need before they leave home.</Body>
          <Button label="Write briefing" icon="create-outline" kind="secondary" onPress={onWrite} />
        </Card>
      </Stack>
    );
  }

  const summary = hazardSummary(briefing.hazards);
  const more = summary ? moreLabel(summary.more) : null;
  const state = readState(me, ride.id, data);
  return (
    <Stack gap={space.sm}>
      <SectionTitle title="Briefing" />
      <Card>
        {summary ? (
          <Row style={styles.briefingHazard}>
            <Ionicons name="warning" size={20} color={colors.warn} style={{ marginTop: 1 }} />
            <Text style={[type.name, { flex: 1 }]}>
              {summary.first}
              {more ? <Text style={styles.briefingMore}>{`  ${more}`}</Text> : null}
            </Text>
          </Row>
        ) : (
          <Text style={[type.name, { color: colors.boneDim }]}>No hazards listed</Text>
        )}
        <Row style={{ gap: 6 }}>
          {briefing.changes ? <Chip label="Road Rules changed" tone="warn" icon="alert-circle" /> : null}
          {state === 'current' ? <Chip label="You’ve read it" tone="ok" icon="checkmark" /> : null}
          {state === 'stale' ? <Chip label="Updated since you read it" tone="warn" icon="refresh" /> : null}
        </Row>
        <Text style={styles.metaTime}>{readCountLine(readCount(ride, data))}</Text>
        <Button label="Open briefing card" icon="document-text-outline" kind="secondary" onPress={onOpen} />
      </Card>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// The ride's crew
// ---------------------------------------------------------------------------

const only = (items: (React.ReactElement | null)[]) => items.filter((x): x is React.ReactElement => x !== null);

/** One spot on the crew: the stencil short form, who holds it (or Open), and what you can do. */
function CrewRow({
  role,
  name,
  last,
  saving,
  actions,
}: {
  role: CrewRole;
  name: string | null;
  last: boolean;
  /** The label of the action being saved on this row, shown with a spinner in place of the buttons. */
  saving: string | null;
  /** The buttons this viewer gets on this row; empty for none. */
  actions: React.ReactElement[];
}) {
  const shown = saving ? [<Button key="saving" label={saving} kind="secondary" busy onPress={() => {}} />] : actions;
  return (
    <View
      style={[styles.crewRow, last && { borderBottomWidth: 0 }]}
      accessibilityState={{ busy: !!saving }}
      aria-busy={!!saving}
    >
      <Row style={styles.crewHead}>
        <View style={styles.crewTile} aria-hidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.crewTileText}>{ROLE_SHORT[role]}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[type.name, !name && { color: colors.boneMute }]}>
            {name ?? 'Open'}
          </Text>
          <Text style={styles.crewRole}>{ROLE_LABEL[role]}</Text>
        </View>
      </Row>
      {shown.length > 0 ? <Row style={styles.crewActions}>{shown}</Row> : null}
    </View>
  );
}

function CrewSection({
  ride,
  me,
  data,
  onPick,
}: {
  ride: Ride;
  me: Member;
  data: ClubData;
  onPick: (role: CrewRole) => void;
}) {
  const { setCrew, leaveCrew } = useClub();
  // Which row is saving ("road_captain", "officer:<member id>" or "officer:new") and its action's label.
  const [busy, setBusy] = useState<{ key: string; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = new Date().toISOString();
  // Cancelled, or after the ride day: the crew is a record, with no open rows and no buttons.
  const locked = crewChangeProblem(me, ride, now) !== null;
  const manages = !locked && managesRide(me, ride, data);
  const volunteers = (role: CrewRole) => !locked && canVolunteer(me, ride, role, data, now);

  const run = async (key: string, label: string, action: () => Promise<void>) => {
    if (busy) return;
    setError(null);
    setBusy({ key, label });
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const saving = (key: string) => (busy?.key === key ? busy.label : null);
  const nameOf = (memberId: string) => memberName(memberId, data.members);
  const canRemove = (memberId: string) => !locked && leaveProblem(me, ride, memberId, data, now) === null;

  const takeButton = (key: string, role: CrewRole) => (
    <Button
      key="take"
      label="I’ll do it"
      kind="secondary"
      disabled={!!busy}
      accessibilityLabel={`I’ll do it: ${ROLE_LABEL[role]}`}
      onPress={() => run(key, 'I’ll do it', () => setCrew(ride.id, me.id, role))}
    />
  );
  // Keyed by member, so a confirm armed for one person never carries over to whoever holds the spot next.
  const offButton = (key: string, memberId: string) => {
    if (!canRemove(memberId)) return null;
    if (memberId === me.id) {
      return (
        <ConfirmButton
          key={`off:${memberId}`}
          label="Step down"
          confirmLabel="Yes, step down"
          kind="secondary"
          onConfirm={() => run(key, 'Step down', () => leaveCrew(ride.id, me.id))}
        />
      );
    }
    return (
      <ConfirmButton
        key={`off:${memberId}`}
        label="Take off"
        confirmLabel="Yes, take off"
        kind="secondary"
        accessibilityLabel={`Take ${nameOf(memberId)} off the crew`}
        onConfirm={() => run(key, 'Take off', () => leaveCrew(ride.id, memberId))}
      />
    );
  };

  const pickButton = (role: CrewRole, label: string, a11y: string) => (
    <Button key="pick" label={label} kind="secondary" disabled={!!busy} accessibilityLabel={a11y} onPress={() => onPick(role)} />
  );

  // A crew manager adds Officers, themselves included, from the pick list; everyone else can put their hand up.
  const officerActions = only([
    manages ? (
      <Button key="add" label="Add officer" kind="secondary" icon="add" disabled={!!busy} onPress={() => onPick('officer')} />
    ) : volunteers('officer') ? (
      takeButton('officer:new', 'officer')
    ) : null,
  ]);
  const rows = crewRows(ride.id, data.crew ?? [], locked, officerActions.length > 0);
  // A locked ride nobody crewed has nothing to say.
  if (rows.length === 0) return null;

  const actionsFor = ({ key, role, memberId }: CrewRowSlot) => {
    if (locked) return [];
    if (role === 'officer') return memberId ? only([offButton(key, memberId)]) : officerActions;
    if (memberId) {
      return only([manages ? pickButton(role, 'Change', `Change the ${ROLE_LABEL[role]}`) : null, offButton(key, memberId)]);
    }
    const article = /^[AEIOU]/.test(ROLE_LABEL[role]) ? 'an' : 'a';
    return only([
      volunteers(role) ? takeButton(key, role) : null,
      manages ? pickButton(role, 'Pick', `Pick ${article} ${ROLE_LABEL[role]}`) : null,
    ]);
  };

  return (
    <Stack gap={space.sm}>
      <SectionTitle title="Crew" />
      <Card style={{ padding: 0, gap: 0 }}>
        {rows.map((r, i) => (
          <CrewRow
            key={r.key}
            role={r.role}
            name={r.memberId ? nameOf(r.memberId) : null}
            last={i === rows.length - 1}
            saving={saving(r.key)}
            actions={actionsFor(r)}
          />
        ))}
      </Card>
      <View accessibilityLiveRegion="polite" role="alert">
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </View>
    </Stack>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  filter: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  swatch: { width: 12, height: 12, borderRadius: 2 },
  filterText: { fontFamily: fonts.stencil, fontSize: 14, letterSpacing: 0.6, textTransform: 'uppercase' },
  rideChip: {
    maxWidth: '100%',
    flexShrink: 1,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  chipText: { fontFamily: fonts.stencil, fontSize: 11.5, letterSpacing: 1, textTransform: 'uppercase' },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    minHeight: 44,
  },
  dateBlock: {
    width: 52,
    paddingVertical: 6,
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.steel,
    borderRadius: radius.sm,
    borderTopWidth: 4,
  },
  dateDay: { fontFamily: fonts.stencil, fontSize: 24, lineHeight: 28, color: colors.bone, fontVariant: ['tabular-nums'] },
  dateWeekday: { fontFamily: fonts.stencil, fontSize: 12, letterSpacing: 1, color: colors.boneDim, textTransform: 'uppercase' },
  meta: { ...type.small },
  metaTime: { fontFamily: fonts.stencil, fontSize: 13, letterSpacing: 0.3, color: colors.boneDim },
  struck: { textDecorationLine: 'line-through', color: colors.boneMute },
  faded: { opacity: 0.55 },
  fact: { gap: space.sm, flexWrap: 'nowrap' },
  factText: { fontFamily: fonts.stencil, fontSize: 16, lineHeight: 22, letterSpacing: 0.4, color: colors.boneDim, flexShrink: 1 },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    marginHorizontal: -space.sm,
    paddingHorizontal: space.sm,
    borderRadius: radius.sm,
  },
  count: { fontFamily: fonts.stencil, fontSize: 16, color: colors.boneMute },
  answers: { flexDirection: 'row', gap: space.sm },
  answer: {
    flex: 1,
    minHeight: 72,
    paddingVertical: space.sm,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.steel,
  },
  answerSelected: { backgroundColor: colors.red, borderColor: colors.redBright },
  answerText: { fontFamily: fonts.stencil, fontSize: 14, lineHeight: 18, letterSpacing: 0, color: colors.boneDim, textAlign: 'center' },
  disabled: { opacity: 0.45 },
  signToGo: { minHeight: 56, alignSelf: 'stretch' },
  crewRow: {
    gap: space.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  crewHead: { gap: space.md, flexWrap: 'nowrap' },
  crewTile: {
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.steel,
    borderRadius: radius.sm,
  },
  crewTileText: { fontFamily: fonts.stencil, fontSize: 18, letterSpacing: 1, color: colors.bone },
  crewRole: { fontFamily: fonts.stencil, fontSize: 13, lineHeight: 18, letterSpacing: 0.4, color: colors.boneMute },
  briefingHazard: { gap: space.sm, alignItems: 'flex-start', flexWrap: 'nowrap' },
  briefingMore: { fontFamily: fonts.stencil, fontSize: 14, color: colors.boneMute },
  // Full row width, so a two-tap confirm and its Cancel fit on one line at phone size.
  crewActions: { gap: space.sm },
  busChip: { borderRadius: radius.sm, alignSelf: 'flex-start', maxWidth: '100%' },
  legNo: {
    width: 32,
    textAlign: 'center',
    fontFamily: fonts.stencil,
    fontSize: 22,
    color: colors.boneMute,
  },
  legNoHere: { color: colors.redText },
  busLink: {
    fontFamily: fonts.stencil,
    fontSize: 15,
    letterSpacing: 0.4,
    color: colors.redText,
    textDecorationLine: 'underline',
    textDecorationColor: colors.redText,
  },
});
