import { KnowledgeShelfScreen, KnowledgeEntryScreen, KnowledgeFileScreen } from '../screens/knowledgeShelf';
import { KnowledgeContributionScreen } from '../screens/knowledgeContribution';
import { KnowledgeReportScreen } from '../screens/knowledgeReport';
import { AddToGalleryScreen } from '../screens/addToGallery';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebsiteAppScreen } from '../screens/websiteApp';
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { HeaderBackButton, HeaderTitle } from '@react-navigation/elements';
import { createNavigationContainerRef, DarkTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usageNewVisit, usageScreenChanged, usageScreenReader, useUsageSender } from '../data/usage';
import { startsNewVisit } from '../domain/appUsage';
import { useClub } from '../data/ClubStore';
import { useChat } from '../data/chat/ChatProvider';
import { ChatMuteScreen } from '../screens/chatMute';
import { QuietChatHoursScreen } from '../screens/quietChatHours';
import { pendingFor } from '../domain/access';
import { needsPostingRules } from '../domain/postingRules';
import { BoardScreen, ManageMemberScreen } from '../screens/board';
import { BusinessScreen, EditMeetingScreen, MeetingScreen, NewVoteScreen, VoteScreen } from '../screens/business';
import { ChatListScreen, ChatReportsScreen, ChatScreen, GroupInfoScreen, NewChatScreen, NewGroupScreen } from '../screens/chat';
import { TopicInfoScreen, TopicsScreen } from '../screens/chatTopics';
import { ChatPeopleScreen, SeenByScreen } from '../screens/chatSeen';
import { NewPollScreen, PollVotesScreen } from '../screens/chatPolls';
import { MediaViewerScreen, PhotosScreen, RideWallScreen } from '../screens/photos';
import { MyGalleryRemovalRequestsScreen, RequestGalleryRemovalScreen, ReviewGalleryRemovalScreen } from '../screens/galleryRemoval';
import { PickWebsitePhotoScreen, WebsitePhotosScreen } from '../screens/sitePhotos'; // club photos on the website
import { EditBikeScreen, EditContactScreen, EditProfileScreen, MeScreen } from '../screens/me';
import { SavedCollectionsScreen, SavedCollectionScreen } from '../screens/savedCollections';
import { SavedItemsScreen, SavedMessageScreen } from '../screens/savedItems';
import { MyPlansScreen } from '../screens/myPlans';
import { MyRideJobsScreen } from '../screens/myRideJobsScreen';
import { AvailabilityScreen } from '../screens/availability';
import { RideJobsScreen } from '../screens/rideJobs';
import { AfterRideScreen } from '../screens/afterRideScreen';
import { LostPropertyScreen } from '../screens/lostPropertyScreen';
import { AlbumSlideshowScreen } from '../screens/albumSlideshowScreen';
import { AlbumExportScreen } from '../screens/albumExportScreen';
import { MaintenanceExportScreen } from '../screens/maintenanceExportScreen';
import { ServiceRemindersScreen } from '../screens/serviceReminders';
import { ChosenRemindersScreen } from '../screens/chosenReminders';
import { MaintenanceCostsScreen } from '../screens/maintenanceCostsScreen';
import { MaintenanceAttachmentsScreen } from '../screens/maintenanceAttachmentsScreen';
import { BikeMaintenanceScreen, BikeMaintenanceBookScreen } from '../screens/bikeMaintenance';
import { BikeMaintenanceEntryScreen } from '../screens/bikeMaintenanceEntry';
import { BikeMaintenanceTaskScreen, BikeMaintenanceOdometerScreen } from '../screens/bikeMaintenanceTask';
import { DeleteAccountScreen } from '../screens/deleteAccount'; // Delete my account
import { AskClubScreen } from '../screens/askClub'; // Ask the club
import { OtterMinutesScreen } from '../screens/otterMinutes'; // Draft from Otter
import { OtterGuideScreen } from '../screens/otterGuide';
import { ChapterDetailScreen, ChaptersScreen, HomeScreen, MemberDetailScreen, MembersScreen } from '../screens/members';
import { RideDetailScreen, RidesScreen } from '../screens/rides';
import { HomeSafeScreen } from '../screens/homeSafe';
import { RideInTogetherScreen } from '../screens/rideInTogether';
import { PickCrewScreen } from '../screens/pickCrew';
import { EditRouteScreen, PickRouteScreen, RouteScreen, RoutesScreen } from '../screens/routes';
import { BriefingScreen, EditBriefingScreen } from '../screens/briefing';
import { RidePreparationScreen } from '../screens/ridePreparation';
import { RideDaySheetScreen } from '../screens/rideDaySheetScreen';
import { AskSwapScreen, CallRideScreen, EditHubScreen, HubScreen, PlanRideScreen } from '../screens/ridePlanning';
import { RideParticipationScreen } from '../screens/rideParticipation';
import { CharityRiderScreen, GuestCharityScreen } from '../screens/guestCharity';
import { canUseCharityRiderHome, readCharityRiderHome, saveCharityRiderHome } from '../domain/charityRiderHome';
import { GuestEventPassScreen } from '../screens/guestEventPass';
import { GuestMeetupReviewScreen } from '../screens/guestMeetupReview';
import { ParticipationDeskScreen } from '../screens/participationDesk';
import { RideIncidentsScreen } from '../screens/rideIncidents';
import { CharityScreen, EditCharityScreen } from '../screens/charity'; // Charity ride sign-ups
import { EditRideScreen, RideLegsScreen } from '../screens/editRide'; // Rides made in the app, and rides ridden in legs
import { PastRidesScreen } from '../screens/repeatRide';
import { EditRoadRulesScreen, RoadRulesScreen, RoadRulesSignoffsScreen } from '../screens/roadRules';
import { RoadRulesDiagramScreen, RoadRulesDiagramsScreen, RoadRulesGuideScreen, RoadRulesRuleScreen } from '../screens/roadRulesGuide';
import { BookBusScreen, BusBookingScreen, BusScreen, ChangeBusScreen } from '../screens/bus';
import { ClubAssetsScreen, ClubAssetScreen } from '../screens/clubAssets';
import { ClubAssetCustodyScreen } from '../screens/clubAssetCustody';
import { ClubAssetServiceScreen } from '../screens/clubAssetService';
import { BusCostsScreen, BusKeysScreen } from '../screens/busLog'; // Rusty Bus extras
// Lane E: live ride
import { LiveRideScreen } from '../screens/liveRide';
import { CommsBubbles } from '../ui/CommsBubbles'; // Ride comms bubbles
// Lane E: notifications
import { ReminderSync } from '../data/reminders';
import { LocalAlertSync } from '../data/localAlerts'; // Ride planning extras
// Lane E: share in
import { IncomingShare } from '../data/shareIn';
import { NotificationTaps } from '../data/notificationTaps';
import { IncomingBanner } from '../ui/IncomingBanner'; // notifications that arrive while the app is open
import { VoteNeededPopup } from '../ui/VoteNeededPopup'; // a patch vote waiting on this member
import { AppLinks } from '../data/appLinks'; // website links that open the app
import { ShareInScreen } from '../screens/shareIn';
import {
  DocumentApprovalScreen, DocumentScreen, DocumentSignoffsScreen, DocumentsScreen, NewDocumentScreen, PublishDocumentScreen,
} from '../screens/documents'; // Stage 5C
import { ClubSpendingScreen } from '../screens/clubSpending';
import { BudgetScreen, ClubFinancesScreen, LedgerEntryScreen, LedgerScreen, MonthReportScreen, NewEntryScreen, TreasuryScreen } from '../screens/treasury';
import { MeetingReportScreen } from '../screens/meetingReport';
import { BoardFilesScreen, BoardFolderScreen } from '../screens/boardFiles';
import { OfficerContinuityScreen } from '../screens/officerContinuityScreen';
import { OfficerPracticeScreen } from '../screens/officerPracticeScreen';
// Lane E: ride comms
import { OnAirBar } from '../screens/rideComms';
import { JoinScreen, LoadErrorScreen, PendingScreen, SignInScreen, WelcomeScreen } from '../screens/public';
import { CheckInScreen, OpenMeetingScreen, RunCheckinScreen } from '../screens/checkin';
import { ChapterFeesScreen, MemberFeesScreen } from '../screens/fees';
import { AttendanceScreen } from '../screens/attendance';
import { GiveNoticeScreen, StatusNoticeScreen } from '../screens/notices'; // Big 4 RSVP rules and the 5.5 notice
import { MembershipCardScreen } from '../screens/card';
import { ChapterAchievementsScreen } from '../screens/chapterAchievements';
import { FngReviewScreen } from '../screens/fng';
// Stage 7: social extras
// Stage 5D: conduct records, merch, national contributions and new chapters
import { ConductRecordScreen, ConductScreen, RecordConductScreen } from '../screens/conduct';
import { MerchItemScreen, MerchOrderScreen, MerchScreen, ProposeMerchScreen } from '../screens/merch';
import { ShopCartScreen, ShopCheckoutScreen, ShopDesignScreen, ShopOrderScreen } from '../screens/shop'; // The club shop
import { ShopAdminScreen, ShopDesignEditScreen, ShopGarmentEditScreen, ShopShippingScreen } from '../screens/shopAdmin'; // The club shop
import { ChapterProposalScreen, ContributionScreen, NationalScreen, ProposeChapterScreen, ProposeContributionScreen } from '../screens/national';
import { AuditRecordsScreen, AuditReportScreen, AuditRequestScreen, AuditScreen, NewAuditRequestScreen } from '../screens/audit';
import { BirthdayScreen, OnThisDayScreen } from '../screens/social';
import { EditMechanicScreen, MechanicScreen, MySkillsScreen, WhoCanHelpScreen } from '../screens/help';
import { EditListingScreen, ListingScreen, SwapSellScreen } from '../screens/swap';
import { HelpPostsScreen, HelpPostDetailScreen, HelpPostEditScreen } from '../screens/helpPosts';
import { LendingLibraryScreen, LendingItemScreen, MyLoansScreen, LendingLoanScreen } from '../screens/lending';
import { LendingDatesScreen, MyLendingReservationsScreen, LendingReservationScreen } from '../screens/lendingReservations';
import { EditLendingItemScreen } from '../screens/lendingItemForm';
import { InformalPlansScreen, InformalPlanScreen, InformalPlanEditScreen } from '../screens/informalPlans';
import { BuildsScreen, BuildThreadScreen, PostBuildUpdateScreen } from '../screens/builds';
import { EditHistoryEntryScreen, EditHonourScreen, HistoryScreen } from '../screens/history';
import { HistoryYearReportScreen } from '../screens/clubYearReportScreen';
import { ArchivePhotoScreen, ArchiveTimelineScreen, ArchiveOffersScreen } from '../screens/archiveMaterial';
import { AwardScreen, BraggingScreen, NominateScreen, OpenAwardScreen } from '../screens/brag';
import { EditSponsorScreen, SponsorsScreen } from '../screens/sponsors'; // Sponsors
import { PrivacyPolicyScreen } from '../screens/privacy'; // Privacy policy
import { RideCalendarScreen } from '../screens/rideCalendar'; // Rides in my calendar
import { PostingRulesScreen } from '../screens/postingRules'; // Chat and posting rules
import { FeedbackScreen } from '../screens/feedback'; // Feedback and issues
import { HandbookOpenScreen } from '../screens/handbookOpen';
import type { useAppEntryLinks } from './useAppEntryLinks';
import { CharityGuideScreen, CharityGuideTopicScreen, MemberHandbookScreen, MemberHandbookTopicScreen } from '../screens/tapHandbook';
import { ClubWordsScreen } from '../screens/clubWords'; // Club words
import { useToastScreenChange } from '../ui/Toast';
import { SupportScreen } from '../screens/support'; // Crisis and support lines, inside the app
import {
  EditInviteScreen, EditOtherClubScreen, InviteClubScreen, InviteScreen, OtherClubScreen, OtherClubsScreen,
} from '../screens/invites'; // Invites to and from other clubs
import { RideReplayScreen } from '../screens/rideReplay'; // Ride replay
import { FamilyHomeScreen, FamilyMeScreen, FamilyRideScreen } from '../screens/family'; // Family view
import { colors, fonts } from '../theme';
import { Skull } from '../ui/primitives';
import type { RootParams, RootScreen, TabParams } from './types';

