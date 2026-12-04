import type { ChoiceApi, ChoiceSnapshot } from '../domain/chosenReminders';
import { reminderUuid } from '../domain/notifications';
import type { GuardedAuthStorage } from './guardedAuthStorage';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';

type Options = {
  url: string; key: string; memberId: string; guard(): void;
  auth: { getSession(): Promise<{ data: {session: {user: {id: string}; access_token: string} | null}; error: unknown }> };
  storage: Pick<GuardedAuthStorage, 'capture' | 'assertBearer' | 'sessionIdentity'>; fetcher?: typeof fetch;
};
const unconfirmed = () => new Error('Couldn’t confirm the change.');
const record = (raw: unknown): raw is Record<string, unknown> => !!raw && typeof raw === 'object' && !Array.isArray(raw);
function snapshot(raw: unknown, owner: string, keyed: boolean): ChoiceSnapshot {
  if (!record(raw) || Object.keys(raw).length !== 7 || raw.memberId !== owner || !reminderUuid(raw.consentEpoch) ||
    typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) || raw.revision < 0 ||
    typeof raw.service !== 'boolean' || typeof raw.borrowed !== 'boolean' || (raw.delivery !== 'held' && raw.delivery !== 'available') ||
    (raw.tap !== 'direct' && raw.tap !== 'accepted' && raw.tap !== 'unavailable') || keyed === (raw.tap === 'direct')) throw unconfirmed();
  return {memberId: owner, consentEpoch: raw.consentEpoch, revision: raw.revision, service: raw.service,
    borrowed: raw.borrowed, delivery: raw.delivery, tap: raw.tap};
}
export function createChosenRemindersApi({ url, key, memberId, auth, storage, guard, fetcher = fetch }: Options): ChoiceApi {
  const storageCurrent = storage.capture();
  const ownerSession = storage.sessionIdentity.capture(memberId);
  const current = () => { guard(); storageCurrent(); if (!ownerSession()) throw new Error('Your account changed.'); };
  async function invoke(name: string, args: Record<string, unknown>) {
    current();
    const { data, error } = await auth.getSession();
    current();
    const sessionId = liveSessionIdFromAccessToken(data.session?.access_token);
    if (error || data.session?.user.id !== memberId || !sessionId || !storage.sessionIdentity.matches(memberId,sessionId))
      throw new Error('Your account changed.');
    const headers = new Headers({apikey:key, Authorization:'Bearer '+data.session.access_token, 'Content-Type':'application/json'});
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 15000);
    try {
      current(); storage.assertBearer(headers);
      const response = await fetcher(url.replace(/\/$/,'')+'/rest/v1/rpc/'+name,
        {method:'POST', headers, body:JSON.stringify(args), signal:abort.signal});
      current();
      const raw: unknown = await response.json();
      current();
      if (response.status !== 200) {
        if (record(raw) && ['PGRST202','42883'].includes(String(raw.code))) throw new Error('Personal reminders are unavailable until the next update.');
        throw unconfirmed();
      }
      return raw;
    } finally { clearTimeout(timer); }
  }
  return {
    async read(openKey) {
      if (openKey !== null && !reminderUuid(openKey)) throw unconfirmed();
      const raw = await invoke('my_chosen_reminders',{p_open_key:openKey});
      current();
      return snapshot(raw, memberId, openKey !== null);
    },
    async set({category, enabled, expectedEpoch, expectedRevision}) {
      if (!(category === 'service' || category === 'borrowed') || typeof enabled !== 'boolean' ||
        !reminderUuid(expectedEpoch) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw unconfirmed();
      const raw = await invoke('set_chosen_reminder',{p_category:category,p_enabled:enabled,p_expected_epoch:expectedEpoch,p_expected_revision:expectedRevision});
      current();
      if (!record(raw) || Object.keys(raw).length !== 2 || (raw.outcome !== 'saved' && raw.outcome !== 'conflict')) throw unconfirmed();
      const result = snapshot(raw.snapshot,memberId,false);
      const sameEpoch = result.consentEpoch.toLowerCase() === expectedEpoch.toLowerCase();
      if (raw.outcome === 'saved' ? !sameEpoch || result.revision !== expectedRevision+1 || result[category] !== enabled :
        sameEpoch && result.revision <= expectedRevision) throw unconfirmed();
      return {outcome:raw.outcome, snapshot:result};
    },
  };
}
