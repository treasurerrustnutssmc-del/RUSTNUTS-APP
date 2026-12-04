import React, { createContext, useContext, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { ClubData } from '../../domain/types';
import { createClubAssetDemo, type ClubAssetDemoIO } from './clubAssetDemo';
import { createAssetSession, unavailable, type AssetClock } from './clubAssetSession';
import type { Mode } from './clubAssetContract';

export function assetAuthorityKey(data: ClubData) {
  return JSON.stringify([data.members.map(m => [m.id, m.approval, m.status, m.roadName, m.fullName]),
    data.positions.map(p => [p.id,p.memberId,p.chapterId,p.role,p.startedOn,p.endedOn,p.actingUntil,p.covers]), data.busKm]);
}
function createRevision() {
  let generation = 0;
  const listeners = new Set<() => void>();
  const retire = () => { generation++; for (const fn of listeners) fn(); };
  return {
    revision: () => generation,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    retire,
  };
}
export function createAssetSource() {
  const changes = createRevision();
  let signature = '';
  return {
    ...changes,
    publish(data: ClubData) {
      const next = assetAuthorityKey(data);
      if (signature !== next) { signature = next; changes.retire(); }
    },
  };
}
export const ClubAssetSource = createContext<{
  read(): ClubData; trusted(): boolean; revision?(): number; subscribe?(fn: () => void): () => void;
  blocks?(fallback: { blockerId: string; blockedId: string }[]): { blockerId: string; blockedId: string }[];
  token?(): string | null;
} | null>(null);
const systemClock: AssetClock = {
  now: () => performance.now(), at: () => new Date().toISOString(),
  schedule(fn, delay) { const timer = setTimeout(fn, delay); return () => clearTimeout(timer); },
};
export function createClubAssetsHub(clock: AssetClock = systemClock, newId = randomUUID) {
  const sessions = { live: new Map<string, ReturnType<typeof createAssetSession>>(), demo: new Map<string, ReturnType<typeof createAssetSession>>() };
  const erased = { live: new Set<string>(), demo: new Set<string>() };
  const erasures = { live: createRevision(), demo: createRevision() };
  let readDemo: ClubAssetDemoIO['rawContext'] | null = null;
  const store = createClubAssetDemo({ now: clock.at, newId, rawContext: () => readDemo ? readDemo() : unavailable(),
    digest: async bytes => bytesToHex(sha256(bytes)) });
  return { clock, newId, store, erasures,
    bindDemo(read: ClubAssetDemoIO['rawContext']) { readDemo = read; return () => { if (readDemo === read) readDemo = null; }; },
    erased: (mode: Mode, id: string) => erased[mode].has(id),
    session(mode: Mode, id: string) {
      if (erased[mode].has(id)) return unavailable();
      let session = sessions[mode].get(id);
      if (!session) { session = createAssetSession(mode, newId); sessions[mode].set(id, session); }
      return session;
    },
    erase(mode: Mode, id: string) {
      const first = !erased[mode].has(id);
      erased[mode].add(id);
      sessions[mode].get(id)?.dispose(); sessions[mode].delete(id);
      for (const session of sessions[mode].values()) session.forgetTarget(id);
      // Live DTO labels carry no member IDs. Every traversal in this mode must retire its old projection.
      if (first) erasures[mode].retire();
      if (mode === 'demo') store.eraseAccount(id);
    },
  };
}
export const ClubAssetsHub = createContext<ReturnType<typeof createClubAssetsHub> | null>(null);
export function ClubAssetsHubProvider({ children, hub }: React.PropsWithChildren<{ hub?: ReturnType<typeof createClubAssetsHub> }>) {
  const [owned] = useState(() => hub ?? createClubAssetsHub());
  return <ClubAssetsHub.Provider value={owned}>{children}</ClubAssetsHub.Provider>;
}
export function useClubAssetsHub() { return useContext(ClubAssetsHub); }
