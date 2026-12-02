import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanGallerySearch, galleryWordsMatch, contributorChoices } from './gallerySearch';

test('queries normalize whitespace and combine literal keywords without wildcard syntax', () => {
  assert.deepEqual(cleanGallerySearch({ query: '  Coast \t COFFEE ', year: 2024, rideId: 'ride', authorId: 'member' }),
    { query: 'Coast COFFEE', year: 2024, rideId: 'ride', authorId: 'member' });
  assert.equal(galleryWordsMatch('Coastal run · coffee stop', 'coffee coast'), true);
  assert.equal(galleryWordsMatch('Coastal run', 'coffee coast'), false);
  assert.equal(galleryWordsMatch('100% nuts_one', '% _'), true);
  assert.equal(galleryWordsMatch('anything', '%'), false);
  assert.equal(cleanGallerySearch({ query: 'x'.repeat(120) }).query.length, 100);
});

test('contributor choices use only eligible IDs with existing nonblank member labels', () => {
  const members = [
    { id: 'visible', roadName: 'Tinman', fullName: 'Terry Tin' },
    { id: 'hidden', roadName: 'Hidden', fullName: 'Hidden Name' },
    { id: 'blank', roadName: '  ', fullName: ' ' },
  ];
  assert.deepEqual(contributorChoices(['visible', 'blank', 'unknown'], members), [{ id: 'visible', name: 'Tinman' }]);
});
