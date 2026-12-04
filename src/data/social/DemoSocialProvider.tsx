import { AlbumExportLocalContent, emptyArchivePublications } from '../albumExportLocalContent';
import { DemoArchiveContext, DemoArchiveReadContext } from '../archiveRepositoryDemo';
import { beginArchiveSession, createArchiveLifetime, ArchiveRefused } from '../archiveRepository';
import { createAlbumExportFiles } from '../albumExportFiles';
// Demo build: made-up social data held in memory. Every action goes through demoSocialActions,
// which applies the same rules the database enforces (checked by src/data/parity.test.ts).

import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { newClientRef } from '../../domain/shopCart';
import { planPage, planView, type PlanAccess } from '../../domain/social/informalPlans';
import { createPlan, editPlan, answerPlan, cancelPlan, emptyPlanStore } from './informalPlansDemo';
import type { PlanSubmissions } from './informalPlansApi';
import { memberProblem } from '../../domain/chat';
import { melbourneDate } from '../../domain/rides';
import { useChat } from '../chat/ChatProvider';
import { DEMO_MEDIA } from '../chat/demoMedia';
import { useClub } from '../clubContext';
import { demoSession } from '../reviewMode';
import * as act from './demoSocialActions';
import { demoSocialData } from './demoSocialData';
import { SocialContext, type SocialContextValue } from './socialContext';
import { DemoBlockContext } from '../chat/demoBlockContext';
import { DemoLendingReportsContext, useLendingHub } from '../lending/LendingHub';
import { reportLendingDemo, resolveLendingDemo } from '../lending/lendingReports';
import { createLendingLifecycle } from '../lending/lendingLifecycle';
import { DemoGalleryModerationContext, useDemoReportRevision, useGalleryRemovalHub } from '../galleryRemovalContext';
import { useLostPropertyHub } from '../lostPropertyHub';
import { reportLostPropertyDemo, resolveLostPropertyDemo } from '../lostPropertyReports';

import { useKnowledgeBinding } from '../knowledgeShelf/controller';

