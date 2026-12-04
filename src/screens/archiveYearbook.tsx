import React, { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { Image } from 'expo-image';
import { useClub } from '../data/ClubStore';
import { useSocial } from '../data/social/SocialProvider';
import { createArchiveYearbookController } from '../data/archiveYearbookController';
import { archiveYearbookTransport } from '../data/archiveYearbookTransport';
import { createClubYearReportDemoSource } from '../data/clubYearReportDemoSource';
import { createClubYearReportLiveSource } from '../data/clubYearReportLiveSource';
import { formatAuDate } from '../domain/dates';
import { useArchiveSession, type ArchiveCapture } from '../ui/useArchiveSession';
import { ArchiveWords } from '../ui/archivePhotoFigure';
import { Body, Button, Card, H2, Label, Notice, Screen, Small } from '../ui/primitives';

type Props = { year: number; onExit: () => void };
export function ArchiveYearbookScreen({ year, onExit }: Props) {
  const { capture, retry } = useArchiveSession('yearbook-' + year, true);
  if (!capture)
    return (
      <Screen>
        <Notice>The yearbook needs current history keeper access.</Notice>
        <Button label="Check access" kind="secondary" onPress={retry} />
        <Button label="Back to text report" kind="quiet" onPress={onExit} />
      </Screen>
    );
  return <IssueReview key={capture.serial} capture={capture} year={year} onExit={onExit} />;
}
function currentContext(club: ReturnType<typeof useClub>, social: ReturnType<typeof useSocial>) {
  let value = { club, social };
  return {
    read: () => value,
    update: (next: typeof value) => {
      value = next;
    },
  };
}
function IssueReview({ capture, year, onExit }: Props & { capture: ArchiveCapture }) {
  const club = useClub(),
    social = useSocial();
  const [latest] = useState(() => currentContext(club, social));
  useLayoutEffect(() => {
    latest.update({ club, social });
  }, [club, social, latest]);
  const [controller] = useState(() => {
    const member = club.me!;
    const strictReportSource =
      club.mode === 'live'
        ? createClubYearReportLiveSource(member, { validation: 'yearbook' })
        : createClubYearReportDemoSource(
            member.id,
            () => {
              const { club: c, social: s } = latest.read();
              return {
                me: c.me,
                members: c.data.members,
                positions: c.data.positions,
                history: s.history,
                honours: s.honours,
                ready: s.ready && !c.loading,
              };
            },
            { validation: 'yearbook' },
          );
    return createArchiveYearbookController({
      strictReportSource,
      archive: capture.session,
      yearbookTransport: archiveYearbookTransport,
      today: () => latest.read().club.today,
      guard: () => {
        if (!capture.current()) throw new Error('Your yearbook session changed. Open the preview again.');
      },
    });
  });
  const s = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  const [entryLimit, setEntryLimit] = useState(20),
    [honourLimit, setHonourLimit] = useState(20);
  useLayoutEffect(() => {
    const stop = () => controller.cancel();
    capture.signal.addEventListener('abort', stop);
    void controller.load(year);
    return () => {
      capture.signal.removeEventListener('abort', stop);
      stop();
    };
  }, [
    capture,
    controller,
    year,
    club.data.members,
    club.loading,
    social.history,
    social.honours,
    social.ready,
  ]);
  const busy = ['loading', 'preparing', 'paging', 'exporting', 'sharing'].includes(s.phase);
  const report = s.report,
    preview = s.preview;
  const entryNames = new Map(report?.entries.map((e) => [e.id, e.title]));
  return (
    <Screen
      onRefresh={async () => {
        if (!busy) await controller.load(year);
      }}
    >
      <H2>Illustrated yearbook {year}</H2>
      {s.error ? <Notice tone="danger">{s.error}</Notice> : null}
      {s.message ? <Notice>{s.message}</Notice> : null}
      {s.phase === 'loading' ? (
        <Small>Reading this year’s stories, honours and eligible photographs…</Small>
      ) : null}
      {s.phase === 'idle' ? (
        <Button label="Refresh yearbook" onPress={() => void controller.load(year)} />
      ) : null}
      {report && !preview ? (
        <>
          <Body>
            {report.entries.length} history {report.entries.length === 1 ? 'entry' : 'entries'} ·{' '}
            {report.honours.length} {report.honours.length === 1 ? 'honour' : 'honours'}
          </Body>
          <Body>
            Choose up to eight linked photographs for a private PDF. People who receive a copy may keep it.
          </Body>
          <H2>Selected photographs ({s.selected.length})</H2>
          {s.selected.map((p, i) => (
            <Card key={p.galleryId}>
              <Small>
                Photograph {i + 1} · {entryNames.get(p.historyId)}
              </Small>
              <Label>{p.caption || 'Uncaptioned photograph'}</Label>
              <Button
                label={'Remove ' + (p.caption || 'photograph ' + (i + 1))}
                kind="quiet"
                disabled={busy}
                onPress={() => controller.setSelected(p, false)}
              />
            </Card>
          ))}
          {!s.selected.length ? (
            <Small>Select a photograph below to prepare the illustrated edition.</Small>
          ) : null}
          <Button
            label="Prepare yearbook"
            busy={s.phase === 'preparing'}
            disabled={busy || !s.selected.length}
            onPress={() => {
              setEntryLimit(20);
              setHonourLimit(20);
              void controller.prepare();
            }}
          />
          <H2>Eligible photographs</H2>
          {s.candidates.map((p, i) => {
            const selected = s.selected.some((row) => row.galleryId === p.galleryId);
            return (
              <Card key={p.galleryId}>
                <Label>{entryNames.get(p.historyId)}</Label>
                <ArchiveWords words={p} caption={p.caption} />
                <Button
                  label={selected ? 'Selected' : 'Select ' + (p.caption || 'photograph ' + (i + 1))}
                  kind="secondary"
                  disabled={busy || selected || s.selected.length >= 8}
                  onPress={() => controller.setSelected(p, true)}
                />
              </Card>
            );
          })}
          {!s.candidates.length ? (
            <Small>
              {s.next
                ? 'No eligible photographs on this page.'
                : 'No eligible photographs on this page for ' + year + '.'}
            </Small>
          ) : null}
          {s.phase === 'paging' ? <Small>Checking photographs…</Small> : null}
          {s.hasPrevious ? (
            <Button
              label="Previous photographs"
              kind="secondary"
              disabled={busy}
              onPress={() => void controller.previous()}
            />
          ) : null}
          {s.next ? (
            <Button
              label="More eligible photographs"
              disabled={busy}
              kind="secondary"
              onPress={() => void controller.more()}
            />
          ) : null}
        </>
      ) : null}
      {report && preview ? (
        <>
          <Small>
            Prepared {formatAuDate(report.preparedOn)} · {preview.figures.length} selected{' '}
            {preview.figures.length === 1 ? 'photograph' : 'photographs'}
          </Small>
          <H2>History ({report.entries.length})</H2>
          {report.entries.slice(0, entryLimit).map((e) => (
            <Card key={e.id}>
              <Small>{e.date}</Small>
              <Label>{e.title}</Label>
              {e.story ? <Body selectable>{e.story}</Body> : null}
              {e.recordedBy ? <Small>Recorded by {e.recordedBy}</Small> : null}
              {preview.figures
                .filter((f) => f.historyId === e.id)
                .map((f) => (
                  <React.Fragment key={preview.renderKey + '-' + f.slot}>
                    <Image
                      source={{ uri: f.src }}
                      cachePolicy="none"
                      contentFit="contain"
                      allowDownscaling={false}
                      accessible
                      accessibilityLabel={f.caption || 'Archive photograph ' + f.slot}
                      style={{ width: '100%', maxHeight: 460, aspectRatio: f.width / f.height }}
                      onLoad={({ source }) => {
                        if (source.url !== f.src) controller.imageFailed(preview.epoch, f.slot);
                        else controller.imageDecoded(preview.epoch, f.slot, source.width, source.height);
                      }}
                      onError={() => controller.imageFailed(preview.epoch, f.slot)}
                    />
                    <ArchiveWords words={f} caption={f.caption} />
                  </React.Fragment>
                ))}
            </Card>
          ))}
          {entryLimit < report.entries.length ? (
            <Button label="Show more history" kind="secondary" onPress={() => setEntryLimit((n) => n + 20)} />
          ) : null}
          <H2>Honours ({report.honours.length})</H2>
          {report.honours.slice(0, honourLimit).map((h) => (
            <Card key={h.id}>
              <Label>{h.honour}</Label>
              <Body>{h.recipient}</Body>
              {h.note ? <Body selectable>{h.note}</Body> : null}
              {h.recordedBy ? <Small>Recorded by {h.recordedBy}</Small> : null}
            </Card>
          ))}
          {!report.honours.length ? <Small>No honours recorded for {year}.</Small> : null}
          {honourLimit < report.honours.length ? (
            <Button
              label="Show more honours"
              kind="secondary"
              onPress={() => setHonourLimit((n) => n + 20)}
            />
          ) : null}
          <Small>
            {s.decoded
              ? 'Private club yearbook. People who receive a copy may keep it.'
              : 'View each selected photograph before printing or sharing. Open more history entries if needed.'}
          </Small>
          <Button
            label={Platform.OS === 'web' ? 'Print / save PDF' : 'Share PDF'}
            icon={Platform.OS === 'web' ? 'print-outline' : 'share-outline'}
            disabled={busy || !s.decoded}
            busy={s.phase === 'exporting' || s.phase === 'sharing'}
            onPress={() => void controller.handoff(preview.epoch)}
          />
          <Button
            label="Edit photograph selection"
            kind="secondary"
            disabled={busy}
            onPress={() => controller.editSelection()}
          />
        </>
      ) : null}
      <Button label="Back to text report" kind="quiet" onPress={onExit} />
    </Screen>
  );
}
