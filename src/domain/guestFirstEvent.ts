import type { GuestPassState } from './guestEventPass';

export interface GuestFirstEventStep {
  id: 'details' | 'declaration' | 'payment' | 'meetup' | 'arrival';
  title: string;
  body: string;
  action?: 'declaration' | 'contact';
}

/** Guidance only. A pass has no payment, signature or arrival receipt to project. */
export function guestFirstEventChecklist(pass: GuestPassState | null, now: string): GuestFirstEventStep[] {
  if (!pass || pass.booking.status !== 'reserved' || pass.eventStatus !== 'on' ||
    !pass.event || pass.event.status !== 'on' || pass.event.rideId !== pass.rideId ||
    !(Date.parse(pass.expiresAt) > Date.parse(now))) return [];
  const rows: GuestFirstEventStep[] = [{ id:'details',title:'Check when and where',
    body:'Check the event time and meeting place above. Refresh your pass before travelling; plans can change.' }];
  if (pass.booking.riding) rows.push({ id:'declaration',title:'Check your ride declaration',
    body:pass.event.declarationAvailable
      ? 'Your booking does not confirm a signed declaration. Open the separate declaration to check what is needed for each rider or passenger.'
      : 'A ride declaration is not available in this pass. Ask the organiser what you need to complete before riding.',
    action:pass.event.declarationAvailable ? 'declaration' : 'contact' });
  rows.push({ id:'payment',title:'Check payment arrangements',
    body:'This pass does not show whether payment is due or received. Follow the event’s published instructions, or ask the organiser if you are unsure.',action:'contact' });
  const meetingCurrent = pass.meetup?.status === 'joined' && pass.meetups.some(m=>m.id===pass.meetup!.id);
  rows.push({ id:'meetup',title:'Meet the group if you like',body:meetingCurrent
    ? 'You have chosen a meet-up. Check its current host, place and time below. Meeting the group is optional and separate from event arrival.'
    : pass.meetup ? 'Your previous meet-up is unavailable. Check the current choices below or ask the organiser. Meet-ups are optional; your booking is separate.'
    : 'Meet-ups are optional. If an approved guest meet-up is shown below, you can choose to meet the host and travel with the group. Your event booking stands on its own.' });
  rows.push({ id:'arrival',title:'Check in with the organiser',
    body:'On arrival, let the organiser know you are here and show your booking reference if asked. Opening this pass does not check you in.' });
  return rows;
}
