import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { Text, View } from 'react-native';
import { type as typography } from '../theme';
import { useClubAssets } from '../data/clubAssets/ClubAssetsProvider';
import {
  assetEvidenceCurrent,
  assetDraftCurrent,
  assetTargetKey,
  current,
  releaseAssetBinding,
  unavailable,
  type ScreenBinding,
} from '../data/clubAssets/clubAssetSession';
import {
  BUS_ID,
  uuid,
  validDay,
  type AssetDraft,
  type AssetFilter,
  type AssetStream,
  type Cue,
  type Guard,
  type Op,
  type Paging,
} from '../data/clubAssets/clubAssetContract';
import type { ReadPort } from '../data/clubAssets/clubAssetLive';
import { formatAuDate, parseAuDate } from '../domain/dates';
import type { RootScreen } from '../navigation/types';
import {
  Body,
  Button,
  Card,
  Choices,
  ConfirmButton,
  H1,
  ListRow,
  Screen,
  SectionTitle,
  Small,
  Stack,
} from '../ui/primitives';

type ViewReader<T> = (port: ReadPort, generation: string, guard: Guard) => Promise<T>;
export function parseEquipmentDate(input: string) {
  const day = parseAuDate(input)?.padStart(10, '0');
  return validDay(day) ? day : null;
}
export function useEquipmentEntry() {
  const { accountCurrent } = useClubAssets();
  const navigation = useNavigation();
  return () => navigation.isFocused() && accountCurrent();
}
export const cueLabels: Record<Cue, string> = {
  flag: 'Flagged for attention',
  hold: 'On hold',
  custody_check: 'Physical location needs checking',
  custodian_check: 'Custodian needed',
  return_overdue: 'Return overdue',
  return_today: 'Return due today',
  service_due: 'Service due',
  reading_needed: 'Odometer reading needed',
};
export const streamLabels: Record<AssetStream, string> = {
  open: 'Service and attention',
  closed: 'Closed tasks and flags',
  work: 'Service history',
  custody: 'Custody history',
  decisions: 'Service decisions',
};
export const custodyLabels = {
  register: 'Register equipment',
  rename: 'Rename equipment',
  appoint: 'Change custodian',
  hold: 'Change hold',
  offer: 'Offer handover',
  receive: 'Confirm club storage',
  retire: 'Retire equipment',
} as const;
export type CustodyAction = keyof typeof custodyLabels;
export const custodyOps: Record<CustodyAction, Op> = {
  register: 'register',
  rename: 'rename',
  appoint: 'appoint',
  hold: 'set_hold',
  offer: 'offer',
  receive: 'receive_store',
  retire: 'retire',
};

export async function readPageSet<P extends { items: { id: string }[]; nextCursor: string | null }>(
  count: number,
  read: string,
  guard: Guard,
  fetch: (paging: Paging) => Promise<P>,
) {
  let page = await fetch({ read, cursor: null, limit: 20 });
  const items: P['items'] = [...page.items];
  for (let i = 1; i < count && page.nextCursor; i++) {
    guard();
    page = await fetch({ read, cursor: page.nextCursor, limit: 20 });
    items.push(...page.items);
  }
  return { ...page, items };
}

