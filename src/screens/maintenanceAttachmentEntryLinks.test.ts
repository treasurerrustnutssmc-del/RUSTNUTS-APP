import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

const flatten = (tree: any): any[] => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(flatten) : [tree, ...flatten(tree.props?.children)];
const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
function fixture(refused: boolean) {
  const calls: unknown[][] = []; let index = 0; const slots: any[] = [];
  let release!: () => void; const waiting = new Promise<void>(resolve => { release = resolve; });
  const book = { id: 'book', ownerId: 'owner', revision: 2, archivedAt: null, nickname: 'Bike', odometerKm: null, make: 'Honda', model: 'CB' };
  const entry = { id: 'entry', bookId: 'book', revision: 1, performedOn: '2026-12-03', kind: 'service', summary: 'Oil', odometerKm: null };
  const mutate = async (kind: string) => { calls.push([kind]); await waiting; if (refused) throw new Error('Changed record'); calls.push(['confirmed']); };
  const maintenance = { capture: () => () => true, api: () => ({ removeEntry: () => mutate('entry'), eraseBook: () => mutate('book') }), refresh: async () => {}, attempts: [] };
  const hooks = { Fragment: 'Fragment', createElement: (type: any, props: any, ...children: any[]) => ({ type, props: { ...props, children } }),
    useState(initial: any) { const i = index++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], (value: any) => { slots[i] = value; }]; },
    useRef(value: any) { return hooks.useState(() => ({ current: value }))[0]; }, useEffect() {}, useCallback: (fn: any) => fn,
    useSyncExternalStore: (_: any, snapshot: any) => snapshot(),
  };
  const real = createRequire(new URL('./bikeMaintenance.tsx', import.meta.url)), exports: any = {};
  const require = (name: string) => name === 'react' ? { ...hooks, default: hooks } : name === 'react-native' ? { AppState: {} }
    : name === '@react-navigation/native' ? { useFocusEffect() {} }
      : name === '../data/ClubStore' ? { useClub: () => ({ me: { id: 'owner', approval: 'approved', status: 'family' }, today: '2026-12-03' }) }
        : name === '../data/BikeMaintenanceProvider' ? { useBikeMaintenance: () => maintenance }
          : name === '../data/maintenanceAttachmentsProvider' ? { useMaintenanceAttachments: () => ({ invalidateParent: (...args: unknown[]) => calls.push(['invalidate', ...args]) }) }
            : name === '../data/bikeMaintenanceState' ? { createMaintenanceRead: () => ({ snapshot: () => ({ data: { book, entries: { items: [entry] }, tasks: { items: [] } }, loading: false, error: null }), subscribe: () => () => {}, load: async () => {} }) }
              : name === '../ui/primitives' ? new Proxy({}, { get: (_, key) => String(key) }) : real(name);
  const compiled = ts.transpileModule(readFileSync(new URL('./bikeMaintenance.tsx', import.meta.url), 'utf8') + '\nexport { MaintenanceBookView };',
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  new Function('require', 'exports', compiled)(require, exports);
  const render = () => { index = 0; return exports.MaintenanceBookView({ route: { params: { bookId: 'book' } }, navigation: {
    navigate: (...args: unknown[]) => calls.push(['navigate', ...args]), popTo: () => {},
  } }); };
  return { render, calls, release };
}
test('saved work opens receipts with its exact parent IDs', () => {
  const h = fixture(false), button = flatten(h.render()).find(e => e.props.label === 'Receipts'); assert.ok(button);
  button.props.onPress(); assert.deepEqual(h.calls, [['navigate', 'MaintenanceAttachments', { bookId: 'book', entryId: 'entry' }]]);
});
for (const kind of ['entry', 'book'] as const) for (const refused of [false, true]) test(`${kind} removal clears local receipts only after ${refused ? 'refused' : 'confirmed'} canonical response`, async () => {
  const h = fixture(refused), label = kind === 'entry' ? 'Delete entry' : 'Delete this service history';
  const button = flatten(h.render()).find(e => e.props.label === label); assert.ok(button); assert.match(button.props.confirmNote, /receipt/i);
  button.props.onConfirm(); await tick(); assert.deepEqual(h.calls, [[kind]]); h.release(); await tick();
  assert.deepEqual(h.calls.filter(c => c[0] === 'invalidate'), refused ? [] : [kind === 'entry' ? ['invalidate', 'book', 'entry'] : ['invalidate', 'book']]);
});
