import { AlbumExportLocalContent, emptyArchivePublications } from '../albumExportLocalContent';
import { beginArchiveSession, createArchiveLifetime, ArchiveRefused } from '../archiveRepository';
import { createLiveArchiveBackend } from '../archiveRepositoryLive';
import { HistoryUnavailable,type HistoryPhase } from '../strictHistoryRows';
import { createAlbumExportFiles } from '../albumExportFiles';
// Live build: the social extras in Supabase. Row-level security and the database's actions decide
// who reads and does what; the app checks the same rules first only so members get a clear message
// without a round trip.

import type { SupabaseClient } from '@supabase/supabase-js';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { memberProblem } from '../../domain/chat';
import { newClientRef } from '../../domain/shopCart';
import { planFromJson, planPageFromJson, planInputJson, planCreateRefusal, PlanCreateRefused, type PlanSubmissions } from './informalPlansApi';
import { createPlanAuthority, planRpc, planTransport, reportPlanContent, type PlanClient } from './informalPlansLive';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config';
import {
  archiveProblem,
  mechanicProblem,
  skillsProblem,
  vouchProblem,
  type Mechanic,
  type MechanicVouch,
  type MemberSkills,
} from '../../domain/social/help';
import { birthdayProblem, type Birthday } from '../../domain/social/shoutouts';
import { listingProblem, soldProblem, takeDownProblem, type Listing, type ListingPhoto } from '../../domain/social/swap';
import { buildPostProblem, buildTakeDownProblem, type BuildPhoto, type BuildUpdate } from '../../domain/social/builds';
import {
  archiveEntryProblem,
  archiveHonourProblem,
  historyProblem,
  honourProblem,
  type HistoryEntry,
  type Honour,
} from '../../domain/social/history';
import {
  archiveAwardProblem,
  nominationProblem,
  openAwardProblem,
  voteProblem,
  withdrawProblem,
  type Award,
  type Nomination,
  type Tally,
  type Vote,
} from '../../domain/social/brag';
import {
  answerProblem,
  archiveClubProblem,
  archiveInviteProblem,
  clubProblem,
  inviteInProblem,
  inviteOutProblem,
  type ClubInvite,
  type OtherClub,
} from '../../domain/invites';
import type { MediaSource } from '../chat/chatContext';
import type { Ride, RideRoute } from '../../domain/types';
import type { PickedMedia } from '../../domain/chat';
import { prepareUpload } from '../chat/media';
import { NotAllowedError, useClub } from '../clubContext';
import { friendlyError, supabase, accountAuthStorage } from '../supabase';
import { toFeedItem, uploadName, type FeedJson } from '../chat/liveChat';
import {
  bragRideWindow,
  allPages,
  mergeRideRoutes,
  toRideRoutes,
  type RideRouteRow,
  nominateArgs,
  openAwardArgs,
  toBragRides,
  type BragRideRow,
  toAwards,
  toNominations,
  toTallies,
  toVotes,
  type AwardRow,
  type BragVoteRow,
  type NominationRow,
  saveHistoryArgs,
  saveHonourArgs,
  saveListingArgs,
  saveMechanicArgs,
  toBuildUpdates,
  toHonours,
  toListings,
  toBirthdays,
  toMechanics,
  toSkills,
  toVouches,
  type BirthdayRow,
  type BuildUpdateRow,
  type HonourRow,
  type ListingRow,
  type MechanicRow,
  type SkillsRow,
  type VouchRow,
  // Invites to and from other clubs
  answerInviteArgs,
  INVITE_COLUMNS,
  inviteClubArgs,
  saveInviteInArgs,
  saveOtherClubArgs,
  toInvites,
  toOtherClubs,
  type InviteRow,
  type OtherClubRow,
} from './liveSocial';
import { SocialContext, type SocialContextValue } from './socialContext';
import { reportContentProblem, type ContentReport, type OpenReportRef, type ReportKind } from '../../domain/reports'; // Member content rules
import { findReportTarget } from './demoSocialActions';
import { helpPostFromRow, helpPostPageFromJson, helpPostQueryArgs, helpPostSaveArgs, helpPostStatusArgs } from './helpPostsApi';
import { reportLendingLive } from '../lending/lendingReports';
import { lendingTransport } from '../lending/lendingLive';
import { useLendingHub } from '../lending/LendingHub';
import { useLostPropertyHub } from '../lostPropertyHub';
import { reportLostPropertyLive } from '../lostPropertyReports';
import { myRideJobsTransport } from '../myRideJobsLive';
import { useChat } from '../chat/chatContext';

