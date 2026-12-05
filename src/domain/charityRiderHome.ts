import type { AccessLevel } from './access';

type HomeStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

type HomeEligibility = {
  level: AccessLevel;
  signedIn: boolean;
  loading: boolean;
  needsApplication: boolean;
  hasLoadError: boolean;
};

export function canUseCharityRiderHome({ level, signedIn, loading, needsApplication, hasLoadError }: HomeEligibility): boolean {
  return level === 'public' && !signedIn && !loading && !needsApplication && !hasLoadError;
}

const homeKey = (isDemo: boolean) => isDemo ? 'charityRider:demoHome' : 'charityRider:home';

export async function readCharityRiderHome(storage: Pick<HomeStorage, 'getItem'>, isDemo: boolean): Promise<boolean> {
  try {
    return await storage.getItem(homeKey(isDemo)) === '1';
  } catch {
    return false;
  }
}

export async function saveCharityRiderHome(storage: Pick<HomeStorage, 'setItem'>, isDemo: boolean, enabled: boolean): Promise<void> {
  await storage.setItem(homeKey(isDemo), enabled ? '1' : '0');
}
