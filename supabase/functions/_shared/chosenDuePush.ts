import { soundFor } from './sendPush.ts';

type Message = {
  to: string;
  title: string;
  body: string;
  data: { kind: 'chosen-due'; openKey: string };
  channelId: string;
  sound: string;
  priority: 'normal';
  expiration: number;
};

// Same ASCII allowlist and byte limit as private.chosen_token in the worker migration.
// Every character in a matching token occupies one UTF-8 byte.
const tokenFormat = /^(?:Expo(?:nent)?PushToken\[[A-Za-z0-9_-]+\]|[A-Za-z0-9]{8}(?:-[A-Za-z0-9]{4}){3}-[A-Za-z0-9]{12})$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sounds = new Set(['harley', 'sportbike', 'redline', 'flyby', 'indian', 'plain']);
// The SQL worker only claims between 09:00 and 09:15 Melbourne, with expiry at 09:15.
const claimWindowSeconds = 15 * 60;

function exactRecord(value: unknown, fields: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

export function toChosenDueMessages(envelope: unknown, nowSeconds = Date.now() / 1000): Message[] {
  const invalid = () => new Error('Invalid reminder claim.');
  if (!Number.isFinite(nowSeconds) || !exactRecord(envelope, ['claims']) || !Array.isArray(envelope.claims) || envelope.claims.length > 10) throw invalid();
  const keys = new Set<string>();
  const destinations = new Set<string>();
  const messages: Message[] = [];
  for (const claim of envelope.claims) {
    if (!exactRecord(claim, ['openKey', 'expiresAt', 'tokens', 'sound'])) throw invalid();
    const { openKey, expiresAt, tokens, sound } = claim;
    if (typeof openKey !== 'string' || !uuid.test(openKey) || keys.has(openKey)
      || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) || expiresAt <= 0 || expiresAt > nowSeconds + claimWindowSeconds
      || typeof sound !== 'string' || !sounds.has(sound)
      || !Array.isArray(tokens) || tokens.length < 1 || tokens.length > 5) throw invalid();
    keys.add(openKey);
    const channel = soundFor('chosen-due', sound);
    for (const to of tokens) {
      if (typeof to !== 'string' || to.length > 256 || !tokenFormat.test(to) || destinations.has(to)) throw invalid();
      destinations.add(to);
      messages.push({
        to, title: 'Personal reminder', body: 'Open Rustnuts to check what’s due.',
        data: { kind: 'chosen-due', openKey }, ...channel, priority: 'normal', expiration: expiresAt,
      });
    }
  }
  return messages;
}

export async function sendChosenDue(io: {
  take(signal: AbortSignal): Promise<unknown>;
  post(messages: Message[], signal: AbortSignal): Promise<void>;
  /** Unix milliseconds, as returned by Date.now. */
  now(): number;
}, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const envelope = await io.take(signal);
  const messages = toChosenDueMessages(envelope, io.now() / 1000);
  signal.throwIfAborted();
  const nowSeconds = io.now() / 1000;
  const fresh = messages.filter(message => message.expiration > nowSeconds);
  if (fresh.length) await io.post(fresh, signal);
}

