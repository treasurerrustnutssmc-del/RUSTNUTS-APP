import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import type { MediaSource } from '../data/chat/chatContext';
import {
  ArchiveRefused,
  ArchiveWriteUncertain,
  ArchiveWriteNotSent,
  type ArchiveProjection,
  type FrozenCommand,
} from '../data/archiveRepository';
import {
  cleanArchive,
  type ArchiveCursor,
  type ArchiveInput,
  type ArchiveOwnerCommand,
  type ArchiveRef,
  type ArchiveScope,
  type ArchiveStop,
  type ReviewedStop,
  type SourceWitness,
} from '../domain/archiveMaterial';
import { formatAuDate, parseAuDate } from '../domain/dates';
import { melbourneDate } from '../domain/rides';
import type { RootScreen } from '../navigation/types';
import { colors, space } from '../theme';
import { asImage } from '../ui/ChatBits';
import { ArchiveOriginalReview } from './photos';
import { ArchivePhotoFigure, ArchiveWords } from '../ui/archivePhotoFigure';
import { useArchiveSession, type ArchiveCapture } from '../ui/useArchiveSession';
import { useGalleryCurrentMedia } from '../ui/useGalleryCurrentMedia';
import {
  Body,
  Button,
  Card,
  Choices,
  Row,
  Field,
  Ionicons,
  Notice,
  Screen,
  SectionTitle,
  Small,
} from '../ui/primitives';

type Own = Extract<ArchiveProjection, { scope: 'own' }>;
type Offer = Extract<ArchiveRef, { scope: 'offer' }>;
type Target = { id: string; title: string; happenedOn: string };
const blank: ArchiveInput = {
  date: null,
  time: null,
  photoCredit: null,
  source: null,
  accountKind: null,
  account: null,
  narrator: null,
  rideVisible: false,
  order: null,
  stop: null,
  historyOffer: false,
  pdfAllowed: false,
};
const audience = {
  ride: 'Show on this ride’s timeline',
  history:
    'Allow keepers to review this photo and its words and place them in Club History for members who can see the photo.',
  pdf: 'Allow this photo and its words in a private yearbook PDF',
};
function Check({
  label,
  checked,
  disabled,
  toggle,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  toggle: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled: !!disabled }}
      disabled={!!disabled}
      onPress={disabled ? undefined : toggle}
      style={{ minHeight: 48, gap: space.md, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center' }}
    >
      <Ionicons
        name={checked ? 'checkbox' : 'square-outline'}
        color={disabled ? colors.boneMute : colors.bone}
        size={24}
      />
      <View style={{ flex: 1 }}>
        <Body>{label}</Body>
      </View>
    </Pressable>
  );
}
function Unavailable({ retry }: { retry: () => void }) {
  return (
    <Screen>
      <Notice>Archive access is unavailable.</Notice>
      <Button label="Check access again" kind="secondary" onPress={retry} />
    </Screen>
  );
}

/** Keep the issued witness and the original request only in the active editor's private refs. */
function useChange(
  capture: ArchiveCapture,
  locate: (command: FrozenCommand) => Promise<ArchiveRef | null>,
  finished: () => void,
  rejected: (command: FrozenCommand) => Promise<string | void>,
) {
  const pending = useRef<FrozenCommand | null>(null),
    uncertain = useRef(false),
    running = useRef(false),
    alive = useRef(true);
  const [state, setState] = useState<'idle' | 'busy' | 'pending'>('idle');
  const [message, setMessage] = useState('');
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pending.current = null;
      uncertain.current = false;
    };
  }, []);
  const current = () => alive.current && capture.current();
  async function send(command: FrozenCommand) {
    if (!current() || running.current || (pending.current && pending.current !== command)) return;
    running.current = true;
    pending.current = command;
    setState('busy');
    setMessage('');
    try {
      if ('command' in command)
        await capture.session.save(
          command.galleryId,
          command.expected,
          command.change,
          command.command,
          capture.signal,
        );
      else
        await capture.session.place(
          command.galleryId,
          command.ownerVersion,
          command.expected,
          command.change,
          command.historyId,
          capture.signal,
        );
      if (current()) {
        pending.current = null;
        uncertain.current = false;
        finished();
      }
    } catch (error) {
      if (!current()) return;
      if (error instanceof ArchiveWriteUncertain) uncertain.current = true;
      if (uncertain.current) {
        setState('pending');
        setMessage('This change hasn’t been confirmed. Check it or retry the same change.');
      } else {
        pending.current = null;
        if (error instanceof ArchiveWriteNotSent) setMessage('This change wasn’t sent. Try again.');
        else {
          const reason = await rejected(command);
          if (current()) setMessage(reason || 'The photograph or club record changed. Review the current details.');
        }
      }
    } finally {
      running.current = false;
      if (current() && !pending.current) setState('idle');
    }
  }
  async function check() {
    const command = pending.current;
    if (!current() || running.current || !command) return;
    running.current = true;
    setState('busy');
    try {
      const ref = await locate(command);
      const checked = ref && (await capture.session.detail(ref, capture.signal, command));
      if (!current()) return;
      if (checked?.receipt.status === 'matched') {
        pending.current = null;
        uncertain.current = false;
        finished();
      } else setMessage('No matching receipt yet. You can check again or retry this same change.');
    } catch {
      if (current()) setMessage('The receipt couldn’t be checked. Try again.');
    } finally {
      running.current = false;
      if (current()) setState(pending.current ? 'pending' : 'idle');
    }
  }
  const feedback = (
    <>
      {message ? <Notice tone="warn">{message}</Notice> : null}
      {state === 'pending' ? (
        <>
          <Button label="Check this change" onPress={check} />
          <Button
            label="Retry same change"
            kind="secondary"
            onPress={() => {
              if (pending.current) void send(pending.current);
            }}
          />
        </>
      ) : null}
    </>
  );
  return { send, busy: state !== 'idle', recovering: state === 'pending', feedback };
}

