import { formatAuDate } from '../domain/dates';
import { HELP_CATEGORY_LABEL, helpPostStatus, type HelpPost, type HelpPostQuery, type HelpPostPage } from '../domain/social/helpPosts';

export function helpPostWords(post: HelpPost, now: string) {
  const status = helpPostStatus(post, now);
  return {
    kind: post.kind === 'request' ? 'Need a hand' : 'Can help', category: HELP_CATEGORY_LABEL[post.category],
    status: status === 'answered' ? post.kind === 'request' ? 'Answered' : 'Taken up' : status === 'expired' ? 'Expired' : status === 'closed' ? 'Closed' : status === 'removed' ? 'Removed' : 'Open',
    expiry: `Open until ${formatAuDate(post.expiresOn)} (Melbourne)`,
    answeredAction: post.kind === 'request' ? 'Mark answered' : 'Mark taken up',
  };
}
/** A request started for a previous person/filter must never paint the current screen. */
export function createHelpRequestGuard() {
  let generation = 0;
  let key = '';
  return {
    begin(nextKey: string, activeKey = nextKey) {
      if (nextKey !== activeKey) return null;
      key = nextKey;
      return ++generation;
    },
    current(token: number | null, nextKey: string) { return token !== null && token === generation && key === nextKey; },
    cancel() { generation++; },
  };
}
export function appendHelpPosts(previous: HelpPost[], next: HelpPost[]): HelpPost[] {
  return [...new Map([...previous, ...next].map(p => [p.id, p])).values()];
}

/** The open feed is already permission-filtered and ordered newest first. */
export function recentHomeHelpRequests(posts: HelpPost[], viewerId: string, now: string): HelpPost[] {
  return posts.filter(post => post.kind === 'request' && post.ownerId !== viewerId
    && helpPostStatus(post, now) === 'open').slice(0, 3);
}

export async function loadHomeHelpRequests(load: (query: HelpPostQuery) => Promise<HelpPostPage>,
  viewerId: string, now: string, active: () => boolean): Promise<HelpPost[]> {
  let cursor: string | null = null;
  let requests: HelpPost[] = [];
  const seen = new Set<string>();
  do {
    const page: HelpPostPage = await load({ scope: 'open', limit: 30, cursor });
    if (!active()) return [];
    requests = recentHomeHelpRequests(appendHelpPosts(requests, page.items), viewerId, now);
    cursor = page.nextCursor;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor);
  } while (requests.length < 3);
  return requests;
}
