import { createContext, useContext } from 'react';
import type { ClubData } from '../domain/types';
import type { createDemoGuestPass } from './guestEventPassDemo';
import type { createCharityPlaceWaitPending } from './charityPlaceWaitPending';

export type CharityPlaceWaitRuntimeValue = {
  demo?: ReturnType<typeof createDemoGuestPass>; read(): ClubData; owner(): string | null;
  session(): unknown; source(): unknown; newId(): string
};
export const CharityPlaceWaitRuntime = createContext<CharityPlaceWaitRuntimeValue | null>(null);
export const CharityPlaceWaitContext = createContext<ReturnType<typeof createCharityPlaceWaitPending> | null>(null);
export function useCharityPlaceWait() {
  const value = useContext(CharityPlaceWaitContext);
  if (!value) throw new Error('Charity waiting-list provider missing.');
  return value;
}
