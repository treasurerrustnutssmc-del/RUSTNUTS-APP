// Feedback and issues. Members: a card on Me opens a form (what it is, what happened, where, a
// screenshot) and shows their own reports with the keepers' replies. Keepers (Treasurer, NEC):
// the "App feedback" section on Board › Website and app, with status buttons, a reply and Email.
// Spec: docs/superpowers/specs/2026-12-04-feedback-requests-design.md

import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { Image } from 'expo-image';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from 'react-native';
import { PickProblem, pickMedia } from '../data/chat/media';
import { useClub } from '../data/ClubStore';
import { runningUpdate, updateApi } from '../data/appUpdate';
import { FEEDBACK_SEND_UNCONFIRMED, useFeedback, type FeedbackValue } from '../data/feedback';
import { MIN_CHECK_MS, checkAndUpdate, describeRunning, statusLine, type UpdateOutcome, type UpdateStep } from '../domain/appUpdate';
import type { PickedMedia } from '../domain/chat';
import { formatAuDate } from '../domain/dates';
import {
  FEEDBACK_INTENTS,
  FEEDBACK_REPLY_MAX,
  FEEDBACK_WHERE_MAX,
  composeFeedback,
  deviceLine,
  feedbackDetailLimit,
  feedbackKindLabel,
  feedbackMailto,
  feedbackOverageText,
  feedbackStatusLabel,
  isFeedbackKeeper,
  sendFeedbackProblem,
  type Feedback,
  type FeedbackIntent,
  type FeedbackStatus,
} from '../domain/feedback';
import { melbourneDate } from '../domain/rides';
import type { Member } from '../domain/types';
import type { RootParams } from '../navigation/types';
import { colors, radius, space, type } from '../theme';
import { Body, Button, Card, Chip, Choices, Field, IconBadge, ListRow, Notice, Row, Screen, SectionTitle, Small } from '../ui/primitives';
import { openLink } from '../ui/openLink';

type Nav = NavigationProp<RootParams>;

/** The section on Me (members and Family). */
export function FeedbackRow() {
  const navigation = useNavigation<Nav>();
  return (
    <>
      <SectionTitle title="The app" />
      <Card style={{ padding: 0, gap: 0 }}>
        {/* Phones only: the web version gets the newest code on a reload (Ctrl+F5). */}
        {Platform.OS !== 'web' ? <CheckForUpdatesRow /> : null}
        <ListRow
          last
          left={<IconBadge icon="construct-outline" tone="red" />}
          title="Feedback and issues"
          subtitle="Request a feature, suggest an improvement or report a problem."
          lines="all"
          onPress={() => navigation.navigate('Feedback')}
        />
      </Card>
    </>
  );
}

/** Ask the update server now, instead of closing and opening the app twice. Shows which update this
 *  phone is on, so a tester can read it out when something looks different on someone else's phone.
 *  The row keeps the same size and stays the same pressable while it works (no jumping): only the
 *  icon and the top line change. */
