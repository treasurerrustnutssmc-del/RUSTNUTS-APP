import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { GuestPassCrypto, GuestPassStorage } from './guestPassCredentials';
export const guestPassCrypto: GuestPassCrypto = {
  randomBytes: count => Crypto.getRandomBytesAsync(count),
  sha256: text => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
};
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY, requireAuthentication: false };
export const guestPassStorage: GuestPassStorage = {
  read: key => SecureStore.getItemAsync(key, options),
  write: (key, value) => SecureStore.setItemAsync(key, value, options),
  remove: key => SecureStore.deleteItemAsync(key, options),
};
export const canRememberGuestPass = true;
