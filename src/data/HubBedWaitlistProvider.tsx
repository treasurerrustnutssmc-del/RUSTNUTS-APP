import React, { createContext, useContext, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { isApprovedMember } from '../domain/access';
import { settleActing } from '../domain/acting';
import { managesRide } from '../domain/crew';
import { HubBedWaitlistError, type HubBedWaitlistAction, type HubBedWaitlistApi,
  type HubBedWaitlistErrorCode, type HubBedWaitlistPending } from '../domain/hubBedWaitlist';
import { hubFor } from '../domain/hubs';
import { useClub } from './clubContext';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { DemoGuestPassSource } from './demoGuestPassSource';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { homeSafeTransport } from './homeSafeLive';
import { createHubBedWaitlistApi } from './hubBedWaitlistApi';
import { HubBedWaitlistDemoContext } from './hubBedWaitlistDemoContext';
import { createHubBedWaitlistPending } from './hubBedWaitlistPending';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';
import { accountAuthStorage, supabase } from './supabase';

type Current = () => boolean;
type Value = { api: HubBedWaitlistApi; pending: HubBedWaitlistPending; revision: number; capture(): Current };
const Context = createContext<Value | null>(null);
function check(ok: unknown, code: HubBedWaitlistErrorCode = 'account_changed'): asserts ok {
  if (!ok) throw new HubBedWaitlistError(code);
}
export function useHubBedWaitlist(): Value {
  const value = useContext(Context);
  if (!value) throw new Error('HubBedWaitlistProvider is required.');
  return value;
}

/** One SDK session lookup per RPC. The pinned client's underlying fetch performs the final dispatch check. */
function liveApi(ownerId: string | null, current: Current, authority: () => void): HubBedWaitlistApi {
  return createHubBedWaitlistApi(async (name, args) => {
    const storage = accountAuthStorage(), capturedStorage = storage.capture();
    function assertSession() {
      check(current());
      try { capturedStorage(); } catch { throw new HubBedWaitlistError('account_changed'); }
    }
    assertSession(); authority();
    const checked = await supabase().auth.getSession();
    assertSession(); authority();
    const session = checked.data.session;
    check(!checked.error && session?.user?.id && (ownerId === null || session.user.id === ownerId) && typeof session.access_token === 'string');
    const token = session.access_token, sessionId = liveSessionIdFromAccessToken(token), subject = session.user.id;
    const assertBearer = (headers: Headers) => {
      assertSession();
      check(storage.sessionIdentity.matches(subject, sessionId));
      try { storage.assertBearer(headers); } catch { throw new HubBedWaitlistError('account_changed'); }
    };
    const auth = 'Bearer ' + token, headers = new Headers({ Authorization: auth });
    assertBearer(headers);
    const client = homeSafeTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, token, dispatchHeaders => {
      assertBearer(dispatchHeaders); authority();
    });
    try { return await client.rpc(name, args).setHeader('Authorization', auth); }
    finally { assertBearer(headers); }
  });
}

function createScope(identity: Current | undefined, epoch: number) {
  let active = true;
  const current = () => active && !!identity?.();
  const pending = createHubBedWaitlistPending(current);
  return { epoch, current, pending, end() { active = false; pending.clear(); } };
}

