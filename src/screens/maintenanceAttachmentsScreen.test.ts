import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import type { MaintenanceAttachmentsState } from '../data/maintenanceAttachmentsState';

type Element = { type: any; props: any };
const flatten = (tree: any): Element[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(flatten) : [tree, ...flatten(tree.props?.children)];
const text = (tree: any): string => tree == null || typeof tree === 'boolean' ? '' : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree) ? tree.map(text).join('') : text(tree.props?.children);
const file = { id: 'receipt', bookId: 'book', entryId: 'entry', name: 'Private workshop receipt.pdf', contentType: 'application/pdf', byteSize: 1024, createdAt: '2026-12-03T00:00:00Z' };
const base = { book: { id: 'book', nickname: 'My private bike', make: 'Honda', model: 'CB', archivedAt: null },
  entry: { id: 'entry', summary: 'Oil service', performedOn: '2026-12-03' },
  list: { bookId: 'book', entryId: 'entry', bookRevision: 1, entryRevision: 1, pendingCount: 0, items: [] },
  pending: null, preview: null, phase: 'idle', error: null, canAdd: true, canRemove: true, remaining: 3, obscured: false };
function fixture(patch: Record<string, unknown> = {}, platform = 'android') {
  let state = { ...base, ...patch } as MaintenanceAttachmentsState, index = 0, blur: () => void = () => {};
  const app = new Map<string, (value?: string) => void>();
  const slots: any[] = [], effects: (() => void)[] = [], calls: any[] = [];
  const session: any = { snapshot: () => state, subscribe: () => () => {},
    setFocused: (value: boolean) => calls.push(['focus', value]),
    load: async () => { calls.push(['load']); return true; }, closePreview: async () => { calls.push(['close']); },
    cancelPrepared: () => { calls.push(['cancel']); return true; } };
  for (const action of ['prepare', 'add', 'check', 'retry', 'remove', 'preview', 'handoff']) session[action] = async (...args: unknown[]) => { calls.push([action, ...args]); return true; };
  const hooks = { Fragment: 'Fragment', createElement: (type: any, props: any, ...children: any[]) => ({ type, props: { ...props, children } }),
    useState(initial: any) { const i = index++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (v: any) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; },
    useCallback(fn: any, deps: any[]) { const i = index++; if (!slots[i] || deps.some((d, j) => !Object.is(d, slots[i].deps[j]))) slots[i] = { value: fn, deps }; return slots[i].value; },
    useMemo(fn: any, deps: any[]) { return hooks.useCallback(fn, deps)(); },
    useSyncExternalStore(_subscribe: any, snapshot: any) { return snapshot(); },
  };
  const focus = (fn: () => any) => { const i = index++; if (slots[i] !== fn) { slots[i] = fn; effects.push(() => { blur(); blur = fn(); }); } };
  const primitives = Object.fromEntries(['Body', 'Button', 'Card', 'ConfirmButton', 'H2', 'Label', 'Notice', 'Screen', 'Small'].map(n => [n, n]));
  const real = createRequire(new URL('./maintenanceAttachmentsScreen.tsx', import.meta.url)); const exports: any = {};
  const require = (name: string) => name === 'react' ? { ...hooks, default: hooks } : name === 'react-native' ? { Image: 'Image', Platform: { OS: platform }, AppState: { currentState: 'active', addEventListener: (name: string, fn: (value?: string) => void) => { if (platform === 'web' && name !== 'change') throw new Error('Unknown AppState event'); app.set(name, fn); return { remove() {} }; } } }
    : name === '@react-navigation/native' ? { useFocusEffect: focus } : name === '../data/maintenanceAttachmentsProvider' ? { useMaintenanceAttachments: () => ({ session: () => session, sessionKey: 'owner' }) }
      : name === '../ui/primitives' ? primitives : real(name);
  const source = readFileSync(new URL('./maintenanceAttachmentsScreen.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  new Function('require', 'exports', compiled)(require, exports);
  const render = () => { index = 0; const outer = exports.MaintenanceAttachmentsScreen({ route: { params: { bookId: 'book', entryId: 'entry' } } }); const tree = typeof outer.type === 'function' ? outer.type(outer.props) : outer; effects.splice(0).forEach(fn => fn()); return tree; };
  return { render, calls, patch: (next: Record<string, unknown>) => { state = { ...state, ...next } as MaintenanceAttachmentsState; },
    background: () => app.get('change')?.('background'), osBlur: () => app.get('blur')?.(), blur: () => blur(),
    press(label: string) { const node = flatten(render()).find(e => e.props?.label === label); assert.ok(node, label); assert.ok(!node.props.disabled, label); (node.props.onPress ?? node.props.onConfirm)(); },
  };
}

test('empty receipt screen offers three explicit sources and never opens a picker by itself', () => {
  const h = fixture(); h.render(); const tree = h.render(); assert.match(text(tree), /Only you/);
  for (const label of ['Choose photo', 'Take photo', 'Choose PDF']) assert.ok(flatten(tree).some(e => e.props.label === label));
  assert.deepEqual(h.calls.filter(c => c[0] !== 'focus'), [['load']]); h.press('Choose photo'); assert.deepEqual(h.calls.at(-1), ['prepare', 'photo']);
});
test('selected receipt needs Add; an uncertain upload needs Check before retrying', () => {
  const intent = { name: 'Oil receipt.pdf', contentType: 'application/pdf', byteSize: 1024 };
  const h = fixture({ canAdd: false, pending: { intent, status: 'prepared' }, phase: 'ready' }); h.render(); h.press('Add receipt'); assert.deepEqual(h.calls.at(-1), ['add']);
  h.patch({ pending: { intent, status: 'uncertain' }, phase: 'uncertain' }); const uncertain = h.render();
  assert.ok(flatten(uncertain).some(e => e.props.label === 'Check upload')); assert.ok(!flatten(uncertain).some(e => e.props.label === 'Retry same upload'));
  h.press('Check upload'); assert.deepEqual(h.calls.at(-1), ['check']);
  h.patch({ pending: { intent, status: 'absent' } }); h.press('Retry same upload'); assert.deepEqual(h.calls.at(-1), ['retry']);
});
test('PDF preview is metadata only; opening or saving is a separate explicit action', () => {
  const h = fixture({ preview: { attachment: file, uri: 'blob:private' }, phase: 'preview' }); h.render(); const tree = h.render();
  assert.match(text(tree), /Private workshop receipt.pdf/); assert.equal(flatten(tree).filter(e => e.type === 'Image').length, 0);
  assert.equal(h.calls.filter(c => c[0] === 'handoff').length, 0); h.press('Open or save copy'); assert.deepEqual(h.calls.at(-1), ['handoff', 'receipt']);
});
test('photo preview uses the disposable URI and a readable label', () => {
  const h = fixture({ preview: { attachment: { ...file, contentType: 'image/jpeg', name: 'Receipt.jpg' }, uri: 'blob:private-photo' }, phase: 'preview' }); h.render();
  const image = flatten(h.render()).find(e => e.type === 'Image'); assert.equal(image?.props.source.uri, 'blob:private-photo'); assert.match(image?.props.accessibilityLabel, /Receipt/);
});
test('background and blur hide every private name; chooser and handoff cover the underlying screen', () => {
  for (const action of ['background', 'blur', 'osBlur'] as const) {
    const h = fixture({ list: { ...base.list, items: [file] }, preview: { attachment: file, uri: 'blob:private' }, phase: 'preview' }); h.render(); h[action]();
    assert.doesNotMatch(text(h.render()), /Private workshop|My private bike|Oil service/);
  }
  for (const phase of ['picking', 'handoff']) { const h = fixture({ obscured: true, phase }); h.render(); assert.doesNotMatch(text(h.render()), /My private bike|Oil service/); }
});
test('retained history exposes read and confirmed removal without offering a new receipt', () => {
  const h = fixture({ canAdd: false, list: { ...base.list, items: [file] } }); h.render(); const tree = h.render();
  assert.ok(!flatten(tree).some(e => e.props.label === 'Choose photo')); h.press('View receipt'); assert.deepEqual(h.calls.at(-1), ['preview', 'receipt']);
  const remove = flatten(tree).find(e => e.type === 'ConfirmButton'); assert.match(remove?.props.confirmNote, /work record/); remove!.props.onConfirm(); assert.deepEqual(h.calls.at(-1), ['remove', 'receipt']);
});
test('web mounts using supported visibility events and still hides private content when backgrounded', () => {
  const h = fixture({}, 'web'); h.render(); assert.match(text(h.render()), /Oil service/);
  h.background(); assert.doesNotMatch(text(h.render()), /Oil service/);
});
