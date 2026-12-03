import { createContext } from 'react';
import type { createHubBedWaitlistDemoStore } from './hubBedWaitlistDemo';

export const HubBedWaitlistDemoContext = createContext<ReturnType<typeof createHubBedWaitlistDemoStore> | null>(null);
