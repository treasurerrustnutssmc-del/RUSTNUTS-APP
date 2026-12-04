import type { KnowledgeHandoff } from './handoff';
// The installed web renderer ships without React DOM declarations in this app.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { flushSync }: { flushSync: (clear: () => void) => void } = require('react-dom');

export function dispatchKnowledgeHandoff(url: string, origin: KnowledgeHandoff): void {
  if (document.visibilityState !== 'visible' || !document.hasFocus() || !origin.consume()) return;
  flushSync(origin.clear);
  try {
    if (origin.current() && document.visibilityState === 'visible' && document.hasFocus()) window.location.assign(url);
  } catch {
    if (origin.current()) origin.failed();
  }
}
