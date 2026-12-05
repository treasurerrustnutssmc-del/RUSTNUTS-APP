import { StatusBar } from 'expo-status-bar';
import React, { useLayoutEffect, useReducer } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClubProvider, useClub } from './src/data/ClubStore';
import { ChatProvider } from './src/data/chat/ChatProvider';
import { ChatMuteProvider } from './src/data/ChatMuteProvider';
import { QuietChatHoursProvider } from './src/data/quietChatHoursProvider';
import { AvailabilityProvider } from './src/data/availabilityProvider';
import { ChosenRemindersProvider } from './src/data/chosenRemindersProvider';
import { HomeSafeProvider } from './src/data/HomeSafeProvider';
import { HubBedWaitlistProvider } from './src/data/HubBedWaitlistProvider';
import { MemberBookmarksProvider } from './src/data/MemberBookmarksProvider';
import { BikeMaintenanceProvider } from './src/data/BikeMaintenanceProvider';
import { MaintenanceCostsLifetimeProvider, MaintenanceCostsProvider } from './src/data/maintenanceCostsProvider';
import { MaintenanceAttachmentsLifetimeProvider, MaintenanceAttachmentsProvider } from './src/data/maintenanceAttachmentsProvider';
import { LendingHubProvider } from './src/data/lending/LendingHub';
import { LostPropertyHubProvider } from './src/data/lostPropertyHub';
import { LendingProvider } from './src/data/lending/LendingProvider';
import { ClubAssetsHubProvider } from './src/data/clubAssets/ClubAssetsHub';
import { ClubAssetsProvider } from './src/data/clubAssets/ClubAssetsProvider';
import { GuestEventPassProvider } from './src/data/GuestEventPassProvider';
// Stage 7: social extras
import { SocialProvider } from './src/data/social/SocialProvider';
// Lane E: ride comms
import { RideVoiceProvider } from './src/data/rideVoice';
import { useAppEntryLinks } from './src/navigation/useAppEntryLinks';
import { RootNavigator } from './src/navigation/RootNavigator';
import { colors } from './src/theme';
import { DemoBar } from './src/ui/DemoBar';
import { ToastProvider } from './src/ui/Toast';
import { appMode, useAppMode } from './src/data/reviewMode';
import { RefreshBanner } from './src/ui/RefreshBanner';
import { useUpdateReady } from './src/data/appUpdate';
import { UpdateReadyStrip } from './src/ui/UpdateReadyStrip';
// Lane E: share in
import { useWaitingShare } from './src/data/shareIn';
import { shareWaitStage } from './src/domain/shareIn';
import { ShareWaitingStrip } from './src/ui/ShareWaitingStrip';
import { WillyWeatherLoadingCredit } from './src/ui/WillyWeatherCredit';
import { useAppFonts } from './src/useAppFonts';
import { DeviceCleanupNotice, useDeviceCleanupPending } from './src/ui/DeviceCleanupNotice';

