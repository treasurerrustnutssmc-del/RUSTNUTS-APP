import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useClub } from '../data/ClubStore';
import { useHomeSafe } from '../data/HomeSafeProvider';
import { useChat } from '../data/chat/chatContext';
import type { HomeSafeProjection } from '../data/homeSafeState';
import { chatMemberName } from '../domain/chatMemberIdentity';
import {
  HOME_SAFE_MAX_RECIPIENTS, HOME_SAFE_RECIPIENTS_CHANGED, HOME_SAFE_ROOMS, HOME_SAFE_ROOM_UNAVAILABLE,
  homeSafeBody, homeSafeCandidates, homeSafeOwnerProblem, type HomeSafeReceipt, type HomeSafeRoom,
} from '../domain/homeSafe';
import { personColour } from '../domain/personColour';
import { postingRulesProblem } from '../domain/postingRules';
import type { Member } from '../domain/types';
import type { RootScreen } from '../navigation/types';
import { colors, radius, space, type } from '../theme';
import { MemberAvatar } from '../ui/MemberAvatar';
import { Body, Button, Card, ConfirmButton, Field, IconBadge, ListRow, Notice, Screen, SectionTitle, Small } from '../ui/primitives';

const roomName: Record<HomeSafeRoom, string> = { club: 'Whole club', family: 'Family chat' };
const roomDetail: Record<HomeSafeRoom, string> = {
  club: 'One post in the Whole club chat',
  family: 'One post shared with members and Family accounts',
};

type SettledAction = { focusVisit: symbol; current: () => boolean };

export function HomeSafeScreen({ navigation, route }: RootScreen<'HomeSafe'>) {
  const home = useHomeSafe();
  return <HomeSafeView key={home.snapshot.sessionKey} home={home} navigation={navigation} sourceRoom={route.params?.sourceRoom} />;
}

