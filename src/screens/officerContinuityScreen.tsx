import React, { useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Platform, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useClub } from '../data/clubContext';
import { createTitledReportTransport } from '../data/clubYearReportTransport';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../data/config';
import { DemoGuestPassSource } from '../data/demoGuestPassSource';
import { observeGalleryWindowFocus } from '../data/galleryList';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from '../data/homeSafeLifetime';
import { createOfficerContinuityExport } from '../data/officerContinuityExport';
import { createLiveOfficerContinuityReader } from '../data/officerContinuityLive';
import { LiveOfficerContinuityChanges } from '../data/officerContinuityLiveChanges';
import { createDemoOfficerContinuityReader, sameContinuityEvidence } from '../data/officerContinuitySource';
import { accountAuthStorage, supabase } from '../data/supabase';
import type { BoardFolderRef } from '../domain/boardFiles';
import { formatAuDate } from '../domain/dates';
import {
  parseContinuityFolder, type ContinuityActionRow, type ContinuityAllowed,
  type ContinuityFileRow, type ContinuitySection,
} from '../domain/officerContinuity';
import {
  CONTINUITY_INDEX_TITLE, CONTINUITY_REFERENCE_MISSING, continuityCheckedTime, matchContinuityReference, type ContinuityIndex,
} from '../domain/officerContinuityIndex';
import { melbourneDateShown } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { colors, space, type } from '../theme';
import { Body, Button, Field, H1, H2, Notice, Screen, Small, Stack } from '../ui/primitives';

type Controller = ReturnType<typeof createOfficerContinuityExport>;
type ControllerOptions = Parameters<typeof createOfficerContinuityExport>[0];
const pageSize = 12;
const transport = createTitledReportTransport(CONTINUITY_INDEX_TITLE);
const windowFocus = Platform.OS === 'android' ? observeGalleryWindowFocus(AppState) : null;
const routeVisible = (navigation: RootScreen<'OfficerContinuity'>['navigation']) =>
  navigation.isFocused() && AppState.currentState === 'active' && (windowFocus?.focused() ?? true);
const refStyle = Platform.select({ web: { wordBreak: 'break-all' } as TextStyle, default: undefined });

export function OfficerContinuityScreen({ route, navigation }: RootScreen<'OfficerContinuity'>) {
  const club = useClub();
  const source = useContext(DemoGuestPassSource);
  const demo = useContext(DemoHomeSafeLifetime);
  const live = useContext(LiveHomeSafeLifetime);
  const liveChanges = useContext(LiveOfficerContinuityChanges);
  const folder = parseContinuityFolder(route.params, club.mode);
  const chapterId = folder?.chapterId;
  const role = folder?.role;
  const owner = club.me?.id ?? null;
  const today = club.today;

  const reader = useMemo(() => {
    if (club.mode === 'demo') return source && demo ? createDemoOfficerContinuityReader({ source, lifetime: demo }) : null;
    return live && SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY ? createLiveOfficerContinuityReader({
      url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, ownerId: () => owner, lifetime: live,
      storage: accountAuthStorage, auth: () => supabase().auth,
    }) : null;
  }, [club.mode, demo, live, owner, source]);

  if (chapterId === undefined || role === undefined) return <Screen><Notice title="This folder could not be opened">Open Handover preview from a Board files folder.</Notice></Screen>;
  if (!reader || (club.mode === 'live' && !liveChanges)) return <Screen><Notice title="Current access could not be checked">Reopen the folder from Board files.</Notice></Screen>;
  return <MountedContinuity
    key={JSON.stringify([club.mode, owner, chapterId, role, today])}
    reader={reader} chapterId={chapterId} role={role} navigation={navigation}
    subscribeChanges={club.mode === 'live' ? liveChanges?.subscribe : undefined}
    captureNoticeIdentity={club.mode === 'demo' ? demo?.captureIdentity : live?.captureIdentity}
  />;
}

