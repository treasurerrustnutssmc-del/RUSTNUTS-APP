import type { ChildProcess } from 'node:child_process';
import { once, type EventEmitter } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';

type BrowserProcess = EventEmitter & Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill'>;

export function observeQualificationBrowser(child: BrowserProcess) {
  // Install both listeners in the spawn turn. A startup error rejects started and
  // may never emit exit. close also covers processes that stopped during the journey.
  const started = once(child, 'spawn');
  const closed = new Promise<void>((resolve) => child.once('close', resolve));
  const running = () => child.pid !== undefined && child.exitCode === null && child.signalCode === null;
  return {
    started,
    async stop() {
      if (!running()) return;
      child.kill();
      await Promise.race([closed, wait(2000, undefined, { ref: false })]);
      if (running()) {
        child.kill('SIGKILL');
        await closed;
      }
    },
  };
}
