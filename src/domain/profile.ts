import { describeExpiry, expiryState, type ExpiryState } from './dates';
import type { ClubData, Member } from './types';

export interface ChecklistItem {
  key: 'phone' | 'emergency' | 'bike' | 'rego' | 'licence';
  label: string;
  done: boolean;
}

/** What a member still needs to fill in. Emergency contact comes first: it matters on ride day. */
export function profileChecklist(member: Member, data: ClubData): ChecklistItem[] {
  const priv = data.privates.find((p) => p.memberId === member.id);
  const bikes = data.bikes.filter((b) => b.memberId === member.id);
  const regos = bikes
    .filter((b) => !b.isProject)
    .map((b) => data.registrations.find((r) => r.bikeId === b.id));
  const contacts = data.emergencyContacts.filter((c) => c.memberId === member.id);

  return [
    { key: 'emergency', label: 'Emergency contact', done: contacts.length > 0 },
    { key: 'phone', label: 'Mobile number', done: !!priv?.phone },
    { key: 'bike', label: 'Your bike', done: bikes.length > 0 },
    {
      key: 'rego',
      label: 'Bike rego and expiry',
      done: regos.length > 0 && regos.every((r) => !!r?.rego && !!r?.regoExpiry),
    },
    { key: 'licence', label: 'Licence and expiry', done: !!priv?.licenceClass && !!priv?.licenceExpiry },
  ];
}

export interface ExpiryAlert {
  memberId: string;
  kind: 'rego' | 'licence' | 'first_aid';
  label: string; // "Rego · Big Red (1AB 2CD)"
  expiry: string;
  state: Exclude<ExpiryState, 'ok' | 'missing'>;
  description: string;
  /** The bike a rego belongs to. */
  bikeId?: string;
}

/** Where a member updates what an alert is about: that bike's rego, or the licence and first aid on their profile. */
export type AlertFix = { screen: 'EditBike'; bikeId: string } | { screen: 'EditProfile' };

export function alertFix(a: Pick<ExpiryAlert, 'kind' | 'bikeId'>): AlertFix {
  return a.kind === 'rego' && a.bikeId ? { screen: 'EditBike', bikeId: a.bikeId } : { screen: 'EditProfile' };
}

/** Who a board keeps an eye on: approved riders of that chapter (every chapter when null). Legacy
 *  members have left the club, so their licences and contacts aren't chased. */
export function boardWatchList(members: Member[], chapterId: string | null): Member[] {
  return members.filter(
    (m) => m.approval === 'approved' && m.status !== 'legacy' && (chapterId === null || m.chapterId === chapterId),
  );
}

/** Regos, licences and first aid certificates that have expired or expire within 30 days. */
export function expiryAlerts(members: Member[], data: ClubData, today: string): ExpiryAlert[] {
  const alerts: ExpiryAlert[] = [];
  const push = (memberId: string, kind: ExpiryAlert['kind'], label: string, expiry: string | null, bikeId?: string) => {
    const state = expiryState(expiry, today);
    if (expiry && (state === 'soon' || state === 'expired')) {
      alerts.push({ memberId, kind, label, expiry, state, description: describeExpiry(expiry, today), ...(bikeId ? { bikeId } : {}) });
    }
  };

  for (const m of members) {
    const priv = data.privates.find((p) => p.memberId === m.id);
    push(m.id, 'licence', 'Licence', priv?.licenceExpiry ?? null);
    push(m.id, 'first_aid', 'First aid certificate', priv?.firstAidExpiry ?? null);
    for (const bike of data.bikes.filter((b) => b.memberId === m.id && !b.isProject)) {
      const reg = data.registrations.find((r) => r.bikeId === bike.id);
      const name = bike.nickname ?? `${bike.make} ${bike.model}`;
      // A no-break space keeps a plate such as "6BH 1FT" on one line when the label wraps.
      const plate = reg?.rego ? ` (${reg.rego.replace(/ /g, '\u00a0')})` : '';
      push(m.id, 'rego', `Rego · ${name}${plate}`, reg?.regoExpiry ?? null, bike.id);
    }
  }
  return alerts.sort((a, b) => a.expiry.localeCompare(b.expiry));
}

/** The MEMBER disc is earned at full membership (nomads are full members living away), never given. */
export function hasEarnedDisc(m: Pick<Member, 'status' | 'approval'>): boolean {
  return m.approval === 'approved' && (m.status === 'full' || m.status === 'nomad');
}

export function displayName(m: Pick<Member, 'roadName' | 'fullName'>): string {
  return m.roadName ?? m.fullName.split(' ')[0];
}

/** What the app calls someone whose member record has gone. */
export const FORMER_MEMBER = 'A former member';

/** A member's display name by id, or FORMER_MEMBER once they've left the club. */
export function memberName(memberId: string, members: Member[]): string {
  const m = members.find((x) => x.id === memberId);
  return m ? displayName(m) : FORMER_MEMBER;
}

export function initials(m: Pick<Member, 'roadName' | 'fullName'>): string {
  const src = m.roadName ?? m.fullName;
  const parts = src.trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : src.slice(0, 2)).toUpperCase();
}

export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

/**
 * FNG reviews fall at 6, 9 and 12 months (constitution v4 4.7, 4.10), then every
 * 3 months if no decision has been made (4.10). Returns the next one on or after today.
 */
export function nextFngReview(fngStartedOn: string, today: string): { atMonths: number; date: string; overdue12: boolean } {
  let months = 6;
  while (addMonths(fngStartedOn, months) < today) months += 3;
  return { atMonths: months, date: addMonths(fngStartedOn, months), overdue12: months > 12 };
}

/**
 * The FNG row on a profile. When the reviews fall is the board's business (the board, and the national
 * roles that see a chapter's records, manage the member): they see the next review and its date.
 * Everyone else, the FNG included, sees only how long they've been an FNG.
 */
export function fngRowValue(
  monthsIn: number, review: { atMonths: number; date: string }, canManage: boolean, formatDate: (iso: string) => string,
): string {
  return canManage ? `${monthsIn} months in · ${review.atMonths}-month review ${formatDate(review.date)}` : `${monthsIn} months in`;
}

/** What to say in the Contact card when there's no number to show. Null when there is one. */
export function phoneNote(s: { isSelf: boolean; canSee: boolean; hasPhone: boolean; name: string }): string | null {
  if (s.canSee && s.hasPhone) return null;
  if (s.isSelf) return 'You haven’t added a mobile yet. Add it in Edit profile.';
  if (s.canSee) return `No mobile on record for ${s.name}.`;
  return `${s.name} hasn’t shared their number with members.`;
}
