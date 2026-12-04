import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import type { RootParams } from '../navigation/types';
import { UnsupportedArchivePhoto } from '../data/chat/archivePhotos';
import { recognitionBase64 } from '../data/guestHostRecognitionApi';
import { type ArchiveProjection, type FigurePurpose } from '../data/archiveRepository';
import { archiveDateLabel, type ArchiveInput } from '../domain/archiveMaterial';
import { Body, Button, Notice, Small } from './primitives';
import type { ArchiveCapture } from './useArchiveSession';

type Words = Pick<ArchiveInput, 'date' | 'time' | 'photoCredit' | 'source' | 'accountKind' | 'account' | 'narrator'>;
export function ArchiveWords({ words, caption }: { words: Words; caption: string | null }) {
  return (
    <>
      <Body strong>{caption || 'No gallery caption'}</Body>
      <Small>{[archiveDateLabel(words.date), words.time].filter(Boolean).join(' · ')}</Small>
      <Small>{words.photoCredit ? 'Photographer · ' + words.photoCredit : 'Photographer unrecorded'}</Small>
      {words.source ? <Small>{'Source · ' + words.source}</Small> : null}
      {words.account ? (
        <>
          <Small>{words.accountKind === 'recollection' ? 'Recollection' : 'Document account'}</Small>
          <Body selectable>{words.account}</Body>
        </>
      ) : null}
      {words.narrator ? <Small>{'Narrator · ' + words.narrator}</Small> : null}
    </>
  );
}

type Scoped = Exclude<ArchiveProjection, { scope: 'own' }>;
type Purpose = Exclude<FigurePurpose, { scope: 'yearbook' }>;
type Result = { kind: 'jpeg'; uri: string; ratio: number } | { kind: 'unsupported' } | { kind: 'failed' };

/** Mount for one expanded page ref. No words or actions from that row until its check completes. */
export function ArchivePhotoFigure({
  capture,
  purpose,
  children,
  onFailure,
  onReviewOriginal,
  reviewedOriginal = false,
}: {
  capture: ArchiveCapture;
  purpose: Purpose;
  children?: React.ReactNode;
  onFailure?: () => void;
  onReviewOriginal?: (caption: string | null) => void;
  reviewedOriginal?: boolean;
}) {
  const nav = useNavigation<NavigationProp<RootParams>>();
  const [shown, setShown] = useState<{ purpose: Purpose; result: Result; detail?: Scoped } | null>(null);

  const detail = shown?.purpose === purpose ? shown.detail : undefined;
  const result = shown?.purpose === purpose ? shown.result : null;
  const [seen, setSeen] = useState<Result | null>(null);
  useEffect(() => {
    const operation = new AbortController();
    const stop = () => operation.abort();
    capture.signal.addEventListener('abort', stop);
    const current = () => capture.current() && !operation.signal.aborted;
    const publish = async (result: Result) => {
      const detail = purpose.scope === 'own' ? undefined : await capture.session.detail(purpose, operation.signal);
      if (detail === null) throw new Error();
      if (current()) setShown({ purpose, result, detail });
    };
    void (async () => {
      const proof = await capture.session.openFigure(purpose, operation.signal);
      if (!proof || !current()) throw new Error();
      try {
        const image = await capture.session.readArchiveJpeg(proof, operation.signal);
        if (current())
          await publish({
            kind: 'jpeg',
            uri: 'data:image/jpeg;base64,' + recognitionBase64(image.bytes),
            ratio: image.width / image.height,
          });
      } catch (error) {
        if (!(error instanceof UnsupportedArchivePhoto)) throw error;
        if (current()) await publish({ kind: 'unsupported' });
      }
    })().catch(() => {
      if (!current()) return;
      setShown({ purpose, result: { kind: 'failed' } });
      onFailure?.();
    });
    return () => {
      operation.abort();
      capture.signal.removeEventListener('abort', stop);
    };
  }, [capture, purpose, onFailure]);
  if (!result) return <Small>Checking the photograph…</Small>;
  if (result.kind === 'failed')
    return <Notice tone="warn">This photograph and its details are no longer available.</Notice>;
  return (
    <>
      {result.kind === 'jpeg' ? (
        <Image
          source={{ uri: result.uri }}
          cachePolicy="none"
          contentFit="contain"
          accessible
          accessibilityLabel={detail?.caption || 'Archive photograph'}
          style={{ width: '100%', aspectRatio: result.ratio }}
          onLoad={() => {
            if (capture.current()) setSeen(result);
          }}
          onError={() => {
            if (capture.current()) {
              setShown({ purpose, result: { kind: 'failed' } });
              onFailure?.();
            }
          }}
        />
      ) : (
        <Small>This original’s size or format needs the Photos viewer.</Small>
      )}
      {detail ? <ArchiveWords words={detail} caption={detail.caption} /> : null}
      {detail?.scope === 'ride' && detail.order !== null ? (
        <Small>{'Contributor sequence · ' + detail.order}</Small>
      ) : null}
      {detail?.scope === 'ride' && detail.stop ? (
        <Small>{'Planned stop ' + (detail.stop.index + 1) + ' · ' + detail.stop.name}</Small>
      ) : null}
      <Button
        label="View original in Photos"
        kind="quiet"
        icon="images-outline"
        onPress={() => {
          if (capture.current()) nav.navigate('MediaViewer', { galleryId: purpose.galleryId });
        }}
      />
      {onReviewOriginal && result.kind === 'unsupported' && !reviewedOriginal ? (
        <Button
          label="Review original photograph"
          kind="secondary"
          onPress={() => {
            if (capture.current()) onReviewOriginal(detail?.caption ?? null);
          }}
        />
      ) : null}
      {(result.kind === 'unsupported' ? reviewedOriginal : seen === result) ? children : null}
    </>
  );
}
