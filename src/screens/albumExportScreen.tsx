import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { createAlbumExportController, type AlbumExportController, type AlbumExportSnapshot, type AlbumPreviewRow } from '../data/albumExportController';
import { createAlbumExportFiles } from '../data/albumExportFiles';
import type { AlbumGuard, BeginAlbumExport } from '../data/albumExportPorts';
import { useChat } from '../data/chat/chatContext';
import { useClub } from '../data/clubContext';
import { observeGalleryWindowFocus } from '../data/galleryList';
import { ALBUM_MAX_FILES, AlbumContentChanged } from '../domain/albumExport';
import { formatAuDate } from '../domain/dates';
import { canAddToGallery } from '../domain/gallery';
import { melbourneDate } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { colors, space, type } from '../theme';
import { Body, Button, H1, H2, Ionicons, Notice, Screen, Small } from '../ui/primitives';

type Navigation = RootScreen<'AlbumExport'>['navigation'];
type Provider = { begin: BeginAlbumExport; owner(): AlbumGuard; revision: string };
const idle: AlbumExportSnapshot = Object.freeze({ phase: 'idle' });
const emptySnapshot = () => idle;
const emptySubscribe = () => () => {};
const pageVisible = () => Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState === 'visible';
const albumWindow = Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null;

function mountExport(scope: string, rideId: string, navigation: Navigation, provider: () => Provider, redraw: () => void) {
  let mounted = true, sheetBackground = false;
  let foregroundEpoch = 0, snapshotEpoch = 0;
  let owner: AlbumGuard | undefined, captureRevision: string | undefined, ownerChecked = false;
  const visible = () => mounted && navigation.isFocused() && (albumWindow?.focused() ?? true) && AppState.currentState === 'active' && pageVisible();
  const current = () => {
    if (!mounted || !owner || !navigation.isFocused() || (!visible() && !sheetBackground)) return false;
    try { owner(); return true; } catch { return false; }
  };
  const controller = createAlbumExportController({
    current, files: createAlbumExportFiles(),
    source() {
      const { begin, revision } = provider();
      captureRevision = revision;
      return begin(rideId, () => {
        if (!current() || provider().revision !== revision) throw new AlbumContentChanged();
      });
    },
  });
  const offSnapshot = controller.subscribe(() => { snapshotEpoch++; });
  const updateVisibility = () => {
    const showing = visible();
    if (!showing) foregroundEpoch++;
    sheetBackground = !showing && controller.foregroundLost() === 'native-share';
    redraw();
  };
  const change = AppState.addEventListener('change', updateVisibility);
  const offWindow = albumWindow?.subscribe(updateVisibility);
  const web = Platform.OS === 'web' && typeof document !== 'undefined' ? document : null;
  web?.addEventListener('visibilitychange', updateVisibility);
  const offBlur = navigation.addListener('blur', () => {
    sheetBackground = false; foregroundEpoch++;
    controller.cancel(controller.snapshot());
    redraw();
  });
  const offFocus = navigation.addListener('focus', updateVisibility);
  return { scope, controller, visible,
    waitingForOwner: () => !ownerChecked,
    matchesRevision: (revision: string) => captureRevision === undefined || revision === captureRevision,
    captureTap(revision: string) {
      const epoch = foregroundEpoch, state = snapshotEpoch;
      return (sameSnapshot = false) => visible() && foregroundEpoch === epoch && provider().revision === revision
        && (!sameSnapshot || state === snapshotEpoch);
    },
    bindOwner() {
      if (!mounted || owner) return;
      const firstCheck = !ownerChecked;
      ownerChecked = true;
      try { owner = provider().owner(); } catch { /* The current provider has no approved session. */ }
      if (firstCheck || owner) redraw();
    },
    dispose() {
      mounted = false;
      controller.retire();
      offSnapshot(); change?.remove(); offWindow?.(); web?.removeEventListener('visibilitychange', updateVisibility);
      offBlur(); offFocus();
    },
  };
}