const Stack = createNativeStackNavigator<RootParams>();
const Tabs = createBottomTabNavigator<TabParams>();

const navTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.redText,
    background: colors.ink,
    card: colors.ink,
    text: colors.bone,
    border: colors.line,
    notification: colors.redBright,
  },
};

/** Smallest tap target (DESIGN.md): the web back arrow was 30pt. Native platforms draw their own, at full size. */
const MIN_TOUCH = 44;

const headerOptions = {
  headerStyle: { backgroundColor: colors.ink },
  headerTintColor: colors.bone,
  headerTitleStyle: { fontFamily: fonts.stencil, fontSize: 20, color: colors.bone },
  headerShadowVisible: false,
  contentStyle: { backgroundColor: colors.ink },
} as const;

/** The stack's header: the tabs share headerOptions, but only the stack has a back arrow. */
const stackHeaderOptions: NativeStackNavigationOptions = {
  ...headerOptions,
  // A screen reader hears "Go back", not the previous screen's internal name (it said "Tabs, back").
  headerBackTitle: 'Back',
  ...(Platform.OS === 'web'
    ? {
        headerLeft: (props) =>
          props.canGoBack ? <HeaderBackButton {...props} style={{ minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, justifyContent: 'center' }} /> : null,
      }
    : {}),
};

/**
 * Ride and chat names run long: these headers take a second line before they cut, in the header's own
 * stencil, with a line height that fits two lines in the bar. The title string is still set, for
 * screen readers and the web tab. iOS lays a custom title out as wide as the screen, where it can run
 * under the back arrow, so it keeps its native title. On web the back arrow is 66pt, not the 52pt
 * React Navigation leaves for it, so the title box ran 2pt past the edge: 18pt in from its right end
 * leaves the usual 16pt gutter.
 */
const twoLineHeader: NativeStackNavigationOptions =
  Platform.OS === 'ios'
    ? {}
    : {
        headerTitle: (props) => (
          <HeaderTitle
            {...props}
            numberOfLines={2}
            style={[headerOptions.headerTitleStyle, { lineHeight: 24 }, Platform.OS === 'web' && { paddingRight: 18 }]}
          />
        ),
      };

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const TAB_ICONS: Record<keyof TabParams, [IconName, IconName]> = {
  Home: ['home', 'home-outline'],
  Chats: ['chatbubbles', 'chatbubbles-outline'],
  Members: ['people', 'people-outline'],
  Rides: ['calendar', 'calendar-outline'],
  Board: ['shield', 'shield-outline'],
  Shop: ['shirt', 'shirt-outline'],
  Me: ['person-circle', 'person-circle-outline'],
};

