import { createContext } from 'react';
import { ALBUM_MAX_FILES, AlbumContentChanged, albumDisplayCredit } from '../domain/albumExport';
import type { ClubData } from '../domain/types';

type LocalRows = Pick<ClubData, 'rides' | 'members'> & Partial<Pick<ClubData, 'positions' | 'ridePlans'>>;
export interface AlbumLocalCredits {
  watchCredits(ids: readonly string[]): void;
  retainCredits(ids: readonly string[]): void;
  watchOriginal(authorId: string | null): void;
  watchArchiveContent?(): void;
}

type SourceFacts = { guard(): void } & AlbumLocalCredits;

/** ClubProviders publish accepted rows. Chat can only capture and check their revisions. */
type CaptureLocalContent = ((rideId: string | null) => SourceFacts) & {
  archiveSnapshot?: () => number;
  subscribeArchive?: (notify: () => void) => () => void;
};
export const AlbumExportLocalContent = createContext<CaptureLocalContent | null>(null);

export const emptyArchivePublications = {
  subscribeArchive: (_listener: () => void) => () => {},
  archiveSnapshot: () => 0,
};

export function createAlbumExportLocalContent(initial: LocalRows) {
  let previous: LocalRows = { rides: [], members: [] };
  let generation = 0,
    forgotten = 0,
    archiveEpoch = 0,
    publishedChange = false;
  const listeners = new Set<() => void>();
  const present = new Map<string, number>(),
    removed = new Map<string, number>();
  const changed = (key: string) => present.get(key) ?? removed.get(key) ?? forgotten;

  function record<T extends { id: string }>(
    prefix: string,
    before: readonly T[],
    after: readonly T[],
    value: (row: T) => string | null,
    remember = true,
  ) {
    if (before === after) return;
    const old = new Map(before.map((row) => [row.id, value(row)]));
    for (const row of after) {
      const visible = value(row);
      if (visible === null) continue;
      const key = prefix + row.id;
      if (old.get(row.id) !== visible) {
        publishedChange = true;
        if (remember) {
          present.set(key, generation);
          removed.delete(key);
        }
      }
      old.delete(row.id);
    }
    for (const [id, visible] of old) {
      if (visible === null) continue;
      const key = prefix + id;
      publishedChange = true;
      if (remember) {
        present.delete(key);
        removed.set(key, generation);
      }
    }
  }
  function publish({ rides, members, positions, ridePlans }: LocalRows) {
    if (
      previous.rides === rides &&
      previous.members === members &&
      previous.positions === positions &&
      previous.ridePlans === ridePlans
    )
      return;
    generation++;
    publishedChange = false;
    record('ride/', previous.rides, rides, (ride) => JSON.stringify([ride.title, ride.startsAt]));
    record('credit/', previous.members, members, (member) =>
      member.approval === 'approved' ? albumDisplayCredit(member) : null,
    );
    record('member/', previous.members, members, (m) => JSON.stringify([m.approval, m.status]), false);
    if (
      previous.positions !== positions &&
      JSON.stringify(previous.positions ?? []) !== JSON.stringify(positions ?? [])
    )
      publishedChange = true;
    record(
      'plan/',
      (previous.ridePlans ?? []).map((p) => ({ id: p.rideId, plan: p })),
      (ridePlans ?? []).map((p) => ({ id: p.rideId, plan: p })),
      (r) => JSON.stringify(r.plan),
      false,
    );
    previous = { rides, members, positions, ridePlans };
    if (publishedChange) {
      archiveEpoch++;
      for (const notify of listeners) notify();
    }
    // Bound history for missing keys. If a watched key's history is forgotten, require a fresh capture.
    while (removed.size > ALBUM_MAX_FILES) {
      const oldest = removed.keys().next().value!;
      forgotten = removed.get(oldest)!;
      removed.delete(oldest);
    }
  }
  publish(initial);
  function capture(rideId: string | null): SourceFacts {
    const rideKey = rideId === null ? null : 'ride/' + rideId,
      began = generation;
    let creditKeys: string[] = [],
      creditGeneration = began,
      checked = -1;
    let retainedKeys: string[] = [];
    const originals = new Map<string, number>();
    const openedArchiveEpoch = archiveEpoch;
    let observesArchive = false;
    function guard() {
      if (observesArchive && openedArchiveEpoch !== archiveEpoch) throw new AlbumContentChanged();
      if (checked === generation) return;
      if (
        (rideKey !== null && changed(rideKey) > began) ||
        creditKeys.some((key) => changed(key) > creditGeneration)
      )
        throw new AlbumContentChanged();
      for (const [key, since] of originals) if (changed(key) > since) throw new AlbumContentChanged();
      checked = generation;
    }
    return {
      guard,
      watchArchiveContent() {
        observesArchive = true;
        guard();
      },
      watchCredits(ids) {
        guard();
        if (ids.length > ALBUM_MAX_FILES) throw new AlbumContentChanged();
        creditKeys = [...retainedKeys, ...ids.map((id) => 'credit/' + id)];
        creditGeneration = generation;
      },
      retainCredits(ids) {
        guard();
        if (ids.length > 2 * ALBUM_MAX_FILES) throw new AlbumContentChanged();
        retainedKeys = ids.map((id) => 'credit/' + id);
        creditKeys = retainedKeys;
        creditGeneration = generation;
      },
      watchOriginal(authorId) {
        if (authorId === null) return;
        const key = 'credit/' + authorId;
        if (originals.has(key)) return;
        if (originals.size >= ALBUM_MAX_FILES) throw new AlbumContentChanged();
        originals.set(key, generation);
      },
    };
  }
  return {
    publish,
    capture: Object.assign(capture, {
      archiveSnapshot: () => archiveEpoch,
      subscribeArchive(notify: () => void) {
        listeners.add(notify);
        return () => {
          listeners.delete(notify);
        };
      },
    }),
  };
}
