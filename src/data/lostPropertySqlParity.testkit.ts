// Emit the shared SQL generator with only the lost-property cases selected.
import {fixture} from './parityFixture.testkit';
fixture.cases=fixture.cases.filter(c=>String(c.action).startsWith('lostProperty'));
void import('../../scripts/parity-sql.mts');
