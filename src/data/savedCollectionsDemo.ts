import { approvalProblem } from '../domain/chat';
import { bookmarkKey, bookmarkTarget, type BookmarkRecord, type BookmarkRef, type BookmarkSources } from '../domain/memberBookmarks';
import {
  compareSavedCollections,
  encodeSavedCollectionCommand,
  isSavedCollectionUuid,
  SAVED_COLLECTION_REVISION_MAX,
  SavedCollectionRefusal,
  type SavedCollection,
  type SavedCollectionCommand,
  type SavedCollectionIndex,
  type SavedCollectionReply,
  type SavedCollectionsApi,
} from '../domain/savedCollections';
import type { Member } from '../domain/types';

type SourceRead = { me: Member | null; sources: BookmarkSources };
type SavedCollectionsDemoBinding = {
  ownerId: string;
  guard: () => void;
  records: () => readonly BookmarkRecord[];
  readSources: (refs: BookmarkRef[]) => Promise<SourceRead>;
};
type OwnerCollections = {
  collections: Map<string, { collection: SavedCollection; links: Map<string, BookmarkRef> }>;
  receipts: Map<string, string>;
};
type SetItem = Extract<SavedCollectionCommand, { op: 'setItem' }>;

export function createSavedCollectionsDemo(options: {
  newId: () => string;
  digest: (canonical: Uint8Array) => Promise<string>;
}) {
  const owners = new Map<string, OwnerCollections>();
  const instances = new WeakMap<BookmarkRecord, string>();

  function instanceFor(record: BookmarkRecord): string {
    const existing = instances.get(record);
    if (existing) return existing;
    const id = options.newId();
    if (!isSavedCollectionUuid(id)) throw new Error('Invalid demo bookmark instance ID.');
    instances.set(record, id);
    return id;
  }

  function bind({ ownerId, guard, records, readSources }: SavedCollectionsDemoBinding): SavedCollectionsApi {
    const owner = owners.get(ownerId) ?? { collections: new Map(), receipts: new Map() };
    owners.set(ownerId, owner);

    function checkGuard() {
      guard();
      if (owners.get(ownerId) !== owner) {
        throw Object.assign(new Error('Saved collections binding retired.'), { kind: 'retired' as const });
      }
    }

    async function guarded<T>(read: () => Promise<T>): Promise<T> {
      checkGuard();
      try {
        return await read();
      } finally {
        checkGuard();
      }
    }

    function requireActor(me: Member | null) {
      checkGuard();
      if (me?.id !== ownerId || approvalProblem(me)) throw new SavedCollectionRefusal('D08_ACCOUNT');
    }

    function hasReceipt(requestId: string, digest: string) {
      const receipt = owner.receipts.get(requestId);
      if (receipt === undefined) return false;
      if (receipt !== digest) throw new SavedCollectionRefusal('D08_KEY_REUSED');
      return true;
    }

    function requireCollection(command: Exclude<SavedCollectionCommand, { op: 'create' }>) {
      const stored = owner.collections.get(command.collectionId);
      if (!stored) throw new SavedCollectionRefusal('D08_NO_COLLECTION');
      if (stored.collection.revision !== command.expectedRevision) throw new SavedCollectionRefusal('D08_STALE');
      return stored;
    }

    function requireInstance(command: SetItem) {
      const key = bookmarkKey(command.ref);
      const record = records().find(item => item.memberId === ownerId && bookmarkKey(item) === key);
      if (!record || instanceFor(record) !== command.instanceId) throw new SavedCollectionRefusal('D08_NO_ITEM');
    }

    function requireFreeName(name: string) {
      for (const { collection } of owner.collections.values()) {
        if (collection.name === name) throw new SavedCollectionRefusal('D08_NAME_TAKEN');
      }
    }

    function advance(collection: SavedCollection) {
      if (collection.revision >= SAVED_COLLECTION_REVISION_MAX) throw new SavedCollectionRefusal('D08_REV_LIMIT');
      collection.revision++;
    }

    function mutate(command: SavedCollectionCommand, source: SourceRead | null) {
      if (command.op === 'create') {
        requireFreeName(command.name);
        owner.collections.set(command.collectionId, {
          collection: { id: command.collectionId, name: command.name, revision: 1 },
          links: new Map(),
        });
        return;
      }

      const { collection, links } = requireCollection(command);
      switch (command.op) {
        case 'rename':
          if (collection.name === command.name) return;
          requireFreeName(command.name);
          advance(collection);
          collection.name = command.name;
          return;
        case 'delete':
          owner.collections.delete(command.collectionId);
          return;
        case 'setItem': {
          const key = bookmarkKey(command.ref);
          if (command.present) {
            requireInstance(command);
            if (!source || !bookmarkTarget(source.me, command.ref, source.sources)) {
              throw new SavedCollectionRefusal('D08_NO_ITEM');
            }
          }
          if (links.has(key) === command.present) return;
          advance(collection);
          if (command.present) links.set(key, command.ref);
          else links.delete(key);
        }
      }
    }

    async function run(raw: SavedCollectionCommand, checkOnly: boolean): Promise<SavedCollectionReply> {
      checkGuard();
      const { command, bytes } = encodeSavedCollectionCommand(raw, 'demo');
      const digest = await guarded(() => options.digest(bytes));
      if (!/^[a-f0-9]{64}$/.test(digest) || digest.length !== 64) throw new Error('Invalid saved collection command digest.');

      const actor = await guarded(() => readSources([]));
      requireActor(actor.me);
      const { requestId, collectionId } = command;
      const applied = { requestId, collectionId, outcome: 'applied' } as const;
      if (hasReceipt(requestId, digest)) return applied;
      if (checkOnly) return { requestId, collectionId, outcome: 'unconfirmed' };

      let source = null;
      if (command.op === 'setItem' && command.present) {
        requireCollection(command);
        requireInstance(command);
        source = await guarded(() => readSources([{ ...command.ref }]));
        requireActor(source.me);
        // Another attempt may have committed during source preparation.
        if (hasReceipt(requestId, digest)) return applied;
      }

      // Check current revision and bookmark identity and commit the mutation and receipt together.
      mutate(command, source);
      owner.receipts.set(requestId, digest);
      return applied;
    }

    return {
      async index() {
        const { me } = await guarded(() => readSources([]));
        requireActor(me);
        const index: SavedCollectionIndex = { collections: [], links: [], refs: [] };
        for (const { collection, links } of owner.collections.values()) {
          index.collections.push({ ...collection });
          for (const ref of links.values()) index.links.push({ collectionId: collection.id, ...ref });
        }
        for (const record of records()) {
          if (record.memberId !== ownerId) continue;
          index.refs.push({ kind: record.kind, targetId: record.targetId, instanceId: instanceFor(record) });
        }
        index.collections.sort(compareSavedCollections);
        return index;
      },
      apply: command => run(command, false),
      check: command => run(command, true),
    };
  }

  return {
    bind,
    instanceFor,
    unbookmark(ownerId: string, ref: BookmarkRef) {
      const owner = owners.get(ownerId);
      if (!owner) return;
      const key = bookmarkKey(ref);
      for (const { links } of owner.collections.values()) links.delete(key);
    },
    eraseOwner(ownerId: string) {
      const owner = owners.get(ownerId);
      owner?.collections.clear();
      owner?.receipts.clear();
      owners.delete(ownerId);
    },
  };
}
