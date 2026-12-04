import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { CryptoDigestAlgorithm, digest, randomUUID } from 'expo-crypto';
import { MAINTENANCE_ACCOUNT, MaintenanceError } from '../domain/bikeMaintenance';
import { useClub } from './clubContext';
import { useBikeMaintenance } from './BikeMaintenanceProvider';
import { BikeMaintenanceDemoContext } from './bikeMaintenanceDemoContext';
import type { MaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createMaintenanceApi } from './bikeMaintenanceApi';
import { maintenanceRpc, maintenanceTransport } from './bikeMaintenanceLive';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { supabase } from './supabase';
import { createMaintenanceAttachmentsDemoStore } from './maintenanceAttachmentsDemo';
import { createMaintenanceAttachmentsLiveApi } from './maintenanceAttachmentsLive';
import { createMaintenanceAttachmentFiles } from './maintenanceAttachmentFiles';
import type { MaintenanceAttachmentFiles } from './maintenanceAttachmentFilePort';
import { createMaintenanceAttachmentsSession, type MaintenanceAttachmentsIO, type MaintenanceAttachmentsSession } from './maintenanceAttachmentsState';

const changed = () => new MaintenanceError(MAINTENANCE_ACCOUNT, 'account_changed');
const sha256 = async (bytes: Uint8Array) => {
  const copy = new Uint8Array(bytes);
  try { return [...new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, copy))].map(b => b.toString(16).padStart(2, '0')).join(''); }
  finally { copy.fill(0); }
};
type Controller = ReturnType<typeof createMaintenanceAttachmentsSession>;
type Binding = { io: () => MaintenanceAttachmentsIO; readonly mounted: boolean; mount(): void; unmount(): void };
function createBinding(io: () => MaintenanceAttachmentsIO): Binding {
  let mounted = true; return { io, get mounted() { return mounted; }, mount() { mounted = true; }, unmount() { mounted = false; } };
}
type Entry = { owner: string; scope: string; controller: Controller; binding: Binding; journal: MaintenanceDemoStore | null; revision: string };
function createLifetime() {
  const rawFiles = createMaintenanceAttachmentFiles(), entries = new Map<string, Entry>();
  const demos = new Map<MaintenanceDemoStore, ReturnType<typeof createMaintenanceAttachmentsDemoStore>>();
  const sourceKeys = new WeakMap<object, number>(); let sourceCounter = 0;
  const unsubscriptions: (() => void)[] = [];
  let startup: Promise<void> | null = null, started = false, active = AppState.currentState === 'active';
  const ready = () => startup ??= rawFiles.startup().then(() => { started = true; });
  const files: MaintenanceAttachmentFiles = {
    startup: ready,
    async pick(source, guard) { guard(); if (started) return rawFiles.pick(source, guard); await ready(); guard(); return rawFiles.pick(source, guard); },
    async open(attachment, bytes, guard, onDisposed) { guard(); await ready(); guard(); return rawFiles.open(attachment, bytes, guard, onDisposed); },
    // Preview preparation already passed startup. Preserve the explicit browser activation here.
    handoff: (file, guard) => { guard(); return rawFiles.handoff(file, guard); },
  };
  const parentRevision = (journal: MaintenanceDemoStore, bookId: string, entryId: string) => {
    const snapshot = journal.inspect(), book = snapshot.books.find(b => b.id === bookId), entry = snapshot.entries.find(e => e.id === entryId && e.bookId === bookId);
    return book && entry ? `${book.revision}:${entry.revision}` : '';
  };
  return {
    files,
    sourceKey(source: object | null) { if (!source) return 0; let key = sourceKeys.get(source); if (!key) { key = ++sourceCounter; sourceKeys.set(source, key); } return key; },
    demo(journal: MaintenanceDemoStore) {
      let store = demos.get(journal);
      if (!store) {
        store = createMaintenanceAttachmentsDemoStore(journal, { files, digest: sha256, newId: randomUUID, now: () => new Date().toISOString() }); demos.set(journal, store);
        unsubscriptions.push(journal.subscribe(() => {
          for (const entry of entries.values()) if (entry.journal === journal) {
            const next = parentRevision(journal, entry.controller.bookId, entry.controller.entryId);
            if (!next) entry.controller.retire(true);
            else if (next !== entry.revision) entry.controller.invalidateView();
            entry.revision = next;
          }
        }));
      }
      return store;
    },
    session(scope: string, owner: string, bookId: string, entryId: string, binding: Binding, journal: MaintenanceDemoStore | null) {
      const key = JSON.stringify([scope, owner, bookId, entryId]); let entry = entries.get(key);
      if (!entry) {
        const controller = createMaintenanceAttachmentsSession(owner, bookId, entryId, () => {
          const current = entries.get(key); if (!current?.binding.mounted) throw changed(); return current.binding.io();
        }); controller.setActive(active);
        entry = { owner, scope, controller, binding, journal, revision: journal ? parentRevision(journal, bookId, entryId) : '' }; entries.set(key, entry);
      }
      entry.binding = binding; return entry.controller;
    },
    retire() { for (const entry of entries.values()) entry.controller.retire(); },
    detach(binding: Binding) { binding.unmount(); for (const entry of entries.values()) if (entry.binding === binding) entry.controller.retire(); },
    erase(owner: string) {
      for (const entry of entries.values()) if (entry.owner === owner) entry.controller.retire(true);
      for (const demo of demos.values()) demo.eraseOwner(owner);
    },
    invalidate(scope: string, owner: string, bookId: string, entryId?: string) {
      for (const entry of entries.values()) if (entry.scope === scope && entry.owner === owner && entry.controller.bookId === bookId && (!entryId || entry.controller.entryId === entryId)) entry.controller.retire(true);
    },
    setActive(next: boolean) { active = next; for (const entry of entries.values()) entry.controller.setActive(next); },
    dispose() { for (const entry of entries.values()) entry.controller.retire(true); entries.clear(); unsubscriptions.forEach(fn => fn()); for (const demo of demos.values()) demo.dispose(); demos.clear(); },
  };
}
const Lifetime = createContext<ReturnType<typeof createLifetime> | null>(null);
export interface MaintenanceAttachmentsContextValue {
  session(bookId: string, entryId: string): MaintenanceAttachmentsSession;
  sessionKey: string;
  /** Call only after confirmed canonical parent removal. It performs no remote mutation. */
  invalidateParent(bookId: string, entryId?: string): void;
}
const Context = createContext<MaintenanceAttachmentsContextValue | null>(null);

