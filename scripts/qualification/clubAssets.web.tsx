import React, { useEffect, useRef, useState } from 'react';
import { registerRootComponent } from 'expo';
import { useAppFonts } from '../../src/useAppFonts';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ClubContext, EMPTY_DATA, type ClubContextValue } from '../../src/data/clubContext';
import { ChatContext, type ChatContextValue } from '../../src/data/chat/chatContext';
import { ClubAssetsHubProvider, ClubAssetSource } from '../../src/data/clubAssets/ClubAssetsHub';
import { DemoBlockContext } from '../../src/data/chat/demoBlockContext';
import { assetTargetKey, releaseAssetBinding } from '../../src/data/clubAssets/clubAssetSession';
import { ClubAssetsProvider, useClubAssets } from '../../src/data/clubAssets/ClubAssetsProvider';
import {
  createDemoHomeSafeLifetime,
  createLiveHomeSafeLifetime,
  DemoHomeSafeLifetime,
  LiveHomeSafeLifetime,
} from '../../src/data/homeSafeLifetime';
import { createLiveSessionIdentity } from '../../src/data/liveSessionIdentity';
import { RootNavigator } from '../../src/navigation/RootNavigator';
import { Button, Body, Small } from '../../src/ui/primitives';
import { colors } from '../../src/theme';
import type { ClubData, Member } from '../../src/domain/types';
import type { KmInput } from '../../src/domain/busLog';