function HomeSafeView({ home, navigation, sourceRoom }: {
  sourceRoom?: HomeSafeRoom;
  home: ReturnType<typeof useHomeSafe>;
  navigation: RootScreen<'HomeSafe'>['navigation'];
}) {
  const { me, data, isDemo } = useClub();
  const chat = useChat();
  const focused = useIsFocused();
  const { snapshot, capture, begin, check, retry, readConfirmed, resolveReceiptChat } = home;
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedRooms, setSelectedRooms] = useState<HomeSafeRoom[]>(() => sourceRoom ? [sourceRoom] : []);
  const [query, setQuery] = useState('');
  const [composeAfter, setComposeAfter] = useState<string | null>(() =>
    sourceRoom ? snapshot.receipt?.requestId ?? null : null);
  const [settled, setSettled] = useState<SettledAction | null>(null);
  const focusVisit = useRef<symbol | null>(null);
  const announced = useRef<SettledAction | null>(null);
  const attempt = snapshot.intent;
  const receipt = snapshot.receipt?.requestId === composeAfter ? null : snapshot.receipt;
  const proposedTime = usePreviewTime(focused && !attempt && !receipt);
  const receiptView = useConfirmedProjection(receipt, readConfirmed, navigation);

  const ownerProblem = homeSafeOwnerProblem(me);
  const postingProblem = postingRulesProblem(me);
  const candidates = homeSafeCandidates(me, data.members, chat.blocks)
    .sort((a, b) => chatMemberName(a).localeCompare(chatMemberName(b)) || a.fullName.localeCompare(b.fullName));
  const people = new Map(candidates.map(member => [member.id, member]));
  const search = query.trim().toLowerCase();
  const results = candidates.filter(member => !search ||
    [member.fullName, member.roadName].some(name => name?.toLowerCase().includes(search)));
  const audience = attempt?.recipientIds ?? selected;
  const rooms = attempt ? attempt.roomKinds ?? [] : selectedRooms;
  const availableRooms = HOME_SAFE_ROOMS.filter(room => chat.list.some(({ conversation }) => conversation.kind === room));
  const roomUnavailable = rooms.some(room => !availableRooms.includes(room));
  const changed = audience.some(id => !people.has(id));
  const atLimit = selected.length >= HOME_SAFE_MAX_RECIPIENTS;
  const sendDisabled = (!selected.length && !selectedRooms.length) || changed || roomUnavailable || !!postingProblem;
  const time = attempt?.declaredAt ?? receipt?.declaredAt ?? proposedTime;
  const savedText = receipt && `Message saved in ${receipt.total} ${receipt.version === 2 ? '' : 'private '}${receipt.total === 1 ? 'chat' : 'chats'}. It may not have been read.`;
  const pendingText = snapshot.error?.message ?? 'Not confirmed yet.';
  const refusalText = snapshot.phase === 'refused' ? snapshot.error?.message : null;
  const resultText = savedText ?? (snapshot.phase === 'unconfirmed' ? pendingText : refusalText);

  useLayoutEffect(() => {
    if (Platform.OS !== 'ios') return;
    const didFocus = () => { focusVisit.current = Symbol(); };
    const didBlur = () => { focusVisit.current = null; };
    const removeFocus = navigation.addListener('focus', didFocus);
    const removeBlur = navigation.addListener('blur', didBlur);
    if (navigation.isFocused()) didFocus();
    return () => { didBlur(); removeFocus(); removeBlur(); };
  }, [navigation]);
  useEffect(() => {
    if (!settled || settled === announced.current || !resultText || snapshot.checking || !focused ||
        focusVisit.current !== settled.focusVisit || !navigation.isFocused() || !settled.current()) return;
    announced.current = settled;
    AccessibilityInfo.announceForAccessibility(resultText);
  }, [settled, resultText, snapshot.checking, focused, navigation]);

  // A committed render owns its controls. An old press must not use a changed review,
  // an old focus, or a replacement account. The provider owns the work once it starts.
  const current = capture();
  const view = { started: false };
  const committed = useRef<typeof view | null>(null);
  useLayoutEffect(() => {
    committed.current = view;
    return () => { committed.current = null; };
  });
  function atTap(action: () => void) {
    if (focused && navigation.isFocused() && committed.current === view && current()) action();
  }
  function run(action: () => Promise<void>) {
    atTap(() => {
      if (view.started) return;
      view.started = true;
      Keyboard.dismiss();
      const visit = focusVisit.current;
      const work = action();
      // Each settled tap can announce once, even if Check returned identical status text.
      if (visit) void work.then(() => {
        if (focusVisit.current === visit && navigation.isFocused() && current()) setSettled({ focusVisit: visit, current });
      });
    });
  }
  function toggle(id: string) {
    atTap(() => {
      setSelected(previous => {
        if (previous.includes(id)) return previous.filter(memberId => memberId !== id);
        if (previous.length >= HOME_SAFE_MAX_RECIPIENTS || !people.has(id)) return previous;
        return [...previous, id];
      });
    });
  }
  function identity(member: Member) {
    const name = chatMemberName(member);
    const fullName = member.fullName.trim().replace(/\s+/g, ' ');
    const chapter = data.chapters.find(ch => ch.id === member.chapterId)?.name;
    const details = [name === fullName ? undefined : fullName, chapter].filter(Boolean);
    return { name, subtitle: details.join(' · ') || undefined, spoken: [name, ...details].join(', ') };
  }
  if (!focused) return null;
  if (ownerProblem) return <Screen><Notice tone="warn">{ownerProblem}</Notice></Screen>;
  if (!current()) return null;
  if (snapshot.phase === 'recovering' || snapshot.phase === 'recovery_error') {
    return <Screen>
      {snapshot.phase === 'recovering' ? <Notice>Checking this phone for your last Home Safe request…</Notice> : <>
        <Notice tone="warn">{snapshot.error?.message ?? 'Couldn’t check this phone for your last request.'}</Notice>
        <Button label="Try recovery again" onPress={() => run(home.recover)} />
        {snapshot.canDiscard ? <ConfirmButton label="Remove unreadable request" confirmLabel="Remove from this phone"
          confirmNote="Check your chats first. This clears the saved request on this phone."
          onConfirm={() => run(home.discard)} /> : null}
      </>}
    </Screen>;
  }

  const preview = (
    <View style={styles.group}>
      <SectionTitle title="Message preview" />
      <Card><Body>{homeSafeBody(time)}</Body></Card>
    </View>
  );
  const selection = (
    <View style={styles.group}>
      {rooms.length > 0 ? <View style={styles.group}>
        <SectionTitle title="Selected chats" />
        {rooms.map(room => <Body key={room}>{roomName[room]}</Body>)}
      </View> : null}
      <SectionTitle title="Selected people" action={
        <Text accessibilityLiveRegion="polite" aria-live="polite" style={type.small}>
          {audience.length} of {HOME_SAFE_MAX_RECIPIENTS} selected
        </Text>
      } />
      {audience.length === 0 ? <Small>{rooms.length ? 'No private messages selected.' : 'Choose a chat or up to 5 members.'}</Small> : (
        <Card style={styles.rows}>
          {audience.map((id, index) => {
            const member = people.get(id);
            const person = member ? identity(member) : null;
            return (
              <ListRow key={id} title={person?.name ?? 'Member unavailable'} subtitle={person?.subtitle}
                last={index === audience.length - 1} lines="all" right={!attempt ? (
                <Button label="Remove" accessibilityLabel={person ? 'Remove ' + person.spoken : 'Remove unavailable member'}
                  kind="quiet" size="small" style={styles.remove} onPress={() => toggle(id)} />
              ) : undefined} />
            );
          })}
        </Card>
      )}
    </View>
  );

  if (receipt) {
    const projection = receiptView.projection;
    const items = projection?.receipt.items ?? [];
    const outcomes = items.map(item =>
      item.recipientId && !people.has(item.recipientId) ? 'unavailable' : item.outcome);
    const removed = outcomes.filter(outcome => outcome === 'removed').length;
    const unavailable = outcomes.filter(outcome => outcome === 'unavailable').length;
    const threads = items.flatMap(item => {
      const member = projection && resolveReceiptChat(projection, item);
      return member && item.conversationId ? [{ item, person: identity(member), chatId: item.conversationId }] : [];
    });
    return (
      <Screen scrollToTopKey="confirmed">
        <View accessibilityLiveRegion="polite" aria-live="polite" style={styles.group}>
          <Notice tone="ok">{savedText}</Notice>
          {removed > 0 ? <Small>{removed} {removed === 1 ? 'message was' : 'messages were'} removed.</Small> : null}
          {unavailable > 0 ? <Small>{unavailable} {unavailable === 1 ? 'message is' : 'messages are'} no longer available to view.</Small> : null}
        </View>
        {preview}
        {items.map(item => item.roomKind && availableRooms.includes(item.roomKind) ? (
          <Body key={item.roomKind}>{roomName[item.roomKind]} · {item.outcome === 'saved' ? 'Posted' : 'Removed'}</Body>
        ) : null)}
        {threads.length > 0 ? (
          <View style={styles.group}>
            <SectionTitle title="Private chats" />
            <Card style={styles.rows}>
              {threads.map(({ item, person, chatId }, index) => (
                <ListRow key={chatId} title={person.name} subtitle={person.subtitle} lines="all"
                  accessibilityLabel={'Open chat with ' + person.spoken} left={<IconBadge icon="chatbubble-outline" />}
                  last={index === threads.length - 1} onPress={() => atTap(() => {
                    receiptView.refresh(latest => {
                      const exact = latest.receipt.items.find(candidate =>
                        candidate.recipientId === item.recipientId && candidate.conversationId === chatId);
                      if (exact && resolveReceiptChat(latest, exact)) navigation.navigate('Chat', { chatId });
                    });
                  })} />
              ))}
            </Card>
          </View>
        ) : null}
        {threads.length === 0 ? (
            <Button label="Open chats" kind="secondary" icon="chatbubbles-outline"
              onPress={() => atTap(() => {
                receiptView.clear();
                navigation.navigate('Tabs', { screen: 'Chats' });
              })} />
          ) : null}
        <Button label="Start another message" kind="quiet" onPress={() => atTap(() => {
          receiptView.clear();
          setSelected([]);
          setSelectedRooms([]);
          setQuery('');
          setComposeAfter(receipt.requestId);
        })} />
      </Screen>
    );
  }

  if (attempt) {
    return (
      <Screen scrollToTopKey="request">
        <View accessibilityLiveRegion="polite" aria-live="polite">
          {snapshot.phase === 'sending' ? <Notice>Sending home-safe message…</Notice> :
            <Notice tone="warn">{pendingText}</Notice>}
        </View>
        {selection}
        {preview}
        <View style={styles.group}>
          {snapshot.phase === 'sending' ? <Button label="Sending home-safe message" busy onPress={() => {}} /> : (
            <>
              <Button label="Check request" busy={snapshot.checking} onPress={() => run(check)} />
              <Button label="Retry same request" kind="secondary" disabled={snapshot.checking} onPress={() => run(retry)} />
              <Small>Check looks for a saved receipt. Retry keeps the original destinations and check-in time.</Small>
            </>
          )}
          {snapshot.canDiscard ? <ConfirmButton label="Start a new check-in" confirmLabel="Discard this request"
            confirmNote="The server confirmed this request expired. Discard it to choose a new check-in."
            onConfirm={() => run(home.discard)} /> : null}
          <Small>{!isDemo && Platform.OS !== 'web'
            ? 'On this phone, you can reopen the app and check this request while you’re still signed in.'
            : 'If you close the app before this is confirmed, check your existing chats before sending again.'}</Small>
        </View>
      </Screen>
    );
  }

  return (
    <Screen scrollToTopKey={snapshot.phase}>
      <Body>Choose where to send your check-in. This message doesn’t share your location.</Body>
      {snapshot.phase === 'refused' ? (
        <View accessibilityLiveRegion="polite" aria-live="polite">
          <Notice tone="warn">{refusalText}</Notice>
        </View>
      ) : null}
      {availableRooms.length || selectedRooms.length ? (
        <View style={styles.group}>
          <SectionTitle title="Shared chats" />
          <Card style={styles.rows}>
            {HOME_SAFE_ROOMS.filter(room => availableRooms.includes(room) || selectedRooms.includes(room)).map(room => {
              const checked = selectedRooms.includes(room);
              return (
                <Pressable key={room} accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked}
                  accessibilityLabel={roomName[room] + ', ' + roomDetail[room]}
                  onPress={() => atTap(() => setSelectedRooms(previous => previous.includes(room)
                    ? previous.filter(value => value !== room) : [...previous, room]))}
                  style={[styles.choice, checked && styles.checked]}>
                  <ListRow title={roomName[room]} subtitle={availableRooms.includes(room) ? roomDetail[room] : 'Unavailable · tap to remove'}
                    lines="all" right={<Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22}
                      color={checked ? colors.redText : colors.boneMute} accessible={false} />} />
                </Pressable>
              );
            })}
          </Card>
        </View>
      ) : null}
      <View style={styles.group}>
        <Field label="Search members" placeholder="Name or road name" value={query} autoCapitalize="none"
          autoCorrect={false} returnKeyType="search" onChangeText={value => atTap(() => setQuery(value))} />
        {atLimit ? <Small>Five people selected. Remove someone to choose another.</Small> : null}
        {results.length === 0 ? <Small>{search ? 'No members match your search.' : 'No members available for private messages.'}</Small> : (
          <Card style={styles.rows}>
            <ScrollView key={search} style={styles.results} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {results.map((member, index) => {
                const person = identity(member);
                const checked = selected.includes(member.id);
                const disabled = atLimit && !checked;
                return (
                  <Pressable key={member.id} accessibilityRole="checkbox"
                    accessibilityLabel={person.spoken}
                    accessibilityState={{ checked, disabled }} aria-checked={checked} aria-disabled={disabled}
                    disabled={disabled} onPress={() => toggle(member.id)}
                    style={({ pressed, hovered, focused: hasFocus }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => [
                      styles.choice, checked && styles.checked, !disabled && (pressed || hovered) && styles.pressed,
                      disabled && styles.disabled, hasFocus && styles.focus,
                    ]}>
                    <ListRow title={person.name} subtitle={person.subtitle} lines="all"
                      left={<MemberAvatar member={member} color={personColour(member, data)} />}
                      right={<Ionicons name={checked ? 'checkbox' : 'square-outline'} size={22}
                        color={checked ? colors.redText : colors.boneMute} accessible={false} />}
                      last={index === results.length - 1} />
                  </Pressable>
                );
              })}
            </ScrollView>
          </Card>
        )}
      </View>
      {selection}
      {preview}
      <View style={styles.group}>
        {changed ? <Notice tone="warn">{HOME_SAFE_RECIPIENTS_CHANGED}</Notice> : null}
        {roomUnavailable ? <Notice tone="warn">{HOME_SAFE_ROOM_UNAVAILABLE}</Notice> : null}
        {postingProblem ? (
          <>
            <Notice tone="warn">{postingProblem}</Notice>
            <Button label="Chat and posting rules" kind="secondary" onPress={() => atTap(() => navigation.navigate('PostingRules'))} />
          </>
        ) : null}
        <Button label="Send home-safe message" accessibilityLabel="Send home-safe message" disabled={sendDisabled} icon="send-outline"
          onPress={() => { if (!sendDisabled) run(() => begin(selected, selectedRooms)); }} />
      </View>
    </Screen>
  );
}

