import { parseAuDate } from '../domain/dates';
import { melbourneInstant } from '../domain/business';
import { readRideTime } from '../domain/newRide';
export function planInstant(date: string, time: string): string | null {
  const day = parseAuDate(date); const clock = readRideTime(time);
  return day && clock ? melbourneInstant(day,clock) : null;
}