interface Persona {
  id: string;
  name: string;
  session: string;
  token: string;
}
type Bootstrap = { people: Persona[]; today: string; chapter: string };
type Bus = Pick<ClubData, 'busBookings' | 'busKeys' | 'busKm' | 'busCosts'>;
const emptyBus: Bus = { busBookings: [], busKm: [], busKeys: [], busCosts: [] };
const live = new URLSearchParams(location.search).get('mode') === 'live';
const identity = createLiveSessionIdentity();
let current: Persona | undefined;
// Accessed only by the substitute supabase auth module inside the disposable bundle.
// The real production asset HTTP transport still creates and calls its own client.
Object.assign(globalThis, {
  clubAssetFixtureAuth: {
    identity,
    getSession: async () => ({
      data: { session: current ? { user: { id: current.id }, access_token: current.token } : null },
      error: null,
    }),
  },
});
async function rpc(p: Persona, name: string, body: unknown) {
  const response = await fetch('/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + p.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error('Fixture read or write failed');
  return response.json();
}
async function busFor(person: Persona): Promise<Bus> {
  const data = await rpc(person, 'fixture_bus', {});
  const row = (r: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(r).map(([key, value]) => [
        key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
        value === null && ['notes', 'note', 'decline_reason'].includes(key) ? '' : value,
      ]),
    );
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, (v as Record<string, unknown>[]).map(row)])) as Bus;
}
// A second client can hold an earlier revision while the operator changes the equipment.
// Read the actual register and send the draft through the same protected provider as the screens.
function ParallelHandover({ operator, recipient }: { operator: Persona; recipient: string }) {
  const api = useClubAssets();
  const [draft, setDraft] = useState<{ assetId: string; expected: number } | null>(null);
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  function guard() {
    if (current !== operator) throw Error('Fixture operator changed');
  }
  async function run() {
    setBusy(true);
    let binding;
    try {
      if (!draft) {
        let found: { assetId: string; expected: number } | undefined;
        binding = api.capture(guard, {
          key: assetTargetKey(null, 'fixture:parallel-register'),
          async reread(read, g) {
            const page = await api.port.page('all', { read, cursor: null, limit: 50 }, g);
            const equipment = page.items.filter((a) => a.source === 'managed');
            if (equipment.length !== 1 || page.nextCursor) throw Error('Expected one training asset');
            found = { assetId: equipment[0].id, expected: equipment[0].revision };
            return 'published';
          },
        });
        await api.refresh(binding);
        binding.guard();
        if (!found) throw Error('Training asset unavailable');
        setDraft(found);
        setStatus('Parallel handover prepared');
      } else {
        binding = api.capture(guard, {
          key: assetTargetKey(draft.assetId, 'fixture:parallel-detail'),
          async reread(read, g) {
            const detail = await api.port.detail(draft.assetId, read, g);
            if (!detail.asset || !detail.asset.actions.includes('offer') || detail.asset.revision <= draft.expected)
              throw Error('Expected an updated transferable asset');
            return 'published';
          },
        });
        await api.refresh(binding);
        binding.guard();
        const result = await api.apply({ ...draft, op: 'offer', input: { recipientId: recipient, dueOn: null } }, binding);
        if (!result || 'settled' in result || result.ok || result.code !== 'STALE') throw Error('Expected a stale refusal');
        setStatus('Outdated handover refused (STALE)');
        setDraft(null);
      }
    } catch {
      setStatus('Parallel handover check failed');
    } finally {
      if (binding) releaseAssetBinding(binding);
      setBusy(false);
    }
  }
  return (
    <View>
      <Button
        kind="secondary"
        disabled={busy}
        label={draft ? 'Send prepared parallel handover' : 'Prepare parallel handover'}
        onPress={() => void run()}
      />
      {!!status && <Small>{status}</Small>}
    </View>
  );
}
function Fixture({ seed }: { seed: Bootstrap }) {
  const [members] = useState(() =>
    seed.people.map(
      ({ id, name }) =>
        ({
          id,
          fullName: name,
          roadName: name,
          chapterId: seed.chapter,
          status: 'full',
          approval: 'approved',
          onHiatus: false,
          postingRulesAcceptedOn: seed.today,
        }) as Member,
    ),
  );
  const [blocks] = useState(() => [{ blockerId: members[0].id, blockedId: members[3].id }]);
  const [demo] = useState(() => createDemoHomeSafeLifetime(members[0], members));
  const [life] = useState(() => createLiveHomeSafeLifetime(identity));
  const [actor, setActor] = useState<number | null>(null),
    [bus, setBus] = useState(emptyBus),
    [error, setError] = useState('');
  const switching = useRef(0),
    demoBus = useRef<Bus>({
      ...emptyBus,
      busKeys: [
        {
          id: '42000000-0000-4000-8000-000000000011',
          toId: members[1].id,
          note: 'Training keys',
          loggedBy: members[0].id,
          loggedAt: seed.today + 'T02:00:00Z',
        },
      ],
      busCosts: [
        {
          id: '42000000-0000-4000-8000-000000000012',
          spentOn: seed.today,
          kind: 'other',
          amountCents: 4321,
          litres: null,
          bookingId: null,
          note: 'Training workshop fee',
          loggedBy: members[0].id,
          loggedAt: seed.today + 'T02:00:00Z',
          struckBy: null,
          struckAt: null,
        },
      ],
    });
  async function choose(i: number) {
    const ticket = ++switching.current,
      p = seed.people[i];
    current = p;
    identity.observe(p.id, p.session);
    life.session(p.id);
    life.publishDirectory(members, p.id);
    demo.select(p.id);
    setActor(null);
    setError('');
    try {
      const fresh = live ? await busFor(p) : demoBus.current;
      if (ticket === switching.current) {
        setBus(fresh);
        setActor(i);
      }
    } catch {
      if (ticket === switching.current) setError('Fixture persona could not be loaded.');
    }
  }
  useEffect(() => {
    const stop = life.connectSessionIdentity();
    void choose(0);
    return () => {
      switching.current++;
      stop();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const data: ClubData = {
    ...EMPTY_DATA,
    ...bus,
    members,
    chapters: [{ id: seed.chapter, slug: 'west', name: 'Practice West', area: 'Training', state: 'VIC' }],
    positions: [
      {
        id: '42000000-0000-4000-8000-000000000010',
        chapterId: seed.chapter,
        memberId: members[0].id,
        role: 'treasurer',
        startedOn: seed.today,
        endedOn: null,
      },
    ],
  };
  const p = actor === null ? undefined : seed.people[actor];
  async function saveBus(name: string, args: object, change: (before: Bus) => Bus) {
    if (!p || current !== p) throw Error('Persona changed');
    let result: Bus;
    if (live) {
      await rpc(p, name, args);
      result = await busFor(p);
    } else {
      result = change(demoBus.current);
      demoBus.current = result;
    }
    if (current === p) setBus(result);
  }
  const club = {
    me: actor === null ? null : members[actor],
    data,
    today: seed.today,
    mode: live ? 'live' : 'demo',
    isDemo: !live,
    level: actor === 0 ? 'board' : 'member',
    loading: false,
    needsApplication: false,
    loadError: null,
    refresh: async () => {
      if (live && p) {
        const b = await busFor(p);
        if (current === p) setBus(b);
      }
    },
    logBusKm: async (v: KmInput) =>
      saveBus('log_bus_km', { p_km: v.km, p_on: v.readOn, p_booking: v.bookingId, p_note: v.note }, (b) => ({
        ...b,
        busKm: [
          ...(b.busKm ?? []),
          {
            ...v,
            id: crypto.randomUUID(),
            loggedBy: p!.id,
            loggedAt: new Date().toISOString(),
            struckBy: null,
            struckAt: null,
          },
        ],
      })),
    strikeBusKm: async (id: string) =>
      saveBus('strike_bus_km', { p_id: id }, (b) => ({
        ...b,
        busKm: (b.busKm ?? []).map((k) => (k.id === id ? { ...k, struckBy: p!.id, struckAt: new Date().toISOString() } : k)),
      })),
  } as ClubContextValue;
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: colors.ink }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {seed.people.slice(0, 3).map((person, i) => (
            <Button key={person.id} kind="secondary" label={'Use ' + person.name} onPress={() => void choose(i)} />
          ))}
        </View>
        {error && <Body>{error}</Body>}
        <Small>{p ? 'Viewing as ' + p.name : 'Loading fixture persona'}</Small>
        <ClubAssetsHubProvider>
          {p && (
            <ClubContext.Provider value={club}>
              <ChatContext.Provider
                value={
                  {
                    ready: true,
                    blocks: blocks.filter((b) => b.blockerId === p.id || b.blockedId === p.id),
                    unreadTotal: 0,
                    captureAssetBlockEvidence: () => () => true,
                  } satisfies Pick<
                    ChatContextValue,
                    'ready' | 'blocks' | 'unreadTotal' | 'captureAssetBlockEvidence'
                  > as unknown as ChatContextValue
                }
              >
                <DemoBlockContext.Provider value={blocks}>
                  <DemoHomeSafeLifetime.Provider value={demo}>
                    <LiveHomeSafeLifetime.Provider value={life}>
                      <ClubAssetSource.Provider
                        value={{ read: () => data, trusted: () => current === p, token: () => current?.token ?? null }}
                      >
                        <ClubAssetsProvider key={p.id}>
                          {actor === 0 && <ParallelHandover operator={p} recipient={members[2].id} />}
                          <RootNavigator />
                        </ClubAssetsProvider>
                      </ClubAssetSource.Provider>
                    </LiveHomeSafeLifetime.Provider>
                  </DemoHomeSafeLifetime.Provider>
                </DemoBlockContext.Provider>
              </ChatContext.Provider>
            </ClubContext.Provider>
          )}
        </ClubAssetsHubProvider>
      </View>
    </SafeAreaProvider>
  );
}
function App() {
  const [seed, setSeed] = useState<Bootstrap | null>(null),
    [error, setError] = useState('');
  const ready = useAppFonts();
  useEffect(() => {
    fetch('/fixture')
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setSeed)
      .catch(() => setError('Fixture setup failed.'));
  }, []);
  return seed && ready ? <Fixture seed={seed} /> : <Body>{error || 'Loading training registerâ€¦'}</Body>;
}
registerRootComponent(App);