function CheckForUpdatesRow() {
  const running = describeRunning(runningUpdate());
  const [step, setStep] = useState<UpdateStep | null>(null);
  const [result, setResult] = useState<UpdateOutcome | null>(null);
  const busy = step !== null;

  // A restart that never comes (reloadAsync resolved but nothing happened): stop spinning after 10 s.
  useEffect(() => {
    if (step !== 'restarting') return;
    const t = setTimeout(() => {
      setStep(null);
      setResult({ kind: 'downloaded' });
    }, 10_000);
    return () => clearTimeout(t);
  }, [step]);

  const run = () => {
    if (busy) return;
    setResult(null);
    const started = Date.now();
    checkAndUpdate(updateApi, setStep)
      .then((out) => new Promise<UpdateOutcome>((done) => setTimeout(() => done(out), Math.max(0, MIN_CHECK_MS - (Date.now() - started)))))
      .then((out) => {
        setResult(out);
        if (out.kind !== 'restarting') setStep(null);
      });
  };

  const failed = !busy && result?.kind === 'failed';
  return (
    <ListRow
      left={
        busy ? (
          <View style={{ width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.steel, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="small" color={colors.bone} />
          </View>
        ) : (
          <IconBadge icon={result?.kind === 'current' ? 'checkmark-circle-outline' : 'cloud-download-outline'} tone={failed ? 'red' : 'steel'} />
        )
      }
      title="Check for updates"
      subtitle={
        <View>
          <Small numberOfLines={1} style={failed ? { color: colors.danger } : undefined}>{statusLine(step, result)}</Small>
          <Small numberOfLines={1}>{running}</Small>
        </View>
      }
      onPress={run}
    />
  );
}

const statusTone = (s: FeedbackStatus): 'red' | 'warn' | 'ok' => (s === 'new' ? 'red' : s === 'looking' ? 'warn' : 'ok');

type Draft = { intent: FeedbackIntent | null; detail: string; where: string; shot: PickedMedia | null };
const EMPTY_DRAFT: Draft = { intent: null, detail: '', where: '', shot: null };
type Operation = 'pick' | 'send';
type DraftNotice = { kind: 'error' | 'sent'; message: string };

/** The member's screen: the form, then their own reports. */
export function FeedbackScreen() {
  const { me, isDemo } = useClub();
  const feedback = useFeedback();
  if (!me || !feedback.formScope.current()) return null;
  return <FeedbackForm key={feedback.formScope.key} me={me} isDemo={isDemo} feedback={feedback} />;
}

function FeedbackForm({
  me,
  isDemo,
  feedback: { ready, feedback, loadError, details, formScope, send, refresh },
}: {
  me: Member;
  isDemo: boolean;
  feedback: FeedbackValue;
}) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  // Each immutable draft is also a revision, including text typed before React commits a render.
  const latestDraft = useRef(EMPTY_DRAFT);
  const [notice, setNotice] = useState<DraftNotice | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pending, setPending] = useState<Operation | null>(null);
  const lock = useRef<symbol | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const current = () => mounted.current && formScope.current();
  const canStart = () => current() && lock.current === null;
  const start = (operation: Operation) => {
    const owner = Symbol(operation);
    lock.current = owner;
    setPending(operation);
    return {
      current: () => current() && lock.current === owner,
      release: () => {
        if (lock.current !== owner) return;
        lock.current = null;
        if (current()) setPending(null);
      },
    };
  };

  const changeDraft = <Key extends keyof Draft>(key: Key, value: Draft[Key]) => {
    const previous = latestDraft.current;
    if (!current() || previous[key] === value) return;
    const next = { ...previous, [key]: value };
    latestDraft.current = next;
    setDraft(next);
    setNotice(null);
    setPickerError(null);
  };

  const pick = async () => {
    if (!canStart()) return;
    const operation = start('pick');
    setPickerError(null);
    try {
      const [picked] = await pickMedia('library', 1, true);
      if (picked && operation.current()) changeDraft('shot', picked);
    } catch (error) {
      if (operation.current()) setPickerError(
        error instanceof PickProblem ? error.message : 'That picture couldn’t be opened. Try another.',
      );
    } finally {
      operation.release();
    }
  };

  const submit = async () => {
    if (!canStart()) return;
    setPickerError(null);
    const submitted = latestDraft.current;
    const composed = composeFeedback(submitted.intent, submitted.detail, submitted.where);
    if ('problem' in composed) {
      setNotice({ kind: 'error', message: composed.problem });
      return;
    }
    const problem = sendFeedbackProblem(me, { ...composed, sentToday: 0 });
    if (problem) {
      setNotice({ kind: 'error', message: problem });
      return;
    }

    const operation = start('send');
    setNotice(null);
    try {
      await send(composed, submitted.shot, current);
      if (!operation.current() || latestDraft.current !== submitted) return;
      latestDraft.current = EMPTY_DRAFT;
      setDraft(EMPTY_DRAFT);
      setNotice({
        kind: 'sent',
        message: isDemo
          ? 'Saved in this demo. You can find it in Your feedback.'
          : 'Sent to the app team. You can check the status and any reply in Your feedback.',
      });
    } catch (error) {
      if (!operation.current()) return;
      const message = error instanceof Error ? error.message : 'Feedback couldn’t be sent. Try again.';
      if (message === FEEDBACK_SEND_UNCONFIRMED) setUncertain(true);
      else if (latestDraft.current === submitted) setNotice({ kind: 'error', message });
    } finally {
      operation.release();
    }
  };

  const mine = feedback.filter((f) => f.memberId === me.id);
  const detailLabel = FEEDBACK_INTENTS.find((choice) => choice.value === draft.intent)?.detailLabel ?? 'Your feedback';
  const count = draft.detail.trim().length;
  const limit = feedbackDetailLimit(draft.intent);
  const overage = count - limit;
  return (
    <Screen>
      <Card>
        <Body>The club’s app team can read and reply to your feedback.</Body>
        <Choices
          label="What would you like to do?"
          options={FEEDBACK_INTENTS}
          value={draft.intent}
          onChange={(intent) => changeDraft('intent', intent)}
          minChoiceHeight={48}
        />
        <View style={{ gap: space.xs }}>
          <Field
            label={detailLabel}
            value={draft.detail}
            onChangeText={(detail) => changeDraft('detail', detail)}
            multiline
            hint={`${count.toLocaleString('en-AU')} of ${limit.toLocaleString('en-AU')}`}
          />
          {overage > 0 ? (
            <View accessibilityLiveRegion="polite" aria-live="polite">
              <Small style={{ color: colors.danger }}>{feedbackOverageText(overage)}</Small>
            </View>
          ) : null}
        </View>
        <Field
          label="Where in the app? (optional)"
          value={draft.where}
          onChangeText={(where) => changeDraft('where', where)}
          placeholder="Rides, the map"
          maxLength={FEEDBACK_WHERE_MAX}
        />
        {draft.shot ? (
          <Row style={{ gap: space.md, alignItems: 'center' }}>
            <Image source={{ uri: draft.shot.uri }} style={{ width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.steel }} contentFit="cover" accessibilityLabel="Your screenshot" />
            <Button
              label="Remove screenshot"
              kind="quiet"
              icon="close"
              style={{ maxWidth: '100%' }}
              disabled={pending !== null}
              onPress={() => { if (canStart()) changeDraft('shot', null); }}
            />
          </Row>
        ) : (
          <Button
            label="Add a screenshot (optional)"
            kind="secondary"
            icon="image-outline"
            onPress={pick}
            disabled={pending === 'send'}
            busy={pending === 'pick'}
          />
        )}
        {pickerError ? (
          <View accessibilityLiveRegion="polite" aria-live="polite">
            <Notice tone="danger">{pickerError}</Notice>
          </View>
        ) : null}
        {isDemo ? <Small>Screenshots are previews only in this demo.</Small> : null}
        <Small>Sent with: {deviceLine(details)}</Small>
        {notice ? (
          <View accessibilityLiveRegion="polite" aria-live="polite">
            <Notice tone={notice.kind === 'sent' ? 'info' : 'danger'}>{notice.message}</Notice>
          </View>
        ) : null}
        <Button
          label="Send feedback"
          icon="send"
          onPress={submit}
          busy={pending === 'send'}
          disabled={pending === 'pick' || overage > 0}
        />
      </Card>

      <SectionTitle title="Your feedback" action={<Small>{mine.length}</Small>} />
      {uncertain ? (
        <View accessibilityLiveRegion="polite" aria-live="polite">
          <Notice tone="warn">{FEEDBACK_SEND_UNCONFIRMED}</Notice>
        </View>
      ) : null}
      {loadError ? (
        <View accessibilityLiveRegion="polite" aria-live="polite">
          <Notice tone="danger">{loadError}</Notice>
        </View>
      ) : null}
      {!isDemo && (ready || loadError || uncertain) ? (
        <RefreshFeedback refresh={refresh} formScope={formScope} />
      ) : null}
      {!loadError && (!ready ? (
        <Card>
          <Small>Loading…</Small>
        </Card>
      ) : mine.length === 0 ? (
        <Card>
          <Small>Your feedback, its status and any reply will appear here.</Small>
        </Card>
      ) : (
        mine.map((f) => <MyReportCard key={f.id} report={f} />)
      ))}
    </Screen>
  );
}

