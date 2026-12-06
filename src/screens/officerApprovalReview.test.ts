import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const screen = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('a fee claim is reviewed with person, amount, date and reference before a receipt is issued', () => {
  const fees = screen('fees.tsx');
  const review = fees.match(/<ConfirmButton\s+key=\{paymentReview\}[\s\S]*?\/>/)?.[0];
  assert.ok(review);
  assert.match(review, /confirmNote=\{paymentReview\}/);
  assert.match(review, /onConfirm=\{onConfirm\}/);
  assert.equal((fees.match(/<ReviewFeeClaim\b/g) ?? []).length, 2, 'both the member and chapter claim screens require review');
  for (const value of ['member.fullName', 'formatCents(p.amountCents)', 'formatAuDate(p.paidOn)', 'p.reference']) {
    assert.ok(fees.match(/const paymentReview = [^;]+;/)?.[0].includes(value), value);
  }
});

test('the applicant and admission rank identify the approval and changing either resets its confirmation', () => {
  const board = screen('board.tsx');
  const review = board.match(/<ConfirmButton\s+key=\{approvalLabel\}[\s\S]*?\/>/)?.[0];
  assert.ok(review);
  assert.match(review, /label=\{approvalLabel\}/);
  assert.match(review, /onConfirm=\{\(\) => act\(\(\) => decideApplication\(applicant.id, status/);
  assert.match(board, /const approvalLabel = [^;]*applicant.fullName[^;]*STATUS_LABEL\[status\]/);
});