export function DemoSocialProvider({ children, submissions }: { children: React.ReactNode; submissions: PlanSubmissions }) {
  const { data, me, today, demoClearBio, knowledgeShelfSource } = useClub();
  const lending = useLendingHub();
  const lostProperty = useLostPropertyHub();
  const reportHub = useGalleryRemovalHub();
  useDemoReportRevision();
  const galleryModeration = useContext(DemoGalleryModerationContext);
  // Seeded for the demo session's day, the same instant the club and the chats are built for.
  const [socialData, setSocialState] = useState<Omit<act.SocialData, 'contentReports'>>(() => {
    const { contentReports, ...seed } = demoSocialData(melbourneDate(demoSession.now().toISOString()));
    if (contentReports.length) reportHub.reports.update(rows => [...rows, ...contentReports]);
    return seed;
  });
  const social = { ...socialData, contentReports: reportHub.reports.get() };
  const gearReports=useSyncExternalStore(lending.subscribe,lending.demoReports,lending.demoReports);
  const lostReports=useSyncExternalStore(lostProperty.subscribe,lostProperty.demoReports,lostProperty.demoReports);
  const [helpPostsRevision, setHelpPostsRevision] = useState(0);
  const [plansRevision, setPlansRevision] = useState(0);
  const currentMember = useRef(me);
  const socialRef = useRef(socialData);
  const setSocial = (next: act.SocialData) => {
    const { contentReports, ...nextData } = next;
    const previous = socialRef.current;
    socialRef.current = nextData;
    setSocialState(nextData);
    if (
      JSON.stringify(previous.history) !== JSON.stringify(nextData.history) ||
      JSON.stringify(previous.honours) !== JSON.stringify(nextData.honours)
    )
      archiveChanged();
    if (JSON.stringify(reportHub.reports.get()) !== JSON.stringify(contentReports))
      reportHub.reports.update(() => contentReports);
  };
  useLayoutEffect(() => {
    currentMember.current = me;
  }, [me]);
  const allDemoBlocks = useContext(DemoBlockContext);
  const [lendingAuthority]=useState(createLendingLifecycle);
  useEffect(()=>()=>lendingAuthority.invalidate(),[lendingAuthority]);
  const lendingSource=JSON.stringify([me?.chapterId,data.members.map(m=>[m.id,m.approval,m.status,m.chapterId]),data.positions,allDemoBlocks]);
  lendingAuthority.update({actor:me?.id??null,allowed:!memberProblem(me),mode:'demo',source:lendingSource});
  let reportGuard:()=>void;try{reportGuard=lendingAuthority.capture();}catch(error){reportGuard=()=>{throw error;};}
  const lendingCurrent=useRef({me,data,today,blocks:allDemoBlocks});
  useLayoutEffect(()=>{lendingCurrent.current={me,data,today,blocks:allDemoBlocks};},[me,data,today,allDemoBlocks]);
  const ctx = (): act.SocialCtx => ({ social: { ...socialRef.current, contentReports: reportHub.reports.get() }, club: data, me, today, blocks: allDemoBlocks, now: demoSession.now().toISOString() });
  const planAccess = (): PlanAccess => ({ me, members:data.members,blocks:allDemoBlocks,reports:reportHub.reports.get().filter(r=>r.reporterId===me?.id&&!r.resolvedAt) });
  const updatePlans = (store: ReturnType<typeof emptyPlanStore>) => { const next = {...socialRef.current,informalPlans:store,contentReports:reportHub.reports.get()};setSocial(next);setPlansRevision(v=>v+1); };
  // Kept the same between renders, so a screen that loads on change doesn't load forever.
  // Like the database: nothing from anyone you've blocked.
  const notApproved = memberProblem(me) !== null;
  const chat=useChat(), {blocks}=chat;
  const archiveStore=useContext(DemoArchiveContext),archiveRead=useContext(DemoArchiveReadContext);
  const [archiveLifetime]=useState(createArchiveLifetime);
  const publications = React.useContext(AlbumExportLocalContent);
  const snapshot = publications?.archiveSnapshot ?? emptyArchivePublications.archiveSnapshot;
  const clubArchiveRevision = useSyncExternalStore(publications?.subscribeArchive ?? emptyArchivePublications.subscribeArchive, snapshot, snapshot);
  const archiveRevision=useSyncExternalStore(archiveLifetime.subscribe,archiveLifetime.snapshot,archiveLifetime.snapshot);
  const projection=JSON.stringify([me?.id,me?.approval,me?.status,today,data.positions,clubArchiveRevision,chat.albumContentRevision,social.history.map(h=>[h.id,h.title,h.happenedOn,h.archivedAt])]);
  useLayoutEffect(()=>{archiveLifetime.publish(projection);return ()=>archiveLifetime.publish(null);},[archiveLifetime,projection]);
  const archiveChanged=archiveLifetime.changed;

  const photosOnThisDay = useCallback(async () => {
    if (notApproved) return [];
    const blocked = new Set(blocks.map((b) => b.blockedId));
    return social.pastPhotos.filter((p) => !blocked.has(p.authorId)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [notApproved, social.pastPhotos, blocks]);

  const listingPhotoUrl = useCallback(async (path: string) => {
    const rest = path.slice(path.indexOf('/') + 1);
    return DEMO_MEDIA[rest] ?? rest;
  }, []);

  const knowledgeShelf = useKnowledgeBinding(knowledgeShelfSource, {
    blocks: () => allDemoBlocks,
    ordinary: () => act.contentReportsFor(me,{...socialRef.current,contentReports:[...reportHub.reports.get(),...lending.demoReports(),...lostProperty.demoReports()]},data).map(r => {
      const { id, kind, targetId, authorId, reporterId, reason, snapshot, createdAt, resolvedAt, resolvedBy, outcome } = r;
      return lostProperty.boardReport(lending.boardReport({ id, kind, targetId, authorId, reporterId, reason, snapshot, createdAt, resolvedAt, resolvedBy, outcome }));
    }),
  }, JSON.stringify(allDemoBlocks));
  const contentReportQueue = () => knowledgeShelf.begin(() => true).readKnowledgeQueue();
  const value: SocialContextValue = {
    knowledgeShelf, contentReportQueue,
    archive:{revision:archiveRevision,begin(screenGuard){
      if(!me || !archiveStore || !archiveRead)throw new ArchiveRefused();
      // Acting authority follows the club's Melbourne wall day, even before its midnight render.
      const effectiveDay = () => melbourneDate(new Date().toISOString());
      const openedDay=effectiveDay(),captured=archiveLifetime.capture(projection);
      const guard=()=>{screenGuard();captured();if(effectiveDay()!==openedDay)throw new ArchiveRefused();};
      const backend = archiveStore.bind(
        archiveRead,
        () => socialRef.current.history,
        effectiveDay,
        () => socialRef.current,
      );
      return beginArchiveSession({owner:me.id,today:openedDay,mode:'demo',guard,changed:archiveChanged,photos:chat.beginArchivePhotos(guard),backend,open:createAlbumExportFiles().openBytes});
    }},
    historyRead:{phase:notApproved?'unavailable':'ready',retry:()=>{}},
    plansRevision,
    pendingPlan: () => me ? submissions.pending(me.id) : null,
    loadPlans: async q => { const s=socialRef.current.informalPlans??emptyPlanStore();return planPage(s.plans,s.answers,planAccess(),q,demoSession.now().toISOString()); },
    loadPlan: async id => { const s=socialRef.current.informalPlans??emptyPlanStore();const p=s.plans.find(p=>p.id===id);return p?planView(p,s.answers,planAccess()):null; },
    createPlan: async input => {
      if(memberProblem(me)) throw new Error(memberProblem(me)!);
      return submissions.submit(me!.id,input,newClientRef,()=>currentMember.current?.id===me!.id&&!memberProblem(currentMember.current),async(key,saved)=>{
        const result=createPlan(socialRef.current.informalPlans??emptyPlanStore(),planAccess(),key,saved,demoSession.now().toISOString());updatePlans(result.store);return result.id;
      });
    },
    editPlan: async(id,revision,input)=>updatePlans(editPlan(socialRef.current.informalPlans??emptyPlanStore(),planAccess(),id,revision,input,demoSession.now().toISOString())),
    answerPlan: async(id,revision,answer)=>updatePlans(answerPlan(socialRef.current.informalPlans??emptyPlanStore(),planAccess(),id,revision,answer,demoSession.now().toISOString())),
    cancelPlan: async(id,revision)=>updatePlans(cancelPlan(socialRef.current.informalPlans??emptyPlanStore(),planAccess(),id,revision,demoSession.now().toISOString())),
    ready: true,
    birthdays: social.birthdays,
    setBirthday: async (month, day) => setSocial(act.setBirthday(ctx(), month, day)),
    photosOnThisDay,
    helpPostsRevision,
    loadHelpPosts: async (query) => act.loadHelpPosts(ctx(), query),
    loadHelpPost: async (id) => act.loadHelpPost(ctx(), id),
    saveHelpPost: async (input) => { const r = act.saveHelpPost(ctx(), input); setSocial(r.social); setHelpPostsRevision(v => v + 1); return r.id; },
    setHelpPostStatus: async (id, action, expiresOn, chapterId) => { setSocial(act.setHelpPostStatus(ctx(), id, action, expiresOn, chapterId)); setHelpPostsRevision(v => v + 1); },
    takeDownHelpPost: async (id) => { setSocial(act.takeDownHelpPost(ctx(), id)); setHelpPostsRevision(v => v + 1); },
    skills: social.skills,
    setSkills: async (skills) => setSocial(act.setSkills(ctx(), skills)),
    mechanics: social.mechanics,
    vouches: social.vouches,
    saveMechanic: async (input) => {
      const result = act.saveMechanic(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    archiveMechanic: async (id) => setSocial(act.archiveMechanic(ctx(), id)),
    vouchMechanic: async (id, on) => setSocial(act.vouchMechanic(ctx(), id, on)),
    listings: social.listings,
    // New photos stay on the phone: the path is the seller's folder and then the picture's own address.
    saveListing: async (input, added) => {
      const folder = me?.id ?? 'nobody';
      const photos = [...input.photos, ...added.map((p) => ({ path: `${folder}/${p.uri}`, width: p.width, height: p.height }))];
      const result = act.saveListing(ctx(), { ...input, photos });
      setSocial(result.social);
      return result.id;
    },
    markListingSold: async (id, sold) => setSocial(act.markListingSold(ctx(), id, sold)),
    takeDownListing: async (id) => setSocial(act.takeDownListing(ctx(), id)),
    listingPhotoUrl,
    buildUpdates: social.buildUpdates,
    postBuildUpdate: async (post, added) => {
      const folder = me?.id ?? 'nobody';
      const photos = [...post.photos, ...added.map((p) => ({ path: `${folder}/${p.uri}`, width: p.width, height: p.height }))];
      const result = act.postBuildUpdate(ctx(), { ...post, photos });
      setSocial(result.social);
      return result.id;
    },
    takeDownBuildUpdate: async (id) => setSocial(act.takeDownBuildUpdate(ctx(), id)),
    buildPhotoUrl: listingPhotoUrl,
    history: social.history,
    honours: social.honours,
    saveHistoryEntry: async (input) => {
      const result = act.saveHistoryEntry(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    archiveHistoryEntry: async (id) => setSocial(act.archiveHistoryEntry(ctx(), id)),
    saveHonour: async (input) => {
      const result = act.saveHonour(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    archiveHonour: async (id) => setSocial(act.archiveHonour(ctx(), id)),
    // Like the database: what's withdrawn or on an award taken off isn't shown.
    awards: social.awards.filter((a) => !a.archivedAt),
    nominations: social.nominations.filter((n) => !n.withdrawnAt && social.awards.some((a) => a.id === n.awardId && !a.archivedAt)),
    myVotes: social.bragVotes.filter((v) => v.memberId === me?.id),
    tallies: act.bragTallies(social, today),
    bragRides: data.rides,
    allRideRoutes: data.rideRoutes ?? [],
    openAward: async (input) => {
      const result = act.openAward(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    archiveAward: async (id) => setSocial(act.archiveAward(ctx(), id)),
    nominate: async (input, added) => {
      const photo = added ? { path: `${me?.id ?? 'nobody'}/${added.uri}`, width: added.width, height: added.height } : input.photo;
      const result = act.nominate(ctx(), { ...input, photo });
      setSocial(result.social);
      return result.id;
    },
    withdrawNomination: async (id) => setSocial(act.withdrawNomination(ctx(), id)),
    castBragVote: async (id) => setSocial(act.castBragVote(ctx(), id)),
    // Like the database: approved members only, and nothing taken off.
    otherClubs: notApproved ? [] : social.otherClubs.filter((c) => !c.archivedAt),
    invites: notApproved ? [] : social.invites.filter((i) => !i.archivedAt),
    saveOtherClub: async (input) => {
      const result = act.saveOtherClub(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    archiveOtherClub: async (id) => setSocial(act.archiveOtherClub(ctx(), id)),
    saveInviteIn: async (input) => {
      const result = act.saveInviteIn(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    inviteClub: async (input) => {
      const result = act.inviteClub(ctx(), input);
      setSocial(result.social);
      return result.id;
    },
    answerInvite: async (input) => setSocial(act.answerInvite(ctx(), input)),
    archiveInvite: async (id) => setSocial(act.archiveInvite(ctx(), id)),
    // Member content rules
    myOpenReports: act.myOpenContentReports(me?.id, {...social,contentReports:[...social.contentReports,...gearReports,...lostReports]}),
    reportContent: async (kind, targetId, reason) => {
      if(kind==='lending_item') {
        reportGuard();const current=lendingCurrent.current;
        const contentReports=reportLendingDemo({me:current.me,members:current.data.members,authIds:current.data.members.map(m=>m.id),blocks:current.blocks,reports:[],today:current.today},lending.state,lending.demoReports(),targetId,reason,demoSession.now().toISOString(),newClientRef());
        lending.saveDemoReports(contentReports);return;
      }
      if(kind==='lost_property') {
        reportGuard();const current=lendingCurrent.current;
        const contentReports=reportLostPropertyDemo({me:current.me,data:current.data,blocks:current.blocks,reports:[],now:demoSession.now().toISOString()},lostProperty.state,lostProperty.demoReports(),targetId,reason,demoSession.now().toISOString(),newClientRef());
        lostProperty.saveDemoReports(contentReports);return;
      }
      setSocial(act.reportContent(ctx(), kind, targetId, reason).social);
    },
    contentReports: async () => (await contentReportQueue()).ordinary,
    resolveContentReport: async (id, remove) => {
      if (reportHub.reports.get().some(r => r.id === id && r.kind === 'gallery_media')) {
        reportGuard();
        if (!galleryModeration) throw new Error('Gallery requests are unavailable.');
        galleryModeration.resolve(id, remove, reportGuard); return;
      }
      if(lending.demoReports().some(r=>r.id===id)) {
        reportGuard();const current=lendingCurrent.current;
        const contentReports=resolveLendingDemo(current.me,current.data,lending.demoReports(),lending.state,id,remove,lending.decisionInstant().at);
        lending.saveDemoReports(contentReports);return;
      }
      if(lostProperty.demoReports().some(r=>r.id===id)) {
        reportGuard();const current=lendingCurrent.current;
        const contentReports=resolveLostPropertyDemo(current.me,current.data,lostProperty.demoReports(),lostProperty.state,id,remove,demoSession.now().toISOString());
        lostProperty.saveDemoReports(contentReports);return;
      }
      const result = act.resolveContentReport(ctx(), id, remove);
      setSocial(result.social);
      setHelpPostsRevision(v => v + 1);
        setPlansRevision(v => v + 1);
      // Removing a reported profile clears the bio on the club's own data.
      if (result.club !== data) {
        const r = social.contentReports.find((x) => x.id === id);
        if (r) demoClearBio?.(r.targetId);
      }
    },
    bragPhotoUrl: listingPhotoUrl,
    refresh: async () => {},
  };
  const lendingReports=gearReports.filter(r=>!r.resolvedAt).map(r=>({targetId:r.targetId,reporterId:r.reporterId}));
  return <DemoLendingReportsContext.Provider value={lendingReports}><SocialContext.Provider value={value}>{children}</SocialContext.Provider></DemoLendingReportsContext.Provider>;
}
