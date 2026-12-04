import { randomUUID } from 'expo-crypto';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMemberBookmarks } from '../data/MemberBookmarksProvider';
import { bookmarkKey, type BookmarkRef } from '../domain/memberBookmarks';
import type { SavedCollection, SavedCollectionCommand } from '../domain/savedCollections';
import type { RootParams, RootScreen } from '../navigation/types';
import { space } from '../theme';
import { Body, Button, Field, H1, ListRow, Small, Stack } from '../ui/primitives';
import { SavedItemRow, SavedStatus, savedRowLabel, savedStyles, useSavedView } from '../ui/SavedItemRow';

type Mode = { kind: 'index' } | { kind: 'detail' | 'choose'; id: string } | { kind: 'organise'; ref: BookmarkRef & { instanceId: string } };
type Saved = ReturnType<typeof useMemberBookmarks>;
type JoinedRow = NonNullable<Saved['collections']['joined']['rows']>[number];
type NameDraft = { id: object; name: string; revision: number | null };
type Navigation = RootScreen<'SavedCollections'>['navigation'] | RootScreen<'SavedCollection'>['navigation'];
const keepItem = 'Removing from a collection keeps the item in Saved.';

function pickerMode(params: RootParams['SavedCollections']): Mode {
  if (params && 'organize' in params) return { kind: 'organise', ref: params.organize };
  if (params && 'chooseFor' in params) return { kind: 'choose', id: params.chooseFor };
  return { kind: 'index' };
}
export function SavedCollectionsScreen({ navigation, route }: RootScreen<'SavedCollections'>) {
  return <CollectionSurface key={JSON.stringify(route.params)} navigation={navigation} mode={pickerMode(route.params)} />;
}
export function SavedCollectionScreen({ navigation, route }: RootScreen<'SavedCollection'>) {
  return <CollectionSurface key={route.params.collectionId} navigation={navigation} mode={{ kind: 'detail', id: route.params.collectionId }} />;
}
function CollectionSurface({ navigation, mode }: { navigation: Navigation; mode: Mode }) {
  const { collections } = useMemberBookmarks();
  const paired = mode.kind !== 'index';
  const view = useSavedView(navigation, paired ? collections.refreshJoined : collections.refresh,
    paired ? collections.retainJoined : undefined);
  return <View style={savedStyles.screen}>{view.current() ?
    <CollectionBody key={view.visit} navigation={navigation} mode={mode} view={view} /> : null}</View>;
}

function Recovery({ view }: { view: ReturnType<typeof useSavedView> }) {
  const c = view.saved.collections;
  const recover = (action: () => Promise<void>) => {
    const latest = view.latest.current.collections;
    if (view.current() && c.pending && latest.pending === c.pending && latest.outcome === c.outcome) void action();
  };
  if (c.outcome === 'sending') return <SavedStatus>Checking your collection change…</SavedStatus>;
  if (c.outcome === 'accepted-refresh-failed') return <Stack>
    <SavedStatus>Change saved. Couldn’t refresh collections.</SavedStatus>
    <Button label="Retry refresh" onPress={() => recover(c.phase === 'ready' && c.joined.phase === 'error' ? c.refreshJoined : c.refresh)} />
  </Stack>;
  if (c.outcome === 'uncertain' || c.outcome === 'unconfirmed') return <Stack>
    <SavedStatus>{c.outcome === 'unconfirmed' ? 'Not confirmed yet.' : c.actionError ?? 'Couldn’t confirm this change.'}</SavedStatus>
    <Button label="Check change" onPress={() => recover(c.check)} />
    <Button label="Retry same change" kind="secondary" onPress={() => recover(c.retry)} />
  </Stack>;
  return c.actionError ? <SavedStatus>{c.actionError}</SavedStatus> : null;
}

function DeleteCollection({ current, onDelete }: { current: () => boolean; onDelete: () => void }) {
  type Step = { armedUnder: (() => boolean) | null };
  const [step, setStep] = useState<Step>({ armedUnder: null });
  const active = useRef(step);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // Retire this exact arming inside the press event. A retained Yes can arrive before React commits Cancel.
  const advance = (armedUnder: Step['armedUnder']) => {
    if (!mounted.current || active.current !== step) return false;
    const next = { armedUnder };
    active.current = next;
    setStep(next);
    return true;
  };
  if (!step.armedUnder?.()) return <Button label="Delete collection" kind="danger"
    onPress={() => { if (current()) advance(current); }} />;
  return <View style={savedStyles.actions}>
    <Button label="Yes, delete" kind="danger" onPress={() => {
      if (step.armedUnder?.() && current() && advance(null)) onDelete();
    }} />
    <Button label="Cancel" kind="quiet" onPress={() => advance(null)} />
  </View>;
}

