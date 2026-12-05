import topics from '../handbook/topics.json';

export type HandbookAudience = 'member' | 'charity';
// Only these pages of the Build 10 handbook belong to the public ride guide.
const charityPages = new Set([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
const charityTopics = topics.filter(topic => charityPages.has(topic.page));
export function handbookTopics(audience: HandbookAudience) {
  return audience === 'member' ? topics : charityTopics;
}
export function findHandbookTopics(audience: HandbookAudience, query: string) {
  const terms = query.trim().toLowerCase();
  return handbookTopics(audience).filter(topic => [
    topic.title, topic.intro, ...topic.paragraphs.flat(),
    ...topic.figures.flatMap(figure => [figure.caption, ...figure.steps]),
  ].join(' ').toLowerCase().includes(terms));
}
export const handbookSections = [
  { title: 'Getting started', first: 3, last: 6 },
  { title: 'Booking and event pass', first: 7, last: 9 },
  { title: 'Adult rider declaration', first: 10, last: 12 },
  { title: 'Adult passenger declaration', first: 13, last: 15 },
  { title: 'Parent or guardian permission', first: 16, last: 19 },
  { title: 'On the day', first: 20, last: 20 },
  { title: 'Membership and access', first: 21, last: 29 },
  { title: 'Everyday tabs', first: 31, last: 49 },
  { title: 'Board and national offices', first: 51, last: 60 },
  { title: 'Handover and records', first: 62, last: 68 },
];
