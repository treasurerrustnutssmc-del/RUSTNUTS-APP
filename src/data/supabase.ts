import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, USE_LIVE_DATA } from './config';
import type { Database } from './database.types';
import { appMode } from './reviewMode';
import { createGuardedAuthStorage, type AuthKeyValue, type GuardedAuthStorage } from './guardedAuthStorage';

let client: SupabaseClient<Database> | null = null;
let ownedStorage:GuardedAuthStorage|null=null;
const cleanupListeners=new Set<()=>void>();
/** Read-only shell status plus an explicit device-only retry; never initializes a live connection. */
export const deviceCleanup={
  subscribe:(fn:()=>void)=>{cleanupListeners.add(fn);return()=>{cleanupListeners.delete(fn);};},
  snapshot:()=>ownedStorage?.cleanupPending()??false,
  retry:async()=>{await ownedStorage?.retryCleanup();},
};
function browserStorage():AuthKeyValue {
  try{const storage=globalThis.localStorage;const probe='rustnuts.auth-storage-probe';storage.setItem(probe,'1');storage.removeItem(probe);return storage;}catch{
    const memory=new Map<string,string>();return{getItem:key=>memory.get(key)??null,setItem:(key,value)=>{memory.set(key,value);},removeItem:key=>{memory.delete(key);}};
  }
}
export function accountAuthStorage():GuardedAuthStorage {supabase();return ownedStorage!;}

/** The club database connection. Only exists in a live build. */
export function supabase(): SupabaseClient<Database> {
  if (!USE_LIVE_DATA) throw new Error('The live database is not set up in this build.');
  // Store review demo: the reviewers never reach the live club, whatever a screen asks for. Anything
  // that can run before App has read the saved mode (a background task) must await appMode.load() first.
  if (appMode.reviewing()) throw new Error('The live database is off in the review demo.');
  if (!client) {
    ownedStorage=createGuardedAuthStorage(Platform.OS==='web'?browserStorage():AsyncStorage,`sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`);
    const storage=ownedStorage;
    storage.subscribeCleanup(()=>cleanupListeners.forEach(fn=>fn()));
    client = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global:{fetch:(input,init)=>{storage.assertBearer(new Headers(init?.headers??(input instanceof Request?input.headers:undefined)));return fetch(input,init);}},
      auth: {
        storage: storage.storage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
    // Phones pause the app in the background; keep the sign-in fresh only while it's open.
    if (Platform.OS !== 'web') {
      AppState.addEventListener('change', (state) => {
        if (state === 'active') client?.auth.startAutoRefresh();
        else client?.auth.stopAutoRefresh();
      });
    }
  }
  return client;
}

export { friendlyError } from './friendlyError';
