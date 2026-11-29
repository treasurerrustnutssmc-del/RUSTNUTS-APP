// Polls in the chats (2026-11-29-chat-polls-design.md): the New poll form, the poll card inside a
// message, and Who voted. Once a poll is posted its question and answers are locked; members vote.

import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import { isFamily } from '../domain/access';
import {
  cleanAnswers,
  MAX_ANSWER,
  MAX_ANSWERS,
  MAX_QUESTION,
  MIN_ANSWERS,
  nextChoice,
  POLL_LOCKED_NOTE,
  pollLine,
  pollSpoken,
  startPollProblem,
  tally,
  type Poll,
} from '../domain/chatPolls';
import { charCount, trimWords } from '../domain/chat';
import { displayName } from '../domain/profile';
import type { Member } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { colors, fonts, radius, space, type } from '../theme';
import { IconButton } from '../ui/ChatBits';
import { MemberRow } from '../ui/MemberBits';
import { Avatar, Button, Card, Field, Ionicons, Label, ListRow, Notice, Screen, SectionTitle, Small, Stack, Toggle } from '../ui/primitives';

/** The poll inside its message: the question, an answer per row with its bar and count, and the line under it. */
export function PollCard({ poll, meId, hidden, mine, onVote, onWhoVoted, hideFromReader }: {
  poll: Poll;
  meId: string;
  /** People blocked either way: counted, never named. */
  hidden: string[];
  /** The bubble is mine (steel), so the rows sit on ink. */
  mine: boolean;
  onVote: (optionIds: string[]) => Promise<void>;
  onWhoVoted: () => void;
  /** iPhone: the message's own stop already says the question. */
  hideFromReader?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  // Two taps in one frame land before busy shows: only one vote goes at a time.
  const voting = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const t = tally(poll, meId, hidden);
  const ended = !!poll.closedAt;
  const tap = async (optionId: string) => {
    if (voting.current || ended) return;
    voting.current = true;
    setBusy(true);
    setError(null);
    try {
      await onVote(nextChoice(poll, meId, optionId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      voting.current = false;
      setBusy(false);
    }
  };
  const rowBg = mine ? colors.ink2 : colors.steel;
  const barBg = mine ? colors.steel : colors.steelHi;
  return (
    <View style={styles.card}>
      <View style={styles.question} accessibilityElementsHidden={hideFromReader} importantForAccessibility={hideFromReader ? 'no-hide-descendants' : undefined}>
        <Ionicons name="stats-chart" size={16} color={colors.boneMute} style={{ marginTop: 3 }} />
        <Text style={[type.name, { flex: 1 }]} accessibilityRole="header">{poll.question}</Text>
      </View>
      <View style={{ gap: 6 }} accessibilityRole={poll.multi ? undefined : 'radiogroup'}>
        {t.options.map((o) => (
          <Pressable
            key={o.id}
            onPress={() => tap(o.id)}
            disabled={ended || busy}
            accessibilityRole={poll.multi ? 'checkbox' : 'radio'}
            accessibilityLabel={pollSpoken(poll, o)}
            accessibilityState={{ checked: o.mine, disabled: ended, busy }}
            accessibilityHint={ended ? 'This poll has ended' : o.mine ? 'Takes your vote back' : poll.multi ? 'Adds your vote' : 'Votes for this'}
            style={({ pressed }) => [styles.answer, { backgroundColor: rowBg }, o.mine && styles.answerMine, pressed && { opacity: 0.8 }]}
          >
            <View style={[styles.bar, { width: `${Math.round(o.share * 100)}%`, backgroundColor: o.mine ? colors.red : barBg }]} />
            {ended && !o.mine ? (
              <View style={{ width: 20 }} />
            ) : (
              <Ionicons
                name={o.mine ? 'checkmark-circle' : poll.multi ? 'square-outline' : 'ellipse-outline'}
                size={20}
                color={o.mine ? colors.bone : colors.boneMute}
              />
            )}
            <Text style={styles.answerText}>{o.label}</Text>
            <Text style={styles.count}>{o.count}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.footer}>
        <Text style={styles.line} accessibilityLiveRegion="polite">{pollLine(poll, t.voters)}</Text>
        {t.voters ? (
          <Pressable onPress={onWhoVoted} accessibilityRole="button" style={({ pressed }) => [styles.who, pressed && { backgroundColor: colors.steel }]}>
            <Text style={styles.whoText}>Who voted</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.boneDim} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.locked}>
        <Ionicons name="lock-closed" size={11} color={colors.boneMute} />
        <Text style={styles.lockedText}>Answers locked</Text>
      </View>
      {error ? <Small style={{ color: colors.danger }} aria-live="polite">{error}</Small> : null}
    </View>
  );
}

export function NewPollScreen({ route, navigation }: RootScreen<'NewPoll'>) {
  const { chatId } = route.params;
  const { me, data } = useClub();
  const chat = useChat();
  const conv = chat.conversation(chatId);
  const [question, setQuestion] = useState('');
  const [rows, setRows] = useState<string[]>(['', '']);
  const [multi, setMulti] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const answers = cleanAnswers(rows);
  const typed = trimWords(question) !== '' || answers.length > 0;
  const problem = startPollProblem(me, conv, question, answers, data, chat.blocks);
  const post = async () => {
    if (busy || problem) return;
    setBusy(true);
    setError(null);
    try {
      await chat.startPoll(chatId, question, rows, multi);
      navigation.goBack();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const setRow = (i: number, text: string) => {
    setRows((r) => r.map((x, j) => (j === i ? text : x)));
    setError(null);
  };

  return (
    <Screen>
      <Field
        label="Question"
        placeholder="Brekkie stop on Sunday?"
        value={question}
        onChangeText={(text) => { setQuestion(text); setError(null); }}
        maxLength={MAX_QUESTION * 2 + 20}
        multiline
        style={{ minHeight: 64 }}
        error={charCount(trimWords(question)) > MAX_QUESTION ? 'Keep the question under 200 characters.' : null}
      />
      <Stack gap={space.sm}>
        <Label>Answers</Label>
        {rows.map((text, i) => (
          <View key={i} style={styles.answerField}>
            <View style={{ flex: 1 }}>
              <Field
                label={`Answer ${i + 1}`}
                placeholder={i === 0 ? 'Bakery' : i === 1 ? 'Servo' : ''}
                value={text}
                onChangeText={(t) => setRow(i, t)}
                maxLength={MAX_ANSWER * 2 + 10}
                error={charCount(trimWords(text)) > MAX_ANSWER ? 'Keep each answer under 80 characters.' : null}
              />
            </View>
            {rows.length > MIN_ANSWERS ? (
              <View style={{ paddingTop: 22 }}>
                <IconButton icon="close" label={`Take out answer ${i + 1}`} onPress={() => setRows((r) => r.filter((_, j) => j !== i))} />
              </View>
            ) : null}
          </View>
        ))}
        {rows.length < MAX_ANSWERS ? (
          <Button label="Add an answer" kind="secondary" size="small" icon="add" onPress={() => setRows((r) => [...r, ''])} />
        ) : (
          <Small>That’s the most a poll can have: 10.</Small>
        )}
      </Stack>
      <Card style={{ paddingVertical: space.xs }}>
        <Toggle label="Members can pick more than one" description={multi ? 'Each member ticks as many answers as they like.' : 'Each member picks one answer.'} value={multi} onChange={setMulti} />
      </Card>
      <Notice title="Locked once it’s posted">{`${POLL_LOCKED_NOTE} Members can change their own vote until the poll ends.`}</Notice>
      <Stack gap={space.sm}>
        <Button label="Post poll" icon="stats-chart-outline" onPress={post} busy={busy} disabled={!!problem} />
        {error ? (
          <Small style={{ color: colors.danger }} aria-live="polite">{error}</Small>
        ) : problem && typed ? (
          <Small style={{ color: colors.danger }} aria-live="polite">{problem}</Small>
        ) : null}
      </Stack>
    </Screen>
  );
}

export function PollVotesScreen({ route, navigation }: RootScreen<'PollVotes'>) {
  const { chatId, messageId } = route.params;
  const { me, data } = useClub();
  const chat = useChat();
  const message = chat.messages(chatId).find((m) => m.id === messageId);
  const people = useMemo(() => [...data.members, ...(data.chatPeople ?? [])], [data.members, data.chatPeople]);
  const family = isFamily(me);
  const hidden = useMemo(
    () => chat.blocks.flatMap((b) => (b.blockerId === me?.id ? [b.blockedId] : b.blockedId === me?.id ? [b.blockerId] : [])),
    [chat.blocks, me],
  );
  if (!message?.poll || !me || message.removedAt) {
    return (
      <Screen>
        <Notice tone="warn" title="Poll not found">It may have been removed.</Notice>
      </Screen>
    );
  }
  const poll = message.poll;
  const t = tally(poll, me.id, hidden);
  const nameOf = (id: string) => {
    const p = people.find((m) => m.id === id);
    return p ? displayName(p) : 'Member';
  };
  const row = (id: string, last: boolean) => {
    const p = people.find((m) => m.id === id);
    if (!p) return <ListRow key={id} last={last} left={<Avatar text="?" />} title="Member" />;
    return (
      <MemberRow key={id} member={p as Member} data={data} last={last}
        onPress={family ? undefined : () => navigation.navigate('MemberDetail', { memberId: id })} />
    );
  };
  return (
    <Screen>
      <Text style={type.h2}>{poll.question}</Text>
      <Small>{t.voters === 1 ? '1 person voted' : `${t.voters} people voted`}{poll.closedAt ? ', and the poll has ended' : ''}. Started by {message.authorId === me.id ? 'you' : nameOf(message.authorId)}.</Small>
      {t.options.map((o) => {
        const names = [...o.voterIds].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
        const unnamed = o.count - names.length;
        return (
          <Stack key={o.id} gap={space.sm}>
            <SectionTitle title={`${o.label} · ${o.count}`} />
            {names.length ? <Card style={{ padding: 0 }}>{names.map((id, i) => row(id, i === names.length - 1))}</Card> : null}
            {!o.count ? <Small>Nobody picked this.</Small> : null}
            {unnamed > 0 ? <Small>{unnamed === 1 ? 'And 1 more.' : `And ${unnamed} more.`}</Small> : null}
          </Stack>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm, paddingVertical: 2, minWidth: 220 },
  question: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  answer: {
    minHeight: 44, borderRadius: radius.sm, overflow: 'hidden', flexDirection: 'row', alignItems: 'center',
    gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderWidth: 1, borderColor: colors.line,
  },
  answerMine: { borderColor: colors.redBright },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  answerText: { flex: 1, fontFamily: fonts.stencil, fontSize: 15, lineHeight: 20, letterSpacing: 0.3, color: colors.bone },
  count: { fontFamily: fonts.stencil, fontSize: 15, color: colors.bone, minWidth: 18, textAlign: 'right' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  line: { fontFamily: fonts.stencil, fontSize: 13, color: colors.boneDim, letterSpacing: 0.3 },
  who: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: space.sm, borderRadius: radius.sm },
  whoText: { fontFamily: fonts.stencil, fontSize: 13, color: colors.bone, letterSpacing: 0.3 },
  locked: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -space.sm },
  lockedText: { ...type.label, fontSize: 10 },
  answerField: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
});
