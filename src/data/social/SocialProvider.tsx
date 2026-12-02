// The social extras (Stage 7): the live database in a live build, made-up data in the demo. Sits
// inside ClubProvider and ChatProvider, since it needs to know who's signed in and who's who.

import React, { useState } from 'react';
import { createPlanSubmissions, type PlanSubmissions } from './informalPlansApi';
import { useClub } from '../clubContext';
import { liveDataOn } from '../reviewMode';
import { DemoSocialProvider } from './DemoSocialProvider';
import { LiveSocialProvider } from './LiveSocialProvider';

export function SocialProvider({ children }: { children: React.ReactNode }) {
  const [submissions] = useState(createPlanSubmissions);
  return liveDataOn() ? <LiveSocial submissions={submissions}>{children}</LiveSocial> : <DemoSocialProvider submissions={submissions}>{children}</DemoSocialProvider>;
}

// A fresh load for each person who signs in, so nothing of the last person's lingers.
function LiveSocial({ children, submissions }: { children: React.ReactNode; submissions: PlanSubmissions }) {
  const { me } = useClub();
  return <LiveSocialProvider key={me?.id ?? 'nobody'} submissions={submissions}>{children}</LiveSocialProvider>;
}

export { useSocial } from './socialContext';
