import React, { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { randomUUID } from 'expo-crypto';
import { useClub } from './clubContext';
import { useChat, type ChatContextValue } from './chat/chatContext';
import { homeSafeOwnerProblem, type HomeSafeItem } from '../domain/homeSafe';
import { createHomeSafeController, type HomeSafeProjection, type HomeSafeSnapshot } from './homeSafeState';

type Controller = ReturnType<typeof createHomeSafeController>;
type HomeSafeView = Pick<Controller, 'begin' | 'check' | 'retry' | 'capture' | 'readConfirmed'> & {
  resolveReceiptChat: (projection: HomeSafeProjection, item: HomeSafeItem) => ReturnType<ChatContextValue['resolveReceiptChat']>;
  snapshot: Omit<HomeSafeSnapshot, 'sessionKey'> & { sessionKey: string };
};
const Context = createContext<HomeSafeView | null>(null);

export function HomeSafeProvider({ children }: { children: React.ReactNode }) {
  const { me, isDemo } = useClub();
  const { homeSafe, resolveReceiptChat } = useChat();
  const owner = me?.id ?? null;
  const allowed = !homeSafeOwnerProblem(me);
  const mode = isDemo ? 'demo' : 'live';
  const key = homeSafe.sessionKey;
  const controller = useMemo(() => {
    const instance = createHomeSafeController({ ...homeSafe, requestId: randomUUID, now: () => new Date().toISOString() });
    instance.update(owner, allowed, mode);
    return instance;
  }, [owner, allowed, mode, homeSafe]);
  useLayoutEffect(() => {
    controller.update(owner, allowed, mode);
    return () => controller.invalidate();
  }, [controller, owner, allowed, mode]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const value: HomeSafeView = { begin: controller.begin, check: controller.check, retry: controller.retry, capture: controller.capture,
    readConfirmed: controller.readConfirmed,
    resolveReceiptChat: (projection, item) => controller.ownsProjection(projection) && projection.receipt.items.includes(item)
      ? resolveReceiptChat(item, projection.receipt.requestId) : null,
    snapshot: { ...snapshot, sessionKey: JSON.stringify([mode, owner, key, snapshot.sessionKey]) } };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useHomeSafe(): HomeSafeView {
  const result = useContext(Context);
  if (!result) throw new Error('Home Safe needs its provider.');
  return result;
}
