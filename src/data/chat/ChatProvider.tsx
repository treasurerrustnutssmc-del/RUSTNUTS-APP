// The club's chats: the live database in a live build, made-up chats in the demo. Sits inside
// ClubProvider, since chats need to know who's signed in and who's who.

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useClub } from '../clubContext';
import { liveDataOn } from '../reviewMode';
import { DemoChatProvider } from './DemoChatProvider';
import { LiveChatProvider } from './LiveChatProvider';
import { GalleryRegistryContext } from './useGallerySessions';
import { createGalleryRegistryHub } from '../../domain/gallerySubmission';
import { createShareInbox } from '../../domain/shareInbox';
import { ShareInboxContext } from '../shareInbox';
import { createGalleryRemovalHub, GalleryRemovalHubContext } from '../galleryRemovalContext';
import { useChat } from './chatContext';

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [gallery] = useState(createGalleryRegistryHub);
  const [shares] = useState(createShareInbox);
  const [removal] = useState(createGalleryRemovalHub);
  return <GalleryRemovalHubContext.Provider value={removal}><GalleryRegistryContext.Provider value={gallery}>
    <ShareInboxContext.Provider value={shares}>
    {liveDataOn() ? <LiveChats><GalleryForeground>{children}</GalleryForeground></LiveChats> : <DemoChatProvider><GalleryForeground>{children}</GalleryForeground></DemoChatProvider>}
    </ShareInboxContext.Provider>
  </GalleryRegistryContext.Provider></GalleryRemovalHubContext.Provider>;
}

function GalleryForeground({ children }: { children: React.ReactNode }) {
  const chat = useChat(); const latest = useRef(chat);
  useLayoutEffect(() => { latest.current = chat; }, [chat]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      latest.current.invalidateGallery();
      // Individual focused reads retain their own visible error and Retry state.
      void latest.current.refresh().catch(() => undefined);
    });
    return () => listener.remove();
  }, []);
  return children;
}

// A fresh set of chats for each person who signs in, so nothing of the last person's lingers.
function LiveChats({ children }: { children: React.ReactNode }) {
  const { me } = useClub();
  return <LiveChatProvider key={me?.id ?? 'nobody'}>{children}</LiveChatProvider>;
}

export { useChat } from './chatContext';
