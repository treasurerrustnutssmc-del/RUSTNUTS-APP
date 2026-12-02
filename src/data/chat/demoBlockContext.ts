// Internal synthetic state for demo-only access checks. Never provided by live chat.
import { createContext } from 'react';
import type { Block } from '../../domain/chat';
export const DemoBlockContext = createContext<Block[]>([]);
