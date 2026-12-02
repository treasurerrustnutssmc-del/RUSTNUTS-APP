// The club's chats: the live database in a live build, made-up chats in the demo. Sits inside
// ClubProvider, since chats need to know who's signed in and who's who.

import React, { useState } from 'react';
import { useClub } from '../clubContext';
import { liveDataOn } from '../reviewMode';
import { DemoChatProvider } from './DemoChatProvider';
import { LiveChatProvider } from './LiveChatProvider';
import { GalleryRegistryContext } from './useGallerySessions';
import { createGalleryRegistryHub } from '../../domain/gallerySubmission';
import { createShareInbox } from '../../domain/shareInbox';
import { ShareInboxContext } from '../shareInbox';

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [gallery] = useState(createGalleryRegistryHub);
  const [shares] = useState(createShareInbox);
  return <GalleryRegistryContext.Provider value={gallery}>
    <ShareInboxContext.Provider value={shares}>
    {liveDataOn() ? <LiveChats>{children}</LiveChats> : <DemoChatProvider>{children}</DemoChatProvider>}
    </ShareInboxContext.Provider>
  </GalleryRegistryContext.Provider>;
}

// A fresh set of chats for each person who signs in, so nothing of the last person's lingers.
function LiveChats({ children }: { children: React.ReactNode }) {
  const { me } = useClub();
  return <LiveChatProvider key={me?.id ?? 'nobody'}>{children}</LiveChatProvider>;
}

export { useChat } from './chatContext';
