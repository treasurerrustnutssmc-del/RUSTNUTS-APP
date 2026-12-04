import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import ts from 'typescript';
import { openFixtureDatabase } from './qualification/clubAssetSqlBridge.mts';
import { observeQualificationBrowser } from './qualification/clubAssetBrowserProcess.mts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  req = createRequire(import.meta.url);
const keepScreens = ['rides', 'bus', 'busLog', 'clubAssets', 'clubAssetCustody', 'clubAssetService'];
function build(scratch: string) {
  const app = join(scratch, 'app'),
    src = join(app, 'src'),
    dist = join(scratch, 'web');
  mkdirSync(join(app, 'scripts', 'qualification'), { recursive: true });
  cpSync(join(root, 'src'), src, { recursive: true, filter: (file) => !file.endsWith('.test.ts') });
  cpSync(join(root, 'assets'), join(app, 'assets'), { recursive: true });
  cpSync(join(root, 'scripts/qualification/clubAssets.web.tsx'), join(app, 'scripts/qualification/clubAssets.web.tsx'));
  const dependencies = realpathSync(join(root, 'node_modules'));
  symlinkSync(dependencies, join(app, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  writeFileSync(join(app, 'package.json'), JSON.stringify({ ...pkg, main: 'scripts/qualification/clubAssets.web.tsx' }));
  writeFileSync(
    join(app, 'app.json'),
    JSON.stringify({
      expo: {
        name: 'Club equipment qualification',
        slug: 'equipment-qualification',
        platforms: ['web'],
        web: { bundler: 'metro' },
      },
    }),
  );
  writeFileSync(
    join(app, 'metro.config.js'),
    `const {getDefaultConfig}=require('expo/metro-config');
const config=getDefaultConfig(__dirname);config.watchFolders=[...config.watchFolders,${JSON.stringify(dependencies)}];
config.maxWorkers=2;module.exports=config;`,
  );
  // Keep the exact navigator, route registration, Rides, Bus*, equipment screens, primitives and
  // production asset providers. Only unrelated destinations and external app dependencies get fixtures.
  const stubs = new Map<string, Set<string>>();
  for (const entry of ['navigation/RootNavigator.tsx', 'screens/rides.tsx']) {
    const file = join(src, entry),
      tree = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    for (const node of tree.statements) {
      if (
        !ts.isImportDeclaration(node) ||
        !ts.isStringLiteral(node.moduleSpecifier) ||
        !node.importClause ||
        node.importClause.isTypeOnly
      )
        continue;
      const spec = node.moduleSpecifier.text;
      if (!spec.startsWith('.')) continue;
      const path = resolve(dirname(file), spec),
        rel = path
          .slice(src.length + 1)
          .split(sep)
          .join('/');
      if (
        rel.startsWith('domain/') ||
        rel === 'theme' ||
        rel === 'ui/primitives' ||
        ['data/ClubStore', 'data/chat/ChatProvider', 'data/savedFilters', 'data/friendlyError', 'ui/Toast'].includes(rel) ||
        keepScreens.some((s) => rel === 'screens/' + s)
      )
        continue;
      const bindings = node.importClause.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const names = stubs.get(path) ?? new Set();
      for (const b of bindings.elements) if (!b.isTypeOnly) names.add((b.propertyName ?? b.name).text);
      stubs.set(path, names);
    }
  }
  function substitute(base: string, content: string) {
    const paths = ['.web.tsx', '.web.ts', '.tsx', '.ts'].map((end) => base + end).filter(existsSync);
    assert.ok(paths.length, 'Missing fixture target ' + base);
    for (const path of paths) writeFileSync(path, content);
  }
  for (const [path, names] of stubs) substitute(path, [...names].map((n) => 'export const ' + n + '=()=>null;').join('\n'));
  const replace = (p: string, s: string) => substitute(join(src, p), s);
  replace('data/ClubStore', "export {useClub} from './clubContext';");
  replace('data/chat/ChatProvider', "export {useChat} from './chatContext';");
  replace('data/savedFilters', 'export const useSavedFilters=()=>({filters:{},save:()=>{}});');
  replace('ui/Toast', 'export const useToastScreenChange=()=>()=>{};export const useToast=()=>()=>{};');
  replace(
    'data/config',
    "export const SUPABASE_URL=location.origin,SUPABASE_PUBLISHABLE_KEY='fixture-only',USE_LIVE_DATA=false;",
  );
  replace('data/reviewMode', 'export const appMode={onSwitch:()=>()=>{},reviewing:()=>false};');
  replace(
    'data/supabase',
    `export const supabase=()=>({auth:{getSession:()=>globalThis.clubAssetFixtureAuth.getSession()}});
export const accountAuthStorage=()=>({sessionIdentity:globalThis.clubAssetFixtureAuth.identity});export {friendlyError} from './friendlyError';`,
  );
  execFileSync(
    process.execPath,
    [req.resolve('expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', dist, '--max-workers', '2'],
    {
      cwd: app,
      stdio: 'inherit',
      timeout: 240000,
      env: {
        ...process.env,
        CI: '1',
        EXPO_OFFLINE: '1',
        EXPO_NO_TELEMETRY: '1',
        EXPO_NO_DOTENV: '1',
        EXPO_PUBLIC_SUPABASE_URL: '',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
        EXPO_PUBLIC_FORCE_DEMO: '1',
        EXPO_HOME: join(scratch, 'expo'),
      },
    },
  );
  const index = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.match(index, /<script[^>]+src=/);
  return dist;
}
function chrome() {
  const choices = process.env.CLUB_ASSETS_CHROME
    ? [process.env.CLUB_ASSETS_CHROME]
    : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  const found = choices.find((p) => existsSync(p) && statSync(p).isFile());
  assert.ok(found, 'Selected mounted qualification requires an installed Chrome executable. Set CLUB_ASSETS_CHROME.');
  return found;
}
async function devtools(url: string, origin: string) {
  const socket = new WebSocket(url),
    pending = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  let seq = 0;
  await new Promise<void>((ok, fail) => {
    socket.onopen = () => ok();
    socket.onerror = () => fail(Error('DevTools connection failed'));
  });
  function call(method: string, params: object = {}): Promise<any> {
    const id = ++seq;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        fail(Error(method + ' timed out'));
      }, 15000);
      pending.set(id, {
        ok: (v) => {
          clearTimeout(timer);
          ok(v);
        },
        fail: (e) => {
          clearTimeout(timer);
          fail(e);
        },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  const bad: string[] = [];
  socket.onmessage = (e) => {
    const msg = JSON.parse(String(e.data));
    if (msg.id) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p?.fail(Error(msg.error.message));
      else p?.ok(msg.result);
    }
    if (msg.method === 'Fetch.requestPaused') {
      const requestUrl = new URL(msg.params.request.url);
      const local = requestUrl.origin === origin || ['data:', 'about:'].includes(requestUrl.protocol);
      const requestId = msg.params.requestId;
      void (
        local
          ? call('Fetch.continueRequest', { requestId })
          : call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
      ).catch(() => bad.push('Could not enforce local-only requests.'));
      if (!local) bad.push('Page attempted an external request.');
    }
    if (msg.method === 'Runtime.exceptionThrown')
      bad.push(msg.params.exceptionDetails.exception?.description ?? 'Uncaught render error');
  };
  const evaluate = async (expression: string) => {
    if (bad.length) throw Error(bad[0]);
    const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  return { call, evaluate, close: () => socket.close() };
}
type Driver = Awaited<ReturnType<typeof devtools>>;
async function journey(d: Driver, origin: string, mode: string, label: string, vehicle: string, day: string) {
  const au = day.split('-').reverse().join('/'),
    dayAfter = new Date(day + 'T12:00:00Z');
  dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
  const next = dayAfter.toISOString().slice(0, 10).split('-').reverse().join('/');
  await d.call('Page.navigate', { url: origin + '/?mode=' + mode });
  const visible = `e=>!!e.getClientRects().length&&!e.closest('[aria-hidden="true"],[inert]')&&getComputedStyle(e).visibility!=='hidden'`;
  async function until(expression: string, what: string) {
    for (let i = 0; i < 120; i++) {
      if (await d.evaluate(expression)) return;
      await wait(75);
    }
    throw Error(mode + ' timed out: ' + what);
  }
  async function press(name: string) {
    await until(
      `(()=>{const label=${JSON.stringify(name.toLowerCase())};
     const controls=[...document.querySelectorAll('button,a,[role="button"],[role="radio"],[role="tab"]')].filter(${visible}).filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true');
     const matches=e=>[e.getAttribute('aria-label'),e.innerText?.trim(),e.textContent?.trim(),e.title].filter(Boolean).map(t=>t.toLowerCase());
     const el=controls.find(e=>matches(e).includes(label))??controls.find(e=>matches(e).some(t=>t.startsWith(label+'\\n')||t.startsWith(label+',')||t.startsWith(label+' ')));
     if(!el)return false;el.click();return true;})()`,
      name,
    );
    await wait(120);
  }
  async function field(name: string, value: string) {
    await until(
      `(()=>{const el=[...document.querySelectorAll('input,textarea')].filter(${visible}).find(e=>e.getAttribute('aria-label')===${JSON.stringify(name)});if(!el)return false;
      Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});
      el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`,
      name,
    );
  }
  const visibleLines = `[...document.querySelectorAll('body *')].filter(${visible}).filter(e=>[...e.childNodes].some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim())).flatMap(e=>(e.innerText||'').trim().split(/\\n/)).filter(Boolean)`;
  const observed: string[] = [];
  const text = async (s: string) => {
    const find = `${visibleLines}.find(line=>line.toLowerCase().includes(${JSON.stringify(s.toLowerCase())}))`;
    await until(find, s);
    const line = await d.evaluate(find);
    assert.equal(typeof line, 'string');
    observed.push(line);
  };
  const absent = async (s: string) =>
    assert.equal(
      await d.evaluate(`${visibleLines}.some(line=>line.toLowerCase().includes(${JSON.stringify(s.toLowerCase())}))`),
      false,
      s,
    );
  const back = async () => {
    await until(
      `(()=>{const b=[...document.querySelectorAll('button,[role="button"],a')].filter(${visible}).find(e=>/^(go back|back($|,)|.*?, back$)/i.test(e.getAttribute('aria-label')||e.innerText?.trim()||''));if(!b)return false;b.click();return true;})()`,
      'Go back',
    );
    await wait(150);
  };
  const rides = () => press('Rides'),
    gear = async () => {
      await rides();
      await press('Club equipment');
    };
  const persona = async (n: string) => {
    await press('Use Test ' + n);
    await text('Viewing as Test ' + n);
  };
  const record = async () => {
    await gear();
    await press(label);
  };
  const register = async (n: string, isVehicle: boolean) => {
    await press('Register equipment');
    await field('Equipment name', n);
    if (isVehicle) await press('Vehicle');
    await press('Register equipment');
    await press('Add to register');
    await text('Physical holder:');
  };
  await gear();
  await absent('Grom');
  await register(label, false);
  const appoint = async (person: string) => {
    await press('Change custodian');
    await press(person);
    await press('Change custodian');
    await press('I’ve checked this person will look after it');
    await text('Custodian: ' + person);
    await text('Physical holder: Not recorded');
  };
  await appoint('Test Rider');
  await appoint('Test Custodian');
  const store = async () => {
    await press('Confirm club storage');
    await press('Confirm club storage');
    await press('Yes, it is in storage');
    await text('Physical holder: Club storage');
  };
  await store();
  await press('Prepare parallel handover');
  await text('Parallel handover prepared');
  const offer = async (checkPicker: boolean) => {
    await press('Offer handover');
    await field('Return by (optional, DD/MM/YYYY)', au);
    if (checkPicker) {
      await field('Find a member', 'Test Restricted');
      await text('No eligible members match.');
      await absent('Test Restricted');
      await field('Find a member', 'Test Rider');
    }
    await press('Test Rider');
    await press('Offer handover');
    await press('Send handover offer');
    await text('Proposed return ' + au);
    await text('Physical holder: Club storage');
    await text('Custodian: Test Custodian');
  };
  await offer(true);
  await press('Change hold');
  await press('Change hold');
  await press('Place on hold');
  await text('On hold');
  await absent('Offer handover');
  await absent('Awaiting physical handover');
  await text('Physical holder: Club storage');
  await press('Change hold');
  await press('Change hold');
  await press('Release hold');
  await text('Physical holder: Club storage');
  await press('Send prepared parallel handover');
  await text('Outdated handover refused (STALE)');
  await text('Physical holder: Club storage');
  await absent('Awaiting physical handover');
  await offer(false);
  await persona('Rider');
  await record();
  await press('Decline handover');
  await press('Yes, decline');
  await text('Physical holder: Club storage');
  await absent('Awaiting physical handover');
  await persona('Operator');
  await record();
  await offer(false);
  await persona('Rider');
  await record();
  await text('Physical holder: Club storage');
  await press('Confirm physical receipt');
  await press('Yes, I have it');
  await text('Physical holder: Test Rider');
  await text('Custodian: Test Custodian');
  await text('Return due ' + au);
  await text('Return due today');
  await persona('Custodian');
  await record();
  await store();
  await persona('Operator');
  await record();
  await text('Physical holder: Club storage');
  await press('Retire equipment');
  await press('Retire equipment');
  await press('Yes, retire equipment');
  await text('Retired equipment');
  await back();
  await text('Rusty Bus');
  await absent(label);
  await press('Retired');
  await press(label);
  await text('Retired equipment');
  await press('Custody history');
  await text('Hold released');
  await text('Declined');
  await text('Retire');
  await back();
  await back();
  await press('All equipment');
  await register(vehicle, true);
  await press('Service and attention');
  await press('Schedule service');
  await field('Due at km (optional)', '6400');
  await press('Schedule service');
  await press('Confirm schedule service');
  await press('Finish service');
  await field('Work note', 'Training repair');
  await field('Recorded cost (AUD)', '0');
  await press('Finish service');
  await press('Confirm finish service');
  await press('Service history');
  await text('AUD $0.00');
  await text('Training repair');
  await persona('Rider');
  await gear();
  await press(vehicle);
  await text('Physical holder:');
  await absent('AUD $0.00');
  await absent('Service history');
  await persona('Operator');
  await gear();
  await press(vehicle);
  await press('Service history');
  await press('Void service record');
  await press('Void service record');
  await press('Confirm void service record');
  await text('Voided');
  await press('Record service');
  await field('Work note', 'Training inspection');
  await press('Record service');
  await press('Confirm record service');
  await text('Training inspection');
  await text('Cost not recorded');
  await text('AUD $0.00');
  await press('Service and attention');
  await text('Due at 6,400 km');
  await back();
  await back();
  await press('Rusty Bus');
  await press('Book the Rusty Bus');
  await back();
  await press('Running costs');
  await text('Training workshop fee');
  await text('$43.21');
  await back();
  await press('Service and attention');
  await press('Flag a problem');
  await press('Flag a problem');
  await press('Confirm flag a problem');
  await press('Schedule service');
  await field('Due date (optional) (DD/MM/YYYY)', next);
  await field('Due at km (optional)', '24000');
  await press('Schedule service');
  await press('Confirm schedule service');
  await text('Odometer reading needed');
  await back();
  await press('Keys and odometer');
  await field('Odometer (km)', '24010');
  await press('Log km');
  await text('24,010');
  await back();
  await press('Service and attention');
  await text('Due now');
  await back();
  await press('Keys and odometer');
  await press('Strike out');
  await press('Yes, strike it out');
  await text('Struck out');
  await persona('Rider');
  await rides();
  await press('Rusty Bus');
  await absent('Running costs');
  await press('Log a running cost');
  await text('Nothing logged this year.');
  await absent('$43.21');
  await absent('Training workshop fee');
  await back();
  await press('Service and attention');
  await text('Odometer reading needed');
  return observed;
}
async function main() {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'club-assets-qualification-')));
  let browserProcess: ReturnType<typeof observeQualificationBrowser> | undefined,
    server: ReturnType<typeof createServer> | undefined,
    driver: Driver | undefined;
  try {
    const bundleOnly = process.argv[2] === '--bundle-only';
    if (!bundleOnly) assert.equal(process.env.CLUB_ASSETS_MOUNTED, '1', 'Explicit mounted qualification opt-in required');
    const exe = bundleOnly ? null : chrome(),
      dist = build(scratch);
    if (bundleOnly) {
      console.log('Equipment qualification web bundle compiled.');
      return;
    }
    const db = openFixtureDatabase(process.argv[2]),
      secret = randomUUID();
    server = createServer(async (request, response) => {
      try {
        const host = request.headers.host,
          origin = 'http://' + host;
        if (!host || host !== '127.0.0.1:' + port || (request.headers.origin && request.headers.origin !== origin)) {
          response.writeHead(403).end();
          return;
        }
        const url = new URL(request.url ?? '/', origin);
        if (!(request.headers.cookie ?? '').split('; ').includes('fixture=' + secret)) {
          response.writeHead(403).end();
          return;
        }
        response.setHeader('Cache-Control', 'no-store');
        if (url.pathname === '/fixture' && request.method === 'GET') {
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify(db.bootstrap));
          return;
        }
        if (url.pathname.startsWith('/rest/v1/rpc/') && request.method === 'POST') {
          let size = 0;
          const chunks: Buffer[] = [];
          for await (const chunk of request) {
            size += chunk.length;
            if (size > 32768) throw Error('Oversized request');
            chunks.push(Buffer.from(chunk));
          }
          const result = db.request(
            url.pathname.slice('/rest/v1/rpc/'.length),
            request.headers.authorization,
            JSON.parse(Buffer.concat(chunks).toString('utf8')),
          );
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify(result));
          return;
        }
        if (request.method !== 'GET') {
          response.writeHead(405).end();
          return;
        }
        const file = resolve(dist, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
        if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) {
          response.writeHead(404).end();
          return;
        }
        response.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-src 'none'",
        );
        response.setHeader(
          'Content-Type',
          (
            {
              '.js': 'application/javascript',
              '.html': 'text/html',
              '.css': 'text/css',
              '.ttf': 'font/ttf',
              '.png': 'image/png',
            } as Record<string, string>
          )[extname(file)] ?? 'application/octet-stream',
        );
        response.end(readFileSync(file));
      } catch {
        response
          .writeHead(400, { 'Content-Type': 'application/json' })
          .end(JSON.stringify({ code: 'FIXTURE_ERROR', message: 'Local qualification request rejected' }));
      }
    });
    await new Promise<void>((ok, fail) => {
      server!.once('error', fail);
      server!.listen(0, '127.0.0.1', ok);
    });
    const { port } = server.address() as { port: number },
      origin = 'http://127.0.0.1:' + port;
    const profile = join(scratch, 'chrome');
    mkdirSync(profile);
    const browser = spawn(
      exe!,
      [
        '--headless=new',
        '--disable-gpu',
        '--disable-background-networking',
        '--disable-component-update',
        '--no-first-run',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
        '--user-data-dir=' + profile,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    browserProcess = observeQualificationBrowser(browser);
    await browserProcess.started;
    const portFile = join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 200 && !existsSync(portFile); i++) {
      assert.equal(browser.exitCode, null, 'Chromium exited before qualification');
      await wait(50);
    }
    const debugPort = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
    assert.ok(Number.isInteger(debugPort) && debugPort > 0);
    const targets = (await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json()) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    driver = await devtools(targets.find((t) => t.type === 'page')!.webSocketDebuggerUrl, origin);
    await driver.call('Runtime.enable');
    await driver.call('Page.enable');
    await driver.call('Network.enable');
    await driver.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await driver.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await driver.call('Network.setCookie', {
      name: 'fixture',
      value: secret,
      url: origin,
      httpOnly: true,
      sameSite: 'Strict',
    });
    const suffix = randomUUID().slice(0, 8),
      label = 'Training stand ' + suffix,
      vehicle = 'Demonstration vehicle ' + suffix;
    const demo = await journey(driver, origin, 'demo', label, vehicle, db.bootstrap.today),
      live = await journey(driver, origin, 'live', label, vehicle, db.bootstrap.today);
    assert.deepEqual(live, demo);
    db.verify(label, vehicle);
    console.log('Mounted demo and local SQL equipment journeys passed.');
  } finally {
    driver?.close();
    await browserProcess?.stop();
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((done) => server!.close(() => done()));
    }
    // The only deletion target is this invocation's mkdtemp child. Never traverse a dependency junction.
    const junction = join(scratch, 'app', 'node_modules');
    if (existsSync(junction)) rmSync(junction, { recursive: false, force: true });
    assert.equal(dirname(scratch), realpathSync(tmpdir()));
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
await main();
