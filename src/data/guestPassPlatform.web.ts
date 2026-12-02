import type { GuestPassCrypto, GuestPassStorage } from './guestPassCredentials';
export const guestPassCrypto: GuestPassCrypto = {
  randomBytes: async count => {
    if (!globalThis.crypto?.getRandomValues) throw new Error('Secure random unavailable');
    return globalThis.crypto.getRandomValues(new Uint8Array(count));
  },
  sha256: async text => {
    const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  },
};
// No browser localStorage, sessionStorage, IndexedDB or URL token. Reload deliberately loses the pass.
export const guestPassStorage: GuestPassStorage | undefined = undefined;
export const canRememberGuestPass = false;
