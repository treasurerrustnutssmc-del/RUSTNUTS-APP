import { createContext } from 'react';
import { ALBUM_MAX_FILES, AlbumContentChanged, albumDisplayCredit } from '../domain/albumExport';
import type { ClubData } from '../domain/types';

type LocalRows = Pick<ClubData, 'rides' | 'members'> & Partial<Pick<ClubData,'positions'|'ridePlans'>>;
export interface AlbumLocalCredits {
  watchCredits(ids: readonly string[]): void;
  retainCredits(ids: readonly string[]): void;
  watchOriginal(authorId: string | null): void;
  watchArchiveActor?(id:string):void;
  watchArchiveRide?(id:string|null):void;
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
  let generation = 0, forgotten = 0, archiveEpoch=0, publishedChange=false;
  const listeners=new Set<()=>void>();
  const present = new Map<string, number>(), removed = new Map<string, number>();
  const archivePresent=new Map<string,number>(),archiveRemoved=new Map<string,number>();let archiveForgotten=0;
  const archiveChanged=(key:string)=>key.startsWith('ride/')?changed(key):archivePresent.get(key)??archiveRemoved.get(key)??archiveForgotten;
  const changed = (key: string) => present.get(key) ?? removed.get(key) ?? forgotten;

  function record<T extends { id: string }>(prefix: string, before: readonly T[], after: readonly T[], value: (row: T) => string | null, active=present, absent=removed) {
    if (before === after) return;
    const old = new Map(before.map(row => [row.id, value(row)]));
    for (const row of after) {
      const visible = value(row);
      if (visible === null) continue;
      const key = prefix + row.id;
      if (old.get(row.id) !== visible) { publishedChange=true; active.set(key, generation); absent.delete(key); }
      old.delete(row.id);
    }
    for (const [id, visible] of old) {
      if (visible === null) continue;
      const key = prefix + id;
      publishedChange=true; active.delete(key); absent.set(key, generation);
    }
  }
  function publish({ rides, members, positions, ridePlans }: LocalRows) {
    if (previous.rides === rides && previous.members === members && previous.positions===positions && previous.ridePlans===ridePlans) return;
    generation++;publishedChange=false;
    record('ride/', previous.rides, rides, ride => JSON.stringify([ride.title, ride.startsAt]));
    record('credit/', previous.members, members, member => member.approval === 'approved' ? albumDisplayCredit(member) : null);
    record('member/', previous.members, members, m=>JSON.stringify([m.approval,m.status]),archivePresent,archiveRemoved);
    if(previous.positions!==positions && JSON.stringify(previous.positions??[])!==JSON.stringify(positions??[])){publishedChange=true;archivePresent.set('positions',generation);}
    record('plan/', (previous.ridePlans??[]).map(p=>({id:p.rideId,plan:p})),(ridePlans??[]).map(p=>({id:p.rideId,plan:p})),r=>JSON.stringify(r.plan),archivePresent,archiveRemoved);
    while(archiveRemoved.size>ALBUM_MAX_FILES){
      const oldest=archiveRemoved.keys().next().value!;archiveForgotten=archiveRemoved.get(oldest)!;archiveRemoved.delete(oldest);
    }
    previous = { rides, members, positions, ridePlans };
    if (publishedChange) {
      archiveEpoch++;
      for (const notify of listeners) notify();
    }
    // Bound history for missing keys. If a watched key's history is forgotten, require a fresh capture.
    while (removed.size > ALBUM_MAX_FILES) {
      const oldest = removed.keys().next().value!;
      forgotten = removed.get(oldest)!; removed.delete(oldest);
    }
  }
  publish(initial);
  function capture(rideId: string | null): SourceFacts {
    const rideKey = rideId === null ? null : 'ride/' + rideId, began = generation;
    let creditKeys: string[] = [], creditGeneration = began, checked = -1;
    let retainedKeys: string[] = [];
    const originals = new Map<string, number>();
    const archiveKeys=new Set<string>();
    const watchArchive=(key:string)=>{archiveKeys.add(key);if(archiveChanged(key)>began)throw new AlbumContentChanged();};
    function guard() {
      if (checked === generation) return;
      if ((rideKey !== null && changed(rideKey) > began) || creditKeys.some(key => changed(key) > creditGeneration)) throw new AlbumContentChanged();
      for(const key of archiveKeys)if(archiveChanged(key)>began)throw new AlbumContentChanged();
      for (const [key, since] of originals) if (changed(key) > since) throw new AlbumContentChanged();
      checked = generation;
    }
    return {
      guard,
      watchArchiveActor(id){watchArchive('member/'+id);watchArchive('positions');},
      watchArchiveRide(id){if(id!==null){watchArchive('ride/'+id);watchArchive('plan/'+id);}},
      watchCredits(ids) {
        guard();
        if (ids.length > ALBUM_MAX_FILES) throw new AlbumContentChanged();
        creditKeys = [...retainedKeys, ...ids.map(id => 'credit/' + id)];
        creditGeneration = generation;
      },
      retainCredits(ids) {
        guard();
        if (ids.length > 2 * ALBUM_MAX_FILES) throw new AlbumContentChanged();
        retainedKeys = ids.map(id => 'credit/' + id);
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
        return () => { listeners.delete(notify); };
      },
    }),
  };
}
