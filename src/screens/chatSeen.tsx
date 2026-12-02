// Seen by: who has seen a message (anyone's) and who hasn't yet (src/domain/chatSeen.ts). Opened from
// the line under my newest message, the Seen tags under any message, or Seen by in a message's actions.
// People in this chat: everyone who reads a chat, from its header's People button.

import React, { useEffect, useMemo, useState } from 'react';
import { AppState, Text } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import { isFamily } from '../domain/access';
import { mediaSummary } from '../domain/chat';
import { chatPeople, chatPeopleNote, chatPeopleTitle, seenBy, seenWhen, withOwnPosts } from '../domain/chatSeen';
import { chatMemberName } from '../domain/chatMemberIdentity';
import { personColour } from '../domain/personColour';
import type { Member } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { colors, fonts } from '../theme';
import { MemberRow } from '../ui/MemberBits';
import { MemberAvatar } from '../ui/MemberAvatar';
import { Card, ListRow, Notice, Screen, SectionTitle, Small } from '../ui/primitives';

const REFRESH_MS = 30_000;

export function SeenByScreen({ route, navigation }: RootScreen<'SeenBy'>) {
  const { chatId, messageId } = route.params;
  const { me, data, today } = useClub();
  const chat = useChat();
  const message = chat.messages(chatId).find((m) => m.id === messageId);
  const reads = chat.seenReads(chatId);
  const people = useMemo(() => [...data.members, ...(data.chatPeople ?? [])], [data.members, data.chatPeople]);
  const family = isFamily(me);

  // Someone else opening the chat sends nothing here, so look again now and then while it's open.
  useEffect(() => {
    void chat.loadSeen(chatId);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void chat.loadSeen(chatId);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!message || !me || message.removedAt) {
    return (
      <Screen>
        <Notice tone="warn" title="Message not found">It may have been removed.</Notice>
      </Screen>
    );
  }
  if (!reads) {
    return (
      <Screen>
        <Notice title="Not available yet">Seen by isn’t switched on for the club yet. Try again later.</Notice>
      </Screen>
    );
  }

  const s = seenBy(message, withOwnPosts(reads, chat.messages(chatId)));
  const byName = (a: string, b: string) => nameOf(a).localeCompare(nameOf(b));
  const nameOf = (id: string) => {
    const p = people.find((m) => m.id === id);
    return p ? chatMemberName(p) : 'Member';
  };
  const words = message.body ?? (mediaSummary(message.media.length, message.media[0]?.kind === 'voice') || 'Photo');
  const row = (id: string, last: boolean, right?: React.ReactNode) => {
    const p = people.find((m) => m.id === id);
    if (!p) return <ListRow key={id} last={last} left={<MemberAvatar />} title="Member" right={right} />;
    return (
      <MemberRow
        key={id}
        member={p as Member}
        name={chatMemberName(p)}
        avatar={<MemberAvatar member={p} color={personColour(p, data)} />}
        data={data}
        last={last}
        onPress={family ? undefined : () => navigation.navigate('MemberDetail', { memberId: id })}
        extra={right}
      />
    );
  };

  return (
    <Screen>
      <Small numberOfLines={2}>{message.authorId === me.id ? 'Your message' : `${nameOf(message.authorId)}’s message`}, {seenWhen(message.createdAt, today)}: “{words}”</Small>
      <SectionTitle title={`Seen (${s.seen.length})`} />
      {s.seen.length ? (
        <Card style={{ padding: 0 }}>
          {s.seen.map((r, i) =>
            row(r.memberId, i === s.seen.length - 1, <Text style={{ fontFamily: fonts.stencil, fontSize: 13, color: colors.boneDim }}>Last in the chat {seenWhen(r.at, today)}</Text>),
          )}
        </Card>
      ) : (
        <Small>Nobody has opened the chat since it was sent.</Small>
      )}
      <SectionTitle title={`Not seen yet (${s.notYet.length})`} />
      {s.notYet.length ? (
        <Card style={{ padding: 0 }}>{[...s.notYet].sort(byName).map((id, i) => row(id, i === s.notYet.length - 1))}</Card>
      ) : (
        <Small>Everyone in this chat has seen it.</Small>
      )}
      <Small>Seen means they’ve opened this chat since it was sent. It doesn’t mean they read every word.</Small>
    </Screen>
  );
}

/** Everyone in a chat (Jeff, 30 Nov 2026): the same who-reads-it list Seen by uses, plus me. */
export function ChatPeopleScreen({ route, navigation }: RootScreen<'ChatPeople'>) {
  const { chatId } = route.params;
  const { me, data } = useClub();
  const chat = useChat();
  const reads = chat.seenReads(chatId);
  const people = useMemo(() => [...data.members, ...(data.chatPeople ?? [])], [data.members, data.chatPeople]);
  const family = isFamily(me);
  const summary = chat.list.find((c) => c.conversation.id === chatId);
  const title = summary?.title;
  const conv = summary?.conversation;
  const parentKind = conv?.parentId ? chat.list.find((c) => c.conversation.id === conv.parentId)?.conversation.kind : null;
  // Asked once it opens and again every 30 seconds while it's still missing, so a dropped signal recovers.
  const [tried, setTried] = useState(false);
  useEffect(() => {
    const load = () => chat.loadSeen(chatId).finally(() => setTried(true));
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !chat.seenReads(chatId)) void load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [chatId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!me) return <Screen><Notice tone="warn" title="Not signed in">Sign in to see who is in this chat.</Notice></Screen>;
  if (!reads) {
    return (
      <Screen>
        {tried ? (
          <Notice tone="warn" title="Couldn’t get the list">Check your signal. It tries again every 30 seconds while this page is open.</Notice>
        ) : (
          <Notice title="Loading">Getting the list of who is in this chat.</Notice>
        )}
      </Screen>
    );
  }
  const nameOf = (id: string) => {
    const p = people.find((m) => m.id === id);
    return p ? chatMemberName(p) : 'Member';
  };
  const ids = chatPeople(reads, me.id, nameOf);
  return (
    <Screen>
      {title ? <Small>Everyone who can see {title}.</Small> : null}
      <SectionTitle title={chatPeopleTitle(ids.length)} />
      <Card style={{ padding: 0 }}>
        {ids.map((id, i) => {
          const p = people.find((m) => m.id === id);
          const last = i === ids.length - 1;
          if (!p) return <ListRow key={id} last={last} left={<MemberAvatar />} title="Member" />;
          return (
            <MemberRow
              key={id}
              member={p as Member}
              name={chatMemberName(p)}
              avatar={<MemberAvatar member={p} color={personColour(p, data)} />}
              data={data}
              last={last}
              onPress={family || id === me.id ? undefined : () => navigation.navigate('MemberDetail', { memberId: id })}
              extra={id === me.id ? <Small>You</Small> : undefined}
            />
          );
        })}
      </Card>
      {conv ? <Small>{chatPeopleNote(conv.kind, parentKind)}</Small> : null}
      <Small>Anyone you’ve blocked, or who has blocked you, isn’t shown or counted.</Small>
    </Screen>
  );
}