export function AlbumExportScreen({ route, navigation }: RootScreen<'AlbumExport'>) {
  const { rideId } = route.params;
  const club = useClub(), chat = useChat();
  const member = club.data.members.find(person => person.id === club.me?.id) ?? null;
  const allowed = canAddToGallery(club.me) && canAddToGallery(member) && chat.ready &&
    !club.loading && !club.loadError && !club.refreshError && !club.savedAt;
  const scope = JSON.stringify([rideId, club.mode, club.me?.id, club.me?.status, member?.status, chat.galleryRemoval.sessionKey, allowed]);
  const revision = chat.albumContentRevision;
  const latest = useRef<Provider>({ begin: chat.beginAlbumExport, owner: chat.galleryRemoval.begin, revision });
  const initialScope = useRef<string | null>(scope);
  const [session, setSession] = useState<ReturnType<typeof mountExport> | null>(null);
  const [, redraw] = useState(0);

  useLayoutEffect(() => {
    latest.current = { begin: chat.beginAlbumExport, owner: chat.galleryRemoval.begin, revision };
  });
  useLayoutEffect(() => {
    const next = mountExport(scope, rideId, navigation, () => latest.current, () => redraw(value => value + 1));
    setSession(next);
    return next.dispose;
  }, [scope, rideId, navigation]);
  const active = session?.scope === scope ? session : null;
  const controller = active?.controller;
  const view = useSyncExternalStore(controller?.subscribe ?? emptySubscribe, controller?.snapshot ?? emptySnapshot, controller?.snapshot ?? emptySnapshot);
  useLayoutEffect(() => {
    if (view.phase !== 'idle' && (active?.visible() || view.phase === 'handing-off')) controller?.invalidateIfChanged();
  });
  useEffect(() => {
    if (!active || !allowed) return;
    // Parent provider layout effects have installed their capture before the first read.
    active.bindOwner();
    const initial = active.controller.snapshot();
    if (initialScope.current === active.scope && initial.phase === 'idle' && active.visible()) {
      initialScope.current = null;
      void active.controller.discover(initial);
    }
  }, [active, allowed, chat.galleryRemoval.begin]);

  if (!active || !controller || !active.visible()) return null;
  const currentAtRender = controller.isCurrent();
  const rendered = active.captureTap(revision);
  const tap = (action: () => void) => () => { if (rendered() && controller.isCurrent()) action(); };
  const back = () => {
    if (!rendered(true) || controller.isCurrent() !== currentAtRender) return;
    controller.cancel(view); navigation.goBack();
  };
  const backButton = <Button label="Back to album" kind="quiet" onPress={back} />;
  if (allowed && active.waitingForOwner()) return <Screen><Status>Checking album files</Status>{backButton}</Screen>;
  if (!allowed || !currentAtRender || ('rideTitle' in view && !active.matchesRevision(revision))) return <Screen>
    <Status>Album unavailable</Status>
    <Notice>Connect with a current approved club account to check this album.</Notice>
    {backButton}
  </Screen>;
  return <Screen scrollToTopKey={view.phase}>
    {'rideTitle' in view ? <View style={styles.summary}>
      <H1>{view.rideTitle}</H1>
      <Text style={type.name}>{formatAuDate(view.rideDate)}</Text>
    </View> : null}
    {view.phase === 'preview' ? <Preview view={view} controller={controller} tap={tap} back={backButton} />
      : <><ExportBody view={view} controller={controller} tap={tap} />{backButton}</>}
  </Screen>;
}