function RefreshFeedback({ refresh, formScope }: Pick<FeedbackValue, 'refresh' | 'formScope'>) {
  const [refreshing, setRefreshing] = useState(false);
  const phase = useRef<'idle' | 'reading' | 'unmounted'>('unmounted');
  useLayoutEffect(() => {
    phase.current = 'idle';
    return () => { phase.current = 'unmounted'; };
  }, []);

  const check = async () => {
    if (phase.current !== 'idle' || !formScope.current()) return;
    phase.current = 'reading';
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      if (phase.current === 'reading' && formScope.current()) {
        phase.current = 'idle';
        setRefreshing(false);
      }
    }
  };
  return <Button label="Refresh feedback" kind="secondary" icon="refresh" onPress={check} busy={refreshing} />;
}

function ReportHeader({ report, who }: { report: Feedback; who?: string }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ gap: 2 }}>
        {who ? <Text style={type.name}>{who}</Text> : null}
        <Small>{formatAuDate(melbourneDate(report.createdAt))}{report.whereInApp ? ` · ${report.whereInApp}` : ''}</Small>
      </View>
      <Row style={{ gap: space.sm }}>
        <Chip label={feedbackKindLabel(report.kind)} tone="bone" />
        <Chip label={feedbackStatusLabel(report.status)} tone={statusTone(report.status)} />
      </Row>
    </View>
  );
}

