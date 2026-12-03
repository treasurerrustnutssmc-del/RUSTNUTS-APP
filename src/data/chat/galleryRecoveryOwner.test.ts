import assert from 'node:assert/strict';
import test from 'node:test';
import { createGalleryAuthority } from '../../domain/gallerySubmission';
import { validateGalleryRecoveryOwner } from './galleryRecoveryOwner';

test('explicit recovery verifies the pinned owner at Auth and gallery eligibility at the server', async () => {
  const calls: string[] = [];
  await validateGalleryRecoveryOwner({ url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic',
    session: async () => ({ ownerId: 'a', token: 'original-a' }), fetcher: async (input, init) => {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer original-a');
      calls.push(String(input)); return Response.json(calls.length === 1 ? { id: 'a' } : [{ id: 'a', approval: 'approved', status: 'introduced', account_deleted_on: null }]);
    } }, 'a', () => {});
  assert.ok(calls[0].endsWith('/auth/v1/user'));
  const membership = new URL(calls[1]); assert.equal(membership.pathname, '/rest/v1/members');
  assert.equal(membership.searchParams.get('id'), 'eq.a');
  assert.equal(membership.searchParams.get('select'), 'id,approval,status,account_deleted_on');
});
test('an empty album list cannot stand in for current approved non-Family membership', async () => {
  const valid = { id: 'a', approval: 'approved', status: 'introduced', account_deleted_on: null };
  for (const rows of [[], [{ ...valid, approval: 'pending' }], [{ ...valid, approval: 'suspended' }],
    [{ ...valid, status: 'family' }], [{ ...valid, status: 'unknown' }], [{ ...valid, id: 'b' }],
    [{ ...valid, account_deleted_on: '2026-12-03' }], [{ id: 'a', approval: 'approved', status: 'full' }]]) {
    await assert.rejects(validateGalleryRecoveryOwner({ url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic',
      session: async () => ({ ownerId: 'a', token: 'original-a' }), fetcher: async input =>
        Response.json(String(input).endsWith('/auth/v1/user') ? { id: 'a' } : rows) }, 'a', () => {}),
      /Gallery access could not be verified/);
  }
});
test('deleted owner or refused current gallery membership cannot release a retained intent', async () => {
  for (const refuseAt of [1, 2]) {
    let calls = 0;
    await assert.rejects(validateGalleryRecoveryOwner({ url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic',
      session: async () => ({ ownerId: 'a', token: 'original-a' }), fetcher: async () => {
        calls++; return calls === refuseAt ? Response.json({ message: 'No longer available' }, { status: 403 }) : Response.json({ id: 'a' });
      } }, 'a', () => {})); assert.equal(calls, refuseAt);
  }
});
test('same-owner session retirement inside Auth prevents the eligibility RPC', async () => {
  const authority = createGalleryAuthority(); authority.update('a', true); const guard = authority.capture('a'); let calls = 0;
  await assert.rejects(validateGalleryRecoveryOwner({ url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic',
    session: async () => ({ ownerId: 'a', token: 'original-a' }), fetcher: async () => {
      calls++; authority.update(null, false); authority.update('a', true); return Response.json({ id: 'a' });
    } }, 'a', guard)); assert.equal(calls, 1);
});
test('a wrong session or a wrong server identity never reaches gallery eligibility', async () => {
  for (const wrongSession of [true, false]) {
    let calls = 0;
    await assert.rejects(validateGalleryRecoveryOwner({ url: 'https://synthetic.invalid', key: 'sb_publishable_synthetic',
      session: async () => ({ ownerId: wrongSession ? 'b' : 'a', token: 'original-a' }), fetcher: async () => { calls++; return Response.json({ id: 'b' }); } }, 'a', () => {}));
    assert.equal(calls, wrongSession ? 0 : 1);
  }
});
