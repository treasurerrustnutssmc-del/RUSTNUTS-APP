import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import type { maintenanceAttachmentHandler } from '../../supabase/functions/maintenance-attachment/handler';
import { harness, uploadRequest } from './maintenanceAttachmentHandler.testkit';

test('the emitted dashboard receipt endpoint uploads actual PDF and JPEG bytes with exact retry', async () => {
  const code = execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/bundle-function.mjs', import.meta.url)), 'maintenance-attachment'], { encoding: 'utf8' });
  const source = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const exports: Record<string, unknown> = {}, require = createRequire(import.meta.url);
  new Function('require', 'exports', 'Deno', source)((name: string) => {
    assert.equal(name, 'npm:@supabase/supabase-js@2.118.0'); return require('@supabase/supabase-js');
  }, exports, { serve() {} });
  const bundled = exports.maintenanceAttachmentHandler as typeof maintenanceAttachmentHandler;
  for (const type of ['application/pdf', 'image/jpeg'] as const) {
    const h = harness(type), first = await bundled(uploadRequest(h.intent, h.bytes), h.ports);
    assert.equal(first.status, 200, await first.text()); assert.equal(h.state.finalizations, 1);
    const retry = await bundled(uploadRequest(h.intent, h.bytes), h.ports);
    assert.equal(retry.status, 200, await retry.text()); assert.equal(h.state.finalizations, 1);
  }
});
