import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useLending } from '../data/lending/LendingProvider';
import { createLendingRead, type LendingReadState } from '../data/lending/lendingLifecycle';
import type { LendingLive } from '../data/lending/lendingLive';
import type { LendingItemView } from '../domain/lending';
import { dateWindowProblem, type ReservationCard } from '../domain/lendingReservations';

const hidden = { data: null, loading: true, error: null };
const appActive = () => AppState.currentState == null || AppState.currentState === 'active';

export function useLendingRead<T>(
  query: string,
  read: (api: LendingLive) => Promise<T>,
  { enabled = true, day }: { enabled?: boolean; day?: string } = {},
) {
  const lending = useLending();
  const focused = useIsFocused();
  const [resource] = useState(() => createLendingRead<{ value: T; generation: number }>());
  const generation = useRef(0);
  const active = useRef(false);
  const key = JSON.stringify([lending.scope, query, day, enabled]);
  const latest = useRef({ lending, read, key, focused });
  useLayoutEffect(() => { latest.current = { lending, read, key, focused }; }, [lending, read, key, focused]);
  const snapshot = useCallback(() => resource.snapshot(key), [resource, key]);
  const loaded = useSyncExternalStore(resource.subscribe, snapshot, snapshot);
  const refresh = useCallback(async () => {
    const current = latest.current;
    if (current.key !== key || !active.current) return;
    if (!current.focused || !enabled || !current.lending.allowed) {
      resource.invalidate();
      return;
    }
    let guard;
    try { guard = current.lending.capture(); } catch { resource.invalidate(); return; }
    const verify = () => {
      guard();
      if (!active.current || !appActive() || !latest.current.focused || latest.current.key !== key ||
        (day !== undefined && current.lending.decisionInstant().day !== day)) throw new Error('Review the current lending details.');
    };
    const version = ++generation.current;
    await resource.load(key, verify, async () => ({ value: await current.read(current.lending.api), generation: version }));
  }, [resource, key, enabled, day]);
  useFocusEffect(useCallback(() => {
    active.current = appActive();
    if (active.current) void refresh();
    const subscription = AppState.addEventListener('change', state => {
      active.current = state === 'active';
      if (active.current) void refresh();
      else resource.invalidate();
    });
    return () => {
      active.current = false;
      subscription.remove();
      resource.invalidate();
    };
  }, [refresh, resource]));

  const visible = focused && lending.allowed && enabled && appActive() ? loaded : hidden;
  return {
    loading: visible.loading,
    error: visible.error,
    data: visible.data?.value ?? null,
    generation: visible.data?.generation,
    refresh,
    isCurrent: () => visible.data !== null && snapshot() === visible,
  };
}

export type ReviewedDateOffer = { item: LendingItemView; hit: ReservationCard };
type DateOfferRead = LendingReadState<ReviewedDateOffer> & { refresh(): Promise<void>; isCurrent(): boolean; generation?: number };

export function useLendingDateOffer(itemId: string, pickupOn: string, dueOn: string): DateOfferRead {
  const { mode, actor, decisionDay } = useLending();
  const window = { pickupOn, dueOn };
  return useLendingRead(JSON.stringify(['date offer', mode, actor, itemId, pickupOn, dueOn]), async api => {
    const [item, page] = await Promise.all([
      api.getItem(itemId),
      api.listDateItems({ itemId, pickupOn, dueOn, limit: 1 }),
    ]);
    const [hit] = page.items;
    if (!item || !hit || page.items.length !== 1 || page.nextCursor !== null ||
      item.id !== itemId || hit.id !== itemId || item.revision < 1 || !Number.isSafeInteger(item.revision) ||
      item.revision !== hit.revision || item.state !== 'listed' || item.takenDownAt || item.ownerId === actor) return null;
    return { item, hit };
  }, { enabled: !dateWindowProblem(window, decisionDay), day: decisionDay });
}

export function useLendingPresent() {
  const focused = useIsFocused();
  const ref = useRef(focused);
  useLayoutEffect(() => { ref.current = focused; return () => { ref.current = false; }; }, [focused]);
  return () => ref.current && appActive();
}

/** Retains the form owner during refresh, never permission to render stale source facts. */
export function useLendingRetainedSource<T>(read: LendingReadState<T>) {
  const [previous, setPrevious] = useState<T | null>(null);
  if (!read.loading && !read.error && previous !== read.data) setPrevious(read.data);
  return read.loading || read.error ? previous : read.data;
}
