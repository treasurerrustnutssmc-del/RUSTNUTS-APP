import React, { useCallback, useMemo, useState } from 'react';
import { useClub } from '../data/ClubStore';
import { useBikeMaintenance } from '../data/BikeMaintenanceProvider';
import { loadServiceReminders } from '../data/serviceReminders';
import { ReminderEntryLink } from '../data/chosenRemindersContext';
import { MAINTENANCE_ACCOUNT, maintenanceBikeLabel, type MaintenanceApi } from '../domain/bikeMaintenance';
import { serviceRemindersFor, type ServiceReminder, type ServiceReminderSnapshot } from '../domain/serviceReminders';
import type { RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Card, H2, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';
import { useMaintenanceRead } from './bikeMaintenance';
import { serviceReminderLines, serviceReminderTarget } from './serviceRemindersModel';

type LoadedReminders = { snapshot: ServiceReminderSnapshot; current: () => boolean };

export function ServiceRemindersScreen(props: RootScreen<'ServiceReminders'>) {
  const { sessionKey } = useBikeMaintenance();
  return <ServiceReminders key={sessionKey} {...props} />;
}

function ServiceReminders({ navigation }: RootScreen<'ServiceReminders'>) {
  const { me, today } = useClub();
  const { capture } = useBikeMaintenance();
  const ownerId = me?.id ?? '';
  const load = useCallback(async (api: MaintenanceApi): Promise<LoadedReminders> => {
    const current = capture();
    return { snapshot: await loadServiceReminders(api, ownerId, current), current };
  }, [capture, ownerId]);
  const state = useMaintenanceRead<LoadedReminders | null>(null, load);
  const loaded = state.data?.current() ? state.data : null;
  const groups = useMemo(() => loaded ? serviceRemindersFor(ownerId, loaded.snapshot, today) : null, [loaded, ownerId, today]);
  const error = state.error ?? (state.data && !loaded ? MAINTENANCE_ACCOUNT : null);
  const total = groups ? groups.due.length + groups.readingNeeded.length + groups.upcoming.length : 0;
  const open = (row: ServiceReminder) => {
    if (!loaded || !navigation.isFocused()) return;
    const target = serviceReminderTarget(loaded.snapshot, loaded.current, row.book.id, row.task.id);
    if (target) navigation.navigate('BikeMaintenanceBook', target);
  };
  return (
    <Screen onRefresh={state.refresh}>
      <Body>Your tasks across active bikes. Only you can see these reminders. Open a task to record work or update its bike’s odometer.</Body>
      <Small>Dates use the club day. Kilometres use your last recorded reading; they do not update automatically.</Small>
      {error ? <><Notice title="Reminders unavailable" tone="danger">{error}</Notice><Button label="Try again" kind="secondary" onPress={() => void state.refresh()} /></> :
        state.loading || !groups ? <Small>Loading your service tasks…</Small> :
        total === 0 ? <Notice title="No open service tasks">Add a task in a bike’s Service history to see it here. Tasks for removed bikes are paused.</Notice> : <>
          <ReminderSection title="Due now" rows={groups.due} onOpen={open} />
          <ReminderSection title="Reading needed" rows={groups.readingNeeded} onOpen={open} />
          <ReminderSection title="Coming up" rows={groups.upcoming} onOpen={open} />
        </>}
      <Button label="Open service history" kind="secondary" onPress={() => navigation.navigate('BikeMaintenance')} />
      <ReminderEntryLink>{current => <Button label="Personal reminders" kind="secondary" onPress={() => {
        if (current() && navigation.isFocused()) navigation.navigate('ChosenReminders', {entry:'direct'});
      }}/>}</ReminderEntryLink>
    </Screen>
  );
}

function ReminderSection({ title, rows, onOpen }: { title: string; rows: ServiceReminder[]; onOpen: (row: ServiceReminder) => void }) {
  const [limit, setLimit] = useState(25);
  if (!rows.length) return null;
  const visible = rows.slice(0, limit);
  return <>
    <H2>{title}</H2>
    <Card style={{ padding: 0, gap: 0 }}>
      {visible.map((row, i) => {
        const bike = maintenanceBikeLabel(row.book);
        const lines = serviceReminderLines(row);
        return <ListRow key={`${row.book.id}:${row.task.id}`} title={row.task.title} lines="all" last={i === visible.length - 1}
          accessibilityLabel={`${row.task.title}. ${bike}. ${lines.join('. ')}. Open service history.`}
          subtitle={<Stack gap={space.xs}><Small>{bike}</Small>{lines.map(line => <Small key={line}>{line}</Small>)}</Stack>}
          onPress={() => onOpen(row)} />;
      })}
    </Card>
    {rows.length > limit ? <Button label={`Show more ${title.toLowerCase()} tasks`} kind="quiet" onPress={() => setLimit(n => n + 25)} /> : null}
  </>;
}
