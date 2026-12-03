import React, { useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import type { CharityWaitPreparation } from '../data/charityPlaceWaitPending';
import { bikePlaces, type BookedParty, type CharityWaitOccurrence, type CharityWaitOutcome, type CharityWaitPendingView } from '../domain/charityPlaceWait';
import { guestEventWhen } from '../domain/guestCharity';
import { colors, fonts, radius, space } from '../theme';
import { Body, Button, Ionicons, Notice, Small, Stack } from './primitives';

export const bikePlaceText = (n: number) => n === 1 ? '1 bike place' : n + ' bike places';

export function sameWaitOccurrence(a: CharityWaitOccurrence, b: CharityWaitOccurrence) {
  function instant(value: string) {
    const submillisecond = /\.(\d{3})(\d+)(?:Z|[+-])/i.exec(value)?.[2]?.replace(/0+$/, '') ?? '';
    return [Date.parse(value), submillisecond].join('/');
  }
  return instant(a.startsAt) === instant(b.startsAt) &&
    (a.endsAt === null || b.endsAt === null ? a.endsAt === b.endsAt : instant(a.endsAt) === instant(b.endsAt)) &&
    a.allDay === b.allDay && a.location === b.location && a.cause === b.cause;
}

export function WaitMessage({ message }: { message: string }) {
  return message ? <View aria-live="polite" accessibilityLiveRegion="polite"><Notice tone="warn">{message}</Notice></View> : null;
}

const acknowledgements: Record<CharityWaitOutcome, string> = {
  joined: 'Your earlier request was received.',
  withdrawn: 'Your earlier withdrawal was received.',
  promoted: 'Your earlier booking action was received.',
  full: 'The earlier attempt found too few places.',
  changed: 'The earlier attempt found that the request had changed.',
};
export const waitReceiptMessage = (outcome: CharityWaitOutcome) =>
  acknowledgements[outcome] + ' Refresh to check what applies now, or contact the club.';

export function CheckPreviousWaitAction({ entries, busy, retry }: {
  entries: readonly CharityWaitPendingView[]; busy: boolean; retry: (handle: string) => void;
}) {
  return entries.map(({ handle, phase }) => (
    <Stack key={handle} gap={space.xs}>
      <Small>{phase === 'sending' ? 'Checking your previous action…' :
        phase === 'unknown' ? 'The result is still unknown. Check the same action before starting another.' :
          'The action was received. Check the current details.'}</Small>
      <Button label="Check previous action" kind="secondary" disabled={busy || phase === 'sending'} onPress={() => retry(handle)} />
    </Stack>
  ));
}

export function CharityWaitConsent({ preparation, party, guest, busy, current, submit }: {
  preparation: CharityWaitPreparation;
  party: Pick<BookedParty, 'riding' | 'pillion' | 'guests'> & { job?: string | null };
  guest?: boolean; busy: boolean; current: () => boolean; submit: () => void;
}) {
  const [consent, setConsent] = useState(false);
  const currentConsent = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const { occurrence, mode, helperJob } = preparation;
  const partyText = bikePlaceText(bikePlaces(party));
  const location = occurrence.location || 'Meeting place to be confirmed';
  const job = mode === 'helper' ? 'Keep your helper job: ' + helperJob : party.job ? 'Helper job: ' + party.job : 'No helper job';
  const when = guestEventWhen(occurrence);
  const label = 'Allow an organiser to book these places';
  const terms = 'The waiting list holds no places. If the whole party fits, an organiser can book these details for you.';
  return <Stack gap={space.sm}>
    <Body strong>{partyText}</Body>
    <Small>{occurrence.cause} · {when}</Small>
    <Small>{location}</Small>
    <Small>{job}</Small>
    <Body>{terms}</Body>
    {guest ? <Small>Check this pass for an update. We won’t send an automatic email or text.</Small> : null}
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent, disabled: busy }} disabled={busy}
      accessibilityLabel={[label, partyText, occurrence.cause, when, location, job, terms].join('. ')}
      onPress={() => {
        if (!active.current || !current() || busy) return;
        currentConsent.current = !currentConsent.current;
        setConsent(currentConsent.current);
      }}
      style={({ pressed, focused }: { pressed: boolean; focused?: boolean }) => [styles.control, styles.checkbox, pressed && styles.pressed, focused && styles.focus]}>
      <Ionicons name={consent ? 'checkbox-outline' : 'square-outline'} color={colors.bone} size={24} />
      <Body strong style={styles.label}>{label}</Body>
    </Pressable>
    <Button label="Join the waiting list" disabled={!consent} busy={busy}
      onPress={() => { if (active.current && current() && currentConsent.current && !busy) submit(); }} />
  </Stack>;
}

/** Keep the primary control mounted as its label changes so keyboard focus stays in place. */
export function ConfirmCharityWait({ label, confirmLabel, description, detail, disabled, confirm }: {
  label: string; confirmLabel: string; description: string; detail?: string; disabled: boolean; confirm: () => void;
}) {
  const [armed, setArmed] = useState<symbol | null>(null);
  const currentConfirmation = useRef<symbol | null>(null);
  const button = useRef<HostInstance>(null);
  const active = armed !== null && !disabled;
  if (armed !== null && disabled) setArmed(null);
  useLayoutEffect(() => () => { currentConfirmation.current = null; }, [disabled]);
  return <Stack gap={space.xs}>
    <View aria-live="polite" accessibilityLiveRegion="polite">{active ? <Small>{description}</Small> : null}</View>
    <Pressable ref={button} accessibilityRole="button" accessibilityState={{ disabled, expanded: active }}
      accessibilityLabel={detail ? (active ? confirmLabel : label) + ' for ' + detail : active ? confirmLabel : label}
      accessibilityHint={active ? description : undefined} disabled={disabled}
      onPress={() => {
        if (disabled) return;
        if (!active) {
          currentConfirmation.current = Symbol();
          setArmed(currentConfirmation.current);
          return;
        }
        if (armed !== currentConfirmation.current) return;
        currentConfirmation.current = null; setArmed(null); confirm();
      }}
      style={({ pressed, focused }: { pressed: boolean; focused?: boolean }) => [styles.control, active && styles.danger, pressed && styles.pressed, focused && styles.focus]}>
      <Text style={[styles.buttonLabel, active && styles.dangerLabel]}>{active ? confirmLabel : label}</Text>
    </Pressable>
    {active ? <Button label="Cancel" kind="quiet" onPress={() => {
      currentConfirmation.current = null; setArmed(null); button.current?.focus();
    }} /> : null}
  </Stack>;
}

const styles = StyleSheet.create({
  control: {
    minHeight: 48, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.sm,
    borderWidth: 1, borderColor: colors.lineStrong, borderRadius: radius.sm,
  },
  checkbox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: space.sm },
  label: { flex: 1 },
  buttonLabel: { color: colors.bone, fontFamily: fonts.stencil, fontSize: 16, letterSpacing: 1.2, textTransform: 'uppercase', textAlign: 'center' },
  pressed: { backgroundColor: colors.steel },
  focus: { borderColor: colors.redBright },
  danger: { borderColor: colors.danger },
  dangerLabel: { color: colors.danger },
});
