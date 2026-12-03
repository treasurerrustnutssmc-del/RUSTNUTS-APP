import React from 'react';
import { useClub } from '../data/ClubStore';
import { formatAuDate } from '../domain/dates';
import { ROLE_LABEL, RSVP_LABEL } from '../domain/labels';
import { myPlansFor } from '../domain/myPlans';
import { lastDay, melbourneDate, melbourneTime } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { colors, space } from '../theme';
import { Body, Button, Card, H2, IconBadge, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { ActionRow } from './business';

export function MyPlansScreen({ navigation }: RootScreen<'MyPlans'>) {
  const { me, data, today, refresh, isDemo } = useClub();
  if (!me || me.approval !== 'approved' || me.status === 'family') return null;
  const plans = myPlansFor(me, data, today);
  return (
    <Screen onRefresh={isDemo ? undefined : refresh}>
      <Body>Your Going and Maybe rides, crew duties and meeting action items. Use My ride jobs for assigned ride tasks. Open a ride to check the latest plan or change your answer.</Body>
      <Card style={{ padding: 0, gap: 0 }}>
        <ListRow title="My ride jobs" subtitle="Open ride jobs assigned to you, with their due dates" lines="all"
          left={<IconBadge icon="checkbox-outline" />} onPress={() => navigation.navigate('MyRideJobs')} />
        <ListRow title="Who's free?" subtitle="Optional short notes for a ride, helping out or catching up" lines="all"
          left={<IconBadge icon="hand-left-outline" />} onPress={() => navigation.navigate('Availability')} />
        <ListRow title="Catch-ups" subtitle="Coffee, shed sessions and BBQs. Choose Mine for your plans." lines="all"
          left={<IconBadge icon="cafe-outline" />} onPress={() => navigation.navigate('InformalPlans')} />
        <ListRow title="Service reminders" subtitle="Your bikes’ due tasks, readings and upcoming work" lines="all"
          left={<IconBadge icon="build-outline" />} onPress={() => navigation.navigate('ServiceReminders')} />
        <ListRow last title="My borrowing & lending" subtitle="Gear to collect, return or confirm received" lines="all"
          left={<IconBadge icon="construct-outline" />} onPress={() => navigation.navigate('MyLoans')} />
      </Card>
      <H2>Your rides</H2>
      {plans.rides.length ? (
        <Card style={{ padding: 0, gap: 0 }}>
          {plans.rides.map(({ ride, answer, roles }, i) => {
            const first = melbourneDate(ride.startsAt);
            const last = lastDay(ride);
            const when = `${formatAuDate(first)}${last !== first ? `–${formatAuDate(last)}` : ''} · ${ride.allDay ? 'All day' : melbourneTime(ride.startsAt)}`;
            const commitment = [answer ? RSVP_LABEL[answer] : null, ...roles.map(role => ROLE_LABEL[role])].filter(Boolean).join(' · ');
            return (
              <ListRow key={ride.id} title={ride.title} lines="all" last={i === plans.rides.length - 1}
                accessibilityLabel={`${ride.title}, ${when}, ${ride.cancelledAt ? 'Called off, ' : ''}${commitment}`}
                subtitle={<Stack gap={space.xs}>
                  <Small>{when}</Small>
                  {ride.cancelledAt ? <Small style={{ color: colors.danger }}>Called off</Small> : null}
                  <Small>{commitment}</Small>
                  {roles.length > 0 && answer === 'no' && !ride.cancelledAt ? <Small style={{ color: colors.warn }}>You’re still on the crew. Open the ride to sort your duty.</Small> : null}
                  {ride.location ? <Small>{ride.location}</Small> : null}
                </Stack>}
                onPress={() => navigation.navigate('RideDetail', { rideId: ride.id })} />
            );
          })}
        </Card>
      ) : <Notice title="No rides in your plans yet">Mark Going or Maybe on a ride, or take a crew duty, and it appears here.</Notice>}
      <H2>Your meeting action items</H2>
      {plans.jobs.length ? (
        <Card style={{ padding: 0, gap: 0 }}>
          {plans.jobs.map((item, i) => <ActionRow key={item.id} item={item} last={i === plans.jobs.length - 1} showOwner={false} />)}
        </Card>
      ) : <Small>No open meeting action items assigned to you.</Small>}
      <Card style={{ padding: 0, gap: 0 }}>
        <ListRow title="Meetings and votes" subtitle="Check upcoming meetings and club business" lines="all"
          left={<IconBadge icon="people-outline" />} onPress={() => navigation.navigate('Business')} />
        <ListRow last title="Rides in my calendar" subtitle="Your Going rides in your phone’s calendar" lines="all"
          left={<IconBadge icon="calendar-outline" />} onPress={() => navigation.navigate('RideCalendar')} />
      </Card>
      <Button label="Browse rides" kind="secondary" onPress={() => navigation.navigate('Tabs', { screen: 'Rides' })} />
    </Screen>
  );
}
