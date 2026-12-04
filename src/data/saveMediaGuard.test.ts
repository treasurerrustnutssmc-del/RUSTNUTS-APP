import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
const req = createRequire(import.meta.url);
for (const [name, exports] of Object.entries({ 'expo-asset': {}, 'expo-file-system': {}, 'expo-sharing': {}, 'react-native': { Platform: { OS: 'web' } } })) {
  const id = req.resolve(name); req.cache[id] = { id, filename: id, loaded: true, exports } as NodeJS.Module;
}
const { saveToPhone } = req('./saveMedia') as typeof import('./saveMedia');
test('a revoked gallery read during download cannot save a web file', async () => {
  const originalFetch = globalThis.fetch; let release!: () => void; let current = true; let clicks = 0;
  Object.assign(globalThis, { document: { createElement: () => ({ click: () => clicks++ }) } });
  globalThis.fetch = async () => { await new Promise<void>(done => { release = done; }); return new Response('synthetic'); };
  try {
    const guard = () => { if (!current) throw new Error('Source unavailable'); };
    const pending = saveToPhone('https://synthetic.invalid/file', { kind: 'photo', path: 'gallery/a.jpg', createdAt: '2026-12-03', id: 'a' }, guard);
    current = false; release(); await assert.rejects(pending, /Source unavailable/); assert.equal(clicks, 0);
  } finally { globalThis.fetch = originalFetch; }
});