function Shell() {
  const entryLinks = useAppEntryLinks();
  const { isDemo, loading, refreshError, level, needsApplication, loadError, me } = useClub();
  const insets = useSafeAreaInsets();
  const cleanupPending=useDeviceCleanupPending();
  // A downloaded update waiting for a restart: one tap on the strip loads it.
  const updateReady = useUpdateReady();
  // Lane E: share in. Shared in by someone without "Share to the club": say why nothing opened.
  const share = useWaitingShare(
    loading ? null : shareWaitStage({ level, needsApplication, loadError: loadError !== null, status: me?.status ?? null }),
  );
  if (loading&&!cleanupPending) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.redText} />
        <WillyWeatherLoadingCredit />
      </View>
    );
  }
  if (!isDemo) {
    // Same tree whether or not the refresh or share strip shows, so the screens never reset. While
    // one shows, it takes the top safe area and the screens below don't pad for the notch twice.
    return (
      <View style={{ flex: 1, backgroundColor: colors.ink }}>
        <RefreshBanner />
        <DeviceCleanupNotice padTop={!refreshError}/>
        {share ? <ShareWaitingStrip {...share} padTop={!refreshError&&!cleanupPending} /> : null}
        {updateReady ? <UpdateReadyStrip padTop={!refreshError && !cleanupPending && !share} /> : null}
        <SafeAreaInsetsContext.Provider value={refreshError || cleanupPending || share || updateReady ? { ...insets, top: 0 } : insets}>
          <View style={{ flex: 1 }}>
            <RootNavigator entryLinks={entryLinks} />
          </View>
        </SafeAreaInsetsContext.Provider>
      </View>
    );
  }
  // The demo strip takes the top safe area, so screens below it don't pad for the notch twice.
  return (
    <View style={{ flex: 1, backgroundColor: colors.ink }}>
      <DemoBar />
      {share ? <ShareWaitingStrip {...share} padTop={false} /> : null}
      {updateReady ? <UpdateReadyStrip padTop={false} /> : null}
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={{ flex: 1 }}>
          <RootNavigator entryLinks={entryLinks} />
        </View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

// The phone-preview page already pads itself clear of the notch, so the app mustn't add it again.
const IN_PREVIEW_PAGE =
  Platform.OS === 'web' && (globalThis as { __RUSTNUTS_PREVIEW__?: boolean }).__RUSTNUTS_PREVIEW__ === true;
const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

// Store review demo: read whether this phone is in it before anything live starts.
void appMode.load();

export default function App() {
  const fontsReady = useAppFonts();
  const mode = useAppMode();
  // React can batch a switch away and back into one render. Each real switch still ends the old source.
  const [modeRevision, switched] = useReducer((revision: number) => revision + 1, 0);
  useLayoutEffect(() => appMode.onSwitch(switched), []);
  // A new mode gets a fresh set of providers, so nothing of the live club lingers in the review demo.
  const content = fontsReady && mode !== 'loading' ? (
    <ClubProvider key={`${mode}:${modeRevision}`}>
      <HubBedWaitlistProvider>
      <MaintenanceAttachmentsLifetimeProvider>
      <MaintenanceCostsLifetimeProvider>
      <GuestEventPassProvider>
      <ChatProvider>
        <ChatMuteProvider>
        <QuietChatHoursProvider>
        <AvailabilityProvider>
        <HomeSafeProvider>
        {/* Lane E: ride comms */}
        <RideVoiceProvider>
          {/* Stage 7: social extras */}
          <SocialProvider>
            <LendingProvider>
            <ClubAssetsProvider><MemberBookmarksProvider>
              <BikeMaintenanceProvider>
                <MaintenanceAttachmentsProvider>
                <MaintenanceCostsProvider>
                <ToastProvider>
                  <ChosenRemindersProvider><Shell /></ChosenRemindersProvider>
                </ToastProvider>
                </MaintenanceCostsProvider>
                </MaintenanceAttachmentsProvider>
              </BikeMaintenanceProvider>
            </MemberBookmarksProvider></ClubAssetsProvider>
            </LendingProvider>
          </SocialProvider>
        </RideVoiceProvider>
        </HomeSafeProvider>
        </AvailabilityProvider>
        </QuietChatHoursProvider>
        </ChatMuteProvider>
      </ChatProvider>
      </GuestEventPassProvider>
      </MaintenanceCostsLifetimeProvider>
      </MaintenanceAttachmentsLifetimeProvider>
      </HubBedWaitlistProvider>
    </ClubProvider>
  ) : null;
  return (
    <LendingHubProvider><LostPropertyHubProvider><ClubAssetsHubProvider><SafeAreaProvider style={{ backgroundColor: colors.ink }}>
      <StatusBar style="light" />
      {content && IN_PREVIEW_PAGE ? (
        <SafeAreaInsetsContext.Provider value={NO_INSETS}>{content}</SafeAreaInsetsContext.Provider>
      ) : content ? (
        content
      ) : (
        <View style={{ flex: 1, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.redText} />
        </View>
      )}
    </SafeAreaProvider></ClubAssetsHubProvider></LostPropertyHubProvider></LendingHubProvider>
  );
}