export function HubBedWaitlistProvider({ children }: { children?: React.ReactNode }) {
  const club = useClub(), demo = useContext(HubBedWaitlistDemoContext), source = useContext(DemoGuestPassSource);
  const demoLifetime = useContext(DemoHomeSafeLifetime), liveLifetime = useContext(LiveHomeSafeLifetime);
  const isDemo = club.isDemo, lifetime = isDemo ? demoLifetime : liveLifetime;
  const persona = isDemo ? demoLifetime?.selectedPersonaId() ?? null : null;
  const ownerId = isDemo ? persona : club.me?.id ?? null;
  const latest = useRef(club);
  useLayoutEffect(() => { latest.current = club; }, [club]);
  const [revision, change] = useReducer(n => n + 1, 0);
  const [epoch, rotate] = useReducer(n => n + 1, 0);
  const captureOwner = useMemo(() => () => {
    if (isDemo && demoLifetime?.selectedPersonaId() !== persona) return () => false;
    return lifetime?.captureSessionIdentity();
  }, [isDemo, demoLifetime, persona, lifetime]);
  const scope = useMemo(() => createScope(captureOwner(), epoch), [captureOwner, epoch]);
  useLayoutEffect(() => {
    const onChange = () => {
      if (!scope.current()) {
        scope.pending.clear();
        if (captureOwner()?.()) rotate();
      }
      change();
    };
    const offIdentity = lifetime?.subscribeIdentity(onChange);
    const offStore = demo?.subscribe(onChange);
    const offErase = lifetime?.onErase(onChange);
    if (!scope.current() && captureOwner()?.()) rotate();
    return () => { scope.end(); offIdentity?.(); offStore?.(); offErase?.(); };
  }, [scope, captureOwner, demo, lifetime]);
  // Live snapshots carry role, hub and booking updates. Demo publishes before React through the store.
  useLayoutEffect(() => { if (!isDemo) change(); }, [isDemo, club.data, club.today]);

  const capability = useMemo(() => {
    const { current, pending } = scope;
    const data = () => isDemo && source ? source.read() : latest.current.data;
    function allowed(rideId: string, manager: boolean) {
      const clubData = data(), ride = clubData.rides.find(r => r.id === rideId), hub = hubFor(rideId, clubData);
      const visible = clubData.members.find(m => m.id === ownerId);
      const me = (isDemo ? visible : liveLifetime?.currentRecipient(visible)) ?? null;
      if (!ride || !hub || !isApprovedMember(me)) return false;
      return manager ? managesRide(me, ride, settleActing(clubData, latest.current.today)) :
        !hub.membersOnly || ['fng', 'full', 'nomad'].includes(me.status);
    }
    const bound = (guard: () => void = () => {}) => {
      check(current());
      if (isDemo) { check(demo && ownerId); return demo.forActor(ownerId, current); }
      return liveApi(ownerId, current, guard);
    };
    // A preliminary read can justify replay, but its failure cannot decide a previously submitted command.
    async function preflight<T>(outstanding: boolean, read: () => Promise<T>) {
      try { return await read(); }
      catch (error) {
        if (!outstanding || (error instanceof HubBedWaitlistError && error.code === 'account_changed')) throw error;
        throw new HubBedWaitlistError('uncertain');
      }
    }
    async function act(kind: 'withdraw' | 'promote', rideId: string, input: HubBedWaitlistAction) {
      const action = { ...input };
      const original = pending.get(rideId, kind, action.requestId);
      const outstanding = original && original.kind !== 'join' && original.action.operationId === action.operationId;
      const denied = outstanding ? 'uncertain' : 'unavailable';
      if (!isDemo && !allowed(rideId, kind === 'promote')) {
        // With no current authority only the already-committed minimal result may be replayed.
        const outcome = await preflight(!!outstanding, () => bound().operation(rideId, action.operationId));
        check(!('state' in outcome), denied);
        const receipt = await bound()[kind](rideId, action); check(current()); return receipt;
      }
      const guard = () => check(allowed(rideId, kind === 'promote'), denied);
      const receipt = await bound(guard)[kind](rideId, action); check(current()); return receipt;
    }
    const api: HubBedWaitlistApi = {
      async state(rideId, requestId) {
        const before = data(), access = lifetime?.captureIdentity();
        const result = await bound().state(rideId, requestId); check(current());
        if (result.capacity !== null || result.request.state === 'waiting') {
          const outstanding = requestId && pending.get(rideId, 'join', requestId);
          check(allowed(rideId, false) && access?.(), outstanding ? 'uncertain' : 'unavailable');
          check(before === data(), outstanding ? 'uncertain' : 'changed');
        }
        return result;
      },
      async join(rideId, value) {
        const intent = { ...value }, before = data(), access = lifetime?.captureIdentity();
        const outstanding = !!pending.get(rideId, 'join', intent.requestId);
        const denied = outstanding ? 'uncertain' : 'unavailable';
        if (!isDemo && !allowed(rideId, false)) {
          const own = await preflight(outstanding, () => bound().state(rideId, intent.requestId));
          check(own.request.state !== 'absent' && own.request.state !== 'waiting', denied);
          const result = await bound().join(rideId, intent); check(current());
          check(result.state !== 'waiting', 'uncertain'); return result;
        }
        const result = await bound(() => check(allowed(rideId, false), denied)).join(rideId, intent);
        check(current());
        if (result.state === 'waiting') check(allowed(rideId, false) && access?.() && before === data(), 'uncertain');
        return result;
      },
      withdraw: (rideId, action) => act('withdraw', rideId, action),
      promote: (rideId, action) => act('promote', rideId, action),
      async operation(rideId, operationId) {
        const result = await bound().operation(rideId, operationId); check(current()); return result;
      },
      async review(rideId, after, limit) {
        const before = data(), access = lifetime?.captureIdentity();
        const guard = () => { check(allowed(rideId, true) && access?.(), 'unavailable'); check(before === data(), 'changed'); };
        check(current()); guard();
        const page = await bound(guard).review(rideId, after, limit);
        check(current()); guard(); return page;
      },
    };
    return { api, pending, capture: () => current };
  }, [scope, source, demo, ownerId, isDemo, lifetime, liveLifetime]);
  return <Context.Provider value={{ ...capability, revision }}>{children}</Context.Provider>;
}
