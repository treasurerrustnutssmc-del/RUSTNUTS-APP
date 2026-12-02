// Ask for an agenda item: the demo's made-up requests held in memory, or the live database
// (public.list_agenda_requests, scoped by row-level security). One list for the whole app, loaded
// afresh when someone else signs in or a seat changes. Spec: docs/superpowers/specs/2026-12-02-agenda-requests-design.md

import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  addedAgendaItem,
  agendaRequestsSeenBy,
  answerAgendaProblem,
  askAgendaProblem,
  waitingFor,
  withdrawAgendaProblem,
  type AgendaAsk,
  type AgendaRequest,
} from '../domain/agendaRequests';
import { runsScope } from '../domain/meetings';
import { demoAgendaRequests, demoAnswer, demoAsk, demoWithdraw, toAgendaRequests, type AgendaRequestRow } from './agendaRequestsData';
import { NotAllowedError, useClub } from './clubContext';
import { appMode, demoSession, liveDataOn } from './reviewMode';
import { friendlyError, supabase } from './supabase';

/** Shown until the database part is switched on. */
export const AGENDA_NOT_ON_YET = 'Asking for agenda items isn’t switched on yet. Try again after the next update.';

export interface AgendaRequestsValue {
  /** False until the first load arrives. */
  ready: boolean;
  /** What this member may see: their own, and every one on a meeting they run. Waiting first. */
  requests: AgendaRequest[];
  loadError: string | null;
  ask: (meetingId: string, input: AgendaAsk) => Promise<void>;
  withdraw: (id: string) => Promise<void>;
  /** Adds it to the end of the meeting's agenda (add true), or declines it with an optional reason. */
  answer: (id: string, add: boolean, note: string) => Promise<void>;
  refresh: () => Promise<void>;
}

// The table isn't in the generated types, so it goes through an untyped client.
const db = () => supabase() as unknown as SupabaseClient;

interface State {
  /** Whose list it is, and which seats they held when it loaded, so a seat change reloads. */
  forId: string | null | undefined;
  ready: boolean;
  requests: AgendaRequest[];
  loadError: string | null;
}

const startState = (): State =>
  liveDataOn()
    ? { forId: undefined, ready: false, requests: [], loadError: null }
    : { forId: null, ready: true, requests: demoAgendaRequests(demoSession.now()), loadError: null };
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
appMode.subscribe(() => {
  loads++;
  set(startState());
});

async function loadLive(forId: string | null | undefined): Promise<void> {
  const mine = ++loads;
  const { data, error } = await db().rpc('list_agenda_requests');
  if (mine !== loads || state.forId !== forId) return;
  if (error) {
    // Before the SQL is live the function isn't there: say so gently.
    const missing = (error as { code?: string }).code === 'PGRST202' || /does not exist|Could not find the function/i.test(error.message ?? '');
    set({ ready: true, loadError: missing ? AGENDA_NOT_ON_YET : friendlyError(error).message });
    return;
  }
  set({ ready: true, loadError: null, requests: toAgendaRequests((data ?? []) as AgendaRequestRow[]) });
}

const shortName = (m: { roadName: string | null; fullName: string }) => m.roadName ?? m.fullName.split(' ')[0];

export function useAgendaRequests(): AgendaRequestsValue {
  const { me, data, saveMeeting, refresh: refreshClub } = useClub();
  const current = useSyncExternalStore(subscribe, () => state);
  const positions = data.positions;
  const seats = me
    ? positions.filter((p) => p.memberId === me.id && p.endedOn === null).map((p) => `${p.chapterId}:${p.role}`).sort().join(',')
    : '';
  const forId = me ? `${me.id}:${me.approval}:${seats}` : null;

  const refresh = useCallback(async () => {
    if (!liveDataOn()) return;
    return loadLive(state.forId);
  }, []);

  useEffect(() => {
    if (!liveDataOn() || state.forId === forId) return;
    if (forId === null) {
      set({ forId, ready: true, requests: [], loadError: null });
      return;
    }
    set({ forId, ready: false, requests: [], loadError: null });
    void refresh();
  }, [forId, refresh]);

  const meetingOf = useCallback((id: string) => (data.meetings ?? []).find((m) => m.id === id) ?? null, [data.meetings]);

  const ask = useCallback<AgendaRequestsValue['ask']>(async (meetingId, input) => {
    const meeting = meetingOf(meetingId);
    const now = new Date().toISOString();
    const problem = askAgendaProblem(me, meeting, input, positions, now, me ? waitingFor(meetingId, me.id, state.requests) : 0);
    if (problem) throw new NotAllowedError(problem);
    if (!liveDataOn()) {
      set({ requests: demoAsk(state.requests, { id: me!.id, name: shortName(me!) }, meeting!, input, now) });
      return;
    }
    const { error } = await db().rpc('ask_agenda_item', { p_meeting: meetingId, p_title: input.title.trim(), p_details: input.details.trim() });
    if (error) throw friendlyError(error);
    await refresh().catch(() => undefined);
  }, [me, meetingOf, positions, refresh]);

  const withdraw = useCallback<AgendaRequestsValue['withdraw']>(async (id) => {
    const problem = withdrawAgendaProblem(me, state.requests.find((r) => r.id === id));
    if (problem) throw new NotAllowedError(problem);
    if (!liveDataOn()) {
      set({ requests: demoWithdraw(state.requests, id) });
      return;
    }
    const { error } = await db().rpc('withdraw_agenda_item', { p_id: id });
    if (error) throw friendlyError(error);
    await refresh().catch(() => undefined);
  }, [me, refresh]);

  const answer = useCallback<AgendaRequestsValue['answer']>(async (id, add, note) => {
    const request = state.requests.find((r) => r.id === id) ?? null;
    const meeting = request ? meetingOf(request.meetingId) : null;
    const now = new Date().toISOString();
    const problem = answerAgendaProblem(me, request, meeting, add, note, positions, now);
    if (problem) throw new NotAllowedError(problem);
    if (!liveDataOn()) {
      // The demo puts it on the agenda the way the database does: on the end, through the meeting's own save.
      if (add) {
        await saveMeeting({
          id: meeting!.id,
          chapterId: meeting!.chapterId,
          kind: meeting!.kind,
          title: meeting!.title,
          startsAt: meeting!.startsAt,
          location: meeting!.location,
          agenda: [...meeting!.agenda, addedAgendaItem(request!)],
        });
      }
      set({ requests: demoAnswer(state.requests, id, add, note, now) });
      return;
    }
    const { error } = await db().rpc('answer_agenda_item', { p_id: id, p_add: add, p_note: note.trim() });
    if (error) throw friendlyError(error);
    await Promise.all([refresh().catch(() => undefined), add ? refreshClub().catch(() => undefined) : undefined]);
  }, [me, meetingOf, positions, refresh, refreshClub, saveMeeting]);

  return {
    ready: current.ready,
    requests: agendaRequestsSeenBy(me, positions, current.requests),
    loadError: current.loadError,
    ask,
    withdraw,
    answer,
    refresh,
  };
}

/** How many requests wait on a meeting, for whoever runs it (0 for anyone else). */
export function waitingOnMeeting(requests: AgendaRequest[], meetingId: string, chapterId: string | null, me: Parameters<typeof runsScope>[0], positions: Parameters<typeof runsScope>[2]): number {
  if (!runsScope(me, chapterId, positions)) return 0;
  return requests.filter((r) => r.meetingId === meetingId && r.status === 'waiting').length;
}
