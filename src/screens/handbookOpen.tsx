import React, { useEffect, useMemo } from 'react';
import { StackActions } from '@react-navigation/native';
import { useClub } from '../data/ClubStore';
import { isAuditor } from '../domain/access';
import { resolveHandbookLink } from '../domain/handbookLinks';
import type { RootScreen } from '../navigation/types';
import { Body, Button, Screen } from '../ui/primitives';

export function HandbookOpenScreen({ navigation, route, signIn }: RootScreen<'HandbookOpen'> & { signIn: (key: string) => void }) {
  const { level, me, data, loading, needsApplication, loadError } = useClub();
  const { key: linkKey } = route.params;
  const hasCharityHome = navigation.getState().routeNames.includes('CharityRider');
  const auditor = isAuditor(me, data.positions);
  const target = useMemo(() => linkKey === 'charity-home' && hasCharityHome
    ? { name: 'CharityRider' as const, params: undefined } : resolveHandbookLink(linkKey, level, auditor),
  [linkKey, hasCharityHome, level, auditor]);
  const available = target && navigation.getState().routeNames.includes(target.name);
  useEffect(() => {
    if (loading || !navigation.isFocused() || !target || !available) return;
    navigation.dispatch(StackActions.replace(target.name, target.params));
  }, [navigation, target, available, loading]);
  if (loading || available) return <Screen><Body>Opening the app screen…</Body></Screen>;
  const canSignIn = level === 'public' && !needsApplication && !loadError && navigation.getState().routeNames.includes('SignIn');
  return <Screen>
    <Body>{canSignIn ? 'Sign in with your club account to open this screen.' : 'This screen is unavailable with your current club access.'}</Body>
    {canSignIn ? <Button label="Member sign in" onPress={() => signIn(linkKey)} /> : null}
    <Button label="Go back" kind="secondary" onPress={() => navigation.goBack()} />
  </Screen>;
}
