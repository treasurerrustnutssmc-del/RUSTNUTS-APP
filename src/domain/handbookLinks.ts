import links from '../handbook/destinations.json';
import type { AccessLevel } from './access';
import type { RootParams, TabParams } from '../navigation/types';

export function handbookLinkForPage(page: number) {
  return links.find(link => link.pages.includes(page));
}
export function handbookLinkFromUrl(url?: string | null) {
  const key = /^rustnuts:\/\/handbook\/v1\/([a-z-]+)$/.exec(url ?? '')?.[1];
  return links.find(link => link.key === key);
}

type Destination = { [K in keyof RootParams]: { name: K; params: RootParams[K] } }[keyof RootParams];
const tab = (screen: Exclude<keyof TabParams,'Board'>): Destination => ({name:'Tabs',params:{screen}});

export function resolveHandbookLink(key: string, level: AccessLevel, auditor = false): Destination | undefined {
  const approved = level !== 'public' && level !== 'pending';
  const member = approved && level !== 'family';
  const board = level === 'board' || level === 'national';
  if (key === 'charity-home') return { name:'GuestCharity', params:undefined };
  if (key === 'charity-events') return { name:'GuestCharity', params:{ guideIntent:'booking' } };
  if (key === 'event-pass') return { name:'GuestCharity', params:{ guideIntent:'pass' } };
  if (key === 'ride-signing') return { name:'GuestCharity', params:{ guideIntent:'declaration' } };
  if (key === 'welcome') return level === 'public' ? { name:'Welcome',params:undefined } : { name:'GuestCharity',params:undefined };
  if (key === 'application') {
    if (level === 'pending') return {name:'Pending',params:undefined};
    if (level === 'public') return {name:'Welcome',params:undefined};
    return tab('Me');
  }
  if (key === 'sign-in') return level === 'public' ? {name:'SignIn',params:undefined} : approved ? tab('Me') : undefined;
  if (!approved) return;
  switch (key) {
    case 'handbook': return {name:'MemberHandbook',params:undefined};
    case 'home': return tab('Home');
    case 'my-card': return {name:'MembershipCard',params:undefined};
    case 'chat': return tab('Chats');
    case 'rides': return tab('Rides');
    case 'me': return tab('Me');
    case 'reminders': return {name:'ChosenReminders',params:{entry:'direct'}};
  }
  if (!member) return;
  switch (key) {
    case 'members': return tab('Members');
    case 'photos': return {name:'Photos',params:undefined};
    case 'add-photos': return {name:'AddToGallery',params:undefined};
    case 'help': return {name:'WhoCanHelp',params:undefined};
    case 'shelf': return {name:'KnowledgeShelf',params:undefined};
    case 'bus': return {name:'Bus',params:undefined};
    case 'history': return {name:'History',params:undefined};
    case 'merch': return tab('Shop');
    case 'business': return {name:'Business',params:undefined};
    case 'audit': return auditor || board ? {name:'Audit',params:undefined} : undefined;
  }
  if (key === 'treasury' && (auditor || board)) return {name:'Treasury',params:undefined};
  if (!board) return;
  if (key === 'conduct') return {name:'Conduct',params:undefined};
  if (key === 'national') return {name:'National',params:undefined};
  if (key === 'board') return {name:'Tabs',params:{screen:'Board'}};
  if (key === 'board-files') return {name:'BoardFiles',params:undefined};
  const roles = ['vice_president','nec_secretary'] as const;
  const role = roles.find(value => 'office-' + value.replace(/_/g,'-') === key);
  if (role) return {name:'BoardFiles',params:{guideRole:role}};
}