function MainTabs() {
  const { level, me, data } = useClub();
  const isBoard = level === 'board' || level === 'national';
  const waiting = isBoard ? pendingFor(me, data).length : 0;
  const { unreadTotal } = useChat();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Each tab's label gets the tab's width less the bar's own 5pt padding each side; "Members", the
  // widest label, is about 5 times the font size wide in the club stencil (5.2 leaves a margin).
  const labelSize = Math.min(11.5, Math.floor(((width / (isBoard ? 7 : 6) - 10) / 5.2) * 2) / 2);
  return (
    <>
      {/* Lane E: share in */}
      <IncomingShare />
      <NotificationTaps />
      <AppLinks />
      <Tabs.Navigator
        // Lane E: ride comms. While a call is on, its bar sits just above the tabs.
        tabBar={(props) => (
          <>
            <OnAirBar />
            <BottomTabBar {...props} />
          </>
        )}
        screenOptions={({ route }) => ({
          ...headerOptions,
          tabBarAccessibilityLabel:
            route.name === 'Board' && waiting > 0
              ? `Board, ${waiting} waiting`
              : route.name === 'Chats'
                ? unreadTotal > 0 ? `Chat, ${unreadTotal} unread` : 'Chat'
                : route.name === 'Shop' ? 'Merch' : route.name,
          tabBarStyle: {
            backgroundColor: colors.ink2,
            borderTopColor: colors.line,
            height: 66 + insets.bottom,
            paddingTop: 6,
            paddingBottom: insets.bottom + 6,
          },
          tabBarHideOnKeyboard: true, // otherwise Android lifts the tab bar on top of the keyboard
          tabBarActiveTintColor: colors.redText,
          tabBarInactiveTintColor: colors.boneMute,
          // Six or seven tabs on a narrow phone can't fit "Members" at full size, so every label gets the same
          // size worked out from the tab width (labelSize above). The stock label is used: Android's
          // adjustsFontSizeToFit sized short labels too narrow and clipped "Chat" to "Cha". No letter
          // spacing either (Android leaves it out of the width), and no font scaling, so the size holds.
          tabBarLabelStyle: { fontFamily: fonts.stencil, fontSize: labelSize, lineHeight: 16 },
          tabBarAllowFontScaling: false,
          tabBarItemStyle: { paddingHorizontal: 0 },
          tabBarIcon: ({ focused, color, size }) => (
            <Ionicons name={TAB_ICONS[route.name][focused ? 0 : 1]} size={size} color={color} />
          ),
        })}
      >
        <Tabs.Screen name="Home" component={HomeScreen} options={{ title: 'Home', headerTitle: () => <Skull size={30} /> }} />
        <Tabs.Screen
          name="Chats"
          component={ChatListScreen}
          options={{
            title: 'Chat',
            tabBarBadge: unreadTotal > 0 ? (unreadTotal > 99 ? '99+' : unreadTotal) : undefined,
            tabBarBadgeStyle: { backgroundColor: colors.redBright, fontFamily: fonts.stencil },
          }}
        />
        <Tabs.Screen name="Rides" component={RidesScreen} />
        <Tabs.Screen name="Members" component={MembersScreen} />
        {isBoard ? (
          <Tabs.Screen
            name="Board"
            component={BoardScreen}
            options={{ tabBarBadge: waiting > 0 ? waiting : undefined, tabBarBadgeStyle: { backgroundColor: colors.redBright } }}
          />
        ) : null}
        <Tabs.Screen name="Shop" component={MerchScreen} options={{ title: 'Merch' }} />
        <Tabs.Screen name="Me" component={MeScreen} />
      </Tabs.Navigator>
    </>
  );
}

// Family view: Home, Chat (the Family chat only), Rides and Me. No directory or board, and none of the
// members' sync helpers.
function FamilyTabs() {
  const insets = useSafeAreaInsets();
  const { unreadTotal } = useChat();
  return (
    <>
    {/* Family chat: a tapped notification opens the Family chat (or a ride). */}
    <NotificationTaps />
    <AppLinks />
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        ...headerOptions,
        tabBarAccessibilityLabel: route.name === 'Chats' ? (unreadTotal > 0 ? `Chat, ${unreadTotal} unread` : 'Chat') : route.name,
        tabBarStyle: {
          backgroundColor: colors.ink2,
          borderTopColor: colors.line,
          height: 66 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
        },
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.redText,
        tabBarInactiveTintColor: colors.boneMute,
        tabBarLabelStyle: { fontFamily: fonts.stencil, fontSize: 11.5, lineHeight: 16 },
        tabBarAllowFontScaling: false,
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons name={TAB_ICONS[route.name][focused ? 0 : 1]} size={size} color={color} />
        ),
      })}
    >
      <Tabs.Screen name="Home" component={FamilyHomeScreen} options={{ title: 'Home', headerTitle: () => <Skull size={30} /> }} />
      <Tabs.Screen
        name="Chats"
        component={ChatListScreen}
        options={{
          title: 'Chat',
          tabBarBadge: unreadTotal > 0 ? (unreadTotal > 99 ? '99+' : unreadTotal) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.redBright, fontFamily: fonts.stencil },
        }}
      />
      <Tabs.Screen name="Rides" component={RidesScreen} />
      <Tabs.Screen name="Me" component={FamilyMeScreen} />
    </Tabs.Navigator>
    </>
  );
}

// For the banner over every screen, which sits outside the navigators.
const navigationRef = createNavigationContainerRef<RootParams>();
usageScreenReader(() => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name ?? null : null));

function AvailabilityRoute({ navigation }: RootScreen<'Availability'>) {
  return <AvailabilityScreen onMember={memberId => navigation.navigate('MemberDetail', { memberId })}
    onCatchUps={() => navigation.navigate('InformalPlans')} onHelp={() => navigation.navigate('HelpPosts')} />;
}
function MyRideJobsRoute({ navigation }: RootScreen<'MyRideJobs'>) {
  return <MyRideJobsScreen onRideJobs={rideId => navigation.navigate('RideJobs', { rideId })} />;
}
function AfterRideRoute({ route, navigation }: RootScreen<'AfterRide'>) {
  return <AfterRideScreen rideId={route.params.rideId}
    onAlbum={rideId => navigation.navigate('RideWall', { rideId })}
    onRoute={routeId => navigation.navigate('Route', { routeId })}
    onRideJobs={rideId => navigation.navigate('RideJobs', { rideId })}
    onLostProperty={rideId => navigation.navigate('LostProperty', { rideId })}
    onBack={() => navigation.goBack()} />;
}
function LostPropertyRoute({ route, navigation }: RootScreen<'LostProperty'>) {
  return <LostPropertyScreen rideId={route.params.rideId}
    onMember={memberId => navigation.navigate('MemberDetail', { memberId })}
    onBack={() => navigation.goBack()} />;
}
function AlbumSlideshowRoute({ route, navigation }: RootScreen<'AlbumSlideshow'>) {
  return <AlbumSlideshowScreen rideId={route.params.rideId} onBack={() => navigation.goBack()} />;
}