function Reply({ report }: { report: Feedback }) {
  if (!report.reply) return null;
  return (
    <View style={{ borderLeftWidth: 2, borderLeftColor: colors.redBright, paddingLeft: space.md, gap: 2 }}>
      <Small>Reply{report.repliedAt ? ` · ${formatAuDate(melbourneDate(report.repliedAt))}` : ''}</Small>
      <Body>{report.reply}</Body>
    </View>
  );
}

function MyReportCard({ report }: { report: Feedback }) {
  return (
    <Card style={report.status === 'done' ? { opacity: 0.75 } : undefined}>
      <ReportHeader report={report} />
      <Body>{report.body}</Body>
      <Reply report={report} />
    </Card>
  );
}

/** A screenshot on a report: a thumbnail that opens full size. */
function Screenshot({ path, screenshotUrl }: { path: string; screenshotUrl: (p: string) => Promise<string> }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    screenshotUrl(path).then(
      (u) => live && setUrl(u),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [path, screenshotUrl]);
  if (failed) return <Small>The screenshot couldn’t be loaded.</Small>;
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel="Open the screenshot full size"
      onPress={() => url && openLink(url)}
      style={{ width: 96, height: 96, borderRadius: radius.sm, backgroundColor: colors.steel, overflow: 'hidden' }}
    >
      {url ? <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} /> : null}
    </Pressable>
  );
}