function MountedContinuity({ reader, chapterId, role, navigation, subscribeChanges, captureNoticeIdentity }: {
  reader: ControllerOptions['source'];
  chapterId: BoardFolderRef['chapterId'];
  role: BoardFolderRef['role'];
  navigation: RootScreen<'OfficerContinuity'>['navigation'];
  subscribeChanges?: ControllerOptions['subscribeChanges'];
  captureNoticeIdentity?: ControllerOptions['captureNoticeIdentity'];
}) {
  const controller = useMemo(() => createOfficerContinuityExport({
    source: reader, folder: { chapterId, role }, transport, subscribeChanges, captureNoticeIdentity,
    current: () => routeVisible(navigation),
  }), [reader, chapterId, role, navigation, subscribeChanges, captureNoticeIdentity]);
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const read = state.read;

  useLayoutEffect(() => {
    const sync = () => { void controller.setActive(routeVisible(navigation)); };
    controller.connect();
    const stopFocus = navigation.addListener('focus', sync);
    const stopBlur = navigation.addListener('blur', () => { void controller.setActive(false); });
    const app = AppState.addEventListener('change', sync);
    const stopWindow = windowFocus?.subscribe(sync);
    sync();
    return () => {
      stopFocus(); stopBlur(); app.remove(); stopWindow?.();
      controller.disconnect();
    };
  }, [controller, navigation]);

  const index = state.index;
  const ready = state.phase === 'ready';
  const refreshing = state.phase === 'loading';
  const exporting = state.phase === 'exporting' || state.phase === 'sharing';
  const refresh = () => { void controller.refresh(state); };
  return (
    <Screen scrollToTopKey={index}>
      {state.error ? <Notice tone="warn" title="Handover needs another check">{state.error}</Notice> : null}
      {state.message ? <Notice title="Check your copy">{state.message}</Notice> : null}
      {index ? <PrintableView index={index} controller={controller} busy={exporting} /> :
        read?.kind === 'allowed' ? <PrivateView read={read} controller={controller} refresh={refresh} /> :
          <>
            <H1>Handover preview</H1>
            {read?.kind === 'denied' ? <Notice title="Current board access is required" /> :
              read?.kind === 'invalidFolder' ? <Notice title="This folder could not be opened" /> :
                <Status>{refreshing ? 'Checking the current folder and your access…' : ready ? 'Current access could not be confirmed.' : 'Open this handover to check the folder.'}</Status>}
            <Button label="Refresh handover" kind="secondary" onPress={refresh} busy={refreshing} />
          </>}
    </Screen>
  );
}

function Status({ children }: { children: string }) {
  return <Text style={type.small} accessibilityLiveRegion="polite" aria-live="polite">{children}</Text>;
}

function sourceState(section: ContinuitySection<unknown>) {
  switch (section.kind) {
    case 'checked': return continuityCheckedTime(section.checkedAt) ?? 'Checked';
    case 'inapplicable': return 'This source doesn’t apply to this folder.';
    case 'outsideAccess': return 'Meeting actions are outside your access for this scope.';
    case 'changed': return 'Records changed during the check. Refresh to try again.';
    case 'unavailable': return section.reason === 'references' ? 'Couldn’t verify the record references'
      : section.reason === 'authority' ? 'Current access for this source could not be confirmed.'
        : 'This source couldn’t be checked. Refresh to try again.';
  }
}

function PrivateView({ read, controller, refresh }: { read: ContinuityAllowed; controller: Controller; refresh(): void }) {
  const [lookup, setLookup] = useState<{ read: ContinuityAllowed; query: string; submitted: boolean } | null>(null);
  const query = lookup?.read === read ? lookup.query : '';
  const submitted = lookup?.read === read && lookup.submitted;
  const match = submitted ? matchContinuityReference(read, query) : null;
  const current = () => controller.isCurrentRead(read);
  const chapter = read.chapterName ?? 'National';
  const paperwork = read.folder.role === null ? 'Shared paperwork' : 'Seat paperwork';
  const printable = sameContinuityEvidence(read, read);

  return (
    <>
      <Stack gap={space.xs}>
        <H1>{read.folder.role !== null && read.folder.chapterId === null ? 'National · ' : ''}{read.folderTitle}</H1>
        <Body>{read.dataset === 'demo' ? 'Fictional club' : 'Live club'} · Private handover</Body>
      </Stack>

      {read.duties.kind !== 'inapplicable' ? <Stack gap={space.xs}>
        <H2>Current duty holders</H2>
        {read.duties.kind === 'checked'
          ? read.duties.rows.length
            ? <PagedRows rows={read.duties.rows} noun="duty holders" row={(row, index) =>
              <Body key={index}>{row.name ?? 'Name unavailable'}{row.acting ? ' · Acting' : ''}</Body>} />
            : <Body>Vacant</Body>
          : <Status>{sourceState(read.duties)}</Status>}
      </Stack> : null}

      <Stack gap={space.sm}>
        <Stack gap={space.xs}>
          <Body strong>{paperwork}</Body>
          <Status>{sourceState(read.files)}</Status>
        </Stack>
        {read.actions.kind !== 'inapplicable' ? <Stack gap={space.xs}>
          <Body strong>Open meeting actions · {chapter}</Body>
          <Status>{sourceState(read.actions)}</Status>
        </Stack> : null}
        {printable ? <Button label="Preview printable index" onPress={() => controller.preview(read)} icon="document-text-outline" /> :
          <Status>Printable index unavailable. Refresh the handover to check again.</Status>}
        <Button label="Refresh handover" kind="secondary" onPress={refresh} />
      </Stack>

      <Stack gap={space.sm}>
        <H2>Find a printed reference</H2>
        <Field label="Full record reference" value={query} autoCapitalize="none" autoCorrect={false}
          hint="Paste or enter the complete reference from this folder’s printed index."
          onChangeText={value => { if (current()) setLookup({ read, query: value, submitted: false }); }}
          onSubmitEditing={() => { if (query && current()) setLookup({ read, query, submitted: true }); }}
        />
        <Button label="Find reference" kind="secondary" disabled={!query}
          onPress={() => { if (current()) setLookup({ read, query, submitted: true }); }}
        />
        {submitted ? match ? <Stack gap={space.xs}><Status>Matching record</Status>
          {match.kind === 'file' ? <FileRow row={match.row} /> : <ActionRow row={match.row} />}
        </Stack> : <Status>{CONTINUITY_REFERENCE_MISSING}</Status> : null}
      </Stack>

      {read.files.kind === 'checked' ? <Stack gap={space.sm}>
        <H2>{paperwork}</H2>
        {read.files.rows.length
          ? <PagedRows rows={read.files.rows} noun="paperwork" row={row => <FileRow key={row.reference} row={row} />} />
          : <Body>No files recorded in this folder.</Body>}
      </Stack> : null}
      {read.actions.kind === 'checked' ? <Stack gap={space.sm}>
        <H2>Open meeting actions · {chapter}</H2>
        {read.actions.rows.length
          ? <PagedRows rows={read.actions.rows} noun="actions" row={row => <ActionRow key={row.reference} row={row} />} />
          : <Body>No open meeting actions in this scope.</Body>}
      </Stack> : null}
    </>
  );
}

