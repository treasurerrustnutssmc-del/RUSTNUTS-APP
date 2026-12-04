import { canWritePrivateBikeHistory, isApprovedMember, isFamily } from './access';
import type { MaintenanceBook, MaintenanceTask } from './bikeMaintenance';
import { isRealIsoDate } from './dates';
import { STATUS_ORDER } from './labels';
import type { LendingLoanView } from './lending';
import { hasAgreedPostingRules } from './postingRules';
import { melbourneDate } from './rides';
import type { Member } from './types';

export type Category = 'service' | 'borrowed';

export type ChoiceSnapshot = {
  memberId: string;
  consentEpoch: string;
  revision: number;
  service: boolean;
  borrowed: boolean;
  delivery: 'held' | 'available';
  tap: 'direct' | 'accepted' | 'unavailable';
};

export type ChoiceChange = {
  category: Category;
  enabled: boolean;
  expectedEpoch: string;
  expectedRevision: number;
};

export type ChoiceWrite = { outcome: 'saved' | 'conflict'; snapshot: ChoiceSnapshot };

export type ChoiceApi = {
  read(openKey: string | null): Promise<ChoiceSnapshot>;
  set(command: ChoiceChange): Promise<ChoiceWrite>;
};

export function chosenReminderCapabilities(member: Member | null, hasAuth: boolean): Record<Category, boolean> {
  if (!hasAuth || !canWritePrivateBikeHistory(member) || !STATUS_ORDER.includes(member.status)) {
    return { service: false, borrowed: false };
  }
  if (isFamily(member)) return { service: true, borrowed: false };

  // Older fixtures omitted this field. An enrolment requires a recorded agreement.
  const agreement = member.postingRulesAcceptedOn;
  const agreed = typeof agreement === 'string' && isRealIsoDate(agreement) && hasAgreedPostingRules(member);
  return { service: agreed, borrowed: agreed && isApprovedMember(member) };
}

export function serviceDueOn(
  day: string,
  ownerId: string,
  book: MaintenanceBook | null,
  task: MaintenanceTask | null,
  bikeOwnerId: string | null,
): boolean {
  return book !== null && task !== null && book.ownerId === ownerId && book.archivedAt === null &&
    book.bikeId !== null && bikeOwnerId === ownerId && task.bookId === book.id &&
    task.completedAt === null && task.dueOn === day;
}

/** A canonical loan view has already applied participant visibility and the lending pair rules. */
export function borrowedDueOn(day: string, view: LendingLoanView | null): boolean {
  return view !== null && view.role === 'borrower' && view.visibility === 'participant' &&
    view.state === 'out' && view.handedOverAt !== null && view.dueOn === day;
}

const morningClock = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Melbourne', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

/** When the instant is inside the club morning window, return its bounds in epoch milliseconds. */
export function chosenReminderWindow(at: string): { day: string; startsAt: number; endsAt: number } | null {
  const instant = Date.parse(at);
  if (!Number.isFinite(instant)) return null;
  const clock = morningClock.formatToParts(instant);
  const hour = Number(clock.find(part => part.type === 'hour')?.value);
  const minute = Number(clock.find(part => part.type === 'minute')?.value);
  if (hour !== 9 || minute >= 15) return null;

  const startsAt = (Math.floor(instant / 60000) - minute) * 60000;
  return { day: melbourneDate(at), startsAt, endsAt: startsAt + 15 * 60000 };
}
