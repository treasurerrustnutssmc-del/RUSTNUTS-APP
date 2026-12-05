import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { isApprovedMember } from '../domain/access';
import { libraryFor, restoreRouteComparison, routeChapterName, routeComparisonFacts } from '../domain/routes';
import type { ClubData, Route } from '../domain/types';
import { colors, space, type } from '../theme';
import { Body, Button, Card, ListRow, Notice, Screen, Small, Stack } from '../ui/primitives';

function Comparison({ first, second }: { first: Route; second: Route }) {
  const facts = [routeComparisonFacts(first), routeComparisonFacts(second)];
  const rows = Math.max(1, ...facts.map(fact => fact.stops?.length ?? 0));
  const stop = (stops: string[] | null, i: number) => {
    if (stops?.[i]) return `${i + 1}. ${stops[i]}`;
    if (i > 0) return '—';
    return stops ? 'No marked stops' : 'Unavailable';
  };
  return <Card>
    <View style={styles.pair}>
      {[first, second].map(route => <Text key={route.id} style={[styles.cell, type.name]}>{route.name}</Text>)}
    </View>
    <Stack gap={space.xs}>
      <Small>Distance</Small>
      <View style={styles.pair}>
        {facts.map((fact, i) => <Body key={i} style={styles.cell}>{fact.distance}</Body>)}
      </View>
    </Stack>
    <Stack gap={space.xs}>
      <Small>Stops in route order</Small>
      {Array.from({ length: rows }, (_, i) => <View key={i} style={[styles.pair, styles.stop]}>
        {facts.map((fact, side) => <Body key={side} style={styles.cell}>{stop(fact.stops, i)}</Body>)}
      </View>)}
    </Stack>
  </Card>;
}

export function CompareRoutesScreen() {
  const { data, isDemo, me } = useClub();
  if (!isApprovedMember(me)) return null;
  const library = libraryFor(data, 'all');
  if (library.length < 2) return <Screen><Notice>Two routes are needed for a comparison.</Notice></Screen>;
  const storageKey = `rustnuts.routeComparison.v1.${isDemo ? 'demo' : 'live'}.${me.id}`;
  return <Screen><RouteComparisonPanel key={storageKey} library={library} data={data} storageKey={storageKey} /></Screen>;
}

/** The parent keys this panel to the current mode and approved member. Store only the two route IDs. */
function RouteComparisonPanel({ library, data, storageKey }: {
  library: Route[]; data: ClubData; storageKey: string;
}) {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    AsyncStorage.getItem(storageKey).then(value => {
      if (current) setSaved(value);
    }).catch(() => {
      if (current) setError('Couldn’t read the saved pair on this device.');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [storageKey]);

  const restored = restoreRouteComparison(saved, library);
  const selected = draft === null ? restored : draft.flatMap(id => library.find(route => route.id === id) ?? []);
  const pair = selected.length === 2 ? JSON.stringify(selected.map(route => route.id)) : null;
  const remember = async (value: string | null) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (value === null) await AsyncStorage.removeItem(storageKey);
      else await AsyncStorage.setItem(storageKey, value);
      setSaved(value);
      if (value === null) setDraft(selected.map(route => route.id));
    } catch {
      setError('Couldn’t update the saved pair on this device. Try again.');
    } finally { setBusy(false); }
  };

  return <Stack>
    {loading ? <Small>Loading saved pair…</Small> : pair ? <>
      <Comparison first={selected[0]} second={selected[1]} />
      {pair === saved ? <Small>Pair saved on this device.</Small> : null}
      <Button kind="secondary" icon={pair === saved ? 'bookmark' : 'bookmark-outline'}
        label={pair === saved ? 'Forget saved pair' : saved ? 'Replace saved pair' : 'Save pair on this device'}
        busy={busy} onPress={() => void remember(pair === saved ? null : pair)} />
      <Button kind="secondary" label="Choose another pair" disabled={busy} onPress={() => setDraft([])} />
    </> : <>
      {saved && draft === null && restored.length === 0 ? <Small>A saved route is no longer available. Choose a new pair.</Small> : null}
      <Body>{selected.length ? `Compare ${selected[0].name} with…` : 'Choose the first route.'}</Body>
      <Card style={styles.options}>
        {library.filter(route => route.id !== selected[0]?.id).map((route, i, choices) =>
          <ListRow key={route.id} title={route.name} subtitle={routeChapterName(route.chapterId, data)} lines="all"
            last={i === choices.length - 1} onPress={() => setDraft([...selected.map(item => item.id), route.id])} />)}
      </Card>
      {selected.length ? <Button kind="quiet" label="Choose a different first route" onPress={() => setDraft([])} /> : null}
    </>}
    {error ? <View accessibilityLiveRegion="polite"><Small>{error}</Small></View> : null}
  </Stack>;
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: space.md },
  cell: { flex: 1, minWidth: 0 },
  stop: { paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: colors.line },
  options: { padding: 0, gap: 0 },
});
