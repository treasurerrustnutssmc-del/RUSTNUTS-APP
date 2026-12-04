import React, { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { isApprovedMember } from '../../domain/access';
import { settleActing } from '../../domain/acting';
import { melbourneDate } from '../../domain/rides';
import { isAnyBoard } from '../../domain/social/help';
import { useClub } from '../clubContext';
import { useChat } from '../chat/chatContext';
import { DemoBlockContext } from '../chat/demoBlockContext';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from '../homeSafeLifetime';
import { appMode } from '../reviewMode';
import { accountAuthStorage, supabase } from '../supabase';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config';
import { assetAuthorityKey, ClubAssetSource, useClubAssetsHub } from './ClubAssetsHub';
import { createClubAssetLive, createClubAssetReads, createReadGroup } from './clubAssetLive';
import {
  assetTargetKey, assetTargetSubject, createAssetSession, createTraversal, current, recordAssetReadPermissions, releaseAssetBinding, unavailable, type RefreshTarget, type ScreenBinding,
} from './clubAssetSession';
import type { AssetCommand, AssetDraft, Guard } from './clubAssetContract';

const noopSubscribe = () => () => {};
const zero = () => 0;
type Sources = {
  source: React.ContextType<typeof ClubAssetSource>; club: ReturnType<typeof useClub>;
  chat: ReturnType<typeof useChat>; demoBlocks: React.ContextType<typeof DemoBlockContext>;
};
function rawAssetSource(c: Sources) {
  const data = c.source?.read() ?? c.club.data;
  const blocks = c.club.isDemo ? c.source?.blocks?.(c.demoBlocks) ?? c.demoBlocks : c.chat.blocks;
  return { data, blocks, actorId: c.club.me?.id ?? null, identityIds: new Set(data.members.map(m => m.id)), labels: [], busMeter: null };
}
function fingerprint(c: Sources) {
  const r = rawAssetSource(c);
  return JSON.stringify([r.actorId,c.club.isDemo,c.club.today,c.source?.revision?.(),assetAuthorityKey(r.data), r.blocks,
    c.source?.trusted(),c.chat.ready,c.club.loading,!!c.club.savedAt,!!c.club.loadError,!!c.club.refreshError]);
}
function createFrame(initial: Sources) {
  let latest = initial, signature = '', generation = 0, mounted = true, foreground = AppState.currentState === 'active', ended = false;
  let lastBlocks: (() => boolean) | undefined;
  const routes = new Map<string, { binding: ScreenBinding; traversal: ReturnType<typeof createTraversal> }>();
  const groups = new Map<string, { key: string; guard: Guard; pages: ReturnType<typeof createReadGroup> }>();
  return { routes, groups, latest: () => latest, get mounted() { return mounted; }, get foreground() { return foreground; }, get ended() { return ended; },
    get generation() { return generation; },
    prepare(key: string) { return generation + (key !== signature || (lastBlocks && !lastBlocks()) ? 1 : 0); },
    commit(key: string, inputs: Sources, blocks: (() => boolean) | undefined) {
      latest = inputs;
      if (key !== signature || (lastBlocks && !lastBlocks())) generation++;
      signature = key; lastBlocks = blocks?.() ? blocks : undefined;
    },
    mount() { mounted = true; },
    dispose() { mounted = false; for (const r of routes.values()) r.traversal.dispose(); groups.clear(); },
    modeChanged() { ended = true; generation++; },
    active(next: boolean) { if (foreground === next) return false; foreground = next; generation++; return true; },
  };
}
function useAssetValue() {
  const club = useClub(), chat = useChat(), hub = useClubAssetsHub() ?? unavailable();
  const source = useContext(ClubAssetSource), demoLife = useContext(DemoHomeSafeLifetime), liveLife = useContext(LiveHomeSafeLifetime);
  const demoBlocks = useContext(DemoBlockContext);
  const mode = club.isDemo ? 'demo' : 'live', lifetime = club.isDemo ? demoLife : liveLife, actor = club.me?.id ?? null;
  const identity = useSyncExternalStore(lifetime?.subscribeIdentity ?? noopSubscribe, lifetime?.identityRevision ?? zero);
  const erasures = hub.erasures[mode];
  const erasedAt = useSyncExternalStore(erasures.subscribe,erasures.revision);
  useSyncExternalStore(source?.subscribe ?? noopSubscribe, source?.revision ?? zero);
  const inputs = { source, club, chat, demoBlocks };
  const [frame] = useState(() => createFrame(inputs));
  const [instance] = useState(hub.newId);
  const [, update] = useState(0);
  const changed = () => { if (frame.mounted) update(n => n + 1); };
  const day = club.today;
  const raw = () => rawAssetSource(frame.latest());
  const sourceGuard = lifetime?.captureIdentity(), sessionGuard = lifetime?.captureSessionIdentity();
  const persona = mode === 'demo' && actor ? demoLife?.capturePersona(actor) : null;
  const blockGuard = mode === 'live' ? chat.captureAssetBlockEvidence?.() : () => true;
  const data = rawAssetSource(inputs);
  const authority = (club.isDemo ? isApprovedMember(demoLife?.currentMember(club.me) ?? null) : isApprovedMember(club.me)) &&
    isApprovedMember(data.data.members.find(m => m.id === actor) ?? null);
  const directoryReady = source?.trusted() && !club.loading && !club.savedAt && !club.loadError &&
    !club.refreshError && day === melbourneDate(hub.clock.at());
  const problem = !actor || !authority ? 'Only approved club members can open the equipment register.' :
    !frame.foreground || frame.ended || !directoryReady || !sourceGuard?.() || !sessionGuard?.() || hub.erased(mode,actor) ||
    !chat.ready || !blockGuard?.()
      ? 'Reconnect and refresh the club to open the equipment register.' : null;
  const allowed = !problem;
  const key = fingerprint(inputs), signature = JSON.stringify([identity,erasedAt,allowed,key]);
  const generation = frame.prepare(signature);
  useLayoutEffect(() => { frame.commit(signature,inputs,blockGuard); });
  const guard = () => {
    if (!allowed || !frame.mounted || frame.ended || !frame.foreground || AppState.currentState !== 'active' ||
      frame.generation !== generation || !blockGuard?.() || !sourceGuard?.() || !sessionGuard?.() || (persona && !persona()) ||
      !actor || hub.erased(mode,actor) || erasedAt !== erasures.revision() || melbourneDate(hub.clock.at()) !== day || key !== fingerprint(frame.latest())) unavailable();
  };
  const operator = isAnyBoard(club.me, settleActing(data.data, day).positions);
  const [inactive] = useState(() => createAssetSession('demo', hub.newId));
  const session = actor && !hub.erased(mode,actor) ? hub.session(mode,actor) : inactive;
  const sessionRevision = useSyncExternalStore(session.subscribe, session.snapshot);
  const status = allowed ? session.state(operator) : { phase: 'idle' as const, pending: null, problem, savedOnRegister: false };
  useLayoutEffect(() => {
    if (allowed && !operator) session.withdrawPrivateOutcome();
  }, [allowed,operator,session,sessionRevision]);
  useLayoutEffect(() => {
    frame.mount();
    const stopMode = appMode.onSwitch(() => { frame.modeChanged(); changed(); });
    const app = AppState.addEventListener('change', state => {
      const active = state === 'active';
      if (frame.active(active)) changed();
    });
    return () => {
      frame.dispose(); stopMode(); app.remove();
    };
  }, [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    for (const r of frame.routes.values()) if (!current(r.binding.guard)) r.traversal.dispose();
    if (!allowed || mode !== 'demo') return;
    const detach = hub.bindDemo(raw);
    const stop = hub.store.subscribe(() => { for (const r of frame.routes.values()) r.traversal.invalidate(); }, guard);
    return () => { stop(); detach(); };
  }, [hub, frame, generation, allowed, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = createClubAssetLive({ url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, getSession: () => supabase().auth.getSession(),
    matches: (owner, id, token) => accountAuthStorage().sessionIdentity.matches(owner,id) && (!source?.token || source.token() === token),
  }, actor ?? '');

  const port = createClubAssetReads({ mode, actor: actor ?? '', day, operator, guard, demo: hub.store, live,
    group: id => frame.groups.get(id) ?? unavailable() });

  function capture(focus: Guard, target: RefreshTarget): ScreenBinding {
    guard(); focus();
    const { key: route, reread } = target;
    const subject = assetTargetSubject(target);
    frame.routes.get(route)?.traversal.dispose();
    const binding: ScreenBinding = Object.freeze({
      guard: () => { guard(); focus(); if (frame.routes.get(route)?.binding !== binding) unavailable(); },
      target: Object.freeze({ key: route, async reread(id: string, check: Guard) {
        const pages = createReadGroup(subject);
        for (const [old, g] of frame.groups) if (g.key === route) frame.groups.delete(old);
        frame.groups.set(id, { key: route, guard: check, pages });
        try {
          const result = await reread(id, check); check();
          if (!pages.started || pages.started !== pages.accepted || (subject === null && !pages.assets.size)) return unavailable();
          recordAssetReadPermissions(binding,id,!!pages.subject && pages.details.get(pages.subject)?.asset?.viewer.operator === true);
          return result;
        }
        finally { frame.groups.delete(id); }
      } }),
    });
    const traversal = createTraversal(binding, hub.clock, hub.newId, changed, id => session.published(binding,id), () => {
      session.release(binding);
      frame.routes.delete(route);
      for (const [id, g] of frame.groups) if (g.key === route) frame.groups.delete(id);
    });
    frame.routes.set(route, { binding, traversal }); return binding;
  }
  function owned(binding: ScreenBinding) {
    guard(); binding.guard();
    const r = frame.routes.get(binding.target.key);
    if (!r || r.binding !== binding) return unavailable();
    return r.traversal;
  }
  const refreshRead = (b: ScreenBinding) => owned(b).start(true);
  function deliver(c: AssetCommand, g: Guard, handed: () => void) {
    return mode === 'demo' ? hub.store.apply(c, g) : live.apply(c,g,handed);
  }
  const stillOperator = () => frame.latest().club.me?.id === actor && frame.latest().club.isDemo === (mode === 'demo') &&
    !!actor && !hub.erased(mode,actor) && isAnyBoard(raw().data.members.find(m => m.id === actor) ?? null, settleActing(raw().data, melbourneDate(hub.clock.at())).positions);
  const accountCurrent = () => !!actor && authority && frame.mounted && !frame.ended && frame.foreground && AppState.currentState === 'active' &&
    frame.latest().club.me?.id === actor && frame.latest().club.isDemo === (mode === 'demo') &&
    !!sourceGuard?.() && !!sessionGuard?.() && (!persona || persona()) && !hub.erased(mode,actor);
  return { port, scope: JSON.stringify([instance,mode,actor,generation]), actor, allowed, ...status, capture, accountCurrent,
    async refreshSources() {
      if (!accountCurrent() || frame.generation !== generation) return;
      const needBlocks = mode === 'live' && !chat.captureAssetBlockEvidence?.()();
      await Promise.all([!directoryReady && club.refresh(), needBlocks && chat.refreshAssetBlockEvidence?.()]);
    },
    async apply(draft: AssetDraft, b: ScreenBinding) {
      const evidence = owned(b).captureEvidence();
      return session.apply(draft,b,(c,g,sent) => deliver(c, () => { g(); evidence(); }, sent),refreshRead,stillOperator);
    },
    async check(b: ScreenBinding) { owned(b); return session.check(b,deliver,refreshRead,stillOperator); },
    async checkFromRegister(register: ScreenBinding, subject: string) {
      owned(register);
      if (assetTargetSubject(register.target) !== null || status.pending?.assetId !== subject) return unavailable();
      const binding = capture(register.guard, {
        key: assetTargetKey(subject, hub.newId()),
        async reread(read, check) {
          await port.detail(subject, read, check);
          return 'published';
        },
      });
      try { await session.check(binding,deliver,refreshRead,stillOperator,register); }
      finally { releaseAssetBinding(binding); }
    },
    async refresh(b: ScreenBinding) { owned(b); await session.refresh(b,refreshRead,stillOperator); },
  };
}
const Context = createContext<ReturnType<typeof useAssetValue> | null>(null);
export function ClubAssetsProvider({ children }: React.PropsWithChildren) {
  const value = useAssetValue();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useClubAssets() { const value = useContext(Context); if (!value) throw new Error('Club assets unavailable.'); return value; }
