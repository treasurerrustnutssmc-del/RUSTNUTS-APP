import type { HomeSafeJournal } from './homeSafeJournal';

// Metro selects the native implementation on phones. Web and demo use memory only.
export function bindHomeSafeJournal(_owner: string): (HomeSafeJournal & { watch(): () => void }) | undefined {
  return undefined;
}
