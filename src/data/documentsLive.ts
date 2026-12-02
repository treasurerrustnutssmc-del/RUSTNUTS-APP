// The live database's club_documents() read (snake_case JSON) as the app's document library.
// Versions come without their text; the bodies loaded so far (by version id) are put back in.

import type { ApprovingBody, ClubData, DocumentKind, Member } from '../domain/types';
import { markReviewedProblem, signDocumentProblem } from '../domain/documents';
import { NotAllowedError } from './clubContext';

export interface DocumentsJson {
  documents: {
    id: string; chapter_id: string | null; kind: DocumentKind; title: string; asks_sign_off: boolean; review_months: number | null;
    reviewed_on: string | null; created_by: string | null; created_at: string;
  }[];
  versions: {
    id: string; document_id: string; number: number; label: string; what_changed: string; fresh_sign_off: boolean;
    approving_body: ApprovingBody | null; approved_on: string | null; commences_on: string | null; published_by: string | null;
    published_at: string;
  }[];
  signoffs: { version_id: string; document_id: string; member_id: string; signed_at: string }[];
}

type DocumentData = Pick<ClubData, 'documents' | 'documentVersions' | 'documentSignoffs'>;

const instant = (ts: string) => new Date(ts).toISOString();
const list = <T>(v: T[] | unknown): T[] => (Array.isArray(v) ? v : []);

/** Null (not loaded, or the database doesn't have the library yet) maps to an empty library. */
export function toDocuments(json: DocumentsJson | null, bodies: Record<string, string>): DocumentData {
  return {
    documents: list<DocumentsJson['documents'][number]>(json?.documents).map((d) => ({
      id: d.id, chapterId: d.chapter_id, kind: d.kind, title: d.title, asksSignOff: d.asks_sign_off, reviewMonths: d.review_months,
      reviewedOn: d.reviewed_on, createdBy: d.created_by, createdAt: instant(d.created_at),
    })),
    documentVersions: list<DocumentsJson['versions'][number]>(json?.versions).map((v) => ({
      id: v.id, documentId: v.document_id, number: v.number, label: v.label, body: bodies[v.id] ?? null, whatChanged: v.what_changed,
      freshSignOff: v.fresh_sign_off, approvingBody: v.approving_body, approvedOn: v.approved_on, commencesOn: v.commences_on,
      publishedBy: v.published_by, publishedAt: instant(v.published_at),
    })),
    documentSignoffs: list<DocumentsJson['signoffs'][number]>(json?.signoffs).map((s) => ({
      versionId: s.version_id, documentId: s.document_id, memberId: s.member_id, signedAt: instant(s.signed_at),
    })),
  };
}

/** Texts loaded this session, by version id. A version never changes, so they stay good. */
export const loadedBodies: Record<string, string> = {};

/** A Saved reader can have newer metadata than the provider; actions check the current library too. */
export async function currentDocumentActionProblem(action: 'sign' | 'review', me: Member | null, targetId: string,
  data: ClubData, today: string, read: () => Promise<DocumentsJson | null>): Promise<string | null> {
  const current = { ...data, ...toDocuments(await read(), {}) };
  return action === 'sign' ? signDocumentProblem(me, targetId, current, today) : markReviewedProblem(me, targetId, current, today);
}

/** An awaited preflight must never lend the initiating member's intent to a later auth session. */
export async function runOwnedDocumentAction(memberId: string | null, currentOwner: () => { userId: string | null; generation: number },
  preflight: () => Promise<string | null>, write: () => Promise<void>): Promise<void> {
  const owner = currentOwner();
  const assertOwner = () => {
    const current = currentOwner();
    if (!memberId || owner.userId !== memberId || current.userId !== owner.userId || current.generation !== owner.generation) {
      throw new NotAllowedError('Your account changed. Open this document again.');
    }
  };
  assertOwner();
  const problem = await preflight();
  assertOwner();
  if (problem) throw new NotAllowedError(problem);
  await write(); // No await between the ownership check and dispatch.
}