/** Under ClubProvider, outside the journal's keyed account session. No additional auth subscription. */
export function MaintenanceAttachmentsLifetimeProvider({ children }: { children: React.ReactNode }) {
  const [lifetime] = useState(createLifetime), { isDemo } = useClub();
  const demo = useContext(DemoHomeSafeLifetime), live = useContext(LiveHomeSafeLifetime), source = isDemo ? demo : live;
  useLayoutEffect(() => {
    void lifetime.files.startup().catch(() => {});
    const retire = source?.subscribeIdentity(() => lifetime.retire()), erase = source?.onErase(owner => lifetime.erase(owner));
    return () => { retire?.(); erase?.(); lifetime.retire(); };
  }, [source, lifetime]);
  useLayoutEffect(() => {
    const change = AppState.addEventListener('change', value => lifetime.setActive(value === 'active'));
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => lifetime.setActive(false)) : undefined;
    const focus = Platform.OS === 'android' ? AppState.addEventListener('focus', () => lifetime.setActive(AppState.currentState === 'active')) : undefined;
    return () => { change?.remove(); blur?.remove(); focus?.remove(); };
  }, [lifetime]);
  useLayoutEffect(() => () => lifetime.dispose(), [lifetime]);
  return <Lifetime.Provider value={lifetime}>{children}</Lifetime.Provider>;
}

