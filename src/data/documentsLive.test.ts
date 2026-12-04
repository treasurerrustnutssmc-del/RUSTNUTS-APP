import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentDocumentActionProblem, runOwnedDocumentAction, toDocuments, type DocumentsJson } from './documentsLive';
import { NOT_IN_FORCE, NOTHING_IN_FORCE, NO_VERSION, markReviewedProblem, signDocumentProblem } from '../domain/documents';
import { planningClub, who } from '../domain/planning.testkit';

test('reader actions use current library metadata when the provider still holds v1', async () => {
  const json: DocumentsJson = { documents: [{ id: 'doc', chapter_id: null, kind: 'policy', title: 'Ride policy', asks_sign_off: true,
    review_months: 12, reviewed_on: null, created_by: null, created_at: '2026-01-01T00:00:00Z' }],
  versions: [1, 2].map(number => ({ id: `v${number}`, document_id: 'doc', number, label: `v${number}`, what_changed: '', fresh_sign_off: true,
    approving_body: 'nec', approved_on: '2026-01-01', commences_on: number === 1 ? '2026-01-01' : '2026-06-01',
    published_by: null, published_at: '2026-01-01T00:00:00Z' })), signoffs: [] };
  const cached = planningClub(toDocuments({ ...json, versions: json.versions.slice(0, 1) }, {}));
  const me = who(cached, 'rider');
  assert.equal(signDocumentProblem(me, 'v2', cached, '2026-12-02'), NO_VERSION);
  assert.equal(await currentDocumentActionProblem('sign', me, 'v2', cached, '2026-12-02', async () => json), null);
  assert.equal(await currentDocumentActionProblem('sign', me, 'v1', cached, '2026-12-02', async () => json), NOT_IN_FORCE);
  assert.equal(await currentDocumentActionProblem('sign', me, 'v2', cached, '2026-12-02', async () => null), NO_VERSION,
    'a revoked library cannot fall back to cached metadata');
  await assert.rejects(currentDocumentActionProblem('sign', me, 'v2', cached, '2026-12-02', async () => { throw new Error('Offline'); }), /Offline/);
  const beforePublished = { ...cached, documentVersions: [] };
  const chair = who(cached, 'chair');
  assert.equal(markReviewedProblem(chair, 'doc', beforePublished, '2026-12-02'), NOTHING_IN_FORCE);
  assert.equal(await currentDocumentActionProblem('review', chair, 'doc', beforePublished, '2026-12-02', async () => json), null);
  assert.equal(await currentDocumentActionProblem('review', me, 'doc', beforePublished, '2026-12-02', async () => json), 'Only the NEC can do that.');
});

for (const action of ['sign', 'review'] as const) {
  test(`${action} cannot dispatch after an account change during its metadata preflight`, async () => {
    for (const returnsToInitiator of [false, true]) {
      let owner = { userId: 'account-a', generation: 1 };
      let finish!: (problem: string | null) => void;
      const writes: string[] = [];
      const result = runOwnedDocumentAction('account-a', () => owner,
        () => new Promise(resolve => { finish = resolve; }), async () => { writes.push(`${action}:${owner.userId}`); });
      owner = { userId: 'account-b', generation: 2 };
      if (returnsToInitiator) owner = { userId: 'account-a', generation: 3 };
      finish(null);
      await assert.rejects(result, /account changed/i);
      assert.deepEqual(writes, [], 'no mutation may borrow a later session, even after switching back');
    }
  });

  test(`${action} dispatches once for its unchanged account and keeps preflight refusals`, async () => {
    const owner = { userId: 'account-a', generation: 1 };
    let finish!: (problem: string | null) => void;
    const writes: string[] = [];
    const result = runOwnedDocumentAction('account-a', () => owner,
      () => new Promise(resolve => { finish = resolve; }), async () => { writes.push(`${action}:${owner.userId}`); });
    finish(null); await result;
    assert.deepEqual(writes, [`${action}:account-a`]);
    await assert.rejects(runOwnedDocumentAction('account-a', () => owner, async () => NOT_IN_FORCE,
      async () => { writes.push('wrong'); }), error => error instanceof Error && error.message === NOT_IN_FORCE);
    assert.equal(writes.length, 1);
    await assert.rejects(runOwnedDocumentAction('previous-account', () => owner,
      async () => { assert.fail('stale reader must not start a preflight'); }, async () => { writes.push('wrong'); }), /account changed/i);
    assert.equal(writes.length, 1);
  });
}
