// Demo build: made-up members held in memory. Every action goes through demoActions, which
// applies the same rules the database enforces (checked by src/data/parity.test.ts).

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';
import { createMaintenanceDemoStore } from './bikeMaintenanceDemo';
import { createChosenRemindersDemo } from './chosenRemindersDemo';
import { ChosenRemindersDemoContext } from './chosenRemindersContext';
import { BikeMaintenanceDemoContext } from './bikeMaintenanceDemoContext';
import { useLendingHub } from './lending/LendingHub';
import { ClubAssetSource, createAssetSource, useClubAssetsHub } from './clubAssets/ClubAssetsHub';
import { useLostPropertyHub } from './lostPropertyHub';
import { DEFAULT_PREFS } from '../domain/notifications';
import { createDemoGuestPass } from './guestEventPassDemo';
import { CharityPlaceWaitRuntime } from './charityPlaceWaitContext';
import { listRideIns } from './rideInTogether';
import { melbourneDate } from '../domain/rides';
import { accessLevel } from '../domain/access';
import { settleActing } from '../domain/acting'; // Acting roles
import type { ClubData, NotificationPrefs } from '../domain/types';
import { ClubContext, RouteNotOnRideError, type ClubContextValue } from './clubContext';
import * as business from './businessActions';
import * as planning from './planningActions'; // Ride planning extras
import * as charity from './charityActions'; // Charity ride sign-ups
import * as rides from './rideActions'; // Rides made in the app
import { createRepeatRideDemo, listDemoPastRides, demoRepeatSource } from './repeatRideDemo';
import * as busExtras from './busExtrasActions'; // Rusty Bus extras
import * as act from './demoActions';
import { buildDemoData, DEMO_ROUTE_GPX, demoTodayClubRide, demoTodayRide } from './demoData';
import { bindDemoLive } from './liveRideSource';
import * as s4 from './demoStage4';
import * as attendanceRules from './demoAttendance';
import * as ledger from './ledgerActions';
import * as boardFiles from './boardFileActions';
import * as admin from './adminActions'; // Stage 5D
import * as docs from './documentActions';
import { financesAsSeenBy } from '../domain/financePrivacy';
import { forFamily } from './familyData'; // Family view
import { REVIEWER_DEMO_MEMBER } from '../domain/reviewer'; // Store review demo
import { appMode, demoSession } from './reviewMode';
import * as audit from './auditActions'; // National Auditor
import * as shop from './shopActions'; // The club shop
import * as acting from './actingActions'; // Acting roles
import { assertHomeSafeCurrent, createDemoHomeSafeLifetime, DemoHomeSafeLifetime } from './homeSafeLifetime';
import { AlbumExportLocalContent, createAlbumExportLocalContent } from './albumExportLocalContent';
import { useClubToday } from './useClubToday';
import { listGuestCharityEvents } from './guestCharityApi';
import { createDemoGuestPassSource, DemoGuestPassSource } from './demoGuestPassSource';
import { createHubBedWaitlistDemoStore } from './hubBedWaitlistDemo';
import { HubBedWaitlistDemoContext } from './hubBedWaitlistDemoContext';
import { createOfficerPractice, OfficerPracticeContext } from './officerPractice';

import { AppState } from 'react-native';
import { createDemoKnowledge } from './knowledgeShelf/demo';
import { connectKnowledgeActivity } from './knowledgeShelf/controller';

