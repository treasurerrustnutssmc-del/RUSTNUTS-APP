// Jeff, 21 Nov 2026: "Move the calender stuff to the top of the ride page, followed by ride tools,
// move the stuff in the image below the ride calender" (the colour filters and their legend).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const src = fs.readFileSync(path.resolve(import.meta.dirname, 'rides.tsx'), 'utf8');
const screen = src.slice(src.indexOf('export function RidesScreen'), src.indexOf('export function HomeNextRideCard'));
const at = (s: string) => {
  const i = screen.indexOf(s);
  assert.ok(i >= 0, `missing ${s}`);
  return i;
};

// The full colour editor normally follows the calendar. The header can bring
// the same controls to the top for riders looking through a long calendar.
test('Rides: calendar, colour editor, then ride tools', () => {
  const calendar = at('{months.map((g)');
  const filters = at('{filtersOpen ? null : colourControls}');
  assert.ok(calendar < filters && filters < at('title="New ride"') && filters < at('<Disclosure title={RIDE_TOOLS.title}'));
  const editor = screen.slice(at('const colourControls'), at('const routeCount'));
  assert.ok(editor.indexOf('<SectionTitle title="Show rides by colour"') < editor.indexOf('accessibilityLabel="Colour buttons"'));
  assert.ok(editor.indexOf('accessibilityLabel="Colour buttons"') < editor.indexOf('{rideColourLegend()}'));
});

test('the calendar header exposes the active colours and the same editor before the results', () => {
  const header = at('title="Change ride colours"');
  assert.ok(header < at('{months.map((g)'));
  assert.match(screen.slice(header, at('{months.map((g)')), /summary=\{colourSummary\}/);
  assert.match(screen, /filtersOpen \? null : colourControls/);
});

test('a filtered empty calendar can restore usual rides or reveal every colour immediately', () => {
  const empty = screen.slice(at('{months.length === 0'), at('{months.map((g)'));
  assert.match(empty, /No rides match these colours/);
  assert.match(empty, /Show my usual rides/);
  assert.match(empty, /Show all ride colours/);
});

// Review, 21 Nov 2026: the Next ride card works out the live ride from the same input as the Live ride
// card (the share saved on this phone included), so the two never show the same ride.
test('Home: Next ride and Live ride share one look at the live ride', () => {
  const next = src.slice(src.indexOf('export function HomeNextRideCard'));
  assert.ok(next.includes('useHomeLiveRide()'), 'same hook as the Live ride card');
  assert.ok(!next.slice(0, next.indexOf('return (')).includes('homeLiveRide({'), 'no second, different look');
});

test('a ride that is off or postponed offers no Open live ride on its own screen', () => {
  assert.match(src, /\{!call \? <LiveRideCard ride=\{ride\}/);
});