export function useAssetView<T>(
  route: string,
  subject: string | null,
  view: string,
  read: ViewReader<T>,
  { valid = true, captureReadGuard, recoverFromRegister = false }: {
    valid?: boolean;
    captureReadGuard?: (guard: Guard) => Guard;
    recoverFromRegister?: boolean;
  } = {},
) {
  const api = useClubAssets(),
    focused = useIsFocused(),
    navigation = useNavigation();
  const owner = JSON.stringify([api.scope, route, subject, view]);
  const committedOwner = useRef(owner);
  useLayoutEffect(() => {
    committedOwner.current = owner;
  }, [owner]);
  const occurrence = useRef(0);
  const active = useRef<ScreenBinding | null>(null);
  const [captured, setCaptured] = useState<{ owner: string; binding: ScreenBinding } | null>(null);
  // While a member types, the preceding published picker may authorize text entry until its
  // actual hard deadline. Its rows and commands are retired as soon as its query changes.
  type InputGrant = { binding: ScreenBinding; generation: string; scope: string };
  const [inputGrant, setInputGrant] = useState<InputGrant | null>(null);
  const retained = useRef<InputGrant | null>(null);
  const endInputPoll = useRef<(() => void) | null>(null);
  const retireInput = useCallback(() => {
    const old = retained.current;
    retained.current = null;
    endInputPoll.current?.();
    endInputPoll.current = null;
    if (old && active.current !== old.binding) releaseAssetBinding(old.binding);
  }, []);
  useLayoutEffect(() => () => retireInput(), [retireInput]);
  const latest = useRef<{ binding: ScreenBinding; generation: string } | null>(null);
  const [projection, publish] = useState<{ owner: string; binding: ScreenBinding; generation: string; value: T } | null>(
    null,
  );
  const [error, setError] = useState<{ owner: string; text: string } | null>(null);
  const [attempt, retryCapture] = useState(0);
  // One closure per focused route and visible page set. New provider renders for the same scope
  // report expiry and command status; they must not restart the traversal.
  useFocusEffect(
    useCallback(() => {
      if (!api.allowed || !valid) return;
      let live = true;
      let binding: ScreenBinding;
      const fail = () => {
        if (live) setError({ owner, text: 'Could not read this equipment view. Refresh to try again.' });
      };
      try {
        binding = api.capture(
          () => {
            if (
              !navigation.isFocused() ||
              ((!live || committedOwner.current !== owner) && retained.current?.binding !== binding)
            )
              unavailable();
          },
          {
            key: assetTargetKey(subject, JSON.stringify([route, view, ++occurrence.current])),
            async reread(generation, bindingGuard) {
              const guard = captureReadGuard?.(bindingGuard) ?? bindingGuard;
              try {
                if (!live || committedOwner.current !== owner) {
                  // The replacement picker already owns the in-flight read. A poll of its
                  // predecessor must neither read old rows nor shorten the original deadline.
                  if (retained.current?.binding === binding)
                    await new Promise<void>((resolve) => {
                      endInputPoll.current = resolve;
                    });
                  unavailable();
                }
                const value = await read(api.port, generation, guard);
                guard();
                if (!live || committedOwner.current !== owner) unavailable();
                latest.current = { binding, generation };
                publish({ owner, binding, generation, value });
                setError(null);
                return 'published';
              } catch (e) {
                if (current(guard)) fail();
                throw e;
              }
            },
          },
        );
        active.current = binding;
        setCaptured({ owner, binding });
        void api.refresh(binding).catch(fail);
      } catch {
        fail();
      }
      return () => {
        live = false;
        if (!navigation.isFocused()) retireInput();
        if (binding && retained.current?.binding !== binding) releaseAssetBinding(binding);
        active.current = null;
        latest.current = null;
      };
      // read and api are intentionally captured by their full scope and view identity above.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [owner, api.allowed, valid, attempt, navigation, retireInput]),
  );

  const shown =
    focused &&
    valid &&
    api.allowed &&
    projection?.owner === owner &&
    assetEvidenceCurrent(projection.binding, projection.generation)
      ? projection
      : null;
  // The form can keep its local keystrokes during a replacement read, without displaying old data.
  const draftData = focused && valid && api.allowed && projection?.owner === owner &&
    assetDraftCurrent(projection.binding, projection.generation) ? projection.value : undefined;
  const usable = () =>
    !!shown &&
    committedOwner.current === owner &&
    shown.binding === active.current &&
    assetEvidenceCurrent(shown.binding, shown.generation);
  const continuingInput =
    !!inputGrant &&
    inputGrant.scope === api.scope &&
    focused &&
    !shown &&
    error?.owner !== owner &&
    assetEvidenceCurrent(inputGrant.binding, inputGrant.generation);
  if (inputGrant && ((shown?.binding !== inputGrant.binding && !continuingInput) || !focused)) setInputGrant(null);
  useLayoutEffect(() => {
    if (!inputGrant) retireInput();
  }, [inputGrant, retireInput]);
  function continueInput() {
    if (committedOwner.current !== owner) return false;
    if (shown && usable()) {
      const grant = { binding: shown.binding, generation: shown.generation, scope: api.scope };
      retireInput();
      retained.current = grant;
      setInputGrant(grant);
      return true;
    }
    return (
      continuingInput && inputGrant === retained.current && assetEvidenceCurrent(inputGrant.binding, inputGrant.generation)
    );
  }
  const refresh = () => {
    const b = active.current;
    if (!b || !current(b.guard)) {
      retryCapture((n) => n + 1);
      return;
    }
    setError(null);
    void api.refresh(b).catch(() => {
      if (current(b.guard)) setError({ owner, text: 'Refresh failed. Try again.' });
    });
  };
  const busy = api.pending !== null || api.phase === 'sending' || api.phase === 'saved_refreshing';
  const matches = api.pending && (api.pending.assetId === subject ||
    (subject === null && (api.pending.op === 'register' || recoverFromRegister)));
  async function submit(draft: AssetDraft, done?: (id: string) => void) {
    if (!shown || !usable() || busy) return;
    const b = shown.binding;
    try {
      const result = await api.apply(draft, b);
      if (!result && current(b.guard)) setError({ owner, text: 'Check the current record before trying the action again.' });
      const evidence = latest.current;
      if (
        result &&
        'ok' in result &&
        result.ok &&
        result.op === draft.op &&
        result.assetId === draft.assetId &&
        evidence?.binding === b &&
        assetEvidenceCurrent(b, evidence.generation)
      )
        done?.(result.assetId);
    } catch {
      if (current(b.guard)) setError({ owner, text: 'Check the entries and refresh the record before trying again.' });
    }
  }
  const recovery =
    matches &&
    api.pending &&
    !(recoverFromRegister && api.savedOnRegister) &&
    captured?.owner === owner &&
    focused &&
    (api.phase === 'uncertain' || api.phase === 'saved_refresh_failed')
      ? { binding: captured.binding, pending: api.pending }
      : null;
  const publishedRecovery = useRef<typeof recovery>(null);
  useLayoutEffect(() => {
    publishedRecovery.current = recovery;
    return () => {
      publishedRecovery.current = null;
    };
  });
  async function check(done?: (id: string) => void) {
    if (
      !recovery ||
      publishedRecovery.current !== recovery ||
      active.current !== recovery.binding ||
      !current(recovery.binding.guard)
    )
      return;
    publishedRecovery.current = null;
    const { binding: b, pending } = recovery;
    try {
      if (subject === null && pending.op !== 'register') {
        await api.checkFromRegister(b, pending.assetId);
        return;
      }
      const result = await api.check(b);
      const evidence = latest.current;
      if (
        result &&
        'ok' in result &&
        result.ok &&
        result.op === pending.op &&
        result.assetId === pending.assetId &&
        evidence?.binding === b &&
        assetEvidenceCurrent(b, evidence.generation)
      )
        done?.(result.assetId);
    } catch {
      if (current(b.guard)) setError({ owner, text: 'Check failed. Try checking the same action again.' });
    }
  }
  return {
    data: shown?.value,
    draftData,
    continuingInput,
    continueInput,
    usable,
    submit,
    busy,
    owner,
    check,
    refresh,
    refreshSources: () => {
      if (navigation.isFocused() && committedOwner.current === owner) void api.refreshSources().catch(() => {});
    },
    phase: api.phase,
    recover: !!recovery,
    message: !valid
      ? 'Equipment route unavailable.'
      : [api.problem, error?.owner === owner ? error.text : null].filter(Boolean).join(' ') ||
        (api.phase === 'sending'
          ? 'Sending the actionâ€¦'
          : api.phase === 'saved_refreshing'
            ? 'Checking the saved recordâ€¦'
            : api.phase === 'ready' && shown
              ? 'Action saved.'
              : !shown
                ? 'Checking equipmentâ€¦'
                : null),
    canRefresh: valid && api.allowed,
    needsClubRefresh: valid && !api.allowed && !!api.problem?.startsWith('Reconnect'),
  };
}
export function AssetStatus({
  view,
  done,
}: {
  view: Pick<
    ReturnType<typeof useAssetView>,
    'message' | 'recover' | 'check' | 'refresh' | 'refreshSources' | 'canRefresh' | 'needsClubRefresh'
  >;
  done?: (id: string) => void;
}) {
  return (
    <Stack>
      <View accessibilityLiveRegion="polite" aria-live="polite">
        {view.message && <Body>{view.message}</Body>}
      </View>
      {view.recover && <Button label="Check original action" onPress={() => void view.check(done)} />}
      {view.needsClubRefresh && (
        <Button label="Refresh club" kind="secondary" onPress={view.refreshSources} />
      )}
      {view.canRefresh && <Button label="Refresh equipment" kind="quiet" onPress={view.refresh} />}
    </Stack>
  );
}
function actionTitle(label: string) {
  // With the shared row padding, a one-line title still has a 48-point press target.
  return <Text style={[typography.name, { minHeight: 24 }]}>{label}</Text>;
}
const filters: { value: AssetFilter; label: string }[] = [
  { value: 'all', label: 'All equipment' },
  { value: 'mine', label: 'Mine' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'retired', label: 'Retired' },
];
export function ClubAssetsScreen(props: RootScreen<'ClubAssets'>) {
  const api = useClubAssets();
  return <Register key={api.scope} {...props} />;
}
function Register({ route, navigation }: RootScreen<'ClubAssets'>) {
  const [filter, select] = useState<AssetFilter>('all'),
    [pages, setPages] = useState(1);
  const v = useAssetView(route.key, null, JSON.stringify([filter, pages]), async (port, read, g) =>
    readPageSet(pages, read, g, (q) => port.page(filter, q, g)),
    { recoverFromRegister: true },
  );
  const page = v.data;
  return (
    <Screen>
      <H1>Club equipment</H1>
      <Choices
        minChoiceHeight={48}
        label="Show equipment"
        value={filter}
        options={filters.filter((f) => f.value !== 'retired' || page?.canReadRetired)}
        onChange={(f) => {
          select(f);
          setPages(1);
        }}
      />
      {page && (
        <>
          {page.items.length ? (
            <Card>
              {page.items.map((a) => (
                <ListRow
                  key={a.id}
                  title={a.label}
                  lines="all"
                  subtitle={[
                    ...(a.source === 'rusty_bus' ? ['Bookings, keys and service'] : [
                      a.status === 'active' ? 'Status: Active' : 'Status: Retired',
                      'Custodian: ' + (a.custodianLabel ?? 'Unassigned'),
                      'Physical holder: ' + (a.holderLabel ?? 'Unknown'),
                    ]),
                    a.leadCue && cueLabels[a.leadCue],
                  ]
                    .filter(Boolean)
                    .join(' Â· ')}
                  onPress={() => {
                    if (v.usable()) {
                      if (a.id === BUS_ID) navigation.navigate('Bus');
                      else navigation.navigate('ClubAsset', { id: a.id });
                    }
                  }}
                />
              ))}
            </Card>
          ) : (
            <Body>{filter === 'attention' ? 'No equipment needs attention today.' : 'No equipment in this view.'}</Body>
          )}
          {page.nextCursor && (
            <Button
              label="Show more equipment"
              kind="secondary"
              onPress={() => {
                if (v.usable()) setPages((p) => p + 1);
              }}
            />
          )}
          {page.canAdd && (
            <Button
              label={custodyLabels.register}
              onPress={() => {
                if (v.usable()) navigation.navigate('ClubAssetCustody', { id: null, action: 'register' });
              }}
            />
          )}
        </>
      )}
      <AssetStatus view={v} done={(id) => navigation.navigate('ClubAsset', { id })} />
    </Screen>
  );
}
export function ClubAssetScreen({ route, navigation }: RootScreen<'ClubAsset'>) {
  const id = route.params?.id;
  const v = useAssetView(route.key, id, 'detail', (p, r, g) => p.detail(id, r, g), { valid: uuid(id) && id !== BUS_ID });
  const a = v.data?.asset;
  return (
    <Screen>
      {a ? (
        <>
          <H1>{a.label}</H1>
          <Card>
            <Body strong>
              {a.status === 'retired'
                ? 'Retired equipment'
                : a.held
                  ? 'On hold'
                  : a.kind === 'vehicle'
                    ? 'Club vehicle'
                    : 'Club equipment'}
            </Body>
            <Body>Physical holder: {a.holderLabel ?? 'Unknown'}</Body>
            <Body>Custodian: {a.custodianLabel ?? 'Unassigned'}</Body>
            {a.returnOn && <Body>Return due {formatAuDate(a.returnOn)}</Body>}
            {a.leadCue && <Body>{cueLabels[a.leadCue]}</Body>}
            {a.openFlags > 0 && <Small>Open flags: {a.openFlags}</Small>}
            {a.dueServices > 0 && <Small>Services due: {a.dueServices}</Small>}
            {a.needsReading > 0 && <Small>Schedules needing an odometer reading: {a.needsReading}</Small>}
          </Card>
          {a.pending && (
            <Card>
              <SectionTitle title="Awaiting physical handover" />
              <Body>Offered to {a.pending.recipientLabel}</Body>
              {a.pending.dueOn && <Small>Proposed return {formatAuDate(a.pending.dueOn)}</Small>}
              {(['accept', 'decline', 'cancel_offer'] as const)
                .filter((op) => a.actions.includes(op))
                .map((op) => {
                  const label = {
                    accept: 'Confirm physical receipt',
                    decline: 'Decline handover',
                    cancel_offer: 'Cancel handover offer',
                  }[op];
                  return (
                    <ConfirmButton
                      key={op + a.pending!.id}
                      label={label}
                      confirmLabel={
                        op === 'accept' ? 'Yes, I have it' : op === 'decline' ? 'Yes, decline' : 'Yes, cancel offer'
                      }
                      disabled={v.busy}
                      onConfirm={() =>
                        void v.submit({ op, assetId: id, expected: a.revision, input: { offerId: a.pending!.id } })
                      }
                    />
                  );
                })}
            </Card>
          )}
          <Card>
            {(Object.keys(custodyOps) as CustodyAction[])
              .filter((k) => a.actions.includes(custodyOps[k]))
              .map((action) => (
                <ListRow
                  key={action}
                  title={actionTitle(custodyLabels[action])}
                  onPress={() => {
                    if (v.usable()) navigation.navigate('ClubAssetCustody', { id, action });
                  }}
                />
              ))}
            {a.streams.map((stream) => (
              <ListRow
                key={stream}
                title={actionTitle(streamLabels[stream])}
                onPress={() => {
                  if (v.usable()) navigation.navigate('ClubAssetService', { id, stream });
                }}
              />
            ))}
          </Card>
        </>
      ) : v.data ? (
        <Body>This equipment is unavailable.</Body>
      ) : null}
      <AssetStatus view={v} />
    </Screen>
  );
}
