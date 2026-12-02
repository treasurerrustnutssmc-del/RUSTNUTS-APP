import AsyncStorage from '@react-native-async-storage/async-storage';
import { createVoteSnooze } from './voteSnooze';

export const liveVoteSnooze = createVoteSnooze(AsyncStorage);
