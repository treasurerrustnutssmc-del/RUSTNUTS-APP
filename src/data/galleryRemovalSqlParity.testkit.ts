// Once the shared runner is registered, emit only this dedicated gallery case list.
import { readFileSync } from 'node:fs';
import { fixture, type ParityCase } from './parityFixture.testkit';

fixture.cases = JSON.parse(readFileSync(new URL('../../supabase/tests/galleryRemovalParityCases.json', import.meta.url), 'utf8')) as ParityCase[];
void import('../../scripts/parity-sql.mts');
