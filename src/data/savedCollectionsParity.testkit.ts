import { createHash } from 'node:crypto';
import type { BookmarkRecord, BookmarkSources } from '../domain/memberBookmarks';
import type { SavedCollectionCommand } from '../domain/savedCollections';
import type { ClubData } from '../domain/types';
import { createSavedCollectionsDemo } from './savedCollectionsDemo';
import type { ParityCase } from './parityFixture.testkit';

const collectionId = 'd0820000-0000-0000-0000-000000000001';
const requestId = 'd0820000-0000-0000-0000-000000000002';
const instanceId = 'd0820000-0000-0000-0000-000000000003';
const targetId = 'd0820000-0000-0000-0000-000000000004';
const name = 'Sunday ride';
const create = { op: 'create', collectionId, requestId: collectionId, name } satisfies SavedCollectionCommand;

function command(c: ParityCase): SavedCollectionCommand {
  const expectedRevision = c.stale || c.sourceLost ? 2 : 1;
  switch (c.action) {
    case 'savedCollectionCreate':
      return { ...create, requestId, collectionId: requestId, name: c.duplicate ? '  Sunday ride  ' : name };
    case 'savedCollectionRename':
      return { op: 'rename', requestId, collectionId, expectedRevision, name: 'Road notes' };
    case 'savedCollectionAdd':
    case 'savedCollectionRemove': {
      const present = c.action === 'savedCollectionAdd';
      return { op: 'setItem', requestId, collectionId, expectedRevision, present, instanceId: present ? instanceId : null,
        ref: { kind: c.kind === 'message' ? 'message' : 'route', targetId } };
    }
    default: throw new Error('Unknown Saved collection parity action');
  }
}

function needsCollection(c: ParityCase) {
  return c.action !== 'savedCollectionIndex' && !c.missing && (c.action !== 'savedCollectionCreate' || c.duplicate);
}

export async function savedCollectionAnswer(c: ParityCase, data: ClubData): Promise<string | null> {
  const store = createSavedCollectionsDemo({ newId: () => instanceId,
    digest: async bytes => createHash('sha256').update(bytes).digest('hex') });
  const sources: BookmarkSources = {
    club: { ...data, routes: [{ ...data.routes![0], id: targetId, name: 'Collection route' }] },
    conversations: [{ id: 'family', kind: 'family', chapterId: null, rideId: null, committee: null,
      memberIds: [], pinnedMessageId: null, name: null, createdBy: null }],
    messages: [{ id: targetId, conversationId: 'family', authorId: 'gravel', body: 'Family plans',
      createdAt: '2026-01-02T00:00:00Z', removedAt: null, replyToId: null, media: [], reactions: [] }],
    blocks: [], reportedMessageIds: [],
  };
  const actor = c.as!;
  const records: BookmarkRecord[] = [{ memberId: actor, kind: c.kind === 'message' ? 'message' : 'route',
    targetId, savedAt: '2026-01-02T00:00:00Z' }];
  const bind = (ownerId: string) => store.bind({ ownerId, guard: () => {}, records: () => records,
    readSources: async () => {
      const member = data.members.find(m => m.id === ownerId)!;
      return { me: c.familyApproval && ownerId === actor ? { ...member, approval: 'approved' } : member, sources };
    } });
  const api = bind(actor);
  if (needsCollection(c)) await (c.foreign ? bind('spanner') : api).apply(create);
  if (c.sourceLost) {
    await api.apply({ ...command({ ...c, action: 'savedCollectionAdd', sourceLost: false }),
      requestId: 'd0820000-0000-0000-0000-000000000005' });
    sources.club = { ...sources.club, routes: [] };
  }
  try {
    if (c.action === 'savedCollectionIndex') await api.index();
    else await api.apply(command(c));
    return null;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'P0001') return error.message;
    throw error;
  }
}

type SqlContext = { id: (namespace: string, key: string) => string; q: (value: unknown) => string };

export function savedCollectionCaseSetup(c: ParityCase, { id, q }: SqlContext): string[] {
  const actor = id('m', c.as!);
  const setup: string[] = [];
  if (c.familyApproval) setup.push(`update public.members set approval='approved' where id=${actor};`);
  if (needsCollection(c)) {
    const owner = c.foreign ? id('m', 'spanner') : actor;
    setup.push(`insert into private.saved_collections(owner_id,id,name) values(${owner},${q(collectionId)},${q(name)});`);
  }
  if (c.action === 'savedCollectionAdd' || c.action === 'savedCollectionRemove') {
    const kind = c.kind === 'message' ? 'message' : 'route';
    setup.push(kind === 'route'
      ? `insert into public.routes(id,name,gpx) values(${q(targetId)},'Collection route','<gpx/>');`
      : `insert into public.messages(id,conversation_id,author_id,body) select ${q(targetId)},id,${id('m', 'gravel')},'Family plans' from public.conversations where kind='family';`);
    setup.push(`insert into public.member_saved_items(member_id,kind,target_id,instance_id) values(${actor},${q(kind)},${q(targetId)},${q(instanceId)});`);
    if (c.sourceLost) setup.push(
      `insert into private.saved_collection_items values(${actor},${q(collectionId)},${q(kind)},${q(targetId)});`,
      `update private.saved_collections set revision=2 where owner_id=${actor} and id=${q(collectionId)};`,
      `delete from public.routes where id=${q(targetId)};`);
  }
  return setup;
}

export function savedCollectionCaseCall(c: ParityCase, { q }: Pick<SqlContext, 'q'>) {
  return c.action === 'savedCollectionIndex' ? 'public.member_saved_collections()'
    : `public.apply_saved_collection(${q(JSON.stringify(command(c)))}::jsonb)`;
}