/** "App feedback" on Board › Website and app, for the keepers. */
export function AppFeedbackSection({ onDone }: { onDone: (msg: string) => void }) {
  const { me, data, isDemo } = useClub();
  const { ready, feedback, loadError, answer, screenshotUrl, refresh, formScope } = useFeedback();
  if (!isFeedbackKeeper(me, data.positions)) return null;
  const open = feedback.filter((f) => f.status !== 'done');
  return (
    <>
      <SectionTitle title="App feedback" action={<Small>{open.length}</Small>} />
      {!isDemo && ready ? <RefreshFeedback key={formScope.key} refresh={refresh} formScope={formScope} /> : null}
      {loadError ? (
        <Notice tone="danger">{loadError}</Notice>
      ) : !ready ? (
        <Card>
          <Small>Loading…</Small>
        </Card>
      ) : feedback.length === 0 ? (
        <Card>
          <Small>Nobody has sent feedback yet. Open App feedback on Me or Feedback and issues under Help on Me. Family members can open Feedback and issues directly from Me.</Small>
        </Card>
      ) : (
        feedback.map((f) => <KeeperCard key={f.id} report={f} onDone={onDone} answer={answer} screenshotUrl={screenshotUrl} />)
      )}
    </>
  );
}

function KeeperCard({
  report,
  onDone,
  answer,
  screenshotUrl,
}: {
  report: Feedback;
  onDone: (msg: string) => void;
  answer: (id: string, status: string, reply: string) => Promise<void>;
  screenshotUrl: (p: string) => Promise<string>;
}) {
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = report.status === 'done';
  const first = report.memberName.split(' ')[0];

  const email = () => {
    setError(null);
    const to = feedbackMailto(report);
    if (!to) return setError('No email address on file for them.');
    Linking.openURL(to).catch(() => setError(`This device can’t open mail from here. Write to ${report.memberEmail}.`));
  };
  const save = (status: FeedbackStatus, words: string, said: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    answer(report.id, status, words)
      .then(() => {
        setReply('');
        onDone(said);
      })
      .catch((e) => setError((e as Error).message))
      .finally(() => setBusy(false));
  };

  return (
    <Card style={done ? { opacity: 0.7 } : undefined}>
      <ReportHeader report={report} who={report.memberName} />
      <View style={{ borderLeftWidth: 2, borderLeftColor: colors.lineStrong, paddingLeft: space.md }}>
        <Body selectable>{report.body}</Body>
      </View>
      {report.screenshotPath ? <Screenshot path={report.screenshotPath} screenshotUrl={screenshotUrl} /> : null}
      <Small>Sent with: {deviceLine(report)}</Small>
      <Reply report={report} />
      <Field
        label={report.reply ? 'New reply' : 'Reply'}
        value={reply}
        onChangeText={setReply}
        multiline
        placeholder="What you found, or what happens next"
        maxLength={FEEDBACK_REPLY_MAX}
        hint="They can read your reply in Your feedback."
      />
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Row style={{ gap: space.sm }}>
        <Button
          label="Send reply"
          icon="send"
          style={{ flex: 1 }}
          disabled={!reply.trim()}
          busy={busy}
          onPress={() => save(report.status === 'new' ? 'looking' : report.status, reply, `Reply sent to ${first}.`)}
          accessibilityLabel={`Send a reply to ${report.memberName}`}
        />
        <Button label="Email" kind="secondary" icon="mail" onPress={email} accessibilityLabel={`Email ${report.memberName}`} />
      </Row>
      <Row style={{ gap: space.sm }}>
        {report.status !== 'looking' ? (
          <Button label="Looking into it" kind="secondary" size="small" icon="search" disabled={busy} onPress={() => save('looking', reply, `${first}’s report: looking into it.`)} accessibilityLabel={`Mark ${report.memberName}’s report looking into it`} />
        ) : null}
        {!done ? (
          <Button label="Done" kind="secondary" size="small" icon="checkmark" disabled={busy} onPress={() => save('done', reply, `${first}’s report is done.`)} accessibilityLabel={`Mark ${report.memberName}’s report done`} />
        ) : (
          <Button label="Reopen" kind="quiet" size="small" icon="refresh" disabled={busy} onPress={() => save('new', reply, `${first}’s report is open again.`)} accessibilityLabel={`Reopen ${report.memberName}’s report`} />
        )}
      </Row>
    </Card>
  );
}