export function DemoClubProvider({ children }: { children: React.ReactNode }) {
  const lending = useLendingHub();
  const assets = useClubAssetsHub();
  const [reminders] = useState(() => createChosenRemindersDemo({newId:Crypto.randomUUID,now:()=>demoSession.now().toISOString()}));
  const lostProperty = useLostPropertyHub();
  const [maintenance] = useState(() => createMaintenanceDemoStore({
    sha256: value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
    newId: Crypto.randomUUID, now: () => demoSession.now().toISOString(),
    today: () => melbourneDate(demoSession.now().toISOString()),
  }));
  // Lane E: live ride. The demo gains a ride that's on right now, so live mode can be tried.
  // The club is built for the demo session's instant, the same one every other demo seed reads.
  const [raw, publishData] = useState<ClubData>(() => {
    // The session returns the same instant on every call, so both seeds see one moment.
    const club = buildDemoData(demoSession.now());
    // Ride comms bubbles: and a second one, so two rides' comms can be on at once.
    return { ...club, rides: [...club.rides, demoTodayRide(demoSession.now()), demoTodayClubRide(demoSession.now())] };
  });
  // Store review demo: the reviewers arrive signed in, as a Full member.
  const reviewing = appMode.reviewing();
  const [meId, setMeId] = useState<string | null>(reviewing ? REVIEWER_DEMO_MEMBER : null);
  const [homeSafe] = useState(() => createDemoHomeSafeLifetime(raw.members.find(m => m.id === meId) ?? null, raw.members));
  useLayoutEffect(() => homeSafe.onErase(id => assets?.erase('demo', id)), [homeSafe, assets]);
  const [guestPassSource] = useState(() => createDemoGuestPassSource(raw));
  const [assetSource] = useState(() => ({ ...createAssetSource(), read: guestPassSource.read,
    trusted: () => true, blocks: lending.demoBlocks }));
  useLayoutEffect(() => guestPassSource.subscribe(() => assetSource.publish(guestPassSource.read())), [assetSource, guestPassSource]);
  const [preferences] = useState(() => new Map<string, NotificationPrefs>());
  const [charitySession] = useState(() => ({ generation: 0, sourceGeneration: 0, ended: false }));
  const [charityRuntime] = useState(() => {
    const demo = createDemoGuestPass({
      data: guestPassSource.read, now: () => new Date().toISOString(),
      hash: text => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
      waitPorts: { newId: Crypto.randomUUID, commit: next => setData(next),
        rideChangesFor: id => preferences.get(id)?.rideChanges ?? DEFAULT_PREFS.rideChanges },
      offers: async rideId => {
        const data = guestPassSource.read(), ride = data.rides.find(r => r.id === rideId);
        const me = data.members.find(m => m.approval === 'approved' && m.status !== 'family');
        return ride && me ? listRideIns(true, { data, ride, me }) : [];
      },
    });
    return { demo, read: guestPassSource.read, source: () => charitySession.sourceGeneration, owner: homeSafe.selectedPersonaId,
      session: () => charitySession.ended || appMode.reviewing() !== reviewing ? null : charitySession.generation, newId: Crypto.randomUUID };
  });
  useLayoutEffect(() => {
    const stop = guestPassSource.subscribe(() => { charitySession.sourceGeneration++; charityRuntime.demo.sourceChanged(); });
    const erase = homeSafe.onErase(id => {
      if (homeSafe.selectedPersonaId() === id) charitySession.generation++;
      reminders.erase(id);
      preferences.delete(id); charityRuntime.demo.accountErased(id);
    });
    return () => { stop(); erase(); };
  }, [charityRuntime, charitySession, guestPassSource, homeSafe, preferences, reminders]);
  const [albumContent] = useState(() => createAlbumExportLocalContent(guestPassSource.read()));
  const [waitlist] = useState(() => createHubBedWaitlistDemoStore({
    read: guestPassSource.read, commit: commitHubRegistration, now: () => new Date().toISOString(), newId: Crypto.randomUUID,
    sha256: value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
  }));
  useLayoutEffect(() => {
    const offSource = guestPassSource.subscribe(waitlist.sourceChanged);
    const offErase = homeSafe.onErase(waitlist.accountErased);
    return () => { offSource(); offErase(); };
  }, [guestPassSource, homeSafe, waitlist]);
  const mounted = useRef(false);
  const [knowledgeStore] = useState(() => createDemoKnowledge({
    owner: homeSafe.selectedPersonaId, generation: () => charitySession.generation,
    modeCurrent: () => mounted.current && !charitySession.ended && appMode.reviewing() === reviewing,
    read: guestPassSource.read, now: () => demoSession.now().toISOString(), newId: Crypto.randomUUID,
    commitDocument: next => setData(next),
  }));
  useLayoutEffect(() => {
    const {source} = knowledgeStore;
    const stopActivity = connectKnowledgeActivity(source, {
      currentState: AppState.currentState ?? null,
      addEventListener: (event, listener) => AppState.addEventListener(event, listener),
    });
    const stopSource = guestPassSource.subscribe(source.retire);
    const stopIdentity = homeSafe.subscribeIdentity(source.retire);
    const stopErase = homeSafe.onErase(knowledgeStore.eraseAccount);
    const stopMode = appMode.onSwitch(source.retire);
    return () => { stopMode(); stopErase(); stopIdentity(); stopSource(); stopActivity(); };
  }, [guestPassSource, homeSafe, knowledgeStore]);
  const [practice] = useState(() => createOfficerPractice({
    read: guestPassSource.read, commit: next => setData(next), discard: guestPassSource.publish,
    now: () => new Date().toISOString(), selected: homeSafe.selectedPersonaId, capturePersona: homeSafe.capturePersona,
    mounted: () => mounted.current && !charitySession.ended && appMode.reviewing() === reviewing,
  }));
  useLayoutEffect(() => {
    mounted.current = true;
    const offMode = appMode.onSwitch(() => { charitySession.ended = true; practice.dispose(); homeSafe.end(); });
    const offErase = homeSafe.onErase(id => { if (id === homeSafe.selectedPersonaId()) practice.close(); });
    const offSource = guestPassSource.subscribe(practice.sourceChanged);
    return () => {
      mounted.current = false;
      offMode(); offErase(); offSource(); practice.dispose();
    };
  }, [homeSafe, charitySession, guestPassSource, practice]);
  const selectPersona = (id: string | null) => {
    if (homeSafe.selectedPersonaId() !== id) { charitySession.generation++; practice.close(); }
    homeSafe.select(id);
    setMeId(id);
  };
  const setData = (next: React.SetStateAction<ClubData>) => {
    // Commit once, before observers or React rendering: persona filtering must never
    // look like the removal of a booking/host, and batched updates cannot erase a transition.
    const proposed = next;
    next = typeof proposed === 'function' ? current => practice.prepare(proposed(current)) : practice.prepare(proposed);
    const accepted = typeof next === 'function' ? next(guestPassSource.read()) : next;
    const beforeMembers = guestPassSource.read().members;
    if (beforeMembers !== accepted.members) {
      const after = new Map(accepted.members.map(member => [member.id, member]));
      for (const member of beforeMembers) {
        const nextMember = after.get(member.id) ?? null;
        if (member !== nextMember) reminders.reconcile(member.id, {member, hasAuth:true}, {member:nextMember, hasAuth:!!nextMember});
      }
    }
    albumContent.publish(accepted);
    homeSafe.updateMembers(accepted.members);
    publishData(accepted);
    guestPassSource.publish(accepted);
  };
  function commitHubRegistration(next: ClubData, rideId: string, memberId: string): void {
    waitlist.registrationChanged(rideId, memberId);
    setData(next);
  }
  // The routes' GPX files, by route id, apart from the club data as the database keeps them.
  const routeFiles = useRef(new Map(Object.entries(DEMO_ROUTE_GPX)));
  const repeatCreation = useRef(createRepeatRideDemo());
  const today = useClubToday(); // the club's day, wherever the phone is, moving on at Melbourne midnight
  // Acting roles: the club as it stands today, a stint past its until date ended. Every action,
  // guard and screen reads these rows, so writing them back is the demo's lazy close.
  const data = useMemo(() => settleActing(raw, today), [raw, today]);
  useLayoutEffect(() => { guestPassSource.publish(data); }, [data, guestPassSource]);

  const me = useMemo(() => data.members.find((m) => m.id === meId) ?? null, [data.members, meId]);
  const level = accessLevel(me, data.positions);
  // Family view: Family see only what the database would hand them.
  const shown = useMemo(() => ({ ...financesAsSeenBy(level === 'family' && me ? forFamily(data, me) : data, me),
    notificationPrefs: me ? preferences.get(me.id) ?? null : null }), [level, me, data, preferences]);
  useEffect(() => bindDemoLive(() => ({ data, me })), [data, me]);
  // Every ordinary action builds on the last accepted publication, including writes in the same React batch.
  const ctx: act.DemoCtx = { get data() { return guestPassSource.read(); }, me, today };
  const ownsPersona = homeSafe.capturePersona(meId);
  const fresh = (requireCurrentPersona = false): act.DemoCtx => {
    if (requireCurrentPersona) assertHomeSafeCurrent(() => mounted.current && ownsPersona());
    return { ...ctx };
  };
  const keep = (next: ClubData, erasedOwner?: string) => {
    const accepted = erasedOwner && homeSafe.selectedPersonaId() === erasedOwner ? practice.retire(next) : next;
    if (erasedOwner) homeSafe.erase(erasedOwner);
    setData(accepted);
  };
  const refresh = useCallback(async () => {}, []);

  const value: ClubContextValue = {
    knowledgeShelfSource: knowledgeStore.source,
    mode: 'demo',
    isDemo: true,
    loading: false,
    data: shown,
    me,
    level,
    today,
    authEmail: null,
    needsApplication: false,
    loadError: null,
    refreshError: null,

    signInAs: selectPersona,
    sendCode: async () => {
      throw new Error('No emails go out in the demo. Pick someone below instead.');
    },
    verifyCode: async () => {
      throw new Error('No emails go out in the demo. Pick someone below instead.');
    },
    // Signing out of the review demo goes back to the real sign-in screen.
    signOut: async () => (reviewing ? appMode.endReview() : selectPersona(null)),
    // Ends the way signing out does, so store review mode (which signs out to the real sign-in) works the same.
    deleteMyAccount: async () => {
      const current = fresh(true);
      const next = act.deleteMyAccount(current);
      maintenance.eraseOwner(current.me!.id);
      lending.eraseAccount(current.me!.id);
      lostProperty.eraseAccount(current.me!.id);
      keep(next, current.me!.id);
      await value.signOut();
    },
    refresh,

    submitApplication: async (input) => {
      const result = act.apply(ctx, input);
      setData(result.data);
      selectPersona(result.id);
    },
    approveMember: async (memberId, status) => setData(act.approve(ctx, memberId, status)),
    // Member content rules
    acceptPostingRules: async () => setData(act.acceptPostingRules(ctx)),
    suspendAccess: async (memberId) => setData(act.suspendAccess(ctx, memberId)),
    restoreAccess: async (memberId) => setData(act.restoreAccess(ctx, memberId)),
    setRoadName: async (memberId, roadName) => setData(act.setRoadName(ctx, memberId, roadName)),
    demoClearBio: (memberId) => setData((d) => ({ ...d, members: d.members.map((m) => (m.id === memberId ? { ...m, bio: null } : m)) })),
    declineMember: async (memberId) => setData(act.decline(ctx, memberId)),
    setMemberStatus: async (memberId, status, byRequest) => setData(act.setStatus(ctx, memberId, status, byRequest ?? false)),
    saveProfile: async (profile, priv) => setData(act.saveProfile(ctx, profile, priv)),
    saveBike: async (bike, reg) => keep(act.saveBike(fresh(), bike, reg).data),
    removeBike: async (bikeId) => {
      const current = fresh();
      const next = act.removeBike(current, bikeId);
      const bike = current.data.bikes.find(b => b.id === bikeId);
      if (bike) maintenance.archiveBike(bike);
      keep(next);
    },
    saveContact: async (contact) => setData(act.saveContact(ctx, contact)),
    removeContact: async (contactId) => setData(act.removeContact(ctx, contactId)),
    appoint: async (memberId, chapterId, role) => setData(act.appoint(ctx, memberId, chapterId, role)),
    endPosition: async (positionId) => setData(act.endTerm(ctx, positionId)),
    setRsvp: async (rideId, answer) => setData(act.setRsvp(ctx, rideId, answer)),

    // Stage 5: meetings and votes
    saveMeeting: async (input) => {
      const result = business.saveMeeting(ctx, input);
      setData(result.data);
      return result.id;
    },
    cancelMeeting: async (id) => setData(business.cancelMeeting(ctx, id)),
    saveMinutes: async (id, text) => keep(business.saveMinutes(fresh(), id, text)),
    shareMinutes: async (id) => keep(business.shareMinutes(fresh(), id)),
    approveMinutes: async (id) => keep(business.approveMinutes(fresh(), id)),
    saveActionItem: async (input) => keep(business.saveActionItem(fresh(), input).data),
    setActionDone: async (id, done) => setData(business.setActionDone(ctx, id, done)),
    openVote: async (input) => {
      const result = business.openVote(ctx, input);
      setData(result.data);
      return result.id;
    },
    castBallot: async (voteId, choice) => setData(business.castBallot(ctx, voteId, choice)),
    closeVote: async (voteId, casting) => setData(business.closeVote(ctx, voteId, casting)),
    // Stage 4
    openCheckin: async (input) => {
      const result = s4.openCheckin(ctx, input);
      setData(result.data);
      return result.id;
    },
    checkinCode: async (sessionId) => s4.checkinCode(ctx, sessionId),
    checkIn: async (code) => {
      const result = s4.checkIn(ctx, code);
      setData(result.data);
      return result.id;
    },
    askCheckIn: async (at) => {
      const result = s4.askCheckIn(ctx, at);
      setData(result.data);
      return result.id;
    },
    answerCheckin: async (sessionId, memberId, here) => keep(s4.answerCheckin(fresh(), sessionId, memberId, here)),
    markAttendance: async (sessionId, memberId, present) => keep(s4.markAttendance(fresh(), sessionId, memberId, present)),
    closeCheckin: async (sessionId) => setData(s4.closeCheckin(ctx, sessionId)),
    designateBig4: async (rideId, chapterId) => setData(attendanceRules.designateBig4(ctx, rideId, chapterId)),
    undesignateBig4: async (rideId) => setData(attendanceRules.undesignateBig4(ctx, rideId)),
    setExemption: async (sessionId, memberId, reason) => setData(attendanceRules.setExemption(ctx, sessionId, memberId, reason)),
    // Big 4 RSVP rules and the 5.5 notice
    setBig4Waiver: async (rideId, memberId, ground) => setData(attendanceRules.setBig4Waiver(ctx, rideId, memberId, ground)),
    giveStatusNotice: async (memberId, input) => {
      const result = attendanceRules.giveStatusNotice(ctx, memberId, input);
      setData(result.data);
      return result.id;
    },
    respondToNotice: async (noticeId, response) => setData(attendanceRules.respondToNotice(ctx, noticeId, response)),
    closeStatusNotice: async (noticeId, outcome, note) => setData(attendanceRules.closeStatusNotice(ctx, noticeId, outcome, note)),
    decideApplication: async (memberId, status, votes, note) => setData(s4.decideApplication(ctx, memberId, status, votes, note)),
    recordFngReview: async (memberId, atMonths, outcome, votes, note) =>
      setData(s4.recordFngReview(ctx, memberId, atMonths, outcome, votes, note)),
    setFeeRate: async (chapterId, fy, status, amountCents, dueOn) => setData(s4.setFeeRate(ctx, chapterId, fy, status, amountCents, dueOn)),
    setPaymentDetails: async (details) => setData(s4.setPaymentDetails(ctx, details)),
    raiseFees: async (chapterId, fy) => {
      const result = s4.raiseFees(ctx, chapterId, fy);
      setData(result.data);
      return result.count;
    },
    recordAgm: async (heldOn) => setData(s4.recordAgm(ctx, heldOn)),
    raiseCharge: async (memberId, description, amountCents, dueOn) => setData(s4.raiseCharge(ctx, memberId, description, amountCents, dueOn)),
    waiveCharge: async (chargeId) => setData(s4.waiveCharge(ctx, chargeId)),
    claimPayment: async (chargeId, amountCents, paidOn, method, reference) =>
      setData(s4.claimPayment(ctx, chargeId, amountCents, paidOn, method, reference)),
    recordPayment: async (chargeId, amountCents, paidOn, method, reference) =>
      setData(s4.recordPayment(ctx, chargeId, amountCents, paidOn, method, reference)),
    confirmPayment: async (paymentId) => setData(s4.confirmPayment(ctx, paymentId)),
    rejectPayment: async (paymentId) => setData(s4.rejectPayment(ctx, paymentId)),
    setCrew: async (rideId, memberId, role) => setData(act.setCrew(ctx, rideId, memberId, role)),
    leaveCrew: async (rideId, memberId) => setData(act.leaveCrew(ctx, rideId, memberId)),
    saveRoute: async (input, rideId) => {
      const result = act.saveRoute(fresh(), input);
      if (input.gpx !== null) routeFiles.current.set(result.id, act.storedGpx(input.gpx));
      keep(result.data);
      if (rideId) {
        try {
          keep(act.setRideRoute(fresh(), rideId, result.id));
        } catch (e) {
          throw new RouteNotOnRideError(result.id, (e as Error).message);
        }
      }
      return result.id;
    },
    archiveRoute: async (routeId) => setData(act.archiveRoute(ctx, routeId)),
    setRideRoute: async (rideId, routeId) => setData(act.setRideRoute(ctx, rideId, routeId)),
    routeGpx: async (routeId) => act.routeGpx(ctx, routeFiles.current, routeId),
    saveBriefing: async (rideId, input, seen) => setData(act.saveBriefing(ctx, rideId, input, seen)),
    readBriefing: async (rideId, seen) => setData(act.readBriefing(ctx, rideId, seen)),
    publishRoadRules: async (input, seen) => setData(act.publishRoadRules(ctx, input, seen)),
    signRoadRules: async (version) => setData(act.signRoadRules(ctx, version)),
    bookBus: async (input) => {
      const result = act.bookBus(ctx, input);
      setData(result.data);
      return result.id;
    },
    decideBus: async (bookingId, yes, reason) => setData(act.decideBus(ctx, bookingId, yes, reason)),
    cancelBus: async (bookingId) => setData(act.cancelBus(ctx, bookingId)),
    // Rusty Bus extras
    changeBus: async (bookingId, input) => keep(busExtras.changeBus(fresh(), bookingId, input)),
    handBusKeys: async (toId, note) => keep(busExtras.handBusKeys(fresh(), toId, note).data),
    logBusKm: async (input) => keep(busExtras.logBusKm(fresh(), input).data),
    logBusCost: async (input) => keep(busExtras.logBusCost(fresh(), input).data),
    strikeBusKm: async (id) => keep(busExtras.strikeBusKm(fresh(), id)),
    strikeBusCost: async (id) => keep(busExtras.strikeBusCost(fresh(), id)),
    // Ride planning extras
    setBikeRange: async (bikeId, rangeKm) => keep(planning.setBikeRange(fresh(), bikeId, rangeKm)),
    saveRidePlan: async (rideId, stops, seen) => keep(planning.saveRidePlan(fresh(), rideId, stops, seen)),
    rateRoute: async (routeId, stars, comment) => keep(planning.rateRoute(fresh(), routeId, stars, comment)),
    callRide: async (rideId, state, reason, newDay) => keep(planning.callRide(fresh(), rideId, state, reason, newDay)),
    saveHub: async (rideId, input) => keep(planning.saveHub(fresh(), rideId, input)),
    registerHub: async (rideId, input) => {
      const current = fresh(true);
      const next = planning.registerHub({ ...current, me: homeSafe.currentMember(current.me) }, rideId, input);
      commitHubRegistration(next, rideId, current.me!.id);
    },
    withdrawHub: async rideId => {
      const current = fresh(true);
      const next = planning.withdrawHub({ ...current, me: homeSafe.currentMember(current.me) }, rideId);
      commitHubRegistration(next, rideId, current.me!.id);
    },
    // Rides made in the app
    listPastRides: async (cursor) => listDemoPastRides(fresh(), cursor),
    repeatRideSource: async (id) => demoRepeatSource(fresh(), id),
    repeatRide: async (attempt) => {
      const result = repeatCreation.current(fresh(), attempt);
      keep(result.data);
      return result.id;
    },
    saveRide: async (input, id) => {
      const result = rides.saveRide(fresh(), input, id);
      keep(result.data);
      return result.id;
    },
    setRideCalledOff: async (id, off) => keep(rides.setRideCalledOff(fresh(), id, off)),
    takeOverRide: async (id) => keep(rides.takeOverRide(fresh(), id)),
    setRideLegs: async (ids) => keep(rides.setRideLegs(fresh(), ids)),
    // Charity ride sign-ups
    saveCharity: async (rideId, input) => keep(charity.saveCharity(fresh(), rideId, input)),
    signUpCharity: async (rideId, input) => keep(charity.signUpCharity(fresh(), rideId, input)),
    withdrawCharity: async (rideId) => keep(charity.withdrawCharity(fresh(), rideId)),
    bookGuestPlace: charityRuntime.demo.directBook,
    listGuestCharityEvents: (rideId) => listGuestCharityEvents(rideId, fresh()),
    removeWebsiteSignup: async (id) => keep(charity.removeWebsiteSignup(fresh(), id)),
    askSwap: async (rideId, toId, note) => {
      const result = planning.askSwap(fresh(), rideId, toId, note);
      keep(result.data);
      return result.id;
    },
    answerSwap: async (swapId, yes) => keep(planning.answerSwap(fresh(), swapId, yes)),
    withdrawSwap: async (swapId) => keep(planning.withdrawSwap(fresh(), swapId)),
    // Lane E: notifications
    saveNotificationPrefs: async prefs => {
      const owner = fresh(true).me!;
      preferences.set(owner.id, { ...prefs });
      setData(d => ({ ...d }));
    },
    // Stage 5B: treasurer
    recordCredit: async (input) => {
      const result = ledger.recordCredit(ctx, input);
      setData(result.data);
      return result.id;
    },
    recordDebit: async (input) => {
      const result = ledger.recordDebit(ctx, input);
      setData(result.data);
      return result.id;
    },
    approveDebit: async (id) => setData(ledger.approveDebit(ctx, id)),
    payDebit: async (id, paidOn) => setData(ledger.payDebit(ctx, id, paidOn)),
    voidEntry: async (id, reason) => setData(ledger.voidEntry(ctx, id, reason)),
    addFeePayment: async (paymentId) => setData(ledger.addFeePayment(ctx, paymentId).data),
    setOpening: async (chapterId, fy, amountCents) => setData(ledger.setOpening(ctx, chapterId, fy, amountCents)),
    setCashFloat: async (fy, amountCents) => setData(ledger.setCashFloat(ctx, fy, amountCents)),
    saveBudget: async (chapterId, fy, lines) => setData(ledger.saveBudget(ctx, chapterId, fy, lines)),
    approveBudget: async (chapterId, fy, voteId) => setData(ledger.approveBudget(ctx, chapterId, fy, voteId)),
    reopenBudget: async (chapterId, fy) => setData(ledger.reopenBudget(ctx, chapterId, fy)),
    presentReport: async (month) => setData(ledger.presentReport(ctx, month)),
    saveMeetingReport: async (id, input) => {
      const result = ledger.saveMeetingReport(ctx, id, input);
      setData(result.data);
      return result.id;
    },
    presentMeetingReport: async (id) => setData(ledger.presentMeetingReport(ctx, id)),
    deleteMeetingReport: async (id) => setData(ledger.deleteMeetingReport(ctx, id)),
    attachMeetingReportPdf: async (id, file) => setData(ledger.attachMeetingReportPdf(ctx, id, file)),
    removeMeetingReportPdf: async (id) => setData(ledger.removeMeetingReportPdf(ctx, id)),
    meetingReportPdfUrl: async (path) => path, // the demo keeps the picked file's own address
    addBoardFile: async (folder, file) => {
      const result = boardFiles.addBoardFile(ctx, folder, file);
      setData(result.data);
      return result.id;
    },
    removeBoardFile: async (id) => setData(boardFiles.removeBoardFile(ctx, id)),
    boardFileUrl: async (path) => boardFiles.demoBoardFileUrl(path),
    // Stage 5D: board and admin
    recordConduct: async (input) => {
      const result = admin.recordConduct(ctx, input);
      setData(result.data);
      return result.id;
    },
    holdConduct: async (id, until, reason) => setData(admin.holdConduct(ctx, id, until, reason)),
    removeConduct: async (id) => setData(admin.removeConduct(ctx, id)),
    lodgeAppeal: async (id, grounds) => setData(admin.lodgeAppeal(ctx, id, grounds)),
    setHearing: async (id, panelIds, hearingOn) => setData(admin.setHearing(ctx, id, panelIds, hearingOn)),
    decideAppeal: async (id, outcome, note) => setData(admin.decideAppeal(ctx, id, outcome, note)),
    withdrawAppeal: async (id) => setData(admin.withdrawAppeal(ctx, id)),
    proposeMerch: async (input) => {
      const result = admin.proposeMerch(ctx, input);
      setData(result.data);
      return result.id;
    },
    decideMerch: async (id, yes, reason) => setData(admin.decideMerch(ctx, id, yes, reason)),
    closeMerch: async (id) => setData(admin.closeMerch(ctx, id)),
    orderMerch: async (input) => {
      const result = admin.orderMerch(ctx, input);
      setData(result.data);
      return result.id;
    },
    decideOrder: async (id, yes, reason) => setData(admin.decideOrder(ctx, id, yes, reason)),
    payOrder: async (id, paidOn) => {
      const result = admin.payOrder(ctx, id, paidOn);
      setData(result.data);
      return result.id;
    },
    handOver: async (id) => setData(admin.handOver(ctx, id)),
    cancelOrder: async (id) => setData(admin.cancelOrder(ctx, id)),
    // The club shop. The demo has no Make: an order is sent the moment it's placed.
    placeShopOrder: async (input) => {
      const r = shop.placeShopOrder(fresh(), input);
      keep(r.data);
      return { orderId: r.id, status: (r.data.shopOrders ?? []).find((o) => o.id === r.id)?.status ?? 'sent' };
    },
    cancelShopOrder: async (id) => keep(shop.cancelShopOrder(fresh(), id)),
    setShopOrderArchived: async (id, archived) => keep(shop.setShopOrderArchived(fresh(), id, archived)),
    saveDeliveryAddress: async (address) => keep(shop.saveDeliveryAddress(fresh(), address)),
    payShopOrder: async (id, paidOn, cents) => {
      const r = shop.payShopOrder(fresh(), id, paidOn, cents);
      keep(r.data);
      return r.id;
    },
    handOverShopOrder: async (id) => keep(shop.handOverShopOrder(fresh(), id)),
    markShopOrderAtSupplier: async (id) => keep(shop.markShopOrderAtSupplier(fresh(), id)),

    resendShopOrder: async (id) => {
      keep(shop.resendShopOrder(fresh(), id));
      return 'sent';
    },
    setShopDesign: async (input) => {
      const r = shop.setShopDesign(fresh(), input);
      keep(r.data);
      return r.id;
    },
    setShopGarment: async (input) => {
      const r = shop.setShopGarment(fresh(), input);
      keep(r.data);
      return r.id;
    },
    setShopShipping: async (input) => keep(shop.setShopShipping(fresh(), input)),
    addShopPicture: async (input, picked) => keep(shop.addShopPicture(fresh(), input, picked.uri)),
    removeShopPicture: async (id) => keep(shop.removeShopPicture(fresh(), id)),
    nameShopRunner: async (memberId) => keep(shop.nameShopRunner(fresh(), memberId)),
    unnameShopRunner: async (memberId) => keep(shop.unnameShopRunner(fresh(), memberId)),
    proposeContribution: async (input) => {
      const result = admin.proposeContribution(ctx, input);
      setData(result.data);
      return result.id;
    },
    decideContribution: async (id, chapterId, voteId) => setData(admin.decideContribution(ctx, id, chapterId, voteId)),
    withdrawContribution: async (id) => setData(admin.withdrawContribution(ctx, id)),
    proposeChapter: async (input) => {
      const result = admin.proposeChapter(ctx, input);
      setData(result.data);
      return result.id;
    },
    settleChapter: async (id, voteId) => {
      const result = admin.settleChapter(ctx, id, voteId);
      setData(result.data);
      return result.chapterId;
    },
    withdrawChapter: async (id) => setData(admin.withdrawChapter(ctx, id)),
    // The National Auditor (saving a report then issuing it happens in one press, so build on the latest)
    raiseAuditRequest: async (input) => {
      const r = audit.raiseAuditRequest(fresh(), input);
      keep(r.data);
      return r.id;
    },
    answerAuditRequest: async (id, answer) => keep(audit.answerAuditRequest(fresh(), id, answer)),
    closeAuditRequest: async (id, note) => keep(audit.closeAuditRequest(fresh(), id, note)),
    saveAuditReport: async (input) => {
      const r = audit.saveAuditReport(fresh(), input);
      keep(r.data);
      return r.id;
    },
    issueAuditReport: async (id) => keep(audit.issueAuditReport(fresh(), id)),
    deleteAuditReport: async (id) => keep(audit.deleteAuditReport(fresh(), id)),
    renewAuditor: async () => keep(audit.renewAuditor(fresh())),
    // Stage 5C: document library
    createDocument: async (input) => {
      const result = docs.createDocument(ctx, input);
      setData(result.data);
      return result.id;
    },
    publishDocumentVersion: async (documentId, expected, input) => {
      const result = docs.publishDocumentVersion(ctx, documentId, expected, input);
      setData(result.data);
      return result.id;
    },
    recordDocumentApproval: async (versionId, approval) => setData(docs.recordDocumentApproval(ctx, versionId, approval)),
    markDocumentReviewed: async (documentId) => setData(docs.markDocumentReviewed(ctx, documentId)),
    signDocument: async (versionId) => setData(docs.signDocument(ctx, versionId)),
    loadDocumentBody: async (versionId) => (ctx.data.documentVersions ?? []).find((v) => v.id === versionId)?.body ?? '',
    // Acting roles: each writer runs its check on the latest rows, as the RPC does.
    appointActing: async (memberId, chapterId, role, until, why) => keep(acting.appointActing(fresh(), memberId, chapterId, role, until, why)),
    requestCover: async (positionId, memberId, until, why) => keep(acting.requestCover(fresh(), positionId, memberId, until, why)),
    requestActing: async (memberId, chapterId, role, coversId, until, why) =>
      keep(acting.requestActing(fresh(), memberId, chapterId, role, coversId, until, why)),
    withdrawActingRequest: async (requestId) => keep(acting.withdrawActingRequest(fresh(), requestId)),
    confirmActing: async (requestId) => keep(acting.confirmActing(fresh(), requestId)),
    setActingUntil: async (positionId, until) => keep(acting.setActingUntil(fresh(), positionId, until)),
    openActingVote: async (requestId, quorum, closesAt, meetingId) => {
      const r = acting.openActingVote(fresh(), requestId, quorum, closesAt, meetingId);
      keep(r.data);
      return r.id;
    },
  };

  return <ClubContext.Provider value={value}><BikeMaintenanceDemoContext.Provider value={maintenance}><DemoHomeSafeLifetime.Provider value={homeSafe}><DemoGuestPassSource.Provider value={guestPassSource}>
    <HubBedWaitlistDemoContext.Provider value={waitlist}><AlbumExportLocalContent.Provider value={albumContent.capture}>
      <ClubAssetSource.Provider value={assetSource}><CharityPlaceWaitRuntime.Provider value={charityRuntime}>
        <OfficerPracticeContext.Provider value={practice.context}><ChosenRemindersDemoContext.Provider value={reminders}>
          {children}
        </ChosenRemindersDemoContext.Provider></OfficerPracticeContext.Provider>
      </CharityPlaceWaitRuntime.Provider></ClubAssetSource.Provider>
    </AlbumExportLocalContent.Provider></HubBedWaitlistDemoContext.Provider>
  </DemoGuestPassSource.Provider></DemoHomeSafeLifetime.Provider></BikeMaintenanceDemoContext.Provider></ClubContext.Provider>;
}
