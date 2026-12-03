import { createContext } from 'react';
import { HOME_SAFE_ACCOUNT_CHANGED, HomeSafeError, homeSafeOwnerProblem } from '../domain/homeSafe';
import type { Member } from '../domain/types';
import { createHomeSafeAuthority, type HomeSafeMode } from './homeSafeLive';
import type { HomeSafeApi, HomeSafeGuard } from './chat/homeSafeApi';

export type HomeSafeCapability = HomeSafeApi & { capture(): HomeSafeGuard; sessionKey: number };
export function assertHomeSafeCurrent(current: HomeSafeGuard): void {
  if (!current()) throw new HomeSafeError(HOME_SAFE_ACCOUNT_CHANGED, 'account_changed');
}

/** Owned by one mounted data source. Its revision changes only at an authority boundary. */
export function createHomeSafeLifetime(initial: Member | null, mode: HomeSafeMode) {
  const authority = createHomeSafeAuthority();
  let ownerId = initial?.id ?? null;
  let ended = false;
  let revision = 0;
  // Identity/session lifetime is separate from Home Safe's private-chat eligibility.
  let identityRevision = 0;
  let identitySession: string | null | undefined;
  let identityMember = JSON.stringify([initial?.id, initial?.approval, initial?.status]);
  const identityListeners = new Set<() => void>();
  const invalidateIdentity = () => { identityRevision++; for (const listener of identityListeners) listener(); };
  const erased = new Set<string>();
  const listeners = new Set<() => void>();
  const erasures = new Set<(id: string) => void>();
  const owns = (id: string | null) => !ended && id === ownerId && !erased.has(id ?? '');
  const notify = () => { revision++; for (const listener of listeners) listener(); };
  authority.update(ownerId, !homeSafeOwnerProblem(initial), mode);
  return {
    owns,
    revision: () => revision,
    identityRevision: () => identityRevision,
    subscribeIdentity(listener: () => void) { identityListeners.add(listener); return () => { identityListeners.delete(listener); }; },
    captureIdentity() {
      const key = identityRevision, id = ownerId;
      const valid = id !== null && owns(id) && (mode === 'demo' || identitySession === undefined || identitySession === id);
      return () => valid && key === identityRevision && owns(id);
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    update(member: Member | null) {
      if (ended) return;
      ownerId = member?.id ?? null;
      const nextIdentity = JSON.stringify([member?.id, member?.approval, member?.status]);
      const changed = authority.update(ownerId, !homeSafeOwnerProblem(member) && !erased.has(ownerId ?? ''), mode);
      if (nextIdentity !== identityMember) { identityMember = nextIdentity; invalidateIdentity(); }
      if (changed) notify();
    },
    session(id: string | null) {
      if (ended) return;
      const previous = identitySession; identitySession = id;
      const changed = authority.session(id);
      if (mode === 'live' && previous !== id && !(previous === undefined && id === ownerId)) invalidateIdentity();
      if (changed) notify();
    },
    scope: authority.scope,
    matches(id: string | null, key: number) {
      return key === revision && owns(id);
    },
    end() { if (!ended) { ended = true; authority.invalidate(); invalidateIdentity(); notify(); } },
    onErase(listener: (id: string) => void) { erasures.add(listener); return () => { erasures.delete(listener); }; },
    erase(id: string) {
      erased.add(id);
      if (id === ownerId) { authority.invalidate(); invalidateIdentity(); notify(); }
      for (const listener of erasures) listener(id);
    },
  };
}

/** The live receipt resolver only needs access fields for a member already visible to its caller. */
export function createLiveHomeSafeLifetime() {
  const lifetime = createHomeSafeLifetime(null, 'live');
  let access = new Map<string, Pick<Member, 'approval' | 'status'>>();
  return {
    ...lifetime,
    publishDirectory(members: readonly Member[], ownerId: string | null) {
      access = new Map(members.map(({ id, approval, status }) => [id, { approval, status }]));
      lifetime.update(members.find(member => member.id === ownerId) ?? null);
    },
    currentRecipient(visible: Member | undefined): Member | undefined {
      const row = visible && access.get(visible.id);
      if (!visible || !row) return undefined;
      if (visible.approval === row.approval && visible.status === row.status) return visible;
      return { ...visible, ...row };
    },
  };
}
export const LiveHomeSafeLifetime = createContext<ReturnType<typeof createLiveHomeSafeLifetime> | null>(null);

/** The filtered club directory can lag a committed member change by one React render. Project only
 * current access fields onto members already visible in that directory. */
export function createDemoHomeSafeLifetime(owner: Member | null, initial: Member[]) {
  const lifetime = createHomeSafeLifetime(owner, 'demo');
  let members = initial;
  let byId = new Map(members.map(member => [member.id, member]));
  let personaId = owner?.id ?? null;
  let personaGeneration = 0;
  const select = (id: string | null) => {
    if (id !== personaId) { personaGeneration++; personaId = id; }
    lifetime.update(id ? byId.get(id) ?? null : null);
  };
  return {
    ...lifetime, select,
    capturePersona(id: string | null) {
      const generation = personaGeneration;
      return () => id !== null && generation === personaGeneration && lifetime.owns(id);
    },
    updateMembers(next: Member[]) {
      if (next === members) return;
      members = next;
      byId = new Map(members.map(member => [member.id, member]));
      lifetime.update(personaId ? byId.get(personaId) ?? null : null);
    },
    currentMember(visible: Member | null): Member | null {
      const row = visible && byId.get(visible.id);
      if (!row || !visible) return null;
      if (visible === row) return visible;
      return { ...visible, status: row.status, approval: row.approval, postingRulesAcceptedOn: row.postingRulesAcceptedOn };
    },
  };
}
export const DemoHomeSafeLifetime = createContext<ReturnType<typeof createDemoHomeSafeLifetime> | null>(null);
