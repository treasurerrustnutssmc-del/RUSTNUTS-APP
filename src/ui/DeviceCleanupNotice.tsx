import React, { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deviceCleanup } from '../data/supabase';
import { colors, space } from '../theme';
import { Body, Button, H2, Stack } from './primitives';

export function useDeviceCleanupPending(){return useSyncExternalStore(deviceCleanup.subscribe,deviceCleanup.snapshot,deviceCleanup.snapshot);}

/** Lives in the live shell, above the account-keyed navigator. Retry never deletes an account. */
export function DeviceCleanupNotice({padTop=false}:{padTop?:boolean}) {
  const pending=useDeviceCleanupPending();const insets=useSafeAreaInsets();const [busy,setBusy]=useState(false);
  if(!pending)return null;
  return <View accessibilityRole="alert" style={{backgroundColor:colors.ink,paddingHorizontal:space.md,paddingTop:(padTop?insets.top:0)+space.md,paddingBottom:space.md}}>
    <Stack><H2>Account deleted</H2><Body>Device cleanup is incomplete. Saved sign-in or club data may still be on this device.</Body>
      <Button label="Retry device cleanup" kind="secondary" busy={busy} onPress={async()=>{if(busy)return;setBusy(true);try{await deviceCleanup.retry();}finally{setBusy(false);}}}/>
    </Stack>
  </View>;
}
