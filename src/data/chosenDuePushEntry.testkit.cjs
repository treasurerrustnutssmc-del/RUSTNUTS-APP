/* global __dirname, __filename */
// Each invocation loads the actual Deno entry in its own process. No URL reaches the network.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const process = require('node:process');

const service = 'synthetic-role-key';
const origin = 'https://chosen-reminders.invalid';
const expo = 'https://exp.host/--/api/v2/push/send';
const worker = 'take_chosen_due_reminders';

/** @typedef {{ envelope?:unknown, enabled?:unknown, messages?: unknown[], header?:string, secret?:string, failAt?:string, delayClaimMs?:number, tickets?:unknown[], sqlFixtureAtMs?:number }} Scenario */
/** @typedef {{name:string, body:unknown, redirect?:RequestRedirect}} Call */
/** @typedef {{status:number, result:unknown, calls:Call[], elapsedMs:number, claimAborted:boolean, postAborted:boolean, sameAbort:boolean}} Observation */

/** @param {Scenario} scenario */
async function capture(scenario) {
  /** @type {Call[]} */
  const calls = [];
  /** @type {string[]} */
  const problems = [];
  /** @type {{claim?:Request, post?:Request}} */
  const requests = {};
  /** @param {AbortSignal} signal */
  function hang(signal) {
    return new Promise((_, reject) => {
      // Node's AbortSignal.timeout does not keep a subprocess alive on its own.
      const guard = setTimeout(() => reject(new Error('test expiry guard')), 12_000);
      signal.addEventListener('abort', () => {
        clearTimeout(guard);
        reject(signal.reason);
      }, { once: true });
    });
  }
  /** @param {AbortSignal} signal */
  function stalledJson(signal) {
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{'));
        void hang(signal).catch(error => controller.error(error));
      },
    }), { headers: { 'content-type': 'application/json' } });
  }
  global.fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    try {
      assert.equal(req.method, 'POST');
      assert.equal(url.search, '');
      assert.match(req.headers.get('content-type') ?? '', /^application\/json/);
      const body = await req.json();
      if (req.url === expo) {
        assert.equal(req.headers.get('authorization'), null);
        assert.equal(req.headers.get('apikey'), null);
        assert.equal(req.headers.get('accept'), 'application/json');
        assert.ok(Array.isArray(body) && body.length > 0);
        const chosen = body[0]?.data?.kind === 'chosen-due';
        calls.push({ name: chosen ? 'chosen-post' : 'ordinary-post', body });
        if (chosen) {
          assert.equal(req.redirect, 'error');
          requests.post = req;
          if (scenario.failAt === 'post-timeout') await hang(req.signal);
          if (scenario.failAt === 'post-body-timeout') return stalledJson(req.signal);
          if (scenario.failAt === 'post-ambiguous') throw new Error('synthetic private detail');
          if (scenario.failAt === 'post-malformed') return new Response('{');
          if (scenario.failAt === 'post-503') return Response.json({}, { status: 503 });
        }
        return Response.json({ data: chosen && scenario.tickets ? scenario.tickets : body.map(() => ({ status: 'ok' })) });
      }
      assert.equal(url.origin, origin);
      assert.equal(req.headers.get('authorization'), 'Bearer ' + service);
      assert.equal(req.headers.get('apikey'), service);
      const name = url.pathname.split('/').at(-1) ?? '';
      assert.ok(['push_take', 'push_done', worker].includes(name));
      assert.equal(url.pathname, '/rest/v1/rpc/' + name);
      calls.push({ name, body, redirect: req.redirect });
      if (name === 'push_take') {
        assert.deepEqual(body, { p_limit: 500 });
        if (scenario.failAt === 'push_take') return Response.json({ message: 'ordinary take failed' }, { status: 400 });
        return Response.json({ enabled: Object.hasOwn(scenario, 'enabled') ? scenario.enabled : true, messages: scenario.messages ?? [] });
      }
      if (name === 'push_done') {
        if (scenario.failAt === 'push_done') return Response.json({ message: 'ordinary done failed' }, { status: 400 });
        return Response.json(null);
      }
      assert.deepEqual(body, {});
      requests.claim = req;
      if (scenario.failAt === 'claim-redirect-307' || scenario.failAt === 'claim-redirect-308') {
        const status = scenario.failAt === 'claim-redirect-307' ? 307 : 308;
        const redirect = Response.redirect('https://redirect.invalid/claim', status);
        if (req.redirect === 'error') throw new TypeError('refused HTTP ' + redirect.status);
        assert.fail('the fetch could follow the claim redirect');
      }
      if (scenario.delayClaimMs) await new Promise(resolve => setTimeout(resolve, scenario.delayClaimMs));
      if (scenario.failAt === 'claim-timeout') await hang(req.signal);
      if (scenario.failAt === 'claim-body-timeout') return stalledJson(req.signal);
      if (scenario.failAt === 'claim-ambiguous') throw new Error('synthetic private detail');
      if (scenario.failAt === 'missing') return Response.json({ code: 'PGRST202', message: 'synthetic private detail' }, { status: 404 });
      return Response.json(Object.hasOwn(scenario, 'envelope') ? scenario.envelope : { claims: [] });
    } catch (error) {
      if (error instanceof assert.AssertionError) problems.push(error.message);
      throw error;
    }
  };

  /** @type {{ handler?: (req:Request) => Promise<Response> }} */
  const entry = {};
  /** @type {Record<string, string>} */
  const values = { SUPABASE_URL: origin, SUPABASE_SERVICE_ROLE_KEY: service, CRON_SECRET: scenario.secret ?? 'synthetic-cron' };
  Reflect.set(global, 'Deno', {
    env: { get: (/** @type {string} */ name) => values[name] },
    serve: (/** @type {(req:Request) => Promise<Response>} */ handler) => { entry.handler = handler; },
  });
  const sdk = require('@supabase/supabase-js');
  assert.equal(require('@supabase/supabase-js/package.json').version, '2.118.0');
  const oldLoad = Reflect.get(Module, '_load');
  Reflect.set(Module, '_load', function (/** @type {string} */ name, /** @type {unknown[]} */ ...args) {
    return name === 'npm:@supabase/supabase-js@2.118.0' ? sdk : oldLoad.call(Module, name, ...args);
  });
  try {
    require(path.join(__dirname, '../../supabase/functions/send-push/index.ts'));
  } finally {
    Reflect.set(Module, '_load', oldLoad);
  }
  assert.ok(entry.handler);
  const realNow = Date.now;
  const started = realNow();
  const fixtureAt = scenario.sqlFixtureAtMs;
  // Historical SQL replay alone advances from the independent clock used to create its fixture.
  if (fixtureAt !== undefined) Date.now = () => fixtureAt + (realNow() - started);
  try {
    const response = await entry.handler(new Request(origin, { headers: { 'x-cron-secret': scenario.header ?? 'synthetic-cron' } }));
    assert.deepEqual(problems, []);
    return { status: response.status, result: await response.json(), calls, elapsedMs: realNow() - started,
      claimAborted: requests.claim?.signal.aborted === true, postAborted: requests.post?.signal.aborted === true,
      sameAbort: requests.post?.signal.aborted === true && requests.post.signal.reason === requests.claim?.signal.reason };
  } finally {
    if (fixtureAt !== undefined) Date.now = realNow;
  }
}

/** @param {Scenario} scenario @returns {Observation & {logs:string}} */
function runEdge(scenario) {
  const child = spawnSync(process.execPath, ['--import', 'tsx', __filename], {
    input: JSON.stringify(scenario), encoding: 'utf8', windowsHide: true, timeout: 20_000,
  });
  assert.equal(child.status, 0, String(child.error ?? '') + child.stderr);
  return { ...JSON.parse(child.stdout), logs: child.stderr.trim() };
}
module.exports = { runEdge };
if (require.main === module) {
  capture(JSON.parse(readFileSync(0, 'utf8'))).then(result => process.stdout.write(JSON.stringify(result)))
    .catch(error => { console.error(error); process.exitCode = 1; });
}