function PrintableView({ index, controller, busy }: { index: ContinuityIndex; controller: Controller; busy: boolean }) {
  const web = Platform.OS === 'web';
  return (
    <>
      <Stack gap={space.xs}>
        <H1>{index.title}</H1>
        <Body strong>{index.scope}</Body>
        <Body>{index.environment}</Body>
        <Small>{index.checked}</Small>
      </Stack>
      <Notice title="Choose who gets a copy" tone="warn">The PDF contains the details in this printable preview.</Notice>
      <Stack gap={space.sm}>
        <Button label={web ? 'Print / save PDF' : 'Share PDF'} icon={web ? 'print-outline' : 'share-outline'}
          busy={busy} onPress={() => void controller.export(index)}
        />
        <Button label="Back to private handover" kind="secondary" disabled={busy} onPress={() => controller.closePreview(index)} />
      </Stack>
      {index.sections.map(section => <Stack key={section.heading} gap={space.sm}>
        <H2>{section.heading}</H2>
        <Body>{section.coverage}</Body>
        <PagedRows rows={section.rows} noun={section.heading === 'Open meeting actions' ? 'actions' : 'paperwork'}
          row={row => <RecordLine key={row.reference} reference={row.reference}><Body>{row.detail}</Body></RecordLine>}
        />
      </Stack>)}
      <Stack gap={space.sm}>
        <Body>{index.instructions}</Body>
        <Body>{index.custodian}</Body>
        <Small selectable>{index.support}</Small>
      </Stack>
    </>
  );
}

function PagedRows<Row>({ rows, noun, row }: { rows: readonly Row[]; noun: string; row(value: Row, index: number): React.ReactNode }) {
  const [state, setState] = useState<{ rows: readonly Row[]; offset: number } | null>(null);
  const offset = state?.rows === rows ? state.offset : 0;
  const end = Math.min(rows.length, offset + pageSize);
  if (!rows.length) return null;
  return (
    <Stack gap={space.sm}>
      {rows.length > pageSize ? <Status>{`Showing ${offset + 1}–${end} of ${rows.length}`}</Status> : null}
      {rows.slice(offset, end).map(row)}
      {offset > 0 ? <Button label={`Previous ${noun}`} kind="secondary" onPress={() => setState({ rows, offset: offset - pageSize })} /> : null}
      {end < rows.length ? <Button label={`Show more ${noun}`} kind="secondary" onPress={() => setState({ rows, offset: end })} /> : null}
    </Stack>
  );
}

function FileRow({ row }: { row: ContinuityFileRow }) {
  return <RecordLine reference={row.reference}><Body strong>{row.name}</Body><Small>Added {melbourneDateShown(row.addedAt)}</Small></RecordLine>;
}

function ActionRow({ row }: { row: ContinuityActionRow }) {
  return <RecordLine reference={row.reference}>
    <Body strong>{row.title}</Body>
    <Small>{row.ownerName === null ? 'Owner name unavailable' : `Owner · ${row.ownerName}`}</Small>
    <Small>{row.dueOn ? `Due ${formatAuDate(row.dueOn)}` : 'No date set'}</Small>
  </RecordLine>;
}

function RecordLine({ reference, children }: { reference: string; children: React.ReactNode }) {
  return <View style={styles.record}>{children}<Small selectable style={refStyle}>{reference}</Small></View>;
}

const styles = StyleSheet.create({
  record: { minWidth: 0, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingVertical: space.sm, gap: space.xs },
});