function CollectionBody({ navigation, mode, view }: {
  navigation: Navigation; mode: Mode; view: ReturnType<typeof useSavedView>;
}) {
  const { collections: c } = view.saved, { joined } = c;
  const insets = useSafeAreaInsets();
  const [draftState, setDraft] = useState<NameDraft | null>(null);
  const activeDraft = useRef<NameDraft | null>(null);
  const edit = useCallback((next: NameDraft | null) => {
    activeDraft.current = next;
    setDraft(next);
  }, []);
  useLayoutEffect(() => () => { activeDraft.current = null; }, []);
  const [notice, setNotice] = useState<string | null>(null);
  const origin = useRef<{ requestId: string; collectionId: string; current: () => boolean } | null>(null);
  const paired = mode.kind !== 'index';
  const reload = paired ? c.refreshJoined : c.refresh;
  const retryRead = () => { if (view.current()) { view.clearError(); void reload(); } };
  const phase = paired ? joined.phase : c.phase;
  const ready = phase === 'ready';
  const readCurrent = c.captureView(paired ? 'joined' : 'index');
  const current = () => view.current() && readCurrent();
  const collection = 'id' in mode ? joined.collections?.find(item => item.id === mode.id) : undefined;
  const item = mode.kind === 'organise' ? joined.rows?.find(row =>
    bookmarkKey(row) === bookmarkKey(mode.ref) && row.instanceId === mode.ref.instanceId) : undefined;

  const draft = draftState && (draftState.revision === null || draftState.revision === collection?.revision) ? draftState : null;
  const beginEdit = (group?: SavedCollection) => {
    const revision = group?.revision ?? null;
    if (current() && (!activeDraft.current || activeDraft.current.revision !== revision)) {
      edit({ id: {}, name: group?.name ?? '', revision });
    }
  };

  useEffect(() => {
    const from = origin.current;
    if (!c.confirmed || !from || !from.current() || !readCurrent()) return;
    const receipt = c.consumeConfirmed(from.requestId, from.collectionId);
    if (!receipt) return;
    origin.current = null;
    if (receipt.op === 'rename' || receipt.op === 'create') edit(null);
    if (!from.current() || !readCurrent()) return;
    if (receipt.op === 'create') {
      if (receipt.destination === 'index') setNotice('This collection is unavailable.');
      else if (mode.kind === 'index') navigation.push('SavedCollection', { collectionId: receipt.collectionId });
    } else if (receipt.op === 'delete' && mode.kind === 'detail') navigation.goBack();
  }, [c, edit, mode.kind, navigation, readCurrent]);

  const apply = (command: SavedCollectionCommand) => {
    // The provider publishes pending synchronously, before a second press can pass this ready-view guard.
    if (!current()) return;
    origin.current = { requestId: command.requestId, collectionId: command.collectionId, current: view.current };
    setNotice(null);
    void c.apply(command);
  };
  const setItem = (group: SavedCollection, row: JoinedRow, present: boolean) => {
    if (!current() || (present && !row.target)) return;
    apply({ op: 'setItem', requestId: randomUUID(), collectionId: group.id, expectedRevision: group.revision,
      ref: { kind: row.kind, targetId: row.targetId }, present, instanceId: present ? row.instanceId : null });
  };
  const form = draft !== null ? <Stack>
    <Field label="Collection name" hint="1 to 60 characters" value={draft.name} onChangeText={name => {
      if (current() && activeDraft.current?.id === draft.id) edit({ ...draft, name });
    }} autoFocus returnKeyType="done" />
    <Button label={mode.kind === 'detail' ? 'Save name' : 'Create'} onPress={() => {
      if (!current() || activeDraft.current !== draft) return;
      const requestId = randomUUID();
      if (mode.kind === 'detail') {
        if (collection && draft.revision === collection.revision) apply({
          op: 'rename', requestId, collectionId: collection.id, expectedRevision: draft.revision, name: draft.name
        });
      } else apply({ op: 'create', requestId, collectionId: requestId, name: draft.name });
    }} />
    <Button label="Cancel" kind="quiet" onPress={() => { if (activeDraft.current?.id === draft.id) edit(null); }} />
  </Stack> : null;
  const missing = ready && ((mode.kind === 'organise' && !item) || ('id' in mode && !collection));
  const locked = !!c.pending;
  const visible = ready && !locked && !missing;
  const groupMode = mode.kind === 'index' || mode.kind === 'organise';
  const groups = mode.kind === 'index' ? c.index?.collections : joined.collections;
  const rows = mode.kind === 'detail' ? joined.rows?.filter(row => row.collectionIds.includes(mode.id)) : joined.rows;
  const pendingRecovery = <Recovery view={view} />;
  let header: React.ReactElement | undefined;
  if (locked) header = pendingRecovery;
  else if (!ready) {
    const error = paired ? joined.error : c.readError;
    header = <Stack>{pendingRecovery}
      <SavedStatus>{phase === 'loading' ? groupMode ? 'Checking your collections…' : 'Checking this collection…' : error}</SavedStatus>
      {phase === 'error' ? <Button label="Try again" onPress={retryRead} /> : null}
    </Stack>;
  } else if (missing) header = <Stack>{pendingRecovery}
    <SavedStatus>{mode.kind === 'organise' ? 'This save is no longer available.' : 'This collection is unavailable.'}</SavedStatus>
  </Stack>;
  else if (groupMode) header = <Stack>
    {item ? <><SavedItemRow row={item} index={0} />{!item.collectionIds.length ? <Small>{keepItem}</Small> : null}</> : null}
    {!groups?.length ? <SavedStatus>Keep related Saved items together.</SavedStatus> : null}
    {pendingRecovery}
    {notice ? <SavedStatus>{notice}</SavedStatus> : null}
    {form ?? (mode.kind === 'index' || item?.target ? <Button label="New collection" onPress={() => beginEdit()} /> : null)}
  </Stack>;
  else if (collection) header = <Stack>
    <H1>{collection.name}</H1>
    {mode.kind === 'choose' ? <Body>Choose from Saved</Body> : null}
    {pendingRecovery}
    {view.error ? <><SavedStatus>{view.error}</SavedStatus><Button label="Try again" onPress={retryRead} /></> : null}
    {mode.kind === 'detail' ? <>
      {form ?? <>
        <Button label="Choose from Saved" onPress={() => { if (current()) navigation.push('SavedCollections', { chooseFor: collection.id }); }} />
        <Button label="Rename collection" kind="secondary" onPress={() => beginEdit(collection)} />
      </>}
      {!rows?.length ? <SavedStatus>No items in this collection yet.</SavedStatus> : null}
    </> : !rows?.length ? <SavedStatus>No items in Saved yet.</SavedStatus> : null}
  </Stack>;

  function renderGroup(group: SavedCollection) {
    if (mode.kind === 'index') return <ListRow title={group.name} lines="all" accessibilityLabel={'Open ' + group.name}
      onPress={() => { if (current()) navigation.push('SavedCollection', { collectionId: group.id }); }} />;
    if (!item) return null;
    const present = item.collectionIds.includes(group.id);
    return <View style={savedStyles.item}>
      <ListRow title={group.name} subtitle={present ? 'In collection' : undefined} lines="all" />
      {present ? <Small>{keepItem}</Small> : null}
      {item.target || present ? <Button label={present ? 'Remove' : 'Add'} kind="secondary"
        accessibilityLabel={(present ? 'Remove from ' : 'Add to ') + group.name}
        onPress={() => setItem(group, item, !present)} /> : null}
    </View>;
  }
  function renderRow(row: JoinedRow, index: number) {
    if (!collection) return null;
    const present = row.collectionIds.includes(collection.id), detail = mode.kind === 'detail';
    const label = detail ? 'Remove from collection' : present ? 'Remove' : 'Add';
    return <SavedItemRow row={row} index={index} opening={view.opening} open={detail ? () => void view.open(row, () =>
      readCurrent() && row.collectionIds.includes(collection.id)) : undefined}>
      {!detail && present ? <Small>In collection</Small> : null}
      {row.target || present ? <Stack gap={space.xs}>
        {present ? <Small>{keepItem}</Small> : null}
        <Button label={label} kind={present ? 'quiet' : 'secondary'}
        accessibilityLabel={(present ? 'Remove ' : 'Add ') + savedRowLabel(row, index) + (present ? ' from ' : ' to ') + collection.name}
          onPress={() => setItem(collection, row, !present)} />
      </Stack> : null}
    </SavedItemRow>;
  }
  return <FlatList<SavedCollection | JoinedRow> data={visible ? (groupMode ? groups : rows) ?? [] : []}
    keyExtractor={row => 'kind' in row ? row.instanceId : row.id}
    renderItem={({ item: row, index }) => 'kind' in row ? renderRow(row, index) : renderGroup(row)}
    keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
    contentContainerStyle={[savedStyles.list, { paddingBottom: space.xxl + insets.bottom }]}
    ListHeaderComponent={header} onRefresh={retryRead} refreshing={phase === 'loading'}
    ListFooterComponent={visible && mode.kind === 'detail' && collection && !form ? <Stack>
      <Stack gap={space.xs}><Small>Your items will stay in Saved.</Small>
        <DeleteCollection key={collection.revision} current={current} onDelete={() =>
          apply({ op: 'delete', requestId: randomUUID(), collectionId: collection.id, expectedRevision: collection.revision })} />
      </Stack>
    </Stack> : undefined} />;
}
