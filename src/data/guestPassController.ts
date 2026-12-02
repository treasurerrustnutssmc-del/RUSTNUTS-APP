import type { GuestPassReceipt } from '../domain/guestEventPass';
import type { WebsiteSignupInput } from '../domain/websiteSignups';
import { newGuestPassCredential, retryGuestPassProblem, type createGuestPassVault, type GuestPassCredential, type GuestPassCrypto } from './guestPassCredentials';
export function createGuestPassController(vault: ReturnType<typeof createGuestPassVault>, crypto: GuestPassCrypto,
  api: { book(c: GuestPassCredential, input: WebsiteSignupInput): Promise<GuestPassReceipt> }) {
  const pending = new Map<string, GuestPassCredential>();
  const writing = new Set<string>();
  return {
    known: () => [...new Set([...pending.keys(), ...vault.known()])],
    credential: async (rideId: string) => pending.get(rideId) ?? await vault.load(rideId),
    forget: async (rideId: string) => { if (writing.has(rideId)) throw new Error('Wait for the booking request to finish.'); pending.delete(rideId); await vault.forget(rideId); },
    reserve: async (rideId: string, input: WebsiteSignupInput, remember: boolean) => {
      if (writing.has(rideId)) throw new Error('Your booking is being checked.');
      writing.add(rideId);
      try {
        const credential = pending.get(rideId) ?? await vault.load(rideId) ?? await newGuestPassCredential(rideId, input, crypto);
        const problem = await retryGuestPassProblem(credential, input, crypto.sha256);
        if (problem) throw new Error(problem);
        pending.set(rideId, credential); // Retained BEFORE either persistence or network I/O.
        try { await vault.save(credential, remember); }
        catch { throw new Error('Your pass could not be saved on this device. No booking was sent. Try again, or turn off Remember this ride.'); }
        const receipt = await api.book(credential, input);
        const completed = { ...credential, reference: receipt.reference, expiresAt: receipt.expiresAt };
        pending.set(rideId, completed);
        let storageWarning = '';
        try { await vault.save(completed, remember); }
        catch { storageWarning = 'Your booking is confirmed, but this device could not finish saving the pass. Keep this session open and check your pass.'; }
        return { receipt, storageWarning };
      } finally { writing.delete(rideId); }
    },
  };
}