function Status({ children, announcement = children }: { children: string; announcement?: string }) {
  useEffect(() => {
    if (Platform.OS === 'ios' && AppState.currentState === 'active') AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);
  return <Text accessibilityRole="header" accessibilityLiveRegion="polite" aria-live="polite" style={type.h2}>{children}</Text>;
}
const fileCount = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;
function byteCount(n: number) {
  const mib = n / (1024 * 1024);
  return `${n} bytes (${n > 0 && mib < 0.01 ? 'under 0.01' : Number(mib.toFixed(2))} MiB)`;
}

function FileRow({ row, ordinal, selected, checked, disabled, toggle }: {
  row: AlbumPreviewRow; ordinal: number; selected?: boolean; checked: boolean; disabled?: boolean; toggle?: () => void;
}) {
  const name = `${ordinal}. ${row.kind === 'photo' ? 'Photo' : 'Video'} · ${row.source === 'album-upload' ? 'Album upload' : 'Ride chat'}`;
  const credit = row.credit ?? 'Name unavailable';
  const date = formatAuDate(melbourneDate(row.postedAt));
  const label = [name, 'Posted ' + date, credit, row.caption].filter(Boolean).join(', ');
  const detail = <View style={styles.rowText}>
    <Text style={type.name}>{name}</Text>
    <Small>{`Posted ${date} · ${credit}`}</Small>
    {row.caption ? <Body>{row.caption}</Body> : null}
  </View>;
  if (toggle && !selected) return <Pressable accessibilityRole="checkbox" accessibilityLabel={label}
    accessibilityState={{ checked, disabled: !!disabled }} disabled={disabled} onPress={toggle}
    style={({ pressed, focused }: { pressed: boolean; focused?: boolean }) =>
      [styles.row, styles.choice, (pressed || checked) && styles.checked, focused && styles.focused]}>
    <Ionicons name={checked ? 'checkbox' : 'square-outline'} color={checked ? colors.bone : colors.boneMute} size={22} />
    {detail}
  </Pressable>;
  return <View style={styles.row}>{detail}
    {selected && toggle ? <Button kind="secondary" label="Remove" accessibilityLabel={'Remove ' + label} onPress={toggle} /> : null}
  </View>;
}

type BindTap = (action: () => void) => () => void;
type BodyProps = { view: AlbumExportSnapshot; controller: AlbumExportController; tap: BindTap };
function Preview({ view, controller, tap, back }: Omit<BodyProps, 'view'> & {
  view: Extract<AlbumExportSnapshot, { phase: 'preview' }>; back: React.ReactNode;
}) {
  const { selected, page, fullCount, terminal, choosing } = view;
  const keys = new Set(selected.map(row => row.key));
  const checked = fullCount === null ? 'More than 120 eligible files found' : `${fileCount(fullCount)} checked`;
  return <>
    <Status>{checked}</Status>
    <Body>Includes photos and videos, recorded album captions and the names shown for the people who posted them. A copy can be kept outside the app.</Body>
    <Small>Up to 120 files, 50 MiB per file and 128 MiB of media per ZIP. Size is calculated during preparation.</Small>
    {choosing ? <>
      <Text style={type.name} accessibilityLiveRegion="polite" aria-live="polite">{`${selected.length} of ${ALBUM_MAX_FILES} files selected`}</Text>
      <Button label="Prepare selected files" disabled={!selected.length} onPress={tap(() => controller.prepare(view, 'selected'))} />
    </> : <>
      <Button label="Prepare full album" disabled={!terminal || !fullCount} onPress={tap(() => controller.prepare(view, 'full-captured'))} />
      <Button label="Choose files" kind="secondary" onPress={tap(() => controller.choose(view))} />
    </>}
    {!terminal ? <><Small>More files to check</Small>
      <Button label="Check older files" kind="secondary" onPress={tap(() => controller.older(view))} /></> : null}
    <View style={styles.exits}><Button label="Cancel" kind="quiet" onPress={tap(() => controller.cancel(view))} />{back}</View>
    {choosing && selected.length > 0 ? <View style={styles.list}>
      <H2>Selected files</H2>
      {selected.map((row, i) => <FileRow key={row.key} row={row} ordinal={i + 1} selected checked toggle={tap(() => controller.toggle(view, row.key))} />)}
    </View> : null}
    <View style={styles.list}>
      <H2>{`${fileCount(page.length)} on this page`}</H2>
      {!page.length ? <Small>{terminal && fullCount === 0 ? 'This album has no available photos or videos.' : 'No available files on this page.'}</Small> : null}
      {page.map((row, i) => <FileRow key={row.key} row={row} ordinal={i + 1} checked={keys.has(row.key)}
        disabled={!keys.has(row.key) && selected.length >= ALBUM_MAX_FILES} toggle={choosing ? tap(() => controller.toggle(view, row.key)) : undefined} />)}
    </View>
    <Small>Refreshing starts at the newest page and clears your selection.</Small>
    <Button label="Refresh album" kind="quiet" icon="refresh" onPress={tap(() => controller.discover(view))} />
  </>;
}

function ExportBody({ view, controller, tap }: BodyProps) {
  const cancel = <Button label="Cancel" kind="secondary" onPress={tap(() => controller.cancel(view))} />;
  if (view.phase === 'checking') return <><Status>Checking album files</Status>{cancel}</>;
  if (view.phase === 'preparing') return <>
    <Status announcement={`Preparing ZIP. ${view.completedFiles} of ${view.count} files packed.`}>Preparing ZIP</Status>
    <Text style={type.name}>{view.scope === 'selected' ? 'Selected files' : 'Full captured album'}</Text>
    <Text style={type.body} accessibilityLiveRegion="polite" aria-live="polite">{`${view.completedFiles} of ${view.count} files packed`}</Text>
    <Small>{`${byteCount(view.observedMediaBytes)} of media received`}</Small>
    {cancel}
  </>;
  if ('zipBytes' in view) {
    const status = { 'checking-access': 'Checking access', ready: 'ZIP ready', expired: 'Check access again', 'handing-off': 'Opening handoff' }[view.phase];
    return <>
      <Status>{status}</Status>
      <Text style={type.name}>{`${view.scope === 'selected' ? 'Selected files' : 'Full captured album'} · ${fileCount(view.count)}`}</Text>
      <Body>{`ZIP size · ${byteCount(view.zipBytes)}`}</Body>
      {view.phase === 'expired' ? <><Small>Check the album again to use this prepared ZIP.</Small>
        <Button label="Check access again" onPress={tap(() => controller.recheck(view))} /></> : null}
      {view.phase === 'ready' ? <Button label={Platform.OS === 'web' ? 'Download ZIP' : 'Share ZIP'}
        onPress={tap(() => controller.handoff(view))} /> : null}
      {cancel}
    </>;
  }
  if (view.phase === 'limited') {
    const label = { file: 'File size', media: 'Total media', overhead: 'ZIP headers and album notes' }[view.kind];
    return <>
      <Status>ZIP size limit reached</Status>
      <Notice tone="warn">{`${label} limit: ${byteCount(view.limitBytes)}. At least ${byteCount(view.observedBytes)} would be needed.`}</Notice>
      <Small>{`${fileCount(view.completedFiles)} packed before stopping. ${byteCount(view.observedMediaBytes)} of media received.`}</Small>
      <Button label="Choose fewer files" onPress={tap(() => controller.recoverSelection(view))} />
    </>;
  }
  if (view.phase === 'retryable' || view.phase === 'download-blocked' || view.phase === 'handoff-unavailable') {
    const status = view.phase === 'download-blocked' ? 'Download blocked' : view.phase === 'retryable' ? 'Couldn’t prepare the ZIP'
      : Platform.OS === 'web' ? 'Download unavailable' : 'Sharing unavailable';
    return <>
      <Status>{status}</Status>
      <Notice tone="warn">{view.phase === 'download-blocked' ? 'The browser blocked the download. Try again to prepare a fresh ZIP.'
        : 'Try again to check the files and prepare a fresh ZIP.'}</Notice>
      <Button label="Try again" onPress={tap(() => controller.retry(view))} />
    </>;
  }
  const status = view.phase === 'handed-off' ? (view.result === 'download-requested' ? 'Download requested' : 'Share sheet closed')
    : view.phase === 'unavailable' ? 'Album or access changed' : view.phase === 'cancelled' ? 'Export cancelled'
      : view.phase === 'idle-expired' ? 'Prepared ZIP expired' : 'Check album files';
  return <><Status>{status}</Status>
    <Button label="Refresh album" kind="secondary" onPress={tap(() => controller.discover(view))} />
  </>;
}

const styles = StyleSheet.create({
  summary: { gap: space.xs },
  list: { gap: space.sm },
  exits: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, paddingVertical: space.md },
  choice: { minHeight: 48, paddingHorizontal: space.sm, flexDirection: 'row', alignItems: 'center' },
  rowText: { flexShrink: 1, gap: space.xs },
  checked: { backgroundColor: colors.steel },
  focused: { outlineColor: colors.redText, outlineWidth: 2, outlineStyle: 'solid' },
});
