import { formatAuDate } from '../domain/dates';
import { HELP_CATEGORY_LABEL, helpPostStatus, type HelpPost } from '../domain/social/helpPosts';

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
