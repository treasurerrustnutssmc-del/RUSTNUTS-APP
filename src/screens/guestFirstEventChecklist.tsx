import React from 'react';
import type { GuestPassState } from '../domain/guestEventPass';
import { guestFirstEventChecklist } from '../domain/guestFirstEvent';
import { space } from '../theme';
import { Body, Button, H2, Stack } from '../ui/primitives';

export function GuestFirstEventChecklist({ pass, now, expanded, onToggle, onDeclaration, onContact }: {
  pass: GuestPassState; now: string; expanded: boolean; onToggle(): void; onDeclaration(): void; onContact(): void;
}) {
  const steps = guestFirstEventChecklist(pass, now);
  if (!steps.length) return null;
  return <Stack gap={space.md}>
    <Button label={expanded ? 'Hide first-event checklist' : 'First event? Your next steps'} kind="secondary"
      icon={expanded ? 'chevron-up' : 'list-outline'} onPress={onToggle} />
    {expanded ? <>
      <H2>Your first event</H2>
      <Body>You’re welcome as a guest. You don’t need to apply for club membership to use this event pass.</Body>
      {steps.map((step, index) => <Stack key={step.id} gap={space.sm}>
        <Body strong>{index + 1}. {step.title}</Body><Body>{step.body}</Body>
        {step.action === 'declaration' ? <Button label="Check ride declaration" kind="secondary" onPress={onDeclaration} /> : null}
      </Stack>)}
      {steps.some(step => step.action === 'contact') ? <Button label="Ask the organiser" icon="mail-outline" kind="secondary" onPress={onContact} /> : null}
    </> : null}
  </Stack>;
}
