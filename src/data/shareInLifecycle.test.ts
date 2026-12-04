import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { canAddToGallery } from '../domain/gallery';
import { createGalleryAuthority } from '../domain/gallerySubmission';
import { planningClub, who } from '../domain/planning.testkit';
import { prepareShareBatch } from './prepareShareBatch';

// Exercise the actual listener effect declarations without loading native Expo modules.
// This scheduler models React dependency comparison and cleanup, the boundary of the regression.
function listenerLifetime() {
  const source = readFileSync(new URL('./shareIn.tsx', import.meta.url), 'utf8');
  const setup = source.match(/const \[authority\] = useState\(createGalleryAuthority\);\s*([\s\S]*?)\n  const delivered/)?.[1];
  assert.ok(setup, 'listener authority effects found');
  const install = new Function('useLayoutEffect', 'useEffect', 'authority', 'me', 'isDemo', 'canAddToGallery', 'supabase', setup);
  const effects: { deps: unknown[]; cleanup?: () => void }[] = [];
  const authority = createGalleryAuthority(); let slot = 0;
  let authEvent: (event: string, session: { user: { id: string } } | null) => void = () => {};
  const supabase = () => ({ auth: { onAuthStateChange: (callback: typeof authEvent) => { authEvent = callback; return { data: { subscription: { unsubscribe: () => {} } } }; } } });
  const effect = (body: () => void | (() => void), deps: unknown[]) => {
    const index = slot++; const old = effects[index];
    if (!old || deps.some((dep, i) => !Object.is(dep, old.deps[i]))) { old?.cleanup?.(); effects[index] = { deps, cleanup: body() || undefined }; }
  };
  return { authority, render: (me: ReturnType<typeof who>) => { slot = 0; install(effect, effect, authority, me, false, canAddToGallery, supabase); },
    auth: (event: string, id: string | null) => authEvent(event, id ? { user: { id } } : null), unmount: () => effects.forEach(entry => entry.cleanup?.()) };
}
test('same approved owner with a replacement member object does not lose a pending native share', async () => {
  const scope = listenerLifetime(); const me = who(planningClub(), 'sec'); scope.render(me);
  let release!: () => void; const copy = new Promise<void>(resolve => { release = resolve; });
  const pending = prepareShareBatch([{ kind: 'image', value: 'file:///one.jpg', uri: 'file:///one.jpg', mimeType: 'image/jpeg', size: 10 }], me.id, scope.authority.capture(me.id), {
    copy: async media => { await copy; return media; }, measure: async media => ({ ...media, width: 10, height: 10, durationMs: null }),
  });
  scope.render({ ...me, bio: 'Refreshed profile' }); release();
  assert.equal((await pending).files.length, 1); scope.unmount();
});
test('real access loss and listener unmount still invalidate preparation', () => {
  const scope = listenerLifetime(); const me = who(planningClub(), 'sec'); scope.render(me); const before = scope.authority.capture(me.id);
  scope.render({ ...me, approval: 'suspended' }); assert.throws(before, /account or access/);
  scope.render(me); const restored = scope.authority.capture(me.id); scope.unmount(); assert.throws(restored, /account or access/);
});
test('coalesced sign-out and same-owner sign-in allow a new share but never revive the old task', () => {
  const scope = listenerLifetime(); const me = who(planningClub(), 'sec'); scope.render(me); const before = scope.authority.capture(me.id);
  scope.auth('SIGNED_OUT', null); assert.throws(() => scope.authority.capture(me.id), /account or access/);
  scope.auth('SIGNED_IN', me.id); scope.render({ ...me });
  assert.doesNotThrow(() => scope.authority.capture(me.id)); assert.throws(before, /account or access/);
  scope.auth('SIGNED_IN', 'another-account'); assert.throws(() => scope.authority.capture(me.id), /account or access/); scope.unmount();
});
