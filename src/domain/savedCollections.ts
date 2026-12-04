import { isBookmarkKind, type BookmarkRef } from './memberBookmarks';

export type SavedCollection = { id: string; name: string; revision: number };
export type SavedCollectionLink = BookmarkRef & { collectionId: string };
export type SavedCollectionIndex = {
  collections: SavedCollection[];
  links: SavedCollectionLink[];
  refs: (BookmarkRef & { instanceId: string })[];
};
export type SavedCollectionReply = { requestId: string; collectionId: string; outcome: 'applied' | 'unconfirmed' };

type CommandIds = { requestId: string; collectionId: string };

export type SavedCollectionCommand = CommandIds & (
  | { op: 'create'; name: string }
  | { op: 'rename'; name: string; expectedRevision: number }
  | { op: 'delete'; expectedRevision: number }
  | { op: 'setItem'; expectedRevision: number; ref: BookmarkRef; present: boolean; instanceId: string | null }
);

export interface SavedCollectionsApi {
  index(): Promise<SavedCollectionIndex>;
  apply(command: SavedCollectionCommand): Promise<SavedCollectionReply>;
  check(command: SavedCollectionCommand): Promise<SavedCollectionReply>;
}

const refusalCodes = [
  'D08_BAD_COMMAND', 'D08_ACCOUNT', 'D08_NAME', 'D08_NAME_TAKEN', 'D08_NO_COLLECTION',
  'D08_STALE', 'D08_NO_ITEM', 'D08_KEY_REUSED', 'D08_REV_LIMIT',
] as const;
export type SavedCollectionRefusalCode = typeof refusalCodes[number];
export type SavedCollectionFailure = {
  kind: 'local-invalid' | 'first-refusal' | 'inconclusive' | 'retired';
  code?: SavedCollectionRefusalCode;
};

export const SAVED_COLLECTION_REVISION_MAX = 2_147_483_647;

/** The demo supplies the same raw refusal shape as the SQL adapter. */
export class SavedCollectionRefusal extends Error {
  readonly code = 'P0001';

  constructor(message: SavedCollectionRefusalCode) {
    super(message);
    this.name = 'SavedCollectionRefusal';
  }
}

/** Call with first only when the key has no earlier uncertain dispatch. */
export function classifySavedCollectionFailure(
  attempt: 'first' | 'check' | 'retry',
  raw: unknown,
): SavedCollectionFailure {
  if (typeof raw === 'object' && raw !== null && 'code' in raw && raw.code === 'P0001' && 'message' in raw) {
    const code = refusalCodes.find(value => value === raw.message);
    if (code) return { kind: attempt === 'first' ? 'first-refusal' : 'inconclusive', code };
  }
  return { kind: 'inconclusive' };
}

export function isSavedCollectionUuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function isScalarString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (code >= 0xd800 && code <= 0xdfff) return false;
  }
  return true;
}

export function cleanCollectionName(raw: string): string {
  if (!isScalarString(raw)) throw new SavedCollectionRefusal('D08_BAD_COMMAND');
  const name = raw.trim(); // Matches private.trim_like_app.
  const characters = [...name];
  if (!characters.length || characters.length > 60 || characters.some(ch => {
    const code = ch.codePointAt(0)!;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029;
  })) throw new SavedCollectionRefusal('D08_NAME');
  return name;
}

export function compareSavedCollections(a: Pick<SavedCollection, 'name' | 'id'>, b: Pick<SavedCollection, 'name' | 'id'>): number {
  const left = [...a.name], right = [...b.name];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const order = left[i].codePointAt(0)! - right[i].codePointAt(0)!;
    if (order) return order;
  }
  return left.length - right.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function exactObject(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Reflect.ownKeys(value).length === fields.length && fields.every(field => {
      const desc = Object.getOwnPropertyDescriptor(value, field);
      return desc?.enumerable && 'value' in desc;
    });
}

const idFields = ['op', 'requestId', 'collectionId'];
const commandFields = {
  create: [...idFields, 'name'],
  rename: [...idFields, 'expectedRevision', 'name'],
  delete: [...idFields, 'expectedRevision'],
  setItem: [...idFields, 'expectedRevision', 'ref', 'present', 'instanceId'],
};

function requireCommand(condition: unknown): asserts condition {
  if (!condition) throw new SavedCollectionRefusal('D08_BAD_COMMAND');
}

function parseCommand(raw: unknown, mode: 'live' | 'demo'): SavedCollectionCommand {
  requireCommand(typeof raw === 'object' && raw !== null);
  const op: unknown = Object.getOwnPropertyDescriptor(raw, 'op')?.value;
  requireCommand(op === 'create' || op === 'rename' || op === 'delete' || op === 'setItem');
  requireCommand(exactObject(raw, commandFields[op]));
  const { requestId, collectionId } = raw;
  requireCommand(isSavedCollectionUuid(requestId) && isSavedCollectionUuid(collectionId));
  const ids = { requestId, collectionId };

  if (op === 'create') {
    requireCommand(requestId === collectionId && typeof raw.name === 'string');
    return { op, ...ids, name: cleanCollectionName(raw.name) };
  }
  const { expectedRevision } = raw;
  requireCommand(typeof expectedRevision === 'number' && Number.isSafeInteger(expectedRevision) &&
    expectedRevision >= 1 && expectedRevision <= SAVED_COLLECTION_REVISION_MAX);
  const edit = { ...ids, expectedRevision };
  if (op === 'rename') {
    requireCommand(typeof raw.name === 'string');
    return { op, ...edit, name: cleanCollectionName(raw.name) };
  }
  if (op === 'delete') return { op, ...edit };

  const { ref, present, instanceId } = raw;
  requireCommand((present === true && isSavedCollectionUuid(instanceId)) || (present === false && instanceId === null));
  requireCommand(exactObject(ref, ['kind', 'targetId']));
  const { kind, targetId } = ref;
  requireCommand(isBookmarkKind(kind));
  if (mode === 'live') requireCommand(isSavedCollectionUuid(targetId));
  else requireCommand(isScalarString(targetId) && targetId.length > 0 && !targetId.includes('\0'));
  return { op, ...edit, ref: { kind, targetId }, present, instanceId };
}

export function encodeSavedCollectionCommand(raw: unknown, mode: 'live' | 'demo'): { command: SavedCollectionCommand; bytes: Uint8Array } {
  const command = parseCommand(raw, mode);
  const tokens = ['D08/1', command.op, command.requestId, command.collectionId];
  if (command.op !== 'create') tokens.push(String(command.expectedRevision));
  if (command.op === 'create' || command.op === 'rename') tokens.push(command.name);
  if (command.op === 'setItem') {
    tokens.push(command.ref.kind, command.ref.targetId, command.present ? '1' : '0', command.instanceId ?? '-');
  }

  const encoder = new TextEncoder();
  const framed = tokens.map(token => encoder.encode(token).length + ':' + token + ',').join('');
  return { command, bytes: encoder.encode(framed) };
}

export function decodeSavedCollectionReply(
  raw: unknown,
  command: CommandIds,
  attempt: 'apply' | 'check',
): SavedCollectionReply | null {
  if (!exactObject(raw, ['requestId', 'collectionId', 'outcome'])) return null;
  const { requestId, collectionId, outcome } = raw;
  if (!isSavedCollectionUuid(requestId) || !isSavedCollectionUuid(collectionId) ||
      requestId !== command.requestId || collectionId !== command.collectionId ||
      (outcome !== 'applied' && !(attempt === 'check' && outcome === 'unconfirmed'))) return null;
  return { requestId, collectionId, outcome };
}