export function RootNavigator({ entryLinks }: { entryLinks: ReturnType<typeof useAppEntryLinks> }) {
  const { level, me, authEmail, loading, needsApplication, loadError, isDemo } = useClub();
  const canChooseCharityHome = canUseCharityRiderHome({
    level, signedIn: !!(me || authEmail), loading, needsApplication, hasLoadError: !!loadError,
  });
  const [charityHome, setCharityHome] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void readCharityRiderHome(AsyncStorage, isDemo).then(enabled => {
      if (active) setCharityHome(enabled);
    });
    return () => { active = false; };
  }, [isDemo]);

  const updateCharityHome = useCallback(async (enabled: boolean) => {
    if (!canChooseCharityHome) return;
    await saveCharityRiderHome(AsyncStorage, isDemo, enabled);
    setCharityHome(enabled);
  }, [canChooseCharityHome, isDemo]);

  const stackKey = loadError ? 'load-error' : me?.id ?? (needsApplication ? 'applying' : 'signed-out');
  const { pendingRef, afterSignInRef, revision } = entryLinks;
  const openPending = useCallback(() => {
    if (!navigationRef.isReady() || loading) return;
    const intent = pendingRef.current;
    if (intent) {
      pendingRef.current = null;
      if ('rideId' in intent) navigationRef.navigate('GuestCharity', intent);
      else navigationRef.navigate('HandbookOpen', intent);
    } else if (afterSignInRef.current && level !== 'public' && !needsApplication && !loadError) {
      if (level !== 'pending' && level !== 'family' && needsPostingRules(me)) return;
      const key = afterSignInRef.current;
      afterSignInRef.current = null;
      navigationRef.navigate('HandbookOpen', { key });
    }
  }, [afterSignInRef, pendingRef, level, loading, needsApplication, loadError, me]);
  useEffect(() => { openPending(); }, [revision, openPending]);
  const toastScreenChange = useToastScreenChange();
  useUsageSender();
  // App usage: signing in carries the visit on; a sign-out or someone else starts a new one, so two
  // people on one phone stay apart.
  const lastPerson = useRef<string | null>(null);
  useEffect(() => {
    if (startsNewVisit(lastPerson.current, stackKey)) {
      usageNewVisit();
      lastPerson.current = null;
    }
    if (me?.id) lastPerson.current = me.id;
  }, [stackKey, me?.id]);
  if (canChooseCharityHome && charityHome === null) {
    return <ActivityIndicator accessibilityLabel="Loading app" style={{ flex: 1 }} color={colors.redText} />;
  }
  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      onReady={() => {
        usageScreenChanged(navigationRef.getRootState());
        openPending();
      }}
      onStateChange={(state) => {
        // Toasts clear when you move on, and sit lower on a stack screen (no tab bar).
        const focused = state?.routes[state.index ?? 0];
        if (level === 'public' && !loading && focused?.name !== 'SignIn' && focused?.name !== 'HandbookOpen') afterSignInRef.current = null;
        toastScreenChange(focused?.name === 'Tabs');
        // App usage counts: which screen is showing (nothing about who).
        usageScreenChanged(state);
      }}
    >
      {/* Lane E: notifications */}
      <ReminderSync />
      <LocalAlertSync />
      {/* Keyed by who's signed in, so switching people always starts fresh on their home screen. */}
      <Stack.Navigator key={stackKey}
        initialRouteName={canChooseCharityHome && charityHome ? 'CharityRider' : undefined}
        screenOptions={stackHeaderOptions}>
        {loadError ? (
          <Stack.Screen name="LoadError" component={LoadErrorScreen} options={{ headerShown: false }} />
        ) : needsApplication ? (
          <>
            <Stack.Screen name="Join" component={JoinScreen} options={{ title: 'Ask to join' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
            <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} options={{ title: 'Privacy policy' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
          </>
        ) : level === 'public' ? (
          <>
            <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
            {canChooseCharityHome ? (
              <Stack.Screen name="CharityRider" options={{ title: 'Charity Rider' }}>
                {props => <CharityRiderScreen {...props} startsHere={!!charityHome} onChangeHome={updateCharityHome} />}
              </Stack.Screen>
            ) : null}
            <Stack.Screen name="SignIn" component={SignInScreen} options={{ title: '' }} />
            <Stack.Screen name="Join" component={JoinScreen} options={{ title: '' }} />
            {/* Sponsors: anyone with the app sees them */}
            <Stack.Screen name="Sponsors" component={SponsorsScreen} options={{ title: 'Sponsors' }} />
            <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} options={{ title: 'Privacy policy' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
          </>
        ) : level === 'pending' ? (
          <>
            <Stack.Screen name="Pending" component={PendingScreen} options={{ headerShown: false }} />
            <Stack.Screen name="BikeMaintenance" component={BikeMaintenanceScreen} options={{ title: 'Service history' }} />
            <Stack.Screen name="ServiceReminders" component={ServiceRemindersScreen} options={{ title: 'Service reminders' }} />
            <Stack.Screen name="BikeMaintenanceBook" component={BikeMaintenanceBookScreen} options={{ title: 'Service history' }} />
            <Stack.Screen name="BikeMaintenanceExport" component={MaintenanceExportScreen} options={{ title: 'Export service history' }} />
            <Stack.Screen name="MaintenanceCosts" component={MaintenanceCostsScreen} options={{ title: 'Recorded costs' }} />
            <Stack.Screen name="MaintenanceAttachments" component={MaintenanceAttachmentsScreen} options={{ title: 'Receipts' }} />
            <Stack.Screen name="CheckIn" component={CheckInScreen} options={{ title: 'Check in' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
            {/* Stage 5C: applicants read the Registered Rules and the Constitution (15.7) */}
            <Stack.Screen name="Documents" component={DocumentsScreen} options={{ title: 'Club documents' }} />
            <Stack.Screen name="Document" component={DocumentScreen} options={{ title: 'Document' }} />
            {/* Sponsors: anyone with the app sees them */}
            <Stack.Screen name="Sponsors" component={SponsorsScreen} options={{ title: 'Sponsors' }} />
            <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} options={{ title: 'Privacy policy' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
            <Stack.Screen name="PostingRules" component={PostingRulesScreen} options={{ title: 'Chat and posting rules' }} />
          </>
        ) : level === 'family' ? (
          <>
            {/* Family view: its own small set of screens, like Pending */}
            <Stack.Screen name="Tabs" component={FamilyTabs} options={{ headerShown: false }} />
            <Stack.Screen name="Saved" component={SavedItemsScreen} options={{ title: 'Saved' }} />
            <Stack.Screen name="SavedCollections" component={SavedCollectionsScreen} options={{ title: 'Collections' }} />
            <Stack.Screen name="SavedCollection" component={SavedCollectionScreen} options={{ title: 'Saved collection' }} />
            <Stack.Screen name="SavedMessage" component={SavedMessageScreen} options={{ title: 'Saved message' }} />
            <Stack.Screen name="RideDetail" component={FamilyRideScreen} options={{ title: 'Ride' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="EditProfile" component={EditProfileScreen} options={{ title: 'Edit profile' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
            <Stack.Screen name="EditBike" component={EditBikeScreen} options={({ route }) => ({ title: route.params?.bikeId ? 'Edit bike' : 'Add a bike' })} />
            <Stack.Screen name="BikeMaintenance" component={BikeMaintenanceScreen} options={{ title: 'Service history' }} />
            <Stack.Screen name="ServiceReminders" component={ServiceRemindersScreen} options={{ title: 'Service reminders' }} />
            <Stack.Screen name="BikeMaintenanceBook" component={BikeMaintenanceBookScreen} options={{ title: 'Service history' }} />
            <Stack.Screen name="BikeMaintenanceExport" component={MaintenanceExportScreen} options={{ title: 'Export service history' }} />
            <Stack.Screen name="MaintenanceCosts" component={MaintenanceCostsScreen} options={{ title: 'Recorded costs' }} />
            <Stack.Screen name="MaintenanceAttachments" component={MaintenanceAttachmentsScreen} options={{ title: 'Receipts' }} />
            <Stack.Screen name="BikeMaintenanceEntry" component={BikeMaintenanceEntryScreen} options={{ title: 'Record work' }} />
            <Stack.Screen name="BikeMaintenanceTask" component={BikeMaintenanceTaskScreen} options={{ title: 'Service task' }} />
            <Stack.Screen name="BikeMaintenanceOdometer" component={BikeMaintenanceOdometerScreen} options={{ title: 'Odometer reading' }} />
            <Stack.Screen name="EditContact" component={EditContactScreen} options={({ route }) => ({ title: route.params?.contactId ? 'Emergency contact' : 'Add a contact' })} />
            <Stack.Screen name="MembershipCard" component={MembershipCardScreen} options={{ title: 'Membership card' }} />
            <Stack.Screen name="ChapterAchievements" component={ChapterAchievementsScreen} options={{ title: 'Chapter achievements' }} />
            {/* Sponsors: anyone with the app sees them */}
            <Stack.Screen name="Sponsors" component={SponsorsScreen} options={{ title: 'Sponsors' }} />
            <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} options={{ title: 'Privacy policy' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
            <Stack.Screen name="Feedback" component={FeedbackScreen} options={{ title: 'Feedback and issues' }} />
            <Stack.Screen name="MemberHandbook" component={MemberHandbookScreen} options={{ title: 'App handbook' }} />
            <Stack.Screen name="MemberHandbookTopic" component={MemberHandbookTopicScreen} options={{ title: 'App handbook' }} />
            <Stack.Screen name="ClubWords" component={ClubWordsScreen} options={{ title: 'Club words' }} />
            {/* Family chat: the one chat, its photos and the club rules Family agree to before posting */}
            <Stack.Screen name="Chat" component={ChatScreen} options={{ title: 'Chat', ...twoLineHeader }} getId={({ params }) => params.chatId} />
            <Stack.Screen name="ChatMute" component={ChatMuteScreen} options={{title:'Chat notifications'}} getId={({params})=>params.chatId}/>
            <Stack.Screen name="ChosenReminders" component={ChosenRemindersScreen} options={{title:'Personal reminders'}}/>
            <Stack.Screen name="QuietChatHours" component={QuietChatHoursScreen} options={{title:'Quiet chat hours'}}/>
            <Stack.Screen name="MediaViewer" component={MediaViewerScreen} options={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
            <Stack.Screen name="PostingRules" component={PostingRulesScreen} options={{ title: 'Chat and posting rules' }} />
          </>
        ) : needsPostingRules(me) ? (
          <>
            {/* Chat and posting rules: agreed once before the tabs open (App Review 1.2). Its own
                route name, so once they agree the stack has no screen to keep and starts on Home. */}
            <Stack.Screen name="PostingRulesGate" component={PostingRulesScreen} options={{ headerShown: false }} />
            <Stack.Screen name="KnowledgeShelf" component={KnowledgeShelfScreen} options={{ title:'Knowledge shelf' }} />
            <Stack.Screen name="KnowledgeEntry" component={KnowledgeEntryScreen} options={{ title:'Member contribution' }} />
            <Stack.Screen name="KnowledgeFile" component={KnowledgeFileScreen} options={{ title:'Board file' }} />
            <Stack.Screen name="KnowledgeContribution" component={KnowledgeContributionScreen} options={({route})=>({title:route.params?'Correct your contribution':'Share a tip or reference'})} />
            <Stack.Screen name="KnowledgeReport" component={KnowledgeReportScreen} options={{title:'Review report'}} />
            <Stack.Screen name="Documents" component={DocumentsScreen} options={{title:'Club documents'}} />
            <Stack.Screen name="Document" navigationKey="beforePostingAgreement" component={DocumentScreen} options={{title:'Document'}} />
            <Stack.Screen name="RoadRules" component={RoadRulesScreen} options={{ title: 'Road Rules' }} />
            <Stack.Screen name="RoadRulesGuide" component={RoadRulesGuideScreen} options={{ title: 'Road Rules' }} />
            <Stack.Screen name="RoadRulesRule" component={RoadRulesRuleScreen} options={{ title: 'Road Rules' }} />
            <Stack.Screen name="RoadRulesDiagrams" component={RoadRulesDiagramsScreen} options={{ title: 'Diagrams' }} />
            <Stack.Screen name="RoadRulesDiagram" component={RoadRulesDiagramScreen} options={{ title: 'Diagram' }} />
            <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} options={{ title: 'Privacy policy' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
            <Stack.Screen name="Sponsors" component={SponsorsScreen} options={{ title: 'Sponsors' }} />
          </>
        ) : (
          <>
            <Stack.Screen name="Tabs" component={MainTabs} options={{ headerShown: false }} />
            <Stack.Screen name="MyPlans" component={MyPlansScreen} options={{ title: 'My plans' }} />
            <Stack.Screen name="MyRideJobs" component={MyRideJobsRoute} options={{ title: 'My ride jobs' }} />
            <Stack.Screen name="Availability" component={AvailabilityRoute} options={{ title: "Who's free?" }} />
            <Stack.Screen name="Saved" component={SavedItemsScreen} options={{ title: 'Saved' }} />
            <Stack.Screen name="SavedCollections" component={SavedCollectionsScreen} options={{ title: 'Collections' }} />
            <Stack.Screen name="SavedCollection" component={SavedCollectionScreen} options={{ title: 'Saved collection' }} />
            <Stack.Screen name="SavedMessage" component={SavedMessageScreen} options={{ title: 'Saved message' }} />
            <Stack.Screen name="MemberDetail" component={MemberDetailScreen} options={{ title: 'Member' }} />
            <Stack.Screen name="Chapters" component={ChaptersScreen} options={{ title: 'Chapters' }} />
            <Stack.Screen name="ChapterDetail" component={ChapterDetailScreen} options={{ title: 'Chapter' }} />
            <Stack.Screen name="RideDetail" component={RideDetailScreen} options={{ title: 'Ride' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="RideInTogether" component={RideInTogetherScreen} options={{ title: 'Ride in together' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="HomeSafe" component={HomeSafeScreen} options={{ title: "I'm home safe" }} />
            <Stack.Screen name="GuestMeetupReview" component={GuestMeetupReviewScreen} options={{ title: 'Welcome event guests' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="EditProfile" component={EditProfileScreen} options={{ title: 'Edit profile' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
            <Stack.Screen name="EditBike" component={EditBikeScreen} options={({ route }) => ({ title: route.params?.bikeId ? 'Edit bike' : 'Add a bike' })} />
            <Stack.Screen name="BikeMaintenance" component={BikeMaintenanceScreen} options={{ title: 'Service history' }} />
            <Stack.Screen name="ServiceReminders" component={ServiceRemindersScreen} options={{ title: 'Service reminders' }} />
            <Stack.Screen name="BikeMaintenanceBook" component={BikeMaintenanceBookScreen} options={{ title: 'Service history' }} />
            <Stack.Screen name="BikeMaintenanceExport" component={MaintenanceExportScreen} options={{ title: 'Export service history' }} />
            <Stack.Screen name="MaintenanceCosts" component={MaintenanceCostsScreen} options={{ title: 'Recorded costs' }} />
            <Stack.Screen name="MaintenanceAttachments" component={MaintenanceAttachmentsScreen} options={{ title: 'Receipts' }} />
            <Stack.Screen name="BikeMaintenanceEntry" component={BikeMaintenanceEntryScreen} options={{ title: 'Record work' }} />
            <Stack.Screen name="BikeMaintenanceTask" component={BikeMaintenanceTaskScreen} options={{ title: 'Service task' }} />
            <Stack.Screen name="BikeMaintenanceOdometer" component={BikeMaintenanceOdometerScreen} options={{ title: 'Odometer reading' }} />
            <Stack.Screen name="EditContact" component={EditContactScreen} options={({ route }) => ({ title: route.params?.contactId ? 'Emergency contact' : 'Add a contact' })} />
            <Stack.Screen name="ManageMember" component={ManageMemberScreen} options={{ title: 'Manage member' }} />
            {/* Ask the club, the club assistant */}
            <Stack.Screen name="AskClub" component={AskClubScreen} options={{ title: 'Ask the club' }} />
            {/* Stage 5: meetings and votes */}
            <Stack.Screen name="Business" component={BusinessScreen} options={{ title: 'Meetings and votes' }} />
            <Stack.Screen name="WebsiteApp" component={WebsiteAppScreen} options={{ title: 'Website and app' }} />
            <Stack.Screen name="Meeting" component={MeetingScreen} options={{ title: 'Meeting' }} />
            <Stack.Screen name="OtterMinutes" component={OtterMinutesScreen} options={{ title: 'Draft from Otter' }} />
            <Stack.Screen name="OtterGuide" component={OtterGuideScreen} options={{ title: 'Draft from Otter' }} />
            <Stack.Screen name="EditMeeting" component={EditMeetingScreen} options={({ route }) => ({ title: route.params?.meetingId ? 'Edit meeting' : 'Call a meeting' })} />
            <Stack.Screen name="Vote" component={VoteScreen} options={{ title: 'Vote' }} />
            <Stack.Screen name="NewVote" component={NewVoteScreen} options={{ title: 'New vote' }} />
            {/* ride crew */}
            <Stack.Screen name="PickCrew" component={PickCrewScreen} options={{ title: 'Pick crew' }} />
            {/* ride routes */}
            <Stack.Screen name="Routes" component={RoutesScreen} options={{ title: 'Route library' }} />
            <Stack.Screen name="Route" component={RouteScreen} options={{ title: 'Route' }} />
            <Stack.Screen name="EditRoute" component={EditRouteScreen} options={({ route }) => ({ title: route.params?.routeId ? 'Edit route' : 'Add route' })} />
            <Stack.Screen name="PickRoute" component={PickRouteScreen} options={{ title: 'Choose route' }} />
            {/* ride briefings */}
            <Stack.Screen name="Briefing" component={BriefingScreen} options={{ title: 'Briefing card' }} />
            <Stack.Screen name="RidePreparation" component={RidePreparationScreen} options={{ title: 'Ride preparation' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="RideDaySheet" component={RideDaySheetScreen} options={{ title: 'Ride day sheet' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="RideJobs" component={RideJobsScreen} options={{ title: 'Ride jobs' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="AfterRide" component={AfterRideRoute} options={{ title: 'After the ride' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="LostProperty" component={LostPropertyRoute} options={{ title: 'Lost & found' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="EditBriefing" component={EditBriefingScreen} options={{ title: 'Edit briefing' }} />
            <Stack.Screen name="PlanRide" component={PlanRideScreen} options={{ title: 'Plan the ride' }} />
            <Stack.Screen name="CallRide" component={CallRideScreen} options={{ title: 'Ride’s off or postponed' }} />
            <Stack.Screen name="Hub" component={HubScreen} options={{ title: 'Registrations' }} />
            <Stack.Screen name="EditHub" component={EditHubScreen} options={{ title: 'Run the hub' }} />
            {/* Rides made in the app */}
            <Stack.Screen
              name="EditRide"
              component={EditRideScreen}
              options={({ route }) => ({ title: route.params?.rideId ? 'Change the ride' : route.params?.repeatOf ? 'Do this again' : route.params?.nextLegOf ? 'Next leg' : 'New ride' })}
            />
            <Stack.Screen name="RideLegs" component={RideLegsScreen} options={{ title: 'The legs' }} />
            <Stack.Screen name="PastRides" component={PastRidesScreen} options={{ title: 'Past rides' }} />
            {/* Charity ride sign-ups */}
            <Stack.Screen name="Charity" component={CharityScreen} options={{ title: 'Charity ride' }} />
            <Stack.Screen name="ParticipationDesk" component={ParticipationDeskScreen} options={{ title: 'Sign-in desk' }} />
            <Stack.Screen name="RideIncidents" component={RideIncidentsScreen} options={{ title: 'Ride incident' }} />
            <Stack.Screen name="EditCharity" component={EditCharityScreen} options={{ title: 'Run sign-ups' }} />
            <Stack.Screen name="AskSwap" component={AskSwapScreen} options={{ title: 'Ask to swap' }} />
            {/* Road Rules sign-off */}
            <Stack.Screen name="RoadRules" component={RoadRulesScreen} options={{ title: 'Road Rules' }} />
            <Stack.Screen name="RideCalendar" component={RideCalendarScreen} options={{ title: 'Rides in my calendar' }} />
            <Stack.Screen name="EditRoadRules" component={EditRoadRulesScreen} options={{ title: 'Publish Road Rules' }} />
            <Stack.Screen name="RoadRulesSignoffs" component={RoadRulesSignoffsScreen} options={{ title: 'Who’s signed' }} />
            <Stack.Screen name="RoadRulesGuide" component={RoadRulesGuideScreen} options={{ title: 'Road Rules' }} />
            <Stack.Screen name="RoadRulesRule" component={RoadRulesRuleScreen} options={{ title: 'Road Rules' }} />
            <Stack.Screen name="RoadRulesDiagrams" component={RoadRulesDiagramsScreen} options={{ title: 'Diagrams' }} />
            <Stack.Screen name="RoadRulesDiagram" component={RoadRulesDiagramScreen} options={{ title: 'Diagram' }} />
            <Stack.Screen name="ClubAssets" component={ClubAssetsScreen} options={{ title: 'Club equipment' }} />
            <Stack.Screen name="ClubAsset" component={ClubAssetScreen} options={{ title: 'Equipment record' }} />
            <Stack.Screen name="ClubAssetCustody" component={ClubAssetCustodyScreen} options={{ title: 'Equipment custody' }} />
            <Stack.Screen name="ClubAssetService" component={ClubAssetServiceScreen} options={{ title: 'Equipment service' }} />
            {/* The Rusty Bus */}
            <Stack.Screen name="Bus" component={BusScreen} options={{ title: 'Rusty Bus' }} />
            <Stack.Screen name="BusBooking" component={BusBookingScreen} options={{ title: 'Booking' }} />
            <Stack.Screen name="BookBus" component={BookBusScreen} options={{ title: 'Book the Rusty Bus' }} />
            {/* Rusty Bus extras */}
            <Stack.Screen name="ChangeBus" component={ChangeBusScreen} options={{ title: 'Change booking' }} />
            <Stack.Screen name="BusKeys" component={BusKeysScreen} options={{ title: 'Keys and odometer' }} />
            <Stack.Screen name="BusCosts" component={BusCostsScreen} options={{ title: 'Running costs' }} />
            {/* Lane E: live ride */}
            <Stack.Screen name="LiveRide" component={LiveRideScreen} options={{ title: 'Live ride' }} getId={({ params }) => params.rideId} />
            {/* Ride replay */}
            <Stack.Screen name="RideReplay" component={RideReplayScreen} options={{ title: 'Ride replay' }} getId={({ params }) => params.rideId} />
            {/* Stage 4: members and money */}
            <Stack.Screen name="CheckIn" component={CheckInScreen} options={{ title: 'Check in' }} />
            <Stack.Screen name="RunCheckin" component={RunCheckinScreen} options={{ title: 'Check-in' }} />
            <Stack.Screen name="OpenMeeting" component={OpenMeetingScreen} options={{ title: 'Open a check-in' }} />
            <Stack.Screen name="FngReview" component={FngReviewScreen} options={{ title: 'FNG review' }} />
            <Stack.Screen name="MemberFees" component={MemberFeesScreen} options={{ title: 'Fees' }} />
            <Stack.Screen name="ChapterFees" component={ChapterFeesScreen} options={{ title: 'Chapter fees' }} />
            {/* Attendance rules, Big 4 rides and the membership card */}
            <Stack.Screen name="Attendance" component={AttendanceScreen} options={{ title: 'Attendance' }} />
            <Stack.Screen name="MembershipCard" component={MembershipCardScreen} options={{ title: 'Membership card' }} />
            <Stack.Screen name="ChapterAchievements" component={ChapterAchievementsScreen} options={{ title: 'Chapter achievements' }} />
            {/* Big 4 RSVP rules and the 5.5 notice */}
            <Stack.Screen name="GiveNotice" component={GiveNoticeScreen} options={{ title: 'Give notice' }} />
            <Stack.Screen name="StatusNotice" component={StatusNoticeScreen} options={{ title: 'Notice' }} getId={({ params }) => params.noticeId} />
            {/* Stage 3 (lane B): chats and photos */}
            {/* One screen per chat (and per ride below), so opening another one from a notification never
                reuses the one on screen with its half-typed message. */}
            <Stack.Screen name="Chat" component={ChatScreen} options={{ title: 'Chat', ...twoLineHeader }} getId={({ params }) => params.chatId} />
            <Stack.Screen name="ChatMute" component={ChatMuteScreen} options={{title:'Chat notifications'}} getId={({params})=>params.chatId}/>
            <Stack.Screen name="QuietChatHours" component={QuietChatHoursScreen} options={{title:'Quiet chat hours'}}/>
            <Stack.Screen name="NewChat" component={NewChatScreen} options={{ title: 'New private chat' }} />
            <Stack.Screen name="NewGroup" component={NewGroupScreen} options={({ route }) => ({ title: route.params?.chatId ? 'Add people' : 'New group' })} />
            <Stack.Screen name="GroupInfo" component={GroupInfoScreen} options={{ title: 'Group' }} />
            <Stack.Screen name="Topics" component={TopicsScreen} options={{ title: 'Topics' }} getId={({ params }) => params.chatId} />
            <Stack.Screen name="TopicInfo" component={TopicInfoScreen} options={{ title: 'Topic' }} />
            <Stack.Screen name="SeenBy" component={SeenByScreen} options={{ title: 'Seen by' }} />
            <Stack.Screen name="NewPoll" component={NewPollScreen} options={{ title: 'New poll' }} />
            <Stack.Screen name="PollVotes" component={PollVotesScreen} options={{ title: 'Who voted' }} />
            <Stack.Screen name="ChatPeople" component={ChatPeopleScreen} options={{ title: 'People' }} />
            <Stack.Screen name="ChatReports" component={ChatReportsScreen} options={{ title: 'Reports' }} />
            <Stack.Screen name="Photos" component={PhotosScreen} options={{ title: 'Photos' }} />
            <Stack.Screen name="RequestGalleryRemoval" component={RequestGalleryRemovalScreen} options={{ title: 'Request removal' }} />
            <Stack.Screen name="MyGalleryRemovalRequests" component={MyGalleryRemovalRequestsScreen} options={{ title: 'My removal requests' }} />
            <Stack.Screen name="ReviewGalleryRemoval" component={ReviewGalleryRemovalScreen} options={{ title: 'Review gallery request' }} />
            <Stack.Screen name="AddToGallery" component={AddToGalleryScreen} options={{ title: 'Add to the gallery' }} />
            <Stack.Screen name="RideWall" component={RideWallScreen} options={{ title: 'Ride album', ...twoLineHeader }} />
            <Stack.Screen name="AlbumSlideshow" component={AlbumSlideshowRoute} options={{ title: 'Photo slideshow' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="AlbumExport" component={AlbumExportScreen} options={{ title: 'Export album' }} getId={({ params }) => params.rideId} />
            <Stack.Screen name="WebsitePhotos" component={WebsitePhotosScreen} options={{ title: 'Website photos' }} />
            <Stack.Screen name="PickWebsitePhoto" component={PickWebsitePhotoScreen} options={{ title: 'Pick a photo' }} />
            {/* Lane E: share in */}
            <Stack.Screen name="ShareIn" component={ShareInScreen} options={{ title: 'Share to the club' }} />
            {/* Stage 5B: treasurer */}
            <Stack.Screen name="Treasury" component={TreasuryScreen} options={{ title: 'Treasury' }} />
            <Stack.Screen name="Ledger" component={LedgerScreen} options={{ title: 'Ledger' }} />
            <Stack.Screen name="LedgerEntry" component={LedgerEntryScreen} options={{ title: 'Entry' }} />
            <Stack.Screen name="NewEntry" component={NewEntryScreen} options={{ title: 'New entry' }} />
            <Stack.Screen name="MonthReport" component={MonthReportScreen} options={{ title: 'Treasurer’s Report' }} />
            <Stack.Screen name="MeetingReport" component={MeetingReportScreen} options={{ title: 'Report for a meeting' }} />
            <Stack.Screen name="BoardFiles" component={BoardFilesScreen} options={{ title: 'Board files' }} />
            <Stack.Screen name="BoardFolder" component={BoardFolderScreen} options={{ title: 'Folder' }} />
            <Stack.Screen name="OfficerContinuity" component={OfficerContinuityScreen} options={{ title: 'Handover preview' }} />
            {isDemo ? <Stack.Screen name="OfficerPractice" component={OfficerPracticeScreen} options={{ title: 'Officer practice' }} /> : null}
            <Stack.Screen name="Budget" component={BudgetScreen} options={{ title: 'Budget' }} />
            <Stack.Screen name="ClubFinances" component={ClubFinancesScreen} options={{ title: 'Club finances' }} />
            <Stack.Screen name="ClubSpending" component={ClubSpendingScreen} options={{ title: 'Club spending' }} />
            {/* Stage 5D: conduct records, merch, national contributions and new chapters */}
            <Stack.Screen name="Conduct" component={ConductScreen} options={{ title: 'Conduct records' }} />
            <Stack.Screen name="ConductRecord" component={ConductRecordScreen} options={{ title: 'Record' }} />
            <Stack.Screen name="RecordConduct" component={RecordConductScreen} options={{ title: 'Record a decision' }} />
            <Stack.Screen name="MerchItem" component={MerchItemScreen} options={{ title: 'Merch' }} />
            <Stack.Screen name="MerchOrder" component={MerchOrderScreen} options={{ title: 'Order' }} />
            <Stack.Screen name="ProposeMerch" component={ProposeMerchScreen} options={{ title: 'Put up an item' }} />
            <Stack.Screen name="ShopDesign" component={ShopDesignScreen} options={{ title: 'Club shop' }} />
            <Stack.Screen name="ShopCart" component={ShopCartScreen} options={{ title: 'Cart' }} />
            <Stack.Screen name="ShopCheckout" component={ShopCheckoutScreen} options={{ title: 'Checkout' }} />
            <Stack.Screen name="ShopOrder" component={ShopOrderScreen} options={{ title: 'Shop order' }} />
            <Stack.Screen name="ShopAdmin" component={ShopAdminScreen} options={{ title: 'Club shop' }} />
            <Stack.Screen
              name="ShopDesignEdit"
              component={ShopDesignEditScreen}
              options={({ route }) => ({ title: route.params?.designId ? 'Design' : 'Add a design' })}
            />
            <Stack.Screen
              name="ShopGarmentEdit"
              component={ShopGarmentEditScreen}
              options={({ route }) => ({ title: route.params?.garmentId ? 'Garment' : 'Add a garment' })}
            />
            <Stack.Screen name="ShopShipping" component={ShopShippingScreen} options={{ title: 'Shipping' }} />
            <Stack.Screen name="National" component={NationalScreen} options={{ title: 'National' }} />
            <Stack.Screen name="Contribution" component={ContributionScreen} options={{ title: 'Contribution' }} />
            <Stack.Screen name="ProposeContribution" component={ProposeContributionScreen} options={{ title: 'Ask the chapters' }} />
            <Stack.Screen name="ChapterProposal" component={ChapterProposalScreen} options={{ title: 'New chapter' }} />
            <Stack.Screen name="ProposeChapter" component={ProposeChapterScreen} options={{ title: 'New chapter' }} />
            {/* The National Auditor */}
            <Stack.Screen name="Audit" component={AuditScreen} options={{ title: 'Audit' }} />
            <Stack.Screen name="AuditRecords" component={AuditRecordsScreen} options={{ title: 'Records' }} />
            <Stack.Screen name="NewAuditRequest" component={NewAuditRequestScreen} options={{ title: 'New request' }} />
            <Stack.Screen name="AuditRequest" component={AuditRequestScreen} options={{ title: 'Request' }} />
            <Stack.Screen name="AuditReport" component={AuditReportScreen} options={{ title: 'Findings report' }} />
            {/* Stage 7: social extras */}
            <Stack.Screen name="Birthday" component={BirthdayScreen} options={{ title: 'Birthday shout-out' }} />
            <Stack.Screen name="OnThisDay" component={OnThisDayScreen} options={{ title: 'On this day' }} />
            {/* Stage 5C: document library */}
            <Stack.Screen name="Documents" component={DocumentsScreen} options={{ title: 'Club documents' }} />
            <Stack.Screen name="Document" component={DocumentScreen} options={{ title: 'Document' }} />
            <Stack.Screen name="NewDocument" component={NewDocumentScreen} options={{ title: 'Add a document' }} />
            <Stack.Screen name="PublishDocument" component={PublishDocumentScreen} options={{ title: 'Publish a version' }} />
            <Stack.Screen name="DocumentApproval" component={DocumentApprovalScreen} options={{ title: 'Record approval' }} />
            <Stack.Screen name="DocumentSignoffs" component={DocumentSignoffsScreen} options={{ title: 'Who’s signed' }} />
            <Stack.Screen name="KnowledgeShelf" component={KnowledgeShelfScreen} options={{ title:'Knowledge shelf' }} />
            <Stack.Screen name="KnowledgeEntry" component={KnowledgeEntryScreen} options={{ title:'Member contribution' }} />
            <Stack.Screen name="KnowledgeFile" component={KnowledgeFileScreen} options={{ title:'Board file' }} />
            <Stack.Screen name="KnowledgeContribution" component={KnowledgeContributionScreen} options={({route})=>({title:route.params?'Correct your contribution':'Share a tip or reference'})} />
            <Stack.Screen name="KnowledgeReport" component={KnowledgeReportScreen} options={{title:'Review report'}} />
            <Stack.Screen name="WhoCanHelp" component={WhoCanHelpScreen} options={{ title: 'Help and mechanics' }} />
            <Stack.Screen name="HelpPosts" component={HelpPostsScreen} options={{ title: 'Requests and offers' }} />
            <Stack.Screen name="ChosenReminders" component={ChosenRemindersScreen} options={{title:'Personal reminders'}}/>
            <Stack.Screen name="LendingLibrary" component={LendingLibraryScreen} options={{ title: 'Borrow gear' }} />
            <Stack.Screen name="LendingDates" component={LendingDatesScreen} options={{ title: 'Choose dates' }} />
            <Stack.Screen name="MyLendingReservations" component={MyLendingReservationsScreen} options={{ title: 'Date reservations' }} />
            <Stack.Screen name="LendingReservation" component={LendingReservationScreen} options={{ title: 'Date reservation' }} />
            <Stack.Screen name="LendingItem" component={LendingItemScreen} options={{ title: 'Lending item' }} />
            <Stack.Screen name="EditLendingItem" component={EditLendingItemScreen} options={({ route }) => ({ title: route.params.id ? 'Edit item' : 'Offer an item' })} />
            <Stack.Screen name="MyLoans" component={MyLoansScreen} options={{ title: 'My borrowing & lending' }} />
            <Stack.Screen name="LendingLoan" component={LendingLoanScreen} options={{ title: 'Loan record' }} />
            <Stack.Screen name="InformalPlans" component={InformalPlansScreen} options={{ title: 'Catch-ups' }} />
            <Stack.Screen name="InformalPlan" component={InformalPlanScreen} options={{ title: 'Catch-up' }} />
            <Stack.Screen name="InformalPlanEdit" component={InformalPlanEditScreen} options={({ route }) => ({ title: route.params.id ? 'Edit catch-up' : 'New catch-up' })} />
            <Stack.Screen name="HelpPostDetail" component={HelpPostDetailScreen} options={{ title: 'Help post' }} />
            <Stack.Screen name="HelpPostEdit" component={HelpPostEditScreen} options={({ route }) => ({ title: route.params.id ? 'Edit help post' : 'Request or offer' })} />
            <Stack.Screen name="Mechanic" component={MechanicScreen} options={{ title: 'Workshop' }} />
            <Stack.Screen
              name="EditMechanic"
              component={EditMechanicScreen}
              options={({ route }) => ({ title: route.params?.mechanicId ? 'Edit workshop' : 'Add a workshop' })}
            />
            <Stack.Screen name="MySkills" component={MySkillsScreen} options={{ title: 'I can help with' }} />
            <Stack.Screen name="SwapSell" component={SwapSellScreen} options={{ title: 'Swap and sell' }} />
            <Stack.Screen name="Listing" component={ListingScreen} options={{ title: 'Listing' }} />
            <Stack.Screen
              name="EditListing"
              component={EditListingScreen}
              options={({ route }) => ({ title: route.params?.listingId ? 'Change listing' : 'List something' })}
            />
            <Stack.Screen name="Builds" component={BuildsScreen} options={{ title: 'Garage builds' }} />
            <Stack.Screen name="BuildThread" component={BuildThreadScreen} options={{ title: 'Build' }} />
            <Stack.Screen name="PostBuildUpdate" component={PostBuildUpdateScreen} options={{ title: 'Post an update' }} />
            <Stack.Screen name="History" component={HistoryScreen} options={{ title: 'History' }} />
            <Stack.Screen name="ArchivePhoto" component={ArchivePhotoScreen} options={{ title: 'Archive details' }} />
            <Stack.Screen name="ArchiveTimeline" component={ArchiveTimelineScreen} options={({ route }) => ({ title: route.params.kind === 'ride' ? 'Event timeline' : 'Archive photos' })} />
            <Stack.Screen name="ArchiveOffers" component={ArchiveOffersScreen} options={{ title: 'Photo offers' }} />
            <Stack.Screen name="HistoryYearReport" component={HistoryYearReportScreen} options={{ title: 'Club year report' }} />
            <Stack.Screen
              name="EditHistoryEntry"
              component={EditHistoryEntryScreen}
              options={({ route }) => ({ title: route.params?.entryId ? 'Change the entry' : 'Add to the timeline' })}
            />
            <Stack.Screen
              name="EditHonour"
              component={EditHonourScreen}
              options={({ route }) => ({ title: route.params?.honourId ? 'Change the honour' : 'Add an honour' })}
            />
            <Stack.Screen name="Bragging" component={BraggingScreen} options={{ title: 'Bragging rights' }} />
            <Stack.Screen name="Award" component={AwardScreen} options={{ title: 'Award' }} />
            <Stack.Screen name="Nominate" component={NominateScreen} options={{ title: 'Nominate' }} />
            <Stack.Screen name="OpenAward" component={OpenAwardScreen} options={{ title: 'Open an award' }} />
            {/* Sponsors */}
            <Stack.Screen name="Sponsors" component={SponsorsScreen} options={{ title: 'Sponsors' }} />
            <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} options={{ title: 'Privacy policy' }} />
            <Stack.Screen name="Support" component={SupportScreen} options={{ title: 'Support' }} />
            <Stack.Screen name="PostingRules" component={PostingRulesScreen} options={{ title: 'Chat and posting rules' }} />
            <Stack.Screen name="Feedback" component={FeedbackScreen} options={{ title: 'Feedback and issues' }} />
            <Stack.Screen name="MemberHandbook" component={MemberHandbookScreen} options={{ title: 'App handbook' }} />
            <Stack.Screen name="MemberHandbookTopic" component={MemberHandbookTopicScreen} options={{ title: 'App handbook' }} />
            <Stack.Screen name="ClubWords" component={ClubWordsScreen} options={{ title: 'Club words' }} />
            <Stack.Screen
              name="EditSponsor"
              component={EditSponsorScreen}
              options={({ route }) => ({ title: route.params?.sponsorId ? 'Change the sponsor' : 'Add a sponsor' })}
            />
            {/* Invites to and from other clubs */}
            <Stack.Screen name="OtherClubs" component={OtherClubsScreen} options={{ title: 'Other clubs' }} />
            <Stack.Screen name="Invite" component={InviteScreen} options={{ title: 'Invite' }} />
            <Stack.Screen
              name="EditInvite"
              component={EditInviteScreen}
              options={({ route }) => ({ title: route.params?.inviteId ? 'Change the invite' : 'Pass on an invite' })}
            />
            <Stack.Screen name="InviteClub" component={InviteClubScreen} options={{ title: 'Invite a club' }} />
            <Stack.Screen name="OtherClub" component={OtherClubScreen} options={{ title: 'Club' }} />
            <Stack.Screen
              name="EditOtherClub"
              component={EditOtherClubScreen}
              options={({ route }) => ({ title: route.params?.clubId ? 'Change the club' : 'Add a club' })}
            />
            <Stack.Screen name="MediaViewer" component={MediaViewerScreen} options={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: '#000' } }} />
          </>
        )}
        <Stack.Screen name="HandbookOpen" options={{ title: 'Open in Rustnuts' }}>
          {props => <HandbookOpenScreen {...props} signIn={key => {
            afterSignInRef.current = key;
            props.navigation.replace('SignIn');
          }} />}
        </Stack.Screen>
        <Stack.Screen name="GuestCharity" component={GuestCharityScreen} options={{ title: 'Charity rides' }} />
        <Stack.Screen name="CharityGuide" component={CharityGuideScreen} options={{ title: 'Charity ride guide' }} />
        <Stack.Screen name="CharityGuideTopic" component={CharityGuideTopicScreen} options={{ title: 'Charity ride guide' }} />
        <Stack.Screen name="GuestEventPass" component={GuestEventPassScreen} options={{ title: 'Your event pass' }} getId={({ params }) => params.rideId} />
        <Stack.Screen name="RideParticipation" component={RideParticipationScreen} options={{ title: 'Ride sign-in' }} />
      </Stack.Navigator>
      {/* Ride comms bubbles: over every screen while a ride's comms are on */}
      <CommsBubbles navigation={navigationRef} />
      {/* Over every screen while a patch vote waits on this member */}
      <VoteNeededPopup navigation={navigationRef} />
      {/* Over every screen: a notification that arrives while the app is open */}
      <IncomingBanner navigation={navigationRef} />
    </NavigationContainer>
  );
}