export function ArchivePhotoScreen({ route }: RootScreen<'ArchivePhoto'>) {
  const { galleryId } = route.params;
  const { capture, retry } = useArchiveSession('owner/' + galleryId);
  return capture ? (
    <OwnerRead key={capture.serial} capture={capture} id={galleryId} refresh={retry} />
  ) : (
    <Unavailable retry={retry} />
  );
}
function OwnerRead({ capture, id, refresh }: { capture: ArchiveCapture; id: string; refresh: () => void }) {
  const source = useGalleryCurrentMedia([id]);
  const [own, setOwn] = useState<Own | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void capture.session.detail({ scope: 'own', galleryId: id }, capture.signal).then(
      (detail) => {
        if (active && capture.current()) setOwn(detail);
      },
      () => {
        if (active && capture.current()) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [capture, id]);
  const item = source.items.find((row) => row.id === id && row.kind === 'photo' && row.gallery);
  if (failed || source.error)
    return (
      <Screen>
        <Notice tone="warn">Archive details couldn’t be loaded.</Notice>
        <Button label="Retry archive details" onPress={refresh} />
      </Screen>
    );
  if (own === undefined || source.loading)
    return (
      <Screen>
        <Small>Checking archive details…</Small>
      </Screen>
    );
  if (!own || !item) return <Unavailable retry={refresh} />;
  return (
    <OwnerEditor
      capture={capture}
      initial={own}
      refresh={refresh}
      caption={item.gallery?.caption ?? null}
      postedAt={item.createdAt}
      rideId={item.gallery?.rideId ?? null}
    />
  );
}

type Precision = 'unknown' | 'year' | 'month' | 'day';
function toDraft(input: ArchiveInput | null) {
  const v = input ?? blank,
    date = v.date;
  return {
    precision: date?.precision ?? ('unknown' as Precision),
    date: !date
      ? ''
      : date.precision === 'year'
        ? date.on.slice(0, 4)
        : date.precision === 'month'
          ? date.on.slice(5, 7) + '/' + date.on.slice(0, 4)
          : formatAuDate(date.on),
    time: v.time ?? '',
    photoCredit: v.photoCredit ?? '',
    source: v.source ?? '',
    accountKind: v.accountKind,
    account: v.account ?? '',
    narrator: v.narrator ?? '',
    order: v.order === null ? '' : String(v.order),
    stop: v.stop,
  };
}
type Draft = ReturnType<typeof toDraft>;
function proposal(d: Draft, today: string, rideId: string | null) {
  const on =
    d.precision === 'year'
      ? d.date + '-01-01'
      : d.precision === 'month'
        ? parseAuDate('01/' + d.date)
        : parseAuDate(d.date);
  return cleanArchive(
    {
      ...blank,
      date: d.precision === 'unknown' ? null : { on, precision: d.precision },
      time: d.precision === 'day' && d.time ? d.time : null,
      photoCredit: d.photoCredit,
      source: d.source,
      accountKind: d.accountKind,
      account: d.account,
      narrator: d.accountKind === 'recollection' ? d.narrator : null,
      rideVisible: !!rideId,
      order: d.order === '' ? null : /^\d{1,3}$/.test(d.order) ? Number(d.order) : NaN,
      stop: d.stop,
    },
    today,
    rideId,
  );
}
const stopLabel = (s: ReviewedStop) => 'Stop ' + (s.index + 1) + ' · ' + s.name + ' · ' + s.kind;
const sameStop = (a: ArchiveStop, b: ArchiveStop) => a.index === b.index && a.planVersion === b.planVersion;
type Review = {
  epoch: number;
  input: ArchiveInput;
  caption: string | null;
  postedAt: string;
  rideTitle: string | null;
  ride: boolean;
  stop: string | null;
};
function OwnerReviewImage({
  epoch,
  read,
  caption,
  onLoad,
  onError,
}: {
  epoch: number;
  read: (epoch: number) => MediaSource | null;
  caption: string | null;
  onLoad: () => void;
  onError: () => void;
}) {
  const [source, setSource] = useState<MediaSource | null>(null);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setSource(read(epoch));
    });
    return () => {
      active = false;
    };
  }, [epoch, read]);
  return source === null ? (
    <Small>Opening the photograph…</Small>
  ) : (
    <Image
      source={asImage(source)}
      cachePolicy="none"
      contentFit="contain"
      style={{ width: '100%', aspectRatio: 4 / 3 }}
      accessible
      accessibilityLabel={caption || 'Gallery photograph'}
      onLoad={onLoad}
      onError={onError}
    />
  );
}
function OwnerEditor({
  capture,
  initial,
  refresh,
  caption,
  postedAt,
  rideId,
}: {
  capture: ArchiveCapture;
  initial: Own;
  refresh: () => void;
  caption: string | null;
  postedAt: string;
  rideId: string | null;
}) {
  const { today } = useClub(),
    chat = useChat();
  const [own, setOwn] = useState(initial),
    [draft, setDraft] = useState(() => toDraft(initial.input));
  const [review, setReview] = useState<Review | null>(null);
  const [choices, renderChoices] = useState<ArchiveScope[]>([]);
  const currentChoices = useRef(choices);
  function setChoices(next: ArchiveScope[]) {
    currentChoices.current = next;
    renderChoices(next);
  }
  const [decoded, setDecoded] = useState<number | null>(null);
  const witness = useRef<SourceWitness | null>(null),
    serial = useRef(0);
  const preview = useRef<MediaSource | null>(null);
  const readPreview = useCallback(
    (epoch: number) => (capture.current() && serial.current === epoch ? preview.current : null),
    [capture],
  );
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [conflict, setConflict] = useState(false);
  const [stops, setStops] = useState<ReviewedStop[] | null>(null),
    [staleStop, setStaleStop] = useState(false);
  const [showBound, setShowBound] = useState(false),
    [replacement, setReplacement] = useState(false);
  const id = own.galleryId;
  const ref = useMemo(() => ({ scope: 'own' as const, galleryId: id }), [id]);
  const purpose = useMemo(
    () => (own.ownerVersion ? { ...ref, ownerVersion: own.ownerVersion } : null),
    [ref, own.ownerVersion],
  );
  const masked = own.state === 'bound' && !own.input;
  const savedStop = own.input?.stop;
  useEffect(() => {
    if (!savedStop) return;
    let active = true;
    void capture.session.stops(id, capture.signal).then(
      (choices) => {
        if (active && capture.current()) setStaleStop(!choices.some((stop) => sameStop(stop, savedStop)));
      },
      () => {
        if (active && capture.current()) setStaleStop(true);
      },
    );
    return () => {
      active = false;
    };
  }, [capture, id, savedStop]);
  const resetReview = () => {
    serial.current++;
    witness.current = null;
    preview.current = null;
    setReview(null);
    setChoices([]);
    setBusy(false);
    setShowBound(false);
  };
  useLayoutEffect(
    () => () => {
      serial.current++;
      witness.current = null;
      preview.current = null;
    },
    [],
  );
  function update(next: Partial<Draft>) {
    resetReview();
    setError('');
    setDraft((d) => ({ ...d, ...next }));
  }
  async function recheck(command?: FrozenCommand) {
    resetReview();
    try {
      const current = await capture.session.detail(ref, capture.signal);
      if (!capture.current()) return;
      if (!current) {
        refresh();
        return;
      }
      if (current.state === 'bound' && !current.input) {
        setDraft(toDraft(null));
        setOwn(current);
        setStops(null);
        setConflict(false);
        setReplacement(false);
        return;
      }
      if (current.ownerVersion !== own.ownerVersion) {
        if (own.state === 'bound' && !replacement) {
          const sameOriginal =
            current.state === 'bound' &&
            (await capture.session.reviewOwn(id, current.ownerVersion, null, capture.signal, 'bound-form'));
          if (!capture.current()) return;
          if (!sameOriginal) {
            refresh();
            return;
          }
        }
        setConflict(true);
        setOwn(current);
      }
      if (draft.stop) {
        const selected = draft.stop,
          available = await capture.session.stops(id, capture.signal);
        if (capture.current() && !available.some((s) => sameStop(s, selected))) setStaleStop(true);
      }
      if (
        command &&
        'command' in command &&
        command.command.op === 'write' &&
        !command.command.affirmed.length &&
        current.state === 'bound' &&
        current.ownerVersion === own.ownerVersion
      ) {
        return 'These private edits couldn’t be saved against the earlier photograph. Your draft is still here. To start again, clear the saved details and enter the new words.';
      }
    } catch {
      if (capture.current()) refresh();
    }
  }
  const change = useChange(capture, async () => ref, refresh, recheck);
  const confirmation = useArchiveConfirmation(JSON.stringify([id, own.ownerVersion, change.busy]));
  const save = (command: ArchiveOwnerCommand) => {
    confirmation.dismiss();
    return change.send({ galleryId: id, expected: own.ownerVersion, change: randomUUID(), command });
  };
  const currentDraft = () => proposal(draft, today, rideId);
  const ownMode = own.state === 'bound' && !replacement ? 'bound-form' : 'selected';
  async function photoLoaded(shown: Review) {
    const prior = witness.current,
      epoch = shown.epoch;
    const active = () => epoch === serial.current && capture.current();
    if (!active() || !prior) return;
    try {
      const fresh = await capture.session.reviewOwn(id, own.ownerVersion, shown.input.stop, capture.signal, ownMode);
      if (!active()) return;
      if (!fresh || JSON.stringify(fresh) !== JSON.stringify(prior)) throw new ArchiveRefused();
      setDecoded(epoch);
    } catch {
      if (active()) {
        setError('The photograph changed. Review its current details.');
        await recheck();
      }
    }
  }
  async function startReview() {
    if (busy || change.busy || conflict || !capture.current()) return;
    resetReview();
    const token = serial.current;
    setError('');
    setBusy(true);
    const current = () => token === serial.current && capture.current();
    try {
      const proof = await capture.session.reviewOwn(id, own.ownerVersion, draft.stop, capture.signal, ownMode);
      if (!proof) throw new ArchiveRefused();
      const input = proposal(draft, today, proof.rideId);
      const photo = await chat.mediaUrl(proof.path);
      if (!current()) return;
      const check = await capture.session.reviewOwn(id, own.ownerVersion, input.stop, capture.signal, ownMode);
      if (!check || JSON.stringify(check) !== JSON.stringify(proof)) throw new ArchiveRefused();
      if (!current()) return;
      witness.current = check;
      preview.current = photo;
      setChoices([]);
      setReview({
        epoch: token,
        input,
        caption: check.caption,
        postedAt: check.postedAt,
        ride: check.rideId !== null,
        rideTitle: check.rideTitle,
        stop: check.stop ? stopLabel(check.stop) : null,
      });
    } catch {
      if (current()) {
        setError('Check the date, time and fields, then review the current photograph again.');
        await recheck();
      }
    } finally {
      if (current()) setBusy(false);
    }
  }
  async function privateSave() {
    if (!capture.current() || change.busy || busy || conflict) return;
    try {
      const input = currentDraft();
      await save({
        op: 'write',
        input: { ...input, rideVisible: false, order: null, stop: null },
        witness: null,
        affirmed: [],
      });
    } catch {
      if (capture.current()) setError('Check the date, time and account before saving.');
    }
  }
  async function chooseStops(selected: ArchiveStop | null = draft.stop) {
    const token = ++serial.current;
    setStops(null);
    setError('');
    setBusy(true);
    try {
      const available = await capture.session.stops(id, capture.signal);
      if (capture.current() && token === serial.current) {
        setStops(available);
        setStaleStop(!!selected && !available.some((s) => sameStop(s, selected)));
      }
    } catch {
      if (capture.current() && token === serial.current) setError('The planned stops couldn’t be loaded. Try again.');
    } finally {
      if (capture.current() && token === serial.current) setBusy(false);
    }
  }
  async function submitReviewed() {
    const proof = witness.current;
    if (
      !capture.current() ||
      !review ||
      decoded !== review.epoch ||
      review.epoch !== serial.current ||
      !proof ||
      choices !== currentChoices.current ||
      change.busy ||
      busy ||
      conflict
    )
      return;
    const ride = choices.includes('ride');
    let grantProof = proof;
    // A chosen stop belongs only to the ride audience. Verify the selection that was shown, then
    // obtain a separately issued stop-free witness for History-only sharing of the same original.
    if ((proof.stop && !ride && choices.length) || (own.state === 'bound' && !choices.length)) {
      setBusy(true);
      try {
        const checked = await capture.session.reviewOwn(id, own.ownerVersion, proof.stop, capture.signal, ownMode);
        const base = await capture.session.reviewOwn(
          id,
          own.ownerVersion,
          null,
          capture.signal,
          choices.length ? ownMode : 'retained',
        );
        if (
          !base ||
          !checked ||
          JSON.stringify(proof) !== JSON.stringify(checked) ||
          JSON.stringify({ ...proof, stop: null }) !== JSON.stringify({ ...base, stop: null })
        )
          throw new ArchiveRefused();
        grantProof = base;
      } catch {
        if (capture.current() && serial.current === review.epoch) {
          setError('The reviewed photograph changed. Review it again.');
          await recheck();
        }
        return;
      } finally {
        if (capture.current() && serial.current === review.epoch) setBusy(false);
      }
      if (!capture.current() || serial.current !== review.epoch || choices !== currentChoices.current) return;
    }
    await save({
      op: 'write',
      witness: choices.length || own.state === 'bound' ? grantProof : null,
      affirmed: choices,
      input: {
        ...review.input,
        rideVisible: ride,
        order: ride ? review.input.order : null,
        stop: ride ? review.input.stop : null,
        historyOffer: choices.includes('history'),
        pdfAllowed: choices.includes('pdf'),
      },
    });
  }
  function toggle(scope: ArchiveScope) {
    if (
      !capture.current() ||
      !review ||
      review.epoch !== serial.current ||
      decoded !== review.epoch ||
      choices !== currentChoices.current ||
      busy ||
      change.busy
    )
      return;
    if ((scope === 'ride' && !review.ride) || (scope === 'pdf' && !choices.includes('history'))) return;
    setChoices(
      choices.includes(scope)
        ? choices.filter((choice) => choice !== scope && (scope !== 'history' || choice !== 'pdf'))
        : [...choices, scope],
    );
  }
  return (
    <Screen scrollToTopKey={review}>
      {change.feedback}
      {change.busy ? null : (
        <>
          {error ? <Notice tone="warn">{error}</Notice> : null}
          {conflict ? (
            <Card>
              <Notice>A newer version was saved. Your draft is still here.</Notice>
              {own.input ? <ArchiveWords words={own.input} caption={caption} /> : null}
              <Button label="Use my draft with the current version" onPress={() => setConflict(false)} />
              <Button label="Load saved details" kind="secondary" onPress={refresh} />
            </Card>
          ) : null}
          {masked && !replacement ? (
            <>
              <Notice tone="warn">
                The original changed or is unavailable. Its earlier words and photograph are hidden.
              </Notice>
              <Button
                label="Review replacement photograph"
                kind="secondary"
                onPress={() => {
                  setDraft(toDraft(null));
                  setReplacement(true);
                }}
              />
            </>
          ) : null}
          {(!masked || replacement) && !review ? (
            <>
              <Card>
                <SectionTitle title="Gallery photograph" />
                <Body>{caption || 'No gallery caption'}</Body>
                <Small>{'Posted ' + formatAuDate(melbourneDate(postedAt))}</Small>
                {purpose && own.state === 'bound' && !masked ? (
                  showBound ? (
                    <ArchivePhotoFigure capture={capture} purpose={purpose} onFailure={refresh} />
                  ) : (
                    <Button label="Show saved photograph" kind="quiet" onPress={() => setShowBound(true)} />
                  )
                ) : null}
              </Card>
              <Choices<Precision>
                label="When was it taken?"
                options={(['unknown', 'year', 'month', 'day'] as const).map((value) => ({
                  value,
                  label: value[0].toUpperCase() + value.slice(1),
                }))}
                value={draft.precision}
                onChange={(precision) => update({ precision, date: '', time: '' })}
                minChoiceHeight={48}
              />
              {draft.precision !== 'unknown' ? (
                <Field
                  label={draft.precision === 'year' ? 'Year' : draft.precision === 'month' ? 'Month' : 'Day'}
                  placeholder={
                    draft.precision === 'year' ? 'YYYY' : draft.precision === 'month' ? 'MM/YYYY' : 'DD/MM/YYYY'
                  }
                  value={draft.date}
                  onChangeText={(date) => update({ date })}
                />
              ) : null}
              {draft.precision === 'day' ? (
                <Field
                  label="Capture time"
                  placeholder="HH:MM · optional"
                  value={draft.time}
                  onChangeText={(time) => update({ time })}
                />
              ) : null}
              <Field
                label="Photo credit"
                placeholder="Photographer, if known"
                value={draft.photoCredit}
                onChangeText={(photoCredit) => update({ photoCredit })}
              />
              <Field
                label="Source"
                placeholder="Where the photograph came from"
                value={draft.source}
                onChangeText={(source) => update({ source })}
              />
              <Choices
                label="Account type"
                options={[
                  { value: 'document', label: 'Document' },
                  { value: 'recollection', label: 'Recollection' },
                ]}
                value={draft.accountKind}
                onChange={(accountKind) => update({ accountKind })}
                minChoiceHeight={48}
              />
              <Field
                label="Account"
                multiline
                value={draft.account}
                onChangeText={(account) => update({ account })}
                hint="Up to 1,000 characters."
              />
              {draft.accountKind === 'recollection' ? (
                <Field
                  label="Narrator credit"
                  value={draft.narrator}
                  onChangeText={(narrator) => update({ narrator })}
                />
              ) : null}
              {rideId ? (
                <Card>
                  <SectionTitle title="Ride timeline placement" />
                  <Small>Optional. Shared only on the ride timeline if you choose it.</Small>
                  <Field
                    label="Contributor sequence"
                    placeholder="1–999"
                    keyboardType="number-pad"
                    value={draft.order}
                    onChangeText={(order) => update({ order })}
                  />
                  {staleStop ? (
                    <Button
                      label="Reselect planned stop"
                      onPress={() => {
                        update({ stop: null });
                        setStaleStop(false);
                        void chooseStops(null);
                      }}
                    />
                  ) : (
                    <Button label="Choose a planned stop" kind="secondary" onPress={() => void chooseStops()} />
                  )}

                  {stops?.map((stop) => (
                    <Button
                      key={stop.index}
                      label={stopLabel(stop)}
                      kind="quiet"
                      onPress={() => {
                        update({ stop: { planVersion: stop.planVersion, index: stop.index } });
                        setStaleStop(false);
                      }}
                    />
                  ))}
                  {stops?.length === 0 ? <Small>No current planned stops.</Small> : null}
                  {draft.stop ? (
                    <Button
                      label="Remove selected stop"
                      kind="quiet"
                      onPress={() => {
                        update({ stop: null });
                        setStaleStop(false);
                      }}
                    />
                  ) : null}
                </Card>
              ) : null}
              <Button
                label="Review photo and sharing"
                onPress={startReview}
                disabled={change.busy || conflict}
                busy={busy}
              />
              {own.state !== 'bound' ? (
                <Button
                  label="Save private details"
                  kind="secondary"
                  onPress={privateSave}
                  disabled={busy || change.busy || conflict}
                />
              ) : null}
            </>
          ) : null}
          {review ? (
            <>
              <Card>
                <SectionTitle title="Review this photograph" />
                <OwnerReviewImage
                  key={review.epoch}
                  epoch={review.epoch}
                  read={readPreview}
                  caption={review.caption}
                  onLoad={() => {
                    void photoLoaded(review);
                  }}
                  onError={() => {
                    if (capture.current() && serial.current === review.epoch) {
                      resetReview();
                      setError('The photograph couldn’t be shown. Review it again.');
                    }
                  }}
                />
                <ArchiveWords words={review.input} caption={review.caption} />
                <Small>{'Posted ' + formatAuDate(melbourneDate(review.postedAt))}</Small>
                <Small>{review.rideTitle ?? 'Club life'}</Small>
                {review.input.order !== null ? <Small>{'Contributor sequence · ' + review.input.order}</Small> : null}
                {review.stop ? <Small>{review.stop}</Small> : null}
              </Card>
              <SectionTitle title="Who may use these details?" />
              {(['ride', 'history', 'pdf'] as const).map((s) => (
                <Check
                  key={s}
                  label={audience[s]}
                  checked={choices.includes(s)}
                  disabled={
                    busy ||
                    change.busy ||
                    decoded !== review.epoch ||
                    (s === 'ride' && !review.ride) ||
                    (s === 'pdf' && !choices.includes('history'))
                  }
                  toggle={() => toggle(s)}
                />
              ))}
              <Small>Until a keeper links it, only you and eligible keepers can see a History offer.</Small>
              <Small>
                The details you choose to share are available to that audience until you withdraw permission. A keeper
                can print or share the PDF. People who receive a copy may keep it.
              </Small>
              {masked && !choices.length ? (
                <Small>
                  Choose an audience to bind new details to this original. For a new private draft, clear the saved
                  details first.
                </Small>
              ) : null}
              <Button
                label="Save reviewed details"
                onPress={submitReviewed}
                disabled={busy || change.busy || decoded !== review.epoch || (masked && !choices.length)}
              />
              <Button label="Edit details" kind="quiet" onPress={resetReview} disabled={change.busy} />
            </>
          ) : null}
          {own.controls ? (
            <>
              <SectionTitle title="Current permissions" />
              {(
                [
                  ['ride', 'rideVisible', 'Withdraw ride timeline permission'],
                  ['history', 'historyOffer', 'Withdraw Club History permission'],
                  ['pdf', 'pdfAllowed', 'Withdraw PDF permission'],
                ] as const
              ).map(([s, flag, label]) =>
                own.controls?.[flag] ? (
                  <ArchiveConfirm
                    key={s}
                    intent={confirmation}
                    current={capture.current}
                    label={label}
                    confirmLabel="Withdraw permission"
                    disabled={change.busy}
                    confirmNote={
                      s === 'history'
                        ? 'Removes the History offer, link and future PDF permission.'
                        : 'Removes this permission from the current photo.'
                    }
                    onConfirm={() => {
                      resetReview();
                      void save({ op: 'reduce', remove: [s] });
                    }}
                  />
                ) : null,
              )}
              <ArchiveConfirm
                intent={confirmation}
                current={capture.current}
                label="Clear archive details"
                confirmLabel="Clear words and permissions"
                disabled={change.busy}
                confirmNote="Removes the stored words, all archive permissions and the History link. The gallery photograph stays in Photos."
                onConfirm={() => {
                  resetReview();
                  void save({ op: 'clear' });
                }}
              />
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

type Scope = 'ride' | 'entry' | 'offers';
type ExpandedPhoto = { ref: ArchiveRef; original: 'closed' | 'reviewing' | 'reviewed'; caption: string | null };
type Page = Awaited<ReturnType<ArchiveCapture['session']['page']>>;
type TargetPage = Awaited<ReturnType<ArchiveCapture['session']['targets']>>;
export function ArchiveTimelineScreen({ route }: RootScreen<'ArchiveTimeline'>) {
  const { kind, id } = route.params;
  return <ArchiveList scope={kind} target={id} />;
}
export function ArchiveOffersScreen() {
  return <ArchiveList scope="offers" target={null} />;
}
function ArchiveList({ scope, target }: { scope: Scope; target: string | null }) {
  const { capture, retry } = useArchiveSession(JSON.stringify([scope, target]), scope === 'offers');
  return capture ? (
    <PhotoPage key={capture.serial} capture={capture} scope={scope} target={target} />
  ) : (
    <Unavailable retry={retry} />
  );
}
function PhotoPage({ capture, scope, target }: { capture: ArchiveCapture; scope: Scope; target: string | null }) {
  const [page, setPage] = useState<Page | null>(null),
    [failed, setFailed] = useState(false);
  const [cursors, setCursors] = useState<(ArchiveCursor | null)[]>([null]),
    [attempt, setAttempt] = useState(0);
  const [expanded, renderExpanded] = useState<ExpandedPhoto | null>(null);
  const currentExpansion = useRef<ExpandedPhoto | null>(null);
  const setExpanded = useCallback((next: ExpandedPhoto | null) => {
    currentExpansion.current = next;
    renderExpanded(next);
  }, []);
  const cursor = cursors[cursors.length - 1];
  const refresh = useCallback(() => {
    setPage(null);
    setFailed(false);
    setExpanded(null);
    setAttempt((n) => n + 1);
  }, [setExpanded]);
  useEffect(() => {
    const operation = new AbortController();
    const stop = () => operation.abort();
    capture.signal.addEventListener('abort', stop);

    void capture.session.page({ scope, target, year: null }, cursor, operation.signal).then(
      (result) => {
        if (capture.current() && !operation.signal.aborted) setPage(result);
      },
      () => {
        if (capture.current() && !operation.signal.aborted) setFailed(true);
      },
    );
    return () => {
      operation.abort();
      capture.signal.removeEventListener('abort', stop);
    };
  }, [capture, scope, target, cursor, attempt]);
  const change = useChange(
    capture,
    async (command) => {
      const query = { scope: 'offers' as const, target: null, year: null };
      let after: ArchiveCursor | null = null;
      // Explicit receipt recovery walks the current ordered offer list, independently of the old window.
      do {
        const fresh = await capture.session.page(query, after, capture.signal);
        const match = fresh.rows.find((r) => r.ref.scope === 'offer' && r.ref.galleryId === command.galleryId);
        if (match) return match.ref;
        after = fresh.next;
      } while (after && after.key[0] < command.galleryId);
      return null;
    },
    refresh,
    async () => refresh(),
  );
  if (change.busy)
    return (
      <Screen>
        {change.feedback}
        {!change.recovering ? <Small>Checking the placement…</Small> : null}
      </Screen>
    );
  function isExpanded() {
    return expanded !== null && currentExpansion.current === expanded && capture.current();
  }
  if (expanded?.ref.scope === 'offer' && expanded.original === 'reviewing') {
    // Stay in the activity that owns the guarded capture. A focusable Android dialog retires it.
    return (
      <ArchiveOriginalReview
        capture={capture}
        offer={expanded.ref}
        caption={expanded.caption}
        onCancel={() => {
          if (isExpanded()) setExpanded({ ...expanded, original: 'closed' });
        }}
        onFailed={() => {
          if (isExpanded()) refresh();
        }}
        onReviewed={() => {
          if (isExpanded()) setExpanded({ ...expanded, original: 'reviewed' });
        }}
      />
    );
  }
  function turn(next: (ArchiveCursor | null)[]) {
    if (capture.current()) {
      setPage(null);
      setExpanded(null);
      setCursors(next);
    }
  }
  return (
    <Screen scrollToTopKey={cursor}>
      {change.feedback}
      {scope === 'ride' ? (
        <Small>Photos follow each contributor’s chosen sequence, then their recorded date and time.</Small>
      ) : null}
      {!page ? (
        failed ? (
          <>
            <Notice tone="warn">Archive photos couldn’t be loaded.</Notice>
            <Button label="Retry archive photos" onPress={refresh} />
          </>
        ) : (
          <Small>Checking archive photos…</Small>
        )
      ) : !page.rows.length ? (
        <Notice>
          {page.next || cursor
            ? 'No available photos on this page.'
            : scope === 'offers'
              ? 'No photo offers are available.'
              : 'No archive photos here yet.'}
        </Notice>
      ) : null}
      {page?.rows.map(({ ref, detail }, i) => {
        if (ref.scope === 'own' || detail.scope === 'own') return null;
        const open = expanded?.ref === ref;
        const label = (scope === 'offers' ? 'Review archive photo ' : 'Open archive photo ') + (i + 1);
        return (
          <Card key={ref.galleryId}>
            {open ? (
              <>
                <Button
                  label="Close photograph"
                  kind="quiet"
                  onPress={() => {
                    if (isExpanded()) setExpanded(null);
                  }}
                />
                <ArchivePhotoFigure
                  capture={capture}
                  purpose={ref}
                  onFailure={refresh}
                  reviewedOriginal={expanded.original === 'reviewed'}
                  onReviewOriginal={
                    ref.scope === 'offer'
                      ? (caption) => {
                          if (isExpanded()) setExpanded({ ref, original: 'reviewing', caption });
                        }
                      : undefined
                  }
                >
                  {ref.scope === 'offer' ? <Placement capture={capture} offer={ref} current={isExpanded} send={change.send} /> : null}
                </ArchivePhotoFigure>
                {ref.scope === 'offer' && ref.historyId ? (
                  <UnlinkOffer key={JSON.stringify(ref)} offer={ref} current={isExpanded} send={change.send} />
                ) : null}
              </>
            ) : (
              <Button
                label={detail.caption || 'Photograph ' + (i + 1)}
                accessibilityLabel={label}
                kind="secondary"
                icon="image-outline"
                onPress={() => {
                  if (capture.current()) setExpanded({ ref, original: 'closed', caption: null });
                }}
              />
            )}
          </Card>
        );
      })}
      {cursors.length > 1 ? (
        <Button label="Previous photos" kind="secondary" onPress={() => turn(cursors.slice(0, -1))} />
      ) : null}
      {page?.next ? (
        <Button label="More photos" kind="secondary" onPress={() => turn([...cursors, page.next])} />
      ) : null}
      {page ? <Button label="Refresh archive photos" kind="quiet" onPress={refresh} /> : null}
    </Screen>
  );
}
/** The displayed confirmation and the command it can consume have one lifetime. */
function useArchiveConfirmation(subject: string) {
  type Arming = { label: string; subject: string };
  const [shown, setShown] = useState<Arming | null>(null);
  if (shown && shown.subject !== subject) setShown(null);
  const held = useRef<Arming | null>(null);
  const mountedSubject = useRef<string | null>(null);
  useLayoutEffect(() => {
    mountedSubject.current = subject;
    return () => {
      mountedSubject.current = null;
      held.current = null;
    };
  }, [subject]);
  function dismiss() {
    held.current = null;
    setShown(null);
  }
  return {
    shown: shown?.subject === subject ? shown : null,
    dismiss,
    arm(label: string) {
      if (mountedSubject.current !== subject) return;
      const next = { label, subject };
      held.current = next;
      setShown(next);
    },
    consume(arming: Arming) {
      if (held.current !== arming || mountedSubject.current !== subject) return false;
      dismiss();
      return true;
    },
  };
}
function ArchiveConfirm({
  intent,
  current,
  label,
  confirmLabel,
  confirmNote,
  onConfirm,
  disabled,
}: {
  intent: ReturnType<typeof useArchiveConfirmation>;
  current: () => boolean;
  label: string;
  confirmLabel: string;
  confirmNote: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const arming = intent.shown;
  if (disabled || arming?.label !== label)
    return (
      <Button
        label={label}
        kind="danger"
        disabled={disabled}
        onPress={() => {
          if (current()) intent.arm(label);
        }}
      />
    );
  return (
    <View style={{ gap: space.sm }}>
      <View accessibilityLiveRegion="polite">
        <Body strong>{confirmNote}</Body>
      </View>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        <Button
          label={confirmLabel}
          kind="danger"
          style={{ flexGrow: 1, flexBasis: 160 }}
          onPress={() => {
            if (intent.consume(arming) && current()) onConfirm();
          }}
        />
        <Button
          label="Cancel"
          kind="quiet"
          onPress={() => {
            intent.consume(arming);
          }}
        />
      </Row>
    </View>
  );
}
function UnlinkOffer({
  offer,
  current,
  send,
}: {
  offer: Offer;
  current: () => boolean;
  send: (command: FrozenCommand) => Promise<void>;
}) {
  const intent = useArchiveConfirmation(JSON.stringify(offer));
  return (
    <ArchiveConfirm
      intent={intent}
      current={current}
      label="Unlink from Club History"
      confirmLabel="Unlink this photograph"
      confirmNote="Removes this entry’s link. Only the uploader can change the words or withdraw the offer."
      onConfirm={() =>
        void send({
          galleryId: offer.galleryId,
          ownerVersion: offer.ownerVersion,
          expected: offer.placementVersion,
          change: randomUUID(),
          historyId: null,
        })
      }
    />
  );
}
function Placement({
  capture,
  offer,
  current,
  send,
}: {
  capture: ArchiveCapture;
  offer: Offer;
  current: () => boolean;
  send: (command: FrozenCommand) => Promise<void>;
}) {
  const [search, setSearch] = useState<string | null>(null),
    [results, setResults] = useState<TargetPage | null>(null);
  const [query, setQuery] = useState(''),
    [selected, setSelected] = useState<{ target: Target } | null>(null),
    [error, setError] = useState('');
  const [looking, setLooking] = useState(false);
  const chosen = useRef<typeof selected>(null);
  const searchRequest = useRef(0);
  const resultGeneration = searchRequest.current;
  useLayoutEffect(
    () => () => {
      searchRequest.current++;
    },
    [],
  );
  async function find(q: string, after: ArchiveCursor | null = null) {
    if (!current()) return;
    chosen.current = null;
    const token = ++searchRequest.current;
    setLooking(true);
    setSearch(q);
    setResults(null);
    setSelected(null);
    setError('');
    try {
      const found = await capture.session.targets(q, after, capture.signal);
      if (capture.current() && searchRequest.current === token) setResults(found);
    } catch {
      if (capture.current() && searchRequest.current === token)
        setError('Recorded titles couldn’t be loaded. Search again.');
    } finally {
      if (capture.current() && searchRequest.current === token) setLooking(false);
    }
  }
  const displayed = useRef(true);
  useLayoutEffect(() => {
    displayed.current = true;
    return () => {
      displayed.current = false;
    };
  }, []);
  const place = () => {
    if (!selected || chosen.current !== selected || !displayed.current || !current()) return;
    chosen.current = null;
    searchRequest.current++;
    void send({
      galleryId: offer.galleryId,
      ownerVersion: offer.ownerVersion,
      expected: offer.placementVersion,
      change: randomUUID(),
      historyId: selected.target.id,
    });
  };
  return (
    <>
      <SectionTitle title="Club History placement" />
      {offer.historyId ? (
        <Small>This revision has a Club History link.</Small>
      ) : (
        <Small>This offer is waiting for a link to a recorded entry.</Small>
      )}
      {search === null ? (
        <Button
          label={offer.historyId ? 'Change History entry' : 'Find a History entry'}
          onPress={() => void find('')}
        />
      ) : (
        <>
          <Field
            label="Search recorded titles"
            value={query}
            onChangeText={(value) => {
              searchRequest.current++;
              chosen.current = null;
              setQuery(value);
              setSelected(null);
              setResults(null);
              setLooking(false);
            }}
          />
          <Button label="Search entries" kind="secondary" onPress={() => void find(query)} />
          {error ? <Notice tone="warn">{error}</Notice> : null}
          {looking ? <Small>Checking recorded entries…</Small> : null}
          {results?.rows.length === 0 ? <Small>No matching recorded entries.</Small> : null}
          {results?.rows.map((target) => (
            <Button
              key={target.id}
              label={target.title}
              accessibilityLabel={'Choose ' + target.title}
              kind="quiet"
              onPress={() => {
                if (!current() || !displayed.current || searchRequest.current !== resultGeneration) return;
                const choice = { target };
                chosen.current = choice;
                setSelected(choice);
              }}
            />
          ))}
          {results?.next ? (
            <Button label="More entries" kind="secondary" onPress={() => void find(search, results.next)} />
          ) : null}
          {selected ? (
            <Card>
              <Body strong>{selected.target.title}</Body>
              <Small>{'Recorded year · ' + selected.target.happenedOn.slice(0, 4)}</Small>
              <Button
                label={(offer.historyId ? 'Change link to ' : 'Link to ') + selected.target.title}
                onPress={place}
              />
            </Card>
          ) : null}
        </>
      )}
    </>
  );
}
