// App feedback: the demo's two samples held in memory, or the live database (public.list_app_feedback,
// scoped by the server). The live list belongs to the reader session and its keeper privilege.
// Screenshots go up to the feedback-media bucket, into the sender's own folder.

import type { SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import type { PickedMedia } from '../domain/chat';
import { answerFeedbackProblem, feedbackSeenBy, isFeedbackKeeper, sendFeedbackProblem, type Feedback } from '../domain/feedback';
import { displayName } from '../domain/profile';
import { prepareUpload } from './chat/media';
import { uploadName } from './chat/liveChat';
import { NotAllowedError, useClub } from './clubContext';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './config';
import { demoAnswerFeedback, demoFeedback, demoSendFeedback, toFeedback, type AppDetails, type FeedbackDraft, type FeedbackRow } from './feedbackData';
import { DemoHomeSafeLifetime, LiveHomeSafeLifetime } from './homeSafeLifetime';
import { homeSafeTransport } from './homeSafeLive';
import { liveSessionIdFromAccessToken } from './liveSessionIdentity';
import { appMode, demoSession, liveDataOn } from './reviewMode';
import { accountAuthStorage, friendlyError, supabase } from './supabase';

const BUCKET = 'feedback-media';
/** Shown until the database part is switched on. */
export const NOT_ON_YET = 'Feedback isn’t switched on yet. Try again after the next update.';
export const FEEDBACK_SEND_UNCONFIRMED = 'We couldn’t confirm whether it was sent. Check Your feedback before sending again.';
const URL_LIFE_S = 60 * 60;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type Current = () => boolean;
type Scope = { key: string; current: Current };

export interface FeedbackValue {
  /** False until the first load arrives. */
  ready: boolean;
  /** What this member may see: their own, or the lot for a keeper, in Board order. */
  feedback: Feedback[];
  loadError: string | null;
  /** What the app attaches to every report. */
  details: AppDetails;
  formScope: Scope;
  /** Resolves on acceptance. The originating form also owns the subsequent history read. */
  send: (draft: Omit<FeedbackDraft, 'screenshotPath'>, screenshot: PickedMedia | null, formCurrent?: Current) => Promise<void>;
  /** A keeper sets the status and, with words, the reply. */
  answer: (id: string, status: string, reply: string) => Promise<void>;
  /** A short-lived link to a screenshot (null in the demo, which has none). */
  screenshotUrl: (path: string) => Promise<string>;
  refresh: () => Promise<void>;
}

// The feedback table isn't in the generated types, so it goes through an untyped client.
const db = () => supabase() as unknown as SupabaseClient;

/** "Android 15 · SM-S938B", "iOS 19.1 · iPhone", or "web · Chrome…": enough to chase a bug. */
function deviceOf(): string {
  if (Platform.OS === 'web') {
    // "web · Chrome 153": the browser and its version, not the whole user agent string.
    const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
    const browser = /(Edg|Firefox|Chrome|Safari)\/(\d+)/.exec(ua);
    return browser ? `web · ${browser[1] === 'Edg' ? 'Edge' : browser[1]} ${browser[2]}` : 'web';
  }
  const c = Platform.constants as { Model?: string; Brand?: string; systemName?: string; osVersion?: string; interfaceIdiom?: string };
  const os = Platform.OS === 'ios' ? `iOS ${Platform.Version}` : `Android ${Platform.Version}`;
  const model = Platform.OS === 'android' ? c.Model : c.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone';
  return [os, model].filter(Boolean).join(' · ');
}

/** Read once: the version, the update (or "embedded" for the build's own code) and the phone. */
let details: AppDetails | null = null;
export function appDetails(): AppDetails {
  details ??= {
    appVersion: Constants.expoConfig?.version ?? '',
    build: Updates.updateId ?? (Updates.isEmbeddedLaunch ? 'embedded' : ''),
    device: deviceOf(),
  };
  return details;
}

interface State {
  readerKey: string | null;
  ready: boolean;
  feedback: Feedback[];
  loadError: string | null;
}

const emptyList: State = { readerKey: null, ready: false, feedback: [], loadError: null };
const startState = (): State => liveDataOn() ? emptyList : { ...emptyList, ready: true, feedback: demoFeedback(demoSession.now()) };
let state: State = startState();
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
let loads = 0;
let lastPublishedLoad = 0;
let modeRevision = 0;
appMode.onSwitch(() => { modeRevision++; });
appMode.subscribe(() => {
  lastPublishedLoad = loads;
  set(startState());
});

let lastLifetime = 0;
const lifetimeKeys = new WeakMap<object, number>();
function lifetimeKey(lifetime: object | null) {
  if (!lifetime) return 0;
  const key = lifetimeKeys.get(lifetime) ?? ++lastLifetime;
  lifetimeKeys.set(lifetime, key);
  return key;
}

const subscribeNone = () => () => undefined;
const zero = () => 0;
const notCurrent = () => false;
const accountChanged = (cause?: unknown) => new Error('Your account changed. Open feedback again to continue.', { cause });
const feedbackError = (cause: Parameters<typeof friendlyError>[0]) => new Error(friendlyError(cause).message, { cause });

function assertCurrent(current: Current) {
  if (!current()) throw accountChanged();
}

async function checked<T>(check: () => void, run: () => PromiseLike<T>): Promise<T> {
  check();
  try { return await run(); } finally { check(); }
}

async function feedbackTransport(ownerId: string, current: Current, onDispatch?: () => void) {
  assertCurrent(current);
  const storage = accountAuthStorage();
  const storageCurrent = storage.capture();
  function checkStorage() {
    assertCurrent(current);
    try { storageCurrent(); } catch (cause) { throw accountChanged(cause); }
  }
  const { data: { session }, error } = await checked(checkStorage, () => supabase().auth.getSession());
  if (error) throw feedbackError(error);
  const token = session?.access_token;
  const sessionId = liveSessionIdFromAccessToken(token);
  if (session?.user.id !== ownerId || !token || !sessionId) throw accountChanged();

  function checkSession() {
    checkStorage();
    if (!storage.sessionIdentity.matches(ownerId, sessionId)) throw accountChanged();
  }
  checkSession();
  const client = homeSafeTransport(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, token, headers => {
    checkSession();
    try { storage.assertBearer(headers); } catch (cause) { throw accountChanged(cause); }
    onDispatch?.();
  });
  return { client, checkSession };
}

type Reader = Scope & { ownerId: string | null };
async function loadLive(reader: Reader, client?: SupabaseClient): Promise<void> {
  const { ownerId, current, key } = reader;
  if (!ownerId || !current() || state.readerKey !== key) return;
  const mine = ++loads;
  // A newer request can lose its form. Only a newer publication supersedes an eligible result.
  const publishable = () => mine > lastPublishedLoad && state.readerKey === key && current();
  try {
    const live = client ?? (await feedbackTransport(ownerId, publishable)).client;
    if (!publishable()) return;
    const { data, error } = await live.rpc('list_app_feedback');
    if (error) throw error;
    if (!publishable()) return;
    const feedback = toFeedback((data ?? []) as FeedbackRow[]);
    lastPublishedLoad = mine;
    set({ ready: true, loadError: null, feedback });
  } catch (cause) {
    if (!publishable()) return;
    const error = cause as Parameters<typeof friendlyError>[0];
    const missing = error?.code === 'PGRST202' || /does not exist|Could not find the function/i.test(error?.message ?? '');
    lastPublishedLoad = mine;
    set({ ready: true, loadError: missing ? NOT_ON_YET : friendlyError(error).message });
  }
}

export function useFeedback(): FeedbackValue {
  const { me, data, isDemo } = useClub();
  const demoLifetime = useContext(DemoHomeSafeLifetime);
  const liveLifetime = useContext(LiveHomeSafeLifetime);
  const lifetime = isDemo ? demoLifetime : liveLifetime;
  const identityRevision = useSyncExternalStore(lifetime?.subscribeIdentity ?? subscribeNone, lifetime?.identityRevision ?? zero);
  const modeAtRender = useSyncExternalStore(appMode.onSwitch, () => modeRevision);
  const snapshot = useSyncExternalStore(subscribe, () => state);
  const positions = data.positions;
  const ownerId = me?.id ?? null;
  const live = liveDataOn();
  const mode = isDemo ? (appMode.reviewing() ? 'review' : 'demo') : 'live';
  const scopeKey = JSON.stringify([mode, modeAtRender, ownerId, identityRevision, lifetimeKey(lifetime)]);
  const member = isDemo ? demoLifetime?.currentMember(me) ?? null : liveLifetime?.currentRecipient(me ?? undefined) ?? null;
  const approved = me?.approval === 'approved' && member?.approval === 'approved';
  const keeper = isFeedbackKeeper(member, positions);

  const identityCurrent = useMemo(() => {
    if (!ownerId || !lifetime?.owns(ownerId) || isDemo === live || lifetime.identityRevision() !== identityRevision) return notCurrent;
    const identity = lifetime.captureIdentity();
    const session = lifetime.captureSessionIdentity();
    const owner = isDemo ? demoLifetime?.capturePersona(ownerId) ?? notCurrent : accountAuthStorage().sessionIdentity.capture(ownerId);
    return () => modeRevision === modeAtRender && isDemo !== liveDataOn() && identity() && session() && owner();
  }, [ownerId, lifetime, identityRevision, isDemo, demoLifetime, live, modeAtRender]);

  const formScope = useMemo<Scope>(() => ({ key: scopeKey, current: () => approved && identityCurrent() }), [scopeKey, approved, identityCurrent]);
  const readerKey = `${scopeKey}:${keeper ? 'keeper' : 'member'}`;
  const activeReader = useRef<Reader | null>(null);
  const reader = useMemo<Reader>(() => {
    const value = { key: readerKey, ownerId, current: () => activeReader.current === value && formScope.current() };
    return value;
  }, [readerKey, ownerId, formScope]);
  const refresh = useCallback(() => isDemo ? Promise.resolve() : loadLive(reader), [isDemo, reader]);

  useLayoutEffect(() => {
    activeReader.current = reader;
    if (!isDemo && reader.current()) {
      if (state.readerKey !== reader.key) set({ ...emptyList, readerKey: reader.key });
      if (!state.ready) void loadLive(reader);
    }
    return () => { activeReader.current = null; };
  }, [isDemo, reader]);

  const send = useCallback<FeedbackValue['send']>(async (draft, screenshot, formCurrent) => {
    const sending = () => formScope.current() && (formCurrent?.() ?? true);
    if (me?.approval === 'approved') assertCurrent(sending);
    const list = isDemo || state.readerKey === reader.key ? state.feedback : emptyList.feedback;
    const sentToday = list.filter((f) => f.memberId === me?.id && Date.parse(f.createdAt) > Date.now() - 86_400_000).length;
    const problem = sendFeedbackProblem(me, { ...draft, sentToday });
    if (problem || !me) throw new NotAllowedError(problem ?? 'Sign in first.');
    assertCurrent(sending);
    if (isDemo) {
      const updated = demoSendFeedback(state.feedback, { id: me.id, name: displayName(me) }, { ...draft, screenshotPath: null }, appDetails(), new Date().toISOString());
      assertCurrent(sending);
      set({ feedback: updated });
      assertCurrent(sending);
      return;
    }

    const { appVersion, build, device } = appDetails();
    const fields = { p_kind: draft.kind, p_body: draft.body.trim(), p_where: draft.whereInApp.trim(),
      p_app_version: appVersion, p_build: build, p_device: device };
    let onDispatch: (() => void) | undefined;
    const { client, checkSession } = await feedbackTransport(me.id, sending, () => onDispatch?.());
    checkSession();
    let screenshotPath: string | null = null;
    if (screenshot) {
      const { file } = await checked(checkSession, () => prepareUpload(screenshot));
      checkSession();
      const path = uploadName(me.id, file.contentType);
      const { error } = await checked(checkSession, () => client.storage.from(BUCKET).upload(path, file.bytes, { contentType: file.contentType, upsert: false }));
      checkSession();
      if (error) throw feedbackError(error);
      screenshotPath = path;
    }

    let dispatched = false;
    onDispatch = () => { dispatched = true; };
    const { data, error, status } = await checked(checkSession,
      () => client.rpc('send_app_feedback', { ...fields, p_screenshot_path: screenshotPath }),
    ).catch(cause => {
      checkSession();
      if (dispatched) throw new Error(FEEDBACK_SEND_UNCONFIRMED, { cause });
      throw cause;
    });
    onDispatch = undefined;
    checkSession();
    if (error) {
      // Only a structured, definite refusal makes an uploaded object eligible for immediate removal.
      const refused = status >= 400 && status < 500 && /^(?:P0001|42501|2[23][0-9A-Z]{3}|PGRST(?:20[2-3]|30[0-3]))$/.test(error.code);
      if (dispatched && !refused) throw new Error(FEEDBACK_SEND_UNCONFIRMED, { cause: error });
      if (refused && screenshotPath) {
        const path = screenshotPath;
        await checked(checkSession, () => client.storage.from(BUCKET).remove([path])).catch(() => undefined);
        checkSession();
      }
      throw feedbackError(error);
    }
    if (typeof data !== 'string' || !UUID.test(data)) throw new Error(FEEDBACK_SEND_UNCONFIRMED);

    const currentRead = () => reader.current() && sending();
    onDispatch = () => assertCurrent(currentRead);
    void loadLive({ ...reader, current: currentRead }, client);
  }, [formScope, isDemo, me, reader]);

  const answer = useCallback<FeedbackValue['answer']>(async (id, status, reply) => {
    const list = isDemo || state.readerKey === reader.key ? state.feedback : emptyList.feedback;
    const report = feedbackSeenBy(me, positions, list).find((f) => f.id === id) ?? null;
    const problem = answerFeedbackProblem(me, positions, report, status, reply);
    if (problem) throw new NotAllowedError(problem);
    assertCurrent(formScope.current);
    if (isDemo) {
      set({ feedback: demoAnswerFeedback(state.feedback, id, status, reply, new Date().toISOString()) });
      return;
    }
    const { error } = await db().rpc('answer_app_feedback', { p_id: id, p_status: status, p_reply: reply.trim() });
    if (error) throw friendlyError(error);
    await refresh();
  }, [formScope, isDemo, me, positions, reader, refresh]);

  const screenshotUrl = useCallback(async (path: string) => {
    const { data: signed, error } = await db().storage.from(BUCKET).createSignedUrl(path, URL_LIFE_S);
    if (error) throw friendlyError(error);
    if (!signed) throw new Error('The screenshot couldn’t be loaded.');
    return signed.signedUrl;
  }, []);

  const visible = identityCurrent() && (isDemo || approved && snapshot.readerKey === readerKey) ? snapshot : emptyList;
  return {
    ready: ownerId === null || (!isDemo && !approved) || visible.ready,
    feedback: feedbackSeenBy(member, positions, visible.feedback),
    loadError: visible.loadError,
    details: appDetails(),
    formScope,
    send,
    answer,
    screenshotUrl,
    refresh,
  };
}