function useConfirmedProjection(receipt: HomeSafeReceipt | null, readConfirmed: ReturnType<typeof useHomeSafe>['readConfirmed'],
  navigation: RootScreen<'HomeSafe'>['navigation']) {
  type AfterRead = (projection: HomeSafeProjection) => void;
  const [projection, setProjection] = useState<HomeSafeProjection | null>(null);
  const reader = useRef<{ refresh(after?: AfterRead): void; clear(): void } | null>(null);

  useLayoutEffect(() => {
    if (!receipt) return;
    let mounted = true;
    let serial = 0;
    let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const clear = () => {
      serial++;
      setProjection(null);
    };
    const refresh = (after?: AfterRead) => {
      if (!mounted || !foreground || !navigation.isFocused()) return;
      clear();
      const read = serial;
      const current = () => mounted && read === serial && foreground && navigation.isFocused();
      void readConfirmed(receipt, current).then(latest => {
        if (!current() || (latest && !latest.current())) return;
        setProjection(latest);
        if (latest) after?.(latest);
      });
    };
    reader.current = { refresh, clear };
    const focus = navigation.addListener('focus', () => refresh());
    const blur = navigation.addListener('blur', clear);
    const appState = AppState.addEventListener('change', state => {
      foreground = state === 'active';
      if (foreground) refresh();
      else clear();
    });
    refresh();
    return () => { mounted = false; reader.current = null; focus(); blur(); appState.remove(); };
  }, [receipt, readConfirmed, navigation]);

  return {
    projection: projection?.current() ? projection : null,
    refresh: (after: AfterRead) => reader.current?.refresh(after),
    clear: () => reader.current?.clear(),
  };
}

function usePreviewTime(enabled: boolean) {
  const [time, setTime] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      clearTimeout(timer);
      const now = new Date();
      setTime(now.toISOString());
      timer = setTimeout(update, 60_000 - now.getTime() % 60_000);
    };
    update();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [enabled]);
  return time;
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  rows: { padding: 0, gap: 0 },
  results: { maxHeight: 260 },
  choice: { minHeight: 48, borderRadius: radius.sm },
  checked: { backgroundColor: colors.steel },
  pressed: { backgroundColor: colors.steel, outlineStyle: 'solid', outlineColor: colors.redText, outlineWidth: 1, outlineOffset: -1 },
  disabled: { opacity: 0.5 },
  focus: { outlineStyle: 'solid', outlineColor: colors.redText, outlineWidth: 2, outlineOffset: -2 },
  remove: { minHeight: 48, minWidth: 48 },
});
