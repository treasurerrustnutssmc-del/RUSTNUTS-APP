import React, { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Image, Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useMaintenanceAttachments } from '../data/maintenanceAttachmentsProvider';
import { maintenanceBikeLabel } from '../domain/bikeMaintenance';
import { formatAuDate } from '../domain/dates';
import { Body, Button, Card, ConfirmButton, H2, Notice, Screen, Small } from '../ui/primitives';
import type { RootScreen } from '../navigation/types';

const sizeLabel = (bytes: number) => bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KiB` : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
export function MaintenanceAttachmentsScreen(props: RootScreen<'MaintenanceAttachments'>) {
  const { sessionKey } = useMaintenanceAttachments();
  return <Receipts key={`${sessionKey}:${props.route.params.bookId}:${props.route.params.entryId}`} {...props} />;
}
function Receipts({ route }: RootScreen<'MaintenanceAttachments'>) {
  const provider = useMaintenanceAttachments(); const { bookId, entryId } = route.params;
  const session = useMemo(() => provider.session(bookId, entryId), [provider, bookId, entryId]);
  const state = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const [visible, setVisible] = useState(false);
  useFocusEffect(useCallback(() => {
    session.setFocused(true); setVisible(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    void session.load();
    const sub = AppState.addEventListener('change', next => { setVisible(next === 'active'); if (next === 'active') void session.load(); });
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => setVisible(false)) : null;
    const focus = Platform.OS === 'android' ? AppState.addEventListener('focus', () => setVisible(AppState.currentState === 'active')) : null;
    return () => { sub.remove(); blur?.remove(); focus?.remove(); session.setFocused(false); setVisible(false); };
  }, [session]));
  const busy = ['loading', 'picking', 'preparing', 'uploading', 'checking', 'reading', 'handoff', 'removing'].includes(state.phase);
  const refresh = async () => { await session.load(); };
  if (!visible) return <Screen><Small>Return here to view your private receipts.</Small></Screen>;
  if (state.obscured) return <Screen><Small>{state.phase === 'handoff' ? 'Finish opening or sharing your receipt, then return here.' : 'Choose your receipt, then return here.'}</Small></Screen>;
  const preview = state.preview;
  if (preview) return <Screen>
    <H2>{preview.attachment.contentType === 'image/jpeg' ? 'Receipt photo' : 'PDF receipt'}</H2>
    <Body>{preview.attachment.name}</Body><Small>{`${sizeLabel(preview.attachment.byteSize)} · Only you`}</Small>
    {preview.attachment.contentType === 'image/jpeg' ? <Image source={{ uri: preview.uri }} resizeMode="contain"
      accessibilityLabel={`Receipt photo: ${preview.attachment.name}`} style={{ width: '100%', aspectRatio: 3 / 4 }} />
      : <Body>Use Open or save copy to view this PDF in an app on your device.</Body>}
    <Button label="Open or save copy" icon="share-outline" disabled={busy} onPress={() => void session.handoff(preview.attachment.id)} />
    <Small>A shared copy is outside your private service history.</Small>
    <Button label="Close receipt" kind="secondary" onPress={() => void session.closePreview()} />
  </Screen>;
  return <Screen onRefresh={refresh}>
    {state.book && state.entry ? <><H2>{state.entry.summary}</H2><Small>{`${maintenanceBikeLabel(state.book)} · ${formatAuDate(state.entry.performedOn)}`}</Small></> : null}
    <Body>Only you can see these receipts. They stay out of your service-history PDF, including when you include recorded costs.</Body>
    {state.error ? <Notice tone="danger">{state.error}</Notice> : null}
    {busy ? <Small>{({ loading: 'Loading receipts…', uploading: 'Adding receipt…', checking: 'Checking this upload…', reading: 'Opening receipt…', removing: 'Removing receipt…' } as Record<string, string>)[state.phase] ?? 'Preparing receipt…'}</Small> : null}
    {state.pending ? <Card>
      <H2>{state.pending.status === 'prepared' ? 'Ready to add' : 'Upload needs checking'}</H2>
      <Body>{state.pending.intent.name}</Body><Small>{sizeLabel(state.pending.intent.byteSize)}</Small>
      {state.pending.status === 'prepared' ? <>
        <Button label="Add receipt" disabled={busy} onPress={() => void session.add()} />
        <Button label="Cancel selection" kind="secondary" disabled={busy} onPress={() => { session.cancelPrepared(); }} />
      </> : <>
        <Body>Check this upload before adding another receipt. Retrying sends the same file for the same service entry.</Body>
        <Button label="Check upload" disabled={busy} onPress={() => void session.check()} />
        {state.pending.status === 'absent' || state.pending.status === 'pending' ? <Button label="Retry same upload" kind="secondary" disabled={busy} onPress={() => void session.retry()} /> : null}
      </>}
    </Card> : null}
    {state.list ? <>
      <H2>Saved receipts</H2>
      {!state.list.items.length ? <Small>No receipts added to this work yet.</Small> : null}
      {state.list.items.map(item => <Card key={item.id}>
        <Body>{item.name}</Body><Small>{`${item.contentType === 'image/jpeg' ? 'Photo' : 'PDF'} · ${sizeLabel(item.byteSize)}`}</Small>
        <Button label="View receipt" accessibilityLabel={`View ${item.name}`} kind="secondary" disabled={busy} onPress={() => void session.preview(item.id)} />
        {state.canRemove ? <ConfirmButton label="Remove receipt" confirmLabel="Remove this receipt" confirmNote="This permanently removes the receipt. Your work record and recorded cost stay."
          disabled={busy} onConfirm={() => void session.remove(item.id)} /> : null}
      </Card>)}
      {state.list.pendingCount ? <Small>{`${state.list.pendingCount} upload${state.list.pendingCount === 1 ? '' : 's'} still awaiting confirmation. Pending uploads count towards the three-receipt limit.`}</Small> : null}
    </> : null}
    {state.canAdd ? <>
      <H2>Add a receipt</H2><Small>{`Up to three photos or PDFs per service entry, 10 MiB each. ${state.remaining} space${state.remaining === 1 ? '' : 's'} available.`}</Small>
      <Button label="Choose photo" icon="image-outline" disabled={busy} onPress={() => void session.prepare('photo')} />
      <Button label="Take photo" icon="camera-outline" kind="secondary" disabled={busy} onPress={() => void session.prepare('camera')} />
      <Button label="Choose PDF" icon="document-outline" kind="secondary" disabled={busy} onPress={() => void session.prepare('pdf')} />
    </> : !state.pending && state.list ? <Small>{state.remaining === 0 ? 'This entry has three receipts or pending uploads. Remove a saved receipt to make room.' : 'You can view or remove retained receipts. Adding one needs an approved account and an active bike.'}</Small> : null}
    <Button label="Refresh receipts" kind="quiet" disabled={busy} onPress={() => void refresh()} />
  </Screen>;
}
