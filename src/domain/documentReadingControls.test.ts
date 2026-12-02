import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentReadingControls } from './documentReadingControls';
import { planningClub, who } from './planning.testkit';
import type { ClubDocument, DocumentVersion } from './types';

test('fresh v2 document data drives signing, publisher counts and the complete version history together', () => {
  const doc: ClubDocument = { id: 'doc', chapterId: null, kind: 'policy', title: 'Ride policy', asksSignOff: true,
    reviewMonths: 12, reviewedOn: null, createdBy: null, createdAt: '2026-01-01T00:00:00Z' };
  const version = (n: number, commencesOn: string): DocumentVersion => ({ id: `v${n}`, documentId: doc.id, number: n,
    label: `v${n}`, body: `Text ${n}`, whatChanged: '', freshSignOff: true, approvingBody: 'nec', approvedOn: '2026-01-01',
    commencesOn, publishedBy: null, publishedAt: '2026-01-01T00:00:00Z' });
  const v1 = version(1, '2026-01-01'); const v2 = version(2, '2026-06-01'); const v3 = version(3, '2027-01-01');
  const cached = planningClub({ documents: [doc], documentVersions: [v1],
    documentSignoffs: [{ documentId: doc.id, versionId: v1.id, memberId: 'rider', signedAt: '2026-02-01T00:00:00Z' }] });
  const me = who(cached, 'rider');
  const stale = documentReadingControls(me, doc, v1, cached, '2026-12-02');
  assert.equal(stale.signoff.status, 'signed');
  const fresh = { ...cached, documentVersions: [v1, v2, v3] };
  const controls = documentReadingControls(me, doc, v2, fresh, '2026-12-02');
  assert.equal(controls.signoff.status, 'unsigned', 'fresh v2 requires its own sign-off');
  assert.equal(controls.signoff.mine, undefined, 'v1 sign-off is not shown as a v2 signature');
  assert.equal(controls.publisher.currentVersionId, 'v2');
  assert.equal(controls.publisher.signed, 0);
  assert.equal(controls.publisher.due, '2027-06-01');
  assert.deepEqual(controls.versions.map(row => [row.version.id, row.state]), [['v3', 'upcoming'], ['v2', 'in_force'], ['v1', 'superseded']]);
  const signed = documentReadingControls(me, doc, v2, { ...fresh, documentSignoffs: [
    { documentId: doc.id, versionId: v2.id, memberId: me.id, signedAt: '2026-12-02T01:00:00Z' },
  ] }, '2026-12-02');
  assert.equal(signed.signoff.mine?.versionId, 'v2');
  assert.equal(signed.publisher.signed, 1);
});
