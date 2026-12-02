import { createRideInData } from './rideInTogetherData';
import { demoSession, liveDataOn } from './reviewMode';
import { supabase } from './supabase';

export const { listRideIns, offerRideIn, setRideInJoined, cancelRideIn } = createRideInData({
  session: demoSession.now,
  clock: () => new Date(),
  client: () => {
    if (!liveDataOn()) throw new Error('The live club is unavailable.');
    return supabase();
  },
});