export function MaintenanceAttachmentsProvider({ children }: { children: React.ReactNode }) {
  const lifetime = useContext(Lifetime); if (!lifetime) throw new Error('Receipts need their private lifetime provider.');
  const club = useClub(), journal = useBikeMaintenance(), canonical = useContext(BikeMaintenanceDemoContext);
  const demo = useContext(DemoHomeSafeLifetime), live = useContext(LiveHomeSafeLifetime), source = club.isDemo ? demo : live;
  const latest = useRef({ club, journal, source, demo, live });
  useLayoutEffect(() => { latest.current = { club, journal, source, demo, live }; }, [club, journal, source, demo, live]);
  const subscribe = useCallback((fn: () => void) => source?.subscribeIdentity(fn) ?? (() => {}), [source]);
  const revision = useCallback(() => source?.identityRevision() ?? -1, [source]);
  const generation = useSyncExternalStore(subscribe, revision, revision);
  const store = useMemo(() => club.isDemo && canonical ? lifetime.demo(canonical) : null, [club.isDemo, canonical, lifetime]);
  const scope = `${club.isDemo ? 'demo' : 'live'}:${SUPABASE_URL}:${lifetime.sourceKey(source)}:${club.isDemo ? lifetime.sourceKey(canonical) : 0}`;
  const owner = club.me?.id ?? '';
  const binding = useMemo<Binding>(() => createBinding(() => ({ files: lifetime.files, digest: sha256, newId: randomUUID,
    begin(local) {
      const started = latest.current, identity = started.source?.captureIdentity(), capturedJournal = started.journal.capture();
      const actor = started.club.me?.id;
      const sourceNow = () => {
        const now = latest.current;
        return { member: now.club.isDemo ? now.demo?.currentMember(now.club.me) ?? null : now.live?.currentRecipient(now.club.me ?? undefined) ?? null, bikes: now.club.data.bikes };
      };
      const guard = () => {
        local?.();
        if (!binding.mounted || !actor || actor !== owner || latest.current.source !== started.source || latest.current.club.isDemo !== started.club.isDemo
          || latest.current.club.me?.id !== actor || !identity?.() || !capturedJournal()) throw changed();
      };
      guard(); const current = () => { try { guard(); return true; } catch { return false; } };
      const api = started.club.isDemo ? store?.api(() => ({ me: sourceNow().member, bikes: sourceNow().bikes }), guard)
        : createMaintenanceAttachmentsLiveApi({ url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY, auth: supabase().auth, files: lifetime.files }, actor!, current);
      if (!api) throw changed();
      const parent = started.club.isDemo ? canonical?.api(() => ({ me: sourceNow().member, bikes: sourceNow().bikes }), guard)
        : createMaintenanceApi((name, args) => maintenanceRpc({ auth: supabase().auth,
          transport: (token, valid) => maintenanceTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, token, valid) }, actor!, current, name, args), actor!);
      if (!parent) throw changed();
      return { guard, api, journal: parent, source: sourceNow };
    },
  })), [lifetime, owner, store, canonical]);
  useLayoutEffect(() => { binding.mount(); return () => lifetime.detach(binding); }, [lifetime, binding]);
  const session = useCallback((bookId: string, entryId: string) => lifetime.session(scope, owner, bookId, entryId, binding, canonical), [lifetime, scope, owner, binding, canonical]);
  const invalidateParent = useCallback((bookId: string, entryId?: string) => lifetime.invalidate(scope, owner, bookId, entryId), [lifetime, scope, owner]);
  const value = useMemo(() => ({ session, invalidateParent, sessionKey: `${scope}:${owner}:${generation}:${journal.sessionKey}` }), [session, invalidateParent, scope, owner, generation, journal.sessionKey]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useMaintenanceAttachments() {
  const value = useContext(Context); if (!value) throw new Error('Receipts need their private provider.'); return value;
}
