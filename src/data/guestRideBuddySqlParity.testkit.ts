// Emit only the dedicated Buddy cases after root registers the shared adapter and SQL helpers.
import { readFileSync } from 'node:fs';
import { fixture, type ParityCase } from './parityFixture.testkit';

fixture.cases = JSON.parse(readFileSync(new URL('../../supabase/tests/guestRideBuddyParityCases.json', import.meta.url), 'utf8')) as ParityCase[];
void import('../../scripts/parity-sql.mts');
