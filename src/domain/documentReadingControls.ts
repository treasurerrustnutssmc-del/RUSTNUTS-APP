import { askedToSignDocument, countingSignoff, inForce, reviewDueOn, reviewLine, signStatus, versionsOf, versionState } from './documents';
import type { ClubData, ClubDocument, DocumentVersion, Member } from './types';

/** Compute every reader control from the same authorised document snapshot as its body. */
export function documentReadingControls(me: Member | null, doc: ClubDocument, open: DocumentVersion, data: ClubData, today: string) {
  const asked = askedToSignDocument(doc, data);
  return {
    signoff: { status: me ? signStatus(me, doc, data, today) : 'none' as const,
      mine: me ? countingSignoff(me, doc, data, today) : undefined },
    publisher: { state: versionState(open, data, today), currentVersionId: inForce(doc, data, today)?.id,
      due: reviewDueOn(doc, data, today), review: reviewLine(doc, data, today), asked: asked.length,
      signed: asked.filter(member => signStatus(member, doc, data, today) === 'signed').length },
    versions: [...versionsOf(doc.id, data)].reverse().map(version => ({ version, state: versionState(version, data, today) })),
  };
}
export type DocumentReadingControls = ReturnType<typeof documentReadingControls>;
