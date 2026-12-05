import assert from 'node:assert/strict';
import test from 'node:test';
import destinations from '../handbook/destinations.json';
import { handbookLinkForPage, handbookLinkFromUrl, resolveHandbookLink } from './handbookLinks';

test('each slide has a recognised, versioned destination', () => {
  const pages = destinations.flatMap(link => link.pages).sort((left, right) => left - right);
  assert.deepEqual(pages, Array.from({ length: 68 }, (_, index) => index + 1));
  assert.equal(new Set(destinations.map(link => link.key)).size, destinations.length);
  for (const link of destinations) {
    assert.ok(resolveHandbookLink(link.key, 'board'), link.key);
  }
  for (let page = 1; page <= 68; page++) {
    const link = handbookLinkForPage(page);
    assert.ok(link);
    assert.equal(handbookLinkFromUrl('rustnuts://handbook/v1/' + link.key)?.key, link.key);
  }
  for (const url of ['rustnuts://handbook/v1/unknown','rustnuts://handbook/v1/photos?rideId=x','https://elsewhere/handbook/v1/photos']) {
    assert.equal(handbookLinkFromUrl(url), undefined);
  }
});

test('office slides open the workspace used by their first instruction', () => {
  const workspaces = [
    [52, 'National'], [53, 'BoardFiles'], [54, 'Business'], [55, 'Treasury'],
    [56, 'Conduct'], [57, 'Tabs'], [58, 'National'], [59, 'BoardFiles'], [60, 'Audit'],
  ] as const;
  for (const [page, screen] of workspaces) {
    assert.equal(resolveHandbookLink(handbookLinkForPage(page)!.key, 'board')?.name, screen);
  }
});

test('guest links lead to event selection and private screens require an eligible account', () => {
  assert.equal(resolveHandbookLink('charity-events','public')?.name, 'GuestCharity');
  assert.equal(resolveHandbookLink('photos','public'), undefined);
  assert.equal(resolveHandbookLink('board','family'), undefined);
  assert.equal(resolveHandbookLink('board','member'), undefined);
  assert.equal(resolveHandbookLink('audit','member',true)?.name, 'Audit');
  assert.equal(resolveHandbookLink('audit','member'), undefined);
  assert.equal(resolveHandbookLink('board-files','board')?.name, 'BoardFiles');
  assert.equal(resolveHandbookLink('photos','member')?.name, 'Photos');
});