/** A content report as content_reports() hands it over. */
interface ContentReportJson {
  id: string; kind: ReportKind; target_id: string; author_id: string | null; reporter_id: string; reason: string | null;
  snapshot: string; created_at: string;
}
const toContentReport = (r: ContentReportJson): ContentReport => ({
  id: r.id, kind: r.kind, targetId: r.target_id, authorId: r.author_id ?? '', reporterId: r.reporter_id, reason: r.reason,
  snapshot: r.snapshot, createdAt: r.created_at, resolvedAt: null, resolvedBy: null, outcome: null,
});

// The social tables and actions aren't in the generated types, so they go through an untyped client.
const db = () => supabase() as unknown as SupabaseClient;
const planDb = (): PlanClient => ({ auth: db().auth,
  transport: (token,current) => planTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,current) });

const refuse = (problem: string | null) => {
  if (problem) throw new NotAllowedError(problem);
};

const BUCKET = 'swap-media';
const BUILD_BUCKET = 'build-media';
const BRAG_BUCKET = 'brag-media';
// Signed addresses last five minutes; each is reused for four.
const URL_LIFE_S = 300;
const URL_KEEP_MS = 4 * 60_000;

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw friendlyError(error);
  return data;
}

export function LiveSocialProvider({ children, submissions }: { children: React.ReactNode; submissions: PlanSubmissions }) {
  const chat = useChat();
  const lending = useLendingHub();
  const lostProperty = useLostPropertyHub();
  const { me, data: club, today } = useClub();
  const [ready, setReady] = useState(false);
  const [helpPostsRevision, setHelpPostsRevision] = useState(0);
  const [plansRevision, setPlansRevision] = useState(0);
  const [planAuthority] = useState(() => createPlanAuthority(me?.id ?? null));
  const planMember = useRef(me);
  useLayoutEffect(()=>{
    const old=planMember.current;
    if(old?.id!==me?.id||old?.approval!==me?.approval||old?.status!==me?.status||old?.chapterId!==me?.chapterId)planAuthority.invalidate();
    planMember.current=me;
  },[me,planAuthority]);
  useEffect(() => {
    const {data}=db().auth.onAuthStateChange((_event,session)=>{
      planAuthority.session(session?.user.id??null);
      if(session?.user.id!==planMember.current?.id)setPlansRevision(v=>v+1);
    });
    return()=>{planAuthority.invalidate();data.subscription.unsubscribe();};
  },[planAuthority]);
  const planOwner = () => {
    const id = me?.id;
    return planAuthority.capture(() => !!id && planMember.current?.id === id && !memberProblem(planMember.current));
  };
  const planCall = async (name:string,args:Record<string,unknown>,current=planOwner()) => {
    const result=await planRpc(planDb(),me?.id??'',current,name,args);
    if(result.error)throw friendlyError(result.error);return result.data;
  };
  const planWrite = async (name: string, args: Record<string, unknown>) => {
    await planCall(name,args);setPlansRevision(v => v+1);
  };
  const [birthdays, setBirthdays] = useState<Birthday[]>([]);
  const [skills, setSkillsList] = useState<MemberSkills[]>([]);
  const [mechanics, setMechanics] = useState<Mechanic[]>([]);
  const [vouches, setVouches] = useState<MechanicVouch[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [buildUpdates, setBuildUpdates] = useState<BuildUpdate[]>([]);
  const storage=accountAuthStorage(), identity=storage.sessionIdentity;
  const sessionRevision=useSyncExternalStore(identity.subscribe,identity.revision,identity.revision);
  const historyKey=JSON.stringify([me?.id,me?.approval,me?.status,sessionRevision,today]);
  const currentHistoryKey=useRef<string|null>(null);
  useLayoutEffect(()=>{currentHistoryKey.current=historyKey;return ()=>{currentHistoryKey.current=null;};},[historyKey]);
  const [historyRequest]=useState(()=>{
    let active:AbortController|null=null;
    return {begin(){active?.abort();active=new AbortController();return active.signal;},cancel(){active?.abort();active=null;}};
  });
  const [historyState,setHistoryState]=useState<{key:string;phase:HistoryPhase;rows:HistoryEntry[]}>({key:'',phase:'loading',rows:[]});
  const [archiveLifetime]=useState(createArchiveLifetime);
  const publications = React.useContext(AlbumExportLocalContent);
  const snapshot = publications?.archiveSnapshot ?? emptyArchivePublications.archiveSnapshot;
  const clubArchiveRevision = useSyncExternalStore(publications?.subscribeArchive ?? emptyArchivePublications.subscribeArchive, snapshot, snapshot);
  const archiveRevision=useSyncExternalStore(archiveLifetime.subscribe,archiveLifetime.snapshot,archiveLifetime.snapshot);
  const archiveChanged=archiveLifetime.changed;
  const acceptedHistory=useRef('');
  const archiveProjection=JSON.stringify([historyKey,club.positions,clubArchiveRevision,chat.albumContentRevision]);
  useLayoutEffect(()=>{archiveLifetime.publish(archiveProjection);return ()=>archiveLifetime.publish(null);},[archiveLifetime,archiveProjection]);
  const readHistory=useCallback(async()=>{
    const ownsKey=()=>currentHistoryKey.current===historyKey && identity.revision()===sessionRevision;
    if(!ownsKey())return;
    const signal=historyRequest.begin();
    const latest=()=>ownsKey()&&!signal.aborted;
    if(!me || memberProblem(me) || !identity.capture(me.id)()){
      setHistoryState({key:historyKey,phase:'unavailable',rows:[]});return;
    }
    const current=identity.capture(me.id),owned=storage.capture(),sdk=db();
    const guard=()=>{if(!latest()||!current())throw new ArchiveRefused();owned();};
    setHistoryState(previous=>({key:historyKey,phase:'loading',rows:previous.key===historyKey?previous.rows:[]}));
    try{
      const backend=createLiveArchiveBackend({ownerId:me.id,identity,url:SUPABASE_URL,key:SUPABASE_PUBLISHABLE_KEY,
        getSession:()=>sdk.auth.getSession(),assertBearer:storage.assertBearer,guard});
      const rows=await backend.history(today,signal);guard();
      const signature=JSON.stringify(rows);
      if(acceptedHistory.current && acceptedHistory.current!==signature)archiveChanged();
      acceptedHistory.current=signature;setHistoryState({key:historyKey,phase:'ready',rows});
    }catch(error){if(latest())setHistoryState({key:historyKey,phase:error instanceof HistoryUnavailable||error instanceof ArchiveRefused?'unavailable':'error',rows:[]});}
  },[archiveChanged,historyKey,historyRequest,identity,me,sessionRevision,setHistoryState,storage,today]);
  useEffect(()=>{let mounted=true;void Promise.resolve().then(()=>{if(mounted)return readHistory();});return ()=>{mounted=false;historyRequest.cancel();};},[historyRequest,readHistory]);
  const history=historyState.key===historyKey && historyState.phase==='ready'?historyState.rows:[];
  const [honours, setHonours] = useState<Honour[]>([]);
  const [awards, setAwards] = useState<Award[]>([]);
  const [nominations, setNominations] = useState<Nomination[]>([]);
  const [myVotes, setMyVotes] = useState<Vote[]>([]);
  const [tallies, setTallies] = useState<Tally[]>([]);
  const [bragRides, setBragRides] = useState<Ride[]>([]);
  const [pastRideRoutes, setPastRideRoutes] = useState<RideRoute[]>([]);
  const [otherClubs, setOtherClubs] = useState<OtherClub[]>([]);
  const [invites, setInvites] = useState<ClubInvite[]>([]);
  // Member content rules: what I've reported that the board hasn't dealt with yet.
  const [myOpenReports, setMyOpenReports] = useState<OpenReportRef[]>([]);
  const loadMyReports = useCallback(async () => {
    const mine = ((await call('my_open_reports', {}).catch(() => [])) ?? []) as { kind: string; target_id: string }[];
    setMyOpenReports(mine.filter((r) => r.kind !== 'message').map((r) => ({ kind: r.kind as ReportKind, targetId: r.target_id })));
  }, []);
  const allRideRoutes = useMemo(() => mergeRideRoutes(pastRideRoutes, club.rideRoutes ?? []), [pastRideRoutes, club.rideRoutes]);
  // Signed addresses, by bucket and path.
  const urls = useRef(new Map<string, { url: Promise<string>; until: number }>());

  const approved = me?.approval === 'approved';
  const load = useCallback(async () => {
    if (!approved) {
      setReady(true);
      return;
    }
    // Each table on its own: one that isn't live yet (or a dropped connection) leaves that part
    // empty, not the rest broken.
    const [b, s, m, v, l, u, ho, aw, no, bv, bt, rr, oc, ci] = await Promise.all([
      db().from('member_birthdays').select('member_id, month, day'),
      db().from('member_skills').select('member_id, skills'),
      db().from('mechanics').select('id, name, suburb, phone, website, speciality, notes, added_by, added_at, archived_at'),
      db().from('mechanic_vouches').select('mechanic_id, member_id, vouched'),
      db().from('listings').select('id, seller_id, kind, title, price_dollars, details, photos, listed_at, sold_at, taken_down_at'),
      db().from('build_updates').select('id, bike_id, author_id, body, photos, posted_at, taken_down_at'),
      db().from('club_honours').select('id, member_id, name, honour, year, note, added_by, archived_at'),
      db().from('brag_awards').select('id, kind, title, year, nominations_close, voting_close, opened_by, archived_at'),
      db().from('brag_nominations').select('id, award_id, nominated_by, ride_id, title, photo, story, reason, nominated_at, withdrawn_at'),
      db().from('brag_votes').select('award_id, member_id, nomination_id'),
      db().rpc('brag_tallies'),
      allPages<RideRouteRow>((from, to) => db().from('ride_routes').select('ride_id, route_id').order('ride_id').range(from, to)),
      db().from('other_clubs').select('id, name, town, contact, note, added_by, added_at, archived_at').order('name'),
      db().from('club_invites').select(INVITE_COLUMNS),
    ]);
    if (!oc.error) setOtherClubs(toOtherClubs((oc.data ?? []) as OtherClubRow[]));
    if (!ci.error) setInvites(toInvites((ci.data ?? []) as unknown as InviteRow[]));
    if (!b.error) setBirthdays(toBirthdays((b.data ?? []) as BirthdayRow[]));
    if (!s.error) setSkillsList(toSkills((s.data ?? []) as SkillsRow[]));
    if (!m.error) setMechanics(toMechanics((m.data ?? []) as MechanicRow[]));
    if (!v.error) setVouches(toVouches((v.data ?? []) as VouchRow[]));
    if (!l.error) setListings(toListings((l.data ?? []) as ListingRow[]));
    if (!u.error) setBuildUpdates(toBuildUpdates((u.data ?? []) as BuildUpdateRow[]));
    if (!ho.error) setHonours(toHonours((ho.data ?? []) as HonourRow[]));
    if (!aw.error) {
      const list = toAwards((aw.data ?? []) as AwardRow[]);
      setAwards(list);
      // The calendar only has rides from today on; ride awards need the past ones of their years.
      const window = bragRideWindow(list);
      if (window) {
        const rides = await db()
          .from('rides')
          .select('id, title, starts_at, ends_at, all_day, location, notes, category, labels, guests_welcome, cancelled_at')
          .gte('starts_at', window.from)
          .lt('starts_at', window.to);
        if (!rides.error) setBragRides(toBragRides((rides.data ?? []) as BragRideRow[]));
      } else {
        setBragRides([]);
      }
    }
    if (!no.error) setNominations(toNominations((no.data ?? []) as NominationRow[]));
    if (!bv.error) setMyVotes(toVotes((bv.data ?? []) as BragVoteRow[]));
    if (!rr.error) setPastRideRoutes(toRideRoutes(rr.data ?? []));
    if (!bt.error) setTallies(toTallies((bt.data ?? []) as { nomination_id: string; votes: number }[]));
    await loadMyReports();
    setReady(true);
  }, [approved, loadMyReports]);

  // Kept the same between renders, so a screen that loads on change doesn't load forever.
  const photosOnThisDay = useCallback(async () => {
    if (!approved) return [];
    const { data, error } = await db().rpc('photos_on_this_day');
    if (error) throw friendlyError(error);
    return ((data ?? []) as FeedJson[]).map(toFeedItem);
  }, [approved]);

  // One request per photo however many tiles ask at once.
  const signed = useCallback(async (bucket: string, path: string): Promise<MediaSource> => {
    const key = `${bucket}/${path}`;
    const kept = urls.current.get(key);
    if (kept && kept.until > Date.now()) return kept.url;
    const url = db()
      .storage.from(bucket)
      .createSignedUrl(path, URL_LIFE_S)
      .then(({ data, error }) => {
        if (error || !data) throw friendlyError(error);
        return data.signedUrl;
      });
    urls.current.set(key, { url, until: Date.now() + URL_KEEP_MS });
    url.catch(() => urls.current.delete(key));
    return url;
  }, []);
  const listingPhotoUrl = useCallback((path: string) => signed(BUCKET, path), [signed]);
  const buildPhotoUrl = useCallback((path: string) => signed(BUILD_BUCKET, path), [signed]);
  const bragPhotoUrl = useCallback((path: string) => signed(BRAG_BUCKET, path), [signed]);

  // Shrinks and uploads the phone's photos into my folder of a bucket. The paths that went up are
  // added to `uploaded` as they go, so a failure later can take them down again.
  const uploadPhotos = async (bucket: string, added: PickedMedia[], uploaded: string[]): Promise<BuildPhoto[]> => {
    const photos: BuildPhoto[] = [];
    for (const p of added) {
      const { file } = await prepareUpload(p);
      const path = uploadName((me as { id: string }).id, file.contentType);
      const { error } = await db().storage.from(bucket).upload(path, file.bytes, { contentType: file.contentType, upsert: false });
      if (error) throw friendlyError(error);
      uploaded.push(path);
      photos.push({ path, width: Math.round(file.width), height: Math.round(file.height) });
    }
    return photos;
  };

  useEffect(() => {
    Promise.resolve()
      .then(load)
      .catch(() => setReady(true));
  }, [load]);

  const value: SocialContextValue = {
    archive:{revision:archiveRevision,begin(screenGuard){
      if(!me || memberProblem(me))throw new ArchiveRefused();
      const captured=archiveLifetime.capture(archiveProjection),owned=storage.capture(),sdk=db();
      const guard=()=>{screenGuard();captured();owned();};
      const backend=createLiveArchiveBackend({ownerId:me.id,identity,url:SUPABASE_URL,key:SUPABASE_PUBLISHABLE_KEY,
        getSession:()=>sdk.auth.getSession(),assertBearer:storage.assertBearer,guard});
      return beginArchiveSession({owner:me.id,today,mode:'live',guard,changed:archiveChanged,photos:chat.beginArchivePhotos(guard),backend,open:createAlbumExportFiles().openBytes});
    }},
    historyRead:{phase:historyState.key===historyKey?historyState.phase:'loading',retry:()=>{void readHistory();}},
    plansRevision,
    pendingPlan: () => me ? submissions.pending(me.id) : null,
    loadPlans: async q => planPageFromJson(await planCall('informal_plans_page',{ p_scope:q.scope,p_cursor:q.cursor??null,p_limit:q.limit??30 })),
    loadPlan: async id => { const p = planFromJson(await planCall('informal_plan',{ p_id:id })); if (p && p.id!==id) throw new Error('That catch-up is unavailable.'); return p; },
    createPlan: async input => {
      refuse(memberProblem(me)); const current = planOwner();
      const result = submissions.submit(me!.id,input,newClientRef,current,async (request,saved) => {
        const result = await planRpc(planDb(),me!.id,current,'create_informal_plan',{ p_request:request,p_input:planInputJson(saved) });
        if(result.error){if(result.error.code==='P0001'&&planCreateRefusal(result.error.message))throw new PlanCreateRefused(result.error.message);throw friendlyError(result.error);}
        const id=result.data;
        if (typeof id!=='string') throw new Error('The catch-up could not be confirmed. Try again.'); return id;
      });
      setPlansRevision(v=>v+1);
      try { return await result; } finally { if (current()) setPlansRevision(v=>v+1); }
    },
    editPlan: (id,revision,input) => planWrite('edit_informal_plan',{p_id:id,p_revision:revision,p_input:planInputJson(input)}),
    answerPlan: (id,revision,answer) => planWrite('answer_informal_plan',{p_id:id,p_revision:revision,p_answer:answer}),
    cancelPlan: (id,revision) => planWrite('cancel_informal_plan',{p_id:id,p_revision:revision}),
    helpPostsRevision,
    loadHelpPosts: async (query) => helpPostPageFromJson(await call('help_posts_page', helpPostQueryArgs(query))),
    loadHelpPost: async (id) => helpPostFromRow(await call('help_post', { p_id: id })),
    saveHelpPost: async (input) => { const id = (await call('save_help_post', helpPostSaveArgs(input))) as string; setHelpPostsRevision(v => v + 1); return id; },
    setHelpPostStatus: async (id, action, expiresOn, chapterId) => { await call('set_help_post_status', helpPostStatusArgs(id, action, expiresOn, chapterId)); setHelpPostsRevision(v => v + 1); },
    takeDownHelpPost: async (id) => { await call('take_down_help_post', { p_id: id }); setHelpPostsRevision(v => v + 1); },
    ready,
    birthdays,
    setBirthday: async (month, day) => {
      refuse(memberProblem(me) ?? birthdayProblem(month, day));
      await call('set_birthday', { p_month: month, p_day: day });
      await load();
    },
    photosOnThisDay,
    skills,
    setSkills: async (list) => {
      refuse(skillsProblem(me, list));
      await call('set_skills', { p_skills: list });
      await load();
    },
    mechanics,
    vouches,
    saveMechanic: async (input) => {
      refuse(mechanicProblem(me, input, mechanics, club.positions));
      const id = (await call('save_mechanic', saveMechanicArgs(input))) as string;
      await load();
      return id;
    },
    archiveMechanic: async (id) => {
      refuse(archiveProblem(me, id, mechanics, club.positions));
      await call('archive_mechanic', { p_id: id });
      await load();
    },
    vouchMechanic: async (id, on) => {
      refuse(vouchProblem(me, id, mechanics));
      await call('vouch_mechanic', { p_id: id, p_on: on });
      await load();
    },
    listings,
    saveListing: async (input, added) => {
      // The same checks first, with stand-ins for the photos still to go up.
      const standIns = added.map((p, i) => ({ path: `${me?.id ?? ''}/new-${i}`, width: p.width, height: p.height }));
      refuse(listingProblem(me, { ...input, photos: [...input.photos, ...standIns] }, listings));
      const uploaded: string[] = [];
      let id: string;
      try {
        const photos: ListingPhoto[] = [...input.photos, ...(await uploadPhotos(BUCKET, added, uploaded))];
        id = (await call('save_listing', saveListingArgs(input, photos))) as string;
      } catch (e) {
        // Nothing half-saved: photos that went up for a listing that didn't are taken down again.
        if (uploaded.length) db().storage.from(BUCKET).remove(uploaded).then(() => undefined, () => undefined);
        throw e;
      }
      // It's saved: a reload that fails mustn't make it look as if it wasn't.
      await load().catch(() => undefined);
      return id;
    },
    markListingSold: async (id, sold) => {
      refuse(soldProblem(me, id, listings));
      await call('mark_listing_sold', { p_id: id, p_sold: sold });
      await load();
    },
    takeDownListing: async (id) => {
      refuse(takeDownProblem(me, id, listings, club.positions));
      await call('take_down_listing', { p_id: id });
      await load();
    },
    listingPhotoUrl,
    buildUpdates,
    postBuildUpdate: async (post, added) => {
      const standIns = added.map((p, i) => ({ path: `${me?.id ?? ''}/new-${i}`, width: p.width, height: p.height }));
      refuse(buildPostProblem(me, { ...post, photos: [...post.photos, ...standIns] }, club.bikes, buildUpdates));
      const uploaded: string[] = [];
      let id: string;
      try {
        const photos = [...post.photos, ...(await uploadPhotos(BUILD_BUCKET, added, uploaded))];
        id = (await call('post_build_update', { p_bike: post.bikeId, p_body: post.body, p_photos: photos })) as string;
      } catch (e) {
        if (uploaded.length) db().storage.from(BUILD_BUCKET).remove(uploaded).then(() => undefined, () => undefined);
        throw e;
      }
      await load().catch(() => undefined);
      return id;
    },
    takeDownBuildUpdate: async (id) => {
      refuse(buildTakeDownProblem(me, id, buildUpdates, club.positions));
      await call('take_down_build_update', { p_id: id });
      await load();
    },
    buildPhotoUrl,
    history,
    honours,
    saveHistoryEntry: async (input) => {
      refuse(historyProblem(me, input, history, club.positions, today));
      const id = (await call('save_history_entry', saveHistoryArgs(input))) as string;
      if(currentHistoryKey.current===historyKey && identity.revision()===sessionRevision){archiveChanged();await readHistory();}
      return id;
    },
    archiveHistoryEntry: async (id) => {
      refuse(archiveEntryProblem(me, id, history, club.positions));
      await call('archive_history_entry', { p_id: id });
      if(currentHistoryKey.current===historyKey && identity.revision()===sessionRevision){archiveChanged();await readHistory();}
    },
    saveHonour: async (input) => {
      refuse(honourProblem(me, input, honours, club.members, club.positions, today));
      const id = (await call('save_honour', saveHonourArgs(input))) as string;
      await load().catch(() => undefined);
      return id;
    },
    archiveHonour: async (id) => {
      refuse(archiveHonourProblem(me, id, honours, club.positions));
      await call('archive_honour', { p_id: id });
      await load().catch(() => undefined);
    },
    awards,
    nominations,
    myVotes,
    tallies,
    bragRides,
    allRideRoutes,
    openAward: async (input) => {
      refuse(openAwardProblem(me, input, club.positions, today));
      const id = (await call('open_award', openAwardArgs(input))) as string;
      await load().catch(() => undefined);
      return id;
    },
    archiveAward: async (id) => {
      refuse(archiveAwardProblem(me, id, awards, club.positions));
      await call('archive_award', { p_id: id });
      await load().catch(() => undefined);
    },
    nominate: async (input, added) => {
      // The same checks first, with a stand-in for a photo still to go up.
      const standIn = added ? { path: `${me?.id ?? ''}/new-0`, width: added.width, height: added.height } : input.photo;
      refuse(nominationProblem(me, { ...input, photo: standIn }, awards, nominations, bragRides, today));
      const uploaded: string[] = [];
      let id: string;
      try {
        const photo = added ? (await uploadPhotos(BRAG_BUCKET, [added], uploaded))[0] : input.photo;
        id = (await call('nominate', nominateArgs({ ...input, photo }))) as string;
      } catch (e) {
        if (uploaded.length) db().storage.from(BRAG_BUCKET).remove(uploaded).then(() => undefined, () => undefined);
        throw e;
      }
      await load().catch(() => undefined);
      return id;
    },
    withdrawNomination: async (id) => {
      refuse(withdrawProblem(me, id, nominations, awards, club.positions, today));
      await call('withdraw_nomination', { p_id: id });
      await load().catch(() => undefined);
    },
    castBragVote: async (id) => {
      refuse(voteProblem(me, id, nominations, awards, today));
      await call('cast_brag_vote', { p_nomination: id });
      await load().catch(() => undefined);
    },
    bragPhotoUrl,
    otherClubs,
    invites,
    saveOtherClub: async (input) => {
      refuse(clubProblem(me, input, otherClubs, club));
      const id = (await call('save_other_club', saveOtherClubArgs(input))) as string;
      await load().catch(() => undefined);
      return id;
    },
    archiveOtherClub: async (id) => {
      refuse(archiveClubProblem(me, id, otherClubs, club));
      await call('archive_other_club', { p_id: id });
      await load().catch(() => undefined);
    },
    saveInviteIn: async (input) => {
      refuse(inviteInProblem(me, input, otherClubs, invites, club, today));
      const id = (await call('save_invite_in', saveInviteInArgs(input))) as string;
      await load().catch(() => undefined);
      return id;
    },
    inviteClub: async (input) => {
      refuse(inviteOutProblem(me, input, otherClubs, invites, club, today));
      const id = (await call('invite_club', inviteClubArgs(input))) as string;
      await load().catch(() => undefined);
      return id;
    },
    answerInvite: async (input) => {
      refuse(answerProblem(me, input, invites, club));
      await call('answer_invite', answerInviteArgs(input));
      await load().catch(() => undefined);
    },
    archiveInvite: async (id) => {
      refuse(archiveInviteProblem(me, id, invites, club));
      await call('archive_invite', { p_id: id });
      await load().catch(() => undefined);
    },
    // Member content rules
    myOpenReports: [...myOpenReports.filter(r => r.kind !== 'gallery_media'),
      ...chat.reportedGalleryIds.map(targetId => ({ kind: 'gallery_media' as const, targetId }))],
    reportContent: async (kind, targetId, reason) => {
      if(kind==='lending_item') {
        refuse(memberProblem(me));const current=planOwner();
        const guard=()=>{if(!current())throw new Error('Your account changed. Open Borrow gear again.');};
        await reportLendingLive({auth:db().auth,transport:(token,g)=>lendingTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,g)},me!,guard,targetId,reason);guard();
        setMyOpenReports(prior=>prior.some(r=>r.kind==='lending_item'&&r.targetId===targetId)?prior:[...prior,{kind:'lending_item',targetId}]);lending.changed();
        // The report is confirmed. A queue refresh failure cannot undo the local hide or present submission as failed.
        try {
          const mine=((await planCall('my_open_reports',{},current))??[]) as {kind:string;target_id:string}[];guard();
          const fresh=mine.filter(r=>r.kind!=='message').map(r=>({kind:r.kind as ReportKind,targetId:r.target_id}));
          setMyOpenReports(fresh.some(r=>r.kind==='lending_item'&&r.targetId===targetId)?fresh:[...fresh,{kind:'lending_item',targetId}]);
        }catch{/* Keep the confirmed target hidden until a later successful refresh. */}
        return;
      }
      if(kind==='lost_property') {
        refuse(memberProblem(me));const current=planOwner();
        const guard=()=>{if(!current())throw new Error('Your account changed. Reopen Lost property.');};
        await reportLostPropertyLive({auth:db().auth,transport:(token,valid)=>myRideJobsTransport(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,token,valid)},me!,current,targetId,reason);guard();
        setMyOpenReports(prior=>prior.some(r=>r.kind==='lost_property'&&r.targetId===targetId)?prior:[...prior,{kind:'lost_property',targetId}]);lostProperty.changed();
        // Confirmation already hides this notice; an optional queue refresh cannot undo it.
        try {
          const mine=((await planCall('my_open_reports',{},current))??[]) as {kind:string;target_id:string}[];guard();
          const fresh=mine.filter(r=>r.kind!=='message').map(r=>({kind:r.kind as ReportKind,targetId:r.target_id}));
          setMyOpenReports(fresh.some(r=>r.kind==='lost_property'&&r.targetId===targetId)?fresh:[...fresh,{kind:'lost_property',targetId}]);
        }catch{/* Keep the confirmed hide until a later successful refresh. */}
        return;
      }
      if(kind==='informal_plan'){
        refuse(memberProblem(me));const current=planOwner();
        await reportPlanContent(planDb(),me!,current,targetId,reason);
        const mine=((await planCall('my_open_reports',{},current))??[]) as {kind:string;target_id:string}[];
        if(current())setMyOpenReports(mine.filter(r=>r.kind!=='message').map(r=>({kind:r.kind as ReportKind,targetId:r.target_id})));
        return;
      }
      const helpPost = kind === 'help_post' ? helpPostFromRow(await call('help_post', { p_id: targetId })) : null;
      refuse(reportContentProblem(me, kind, findReportTarget(kind, targetId, { listings, buildUpdates, nominations, mechanics, helpPosts: helpPost ? [helpPost] : [] }, club), reason));
      await call('report_content', { p_kind: kind, p_target: targetId, p_reason: reason });
      await loadMyReports();
    },
    contentReports: async () => {
      if (!approved) return [];
      const current = planOwner();
      const rows = await planCall('content_reports', {}, current);
      if (!current()) throw new Error('Your account changed. Open the reports again.');
      return ((rows ?? []) as ContentReportJson[]).map(toContentReport);
    },
    resolveContentReport: async (id, remove) => {
      const current=planOwner();await planCall('resolve_content_report', { p_report: id, p_remove: remove },current);
      if(!current())throw new Error('Your account changed. Open the reports again.');
      lending.changed();
      lostProperty.changed();
      chat.invalidateGallery();
      await chat.refresh();
      setHelpPostsRevision(v => v + 1);
      setPlansRevision(v => v + 1);
      await load();
    },
    refresh: async()=>{await Promise.all([load(),readHistory()]);},
  };
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}
