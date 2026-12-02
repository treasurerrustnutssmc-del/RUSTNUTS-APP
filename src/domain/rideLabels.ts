import { RIDE_CATEGORIES, RIDE_CATEGORY_LABEL } from './labels';
import type { RideCategory } from './types';

type LabelledRide = { category: RideCategory; labels?: RideCategory[] | null };

/** Category stays the organising authority; labels only describe and filter the same ride. */
export const rideLabels = (ride: LabelledRide): RideCategory[] => ride.labels?.length ? ride.labels : [ride.category];
export const hasRideLabel = (ride: LabelledRide, label: RideCategory): boolean => rideLabels(ride).includes(label);
export const matchesRideLabels = (ride: LabelledRide, selected: RideCategory[]): boolean => rideLabels(ride).some(label => selected.includes(label));
export const externalRideLabel = (ride: LabelledRide): 'supported' | 'non_nuts' | null =>
  hasRideLabel(ride, 'supported') ? 'supported' : hasRideLabel(ride, 'non_nuts') ? 'non_nuts' : null;
export const rideLabelText = (ride: LabelledRide): string => rideLabels(ride).map(label => label === 'club' ? 'Whole club' : RIDE_CATEGORY_LABEL[label]).join(' · ');

/** Never use selection order to decide who manages the ride. */
export const primaryRideCategory = (labels: RideCategory[]): RideCategory | undefined => RIDE_CATEGORIES.find(label => labels.includes(label));

export const RIDE_LABELS = 'Choose one host chapter at most, and either Supported or Non-Nuts.';
export function rideLabelsProblem(category: RideCategory, labels?: RideCategory[] | null): string | null {
  if (labels == null) return null; // Older clients and calendar records have one category.
  if (!Array.isArray(labels) || labels.length === 0 || labels.some(label => !RIDE_CATEGORIES.includes(label)) ||
    new Set(labels).size !== labels.length || (labels.includes('north') && labels.includes('west')) ||
    (labels.includes('supported') && labels.includes('non_nuts')) || primaryRideCategory(labels) !== category) return RIDE_LABELS;
  return null;
}

export function toggleRideLabel(labels: RideCategory[], label: RideCategory): RideCategory[] {
  const next = labels.includes(label) ? labels.filter(value => value !== label) : [...labels.filter(value =>
    !((label === 'north' || label === 'west') && (value === 'north' || value === 'west')) &&
    !((label === 'supported' || label === 'non_nuts') && (value === 'supported' || value === 'non_nuts'))), label];
  return RIDE_CATEGORIES.filter(value => next.includes(value));
}
