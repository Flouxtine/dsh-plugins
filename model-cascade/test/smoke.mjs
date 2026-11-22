/**
 * Smoke test for the model-cascade host half. Simulates the Cordis context,
 * the web server, and the LLM service, then drives every HTTP route.
 * Run from the plugin root: node test/smoke.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
process.env.DSH_HOME = mkdtempSync(join(tmpdir(), 'mc-smoke-'));

const { apply } = await import(`file://${root}lib/index.js`);

// --- fake context -----------------------------------------------------------
const routes = new Map();
const ctx = {
  get: (name) => (name === 'llm' ? llm : undefined),
  effect: (fn) => { fn(); },
  webServer: { register: (route) => { routes.set(route.path, route.handler); } },
};

// --- fake LLM: decision model returns JSON, executor returns prose -----------
const calls = [];
// 'fail' → review fails with feedback; 'failNoFeedback' → fails with nothing
// usable to revise against; 'pass' → review passes.
let reviewOutcome = 'fail';
const llm = {
  listProviders: () => [
    { id: 'prov-a', name: 'Provider A' },
    { id: 'prov-b', name: 'Provider B' },
  ],
  listModels: async (provider) => {
    assert.equal(typeof provider, 'string');
    return [
      { id: `${provider}-small`, name: 'Small' },
      { id: `${provider}-big`, name: 'Big' },
    ];
  },
  async *stream({ provider, model, messages, system }) {
    calls.push({ provider, model, system, prompt: messages[0].content[0].text });
    if (system !== undefined && system.startsWith('You are the routing stage')) {
      // Route-mode decision call: classify as simple.
      yield { type: 'text-delta', text: '{"route":"simple","reason":"short task"}' };
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    } else if (system !== undefined && system.startsWith('You are the strategy stage')) {
      // Plan-mode strategy call.
      yield { type: 'text-delta', text: '1. Analyse the task\n2. Draft the answer\nOutput: plain text' };
      yield { type: 'usage', usage: { inputTokens: 15, outputTokens: 25 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    } else if (system !== undefined && system.startsWith('You are the review stage')) {
      // Plan-mode review call.
      const text = reviewOutcome === 'pass'
        ? '{"pass":true}'
        : reviewOutcome === 'failNoFeedback'
        ? '{"pass":false}'
        : '{"pass":false,"feedback":"tighten the intro"}';
      yield { type: 'text-delta', text };
      yield { type: 'usage', usage: { inputTokens: 20, outputTokens: 10 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    } else if (messages[0].content[0].text.includes('<draft>')) {
      // Plan-mode revision call.
      yield { type: 'text-delta', text: 'The revised answer.' };
      yield { type: 'usage', usage: { inputTokens: 60, outputTokens: 50 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    } else {
      // Execution call.
      yield { type: 'text-delta', text: 'The answer.' };
      yield { type: 'usage', usage: { inputTokens: 30, outputTokens: 40 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  },
};

apply(ctx);

// --- fake req/res ------------------------------------------------------------
function request(method, { origin = 'http://x', host = 'x', url = '/', body, contentType } = {}) {
  const listeners = {};
  const req = {
    method,
    url,
    headers: {
      host,
      ...(origin === null ? {} : { origin }),
      ...(contentType === undefined ? {} : { 'content-type': contentType }),
    },
    on: (event, fn) => { listeners[event] = fn; return req; },
    removeListener: (event, fn) => { if (listeners[event] === fn) delete listeners[event]; },
  };
  let onEnd;
  const res = {
    writableEnded: false,
    statusCode: 0,
    headers: null,
    body: '',
    on: (event, fn) => { listeners[`res-${event}`] = fn; return res; },
    removeListener: () => {},
    writeHead: (status, headers) => { res.statusCode = status; res.headers = headers; return res; },
    end: (payload) => { res.writableEnded = true; if (payload) res.body = payload; },
  };
  return {
    req, res,
    send: async () => {
      if (body !== undefined) {
        const buf = Buffer.from(body, 'utf8');
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        listeners.data?.(buf);
      }
      await new Promise((resolve) => { setTimeout(resolve, 0); });
      listeners.end?.();
    },
    close: () => listeners['res-close']?.(),
  };
}

async function call(method, path, options) {
  const sim = request(method, { ...options });
  // Start the handler, then deliver the body; awaiting first would deadlock.
  const done = routes.get(path)(sim.req, sim.res);
  await sim.send();
  await done;
  return { status: sim.res.statusCode, json: JSON.parse(sim.res.body || '{}') };
}

// --- tests -------------------------------------------------------------------
// settings: configure all three models via POST
let r = await call('POST', '/api/model-cascade/settings', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({
    enabled: true,
    decision: { provider: 'prov-a', model: 'prov-a-big' },
    complex: { provider: 'prov-a', model: 'prov-a-big' },
    simple: { provider: 'prov-b', model: 'prov-b-small' },
  }),
});
assert.equal(r.json.ok, true, 'settings save failed');
assert.deepEqual(r.json.settings.decision, { provider: 'prov-a', model: 'prov-a-big' });

// cross-origin and wrong content-type are rejected
r = await call('POST', '/api/model-cascade/settings', {
  host: 'x', origin: 'http://evil', contentType: 'application/json', body: '{}',
});
assert.equal(r.status, 403);
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'text/plain', body: '{"prompt":"hi"}',
});
assert.equal(r.status, 403);

// state: catalog, stats shape
r = await call('GET', '/api/model-cascade/state', { host: 'x', origin: 'http://x' });
assert.equal(r.json.providers.length, 2);
assert.equal(r.json.models['prov-a'].length, 2);
assert.equal(r.json.stats.runs, 0);
assert.equal(r.json.stats.simpleShare, 0);

// run: decision routes to simple, executor is the small model
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ prompt: 'summarise this one-liner' }),
});
assert.equal(r.json.ok, true, `run failed: ${JSON.stringify(r.json)}`);
const run = r.json.run;
assert.equal(run.route, 'simple');
assert.equal(run.reason, 'short task');
assert.equal(run.executorProvider, 'prov-b');
assert.equal(run.executorModel, 'prov-b-small');
assert.equal(run.answer, 'The answer.');
assert.ok(run.decisionDurationMs >= 0, 'decisionDurationMs missing');
assert.ok(run.executionDurationMs >= 0, 'executionDurationMs missing');
assert.equal(r.json.stats.runs, 1);
assert.equal(r.json.stats.simple, 1);
assert.equal(r.json.stats.simpleShare, 1);
assert.ok(r.json.stats.avgDurationMs >= 0);

// empty prompt rejected
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'application/json', body: '{"prompt":"  "}',
});
assert.equal(r.json.ok, false);
assert.equal(r.json.error, 'prompt-required');

// plan mode: the strategy model thinks, the executor receives task + strategy.
// Settings replace wholesale (the panel always posts the full object), so the
// route-mode targets must ride along in the same body.
r = await call('POST', '/api/model-cascade/settings', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({
    enabled: true,
    mode: 'plan',
    decision: { provider: 'prov-a', model: 'prov-a-big' },
    complex: { provider: 'prov-a', model: 'prov-a-big' },
    simple: { provider: 'prov-b', model: 'prov-b-small' },
    strategy: { provider: 'prov-a', model: 'prov-a-big' },
    executor: { provider: 'prov-b', model: 'prov-b-small' },
  }),
});
assert.equal(r.json.ok, true, 'plan settings save failed');
assert.equal(r.json.settings.mode, 'plan');
assert.deepEqual(r.json.settings.strategy, { provider: 'prov-a', model: 'prov-a-big' });

// an invalid mode falls back to route
r = await call('POST', '/api/model-cascade/settings', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({
    mode: 'nonsense',
    strategy: { provider: 'prov-a', model: 'prov-a-big' },
    executor: { provider: 'prov-b', model: 'prov-b-small' },
  }),
});
assert.equal(r.json.settings.mode, 'route');

// back to plan for the run
r = await call('POST', '/api/model-cascade/settings', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ mode: 'plan', strategy: { provider: 'prov-a', model: 'prov-a-big' }, executor: { provider: 'prov-b', model: 'prov-b-small' } }),
});
assert.equal(r.json.settings.mode, 'plan');

const callsBefore = calls.length;
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ prompt: 'write a short report on cascades' }),
});
assert.equal(r.json.ok, true, `plan run failed: ${JSON.stringify(r.json)}`);
const planRun = r.json.run;
assert.equal(planRun.mode, 'plan');
assert.equal(planRun.route, 'plan');
assert.equal(planRun.strategyProvider, 'prov-a');
assert.equal(planRun.strategyModel, 'prov-a-big');
assert.equal(planRun.executorProvider, 'prov-b');
assert.equal(planRun.executorModel, 'prov-b-small');
assert.ok(planRun.strategyText.includes('Draft the answer'));
assert.ok(planRun.strategyDurationMs >= 0, 'strategyDurationMs missing');
assert.ok(planRun.executionDurationMs >= 0);
assert.equal(planRun.answer, 'The answer.');
assert.equal(calls.length - callsBefore, 2, 'plan mode must make exactly two model calls');
const strategyCall = calls[calls.length - 2];
const executorCall = calls[calls.length - 1];
assert.ok(strategyCall.system.startsWith('You are the strategy stage'));
assert.ok(executorCall.system.startsWith('You are the execution stage'));
assert.ok(executorCall.prompt.includes('<task>'), 'executor prompt missing task fence');
assert.ok(executorCall.prompt.includes('<strategy>'), 'executor prompt missing strategy fence');
assert.ok(executorCall.prompt.includes('Draft the answer'), 'executor prompt missing the strategy');
assert.ok(executorCall.prompt.includes('write a short report on cascades'), 'executor prompt missing the task');
assert.equal(r.json.stats.plan, 1);
assert.equal(r.json.stats.runs, 2);
assert.equal(r.json.stats.simple, 1);

// review round, failing review: strategy → execute → review → revise
r = await call('POST', '/api/model-cascade/settings', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ mode: 'plan', planReview: true, strategy: { provider: 'prov-a', model: 'prov-a-big' }, executor: { provider: 'prov-b', model: 'prov-b-small' } }),
});
assert.equal(r.json.settings.planReview, true);
const callsBeforeReview = calls.length;
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ prompt: 'task needing revision' }),
});
assert.equal(r.json.ok, true, `reviewed plan run failed: ${JSON.stringify(r.json)}`);
const revisedRun = r.json.run;
assert.equal(revisedRun.route, 'plan');
assert.equal(revisedRun.reviewVerdict, 'revise');
assert.equal(revisedRun.reviewFeedback, 'tighten the intro');
assert.equal(revisedRun.revised, true);
assert.equal(revisedRun.answer, 'The revised answer.');
assert.ok(revisedRun.reviewDurationMs >= 0);
assert.ok(revisedRun.revisionDurationMs >= 0);
assert.equal(calls.length - callsBeforeReview, 4, 'failing review must make four model calls');
const reviewCall = calls[calls.length - 2];
const revisionCall = calls[calls.length - 1];
assert.ok(reviewCall.system.startsWith('You are the review stage'));
assert.ok(reviewCall.prompt.includes('<draft>'));
assert.ok(revisionCall.prompt.includes('<draft>'), 'revision prompt missing the draft');
assert.ok(revisionCall.prompt.includes('<feedback>'), 'revision prompt missing the feedback');
assert.ok(revisionCall.prompt.includes('tighten the intro'));

// review round, passing review: strategy → execute → review, no revision
reviewOutcome = 'pass';
const callsBeforePass = calls.length;
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ prompt: 'task that passes review' }),
});
assert.equal(r.json.ok, true);
const passedRun = r.json.run;
assert.equal(passedRun.reviewVerdict, 'pass');
assert.equal(passedRun.revised, false);
assert.equal(passedRun.answer, 'The answer.');
assert.equal(passedRun.reviewFeedback, '');
assert.equal(calls.length - callsBeforePass, 3, 'passing review must make three model calls');

// review fail without feedback: nothing to revise against, so it passes and
// never burns a revision call
reviewOutcome = 'failNoFeedback';
const callsBeforeTerse = calls.length;
r = await call('POST', '/api/model-cascade/run', {
  host: 'x', origin: 'http://x', contentType: 'application/json',
  body: JSON.stringify({ prompt: 'task with a terse reviewer' }),
});
assert.equal(r.json.ok, true);
const terseRun = r.json.run;
assert.equal(terseRun.reviewVerdict, 'pass');
assert.equal(terseRun.revised, false);
assert.equal(terseRun.reason, 'review failed without feedback; kept the draft');
assert.equal(calls.length - callsBeforeTerse, 3, 'feedback-less fail must not revise');
assert.equal(r.json.stats.plan, 4);
assert.equal(r.json.stats.runs, 5);

// run-detail: found and not-found
r = await call('GET', '/api/model-cascade/run-detail', { host: 'x', origin: 'http://x', url: `/api/model-cascade/run-detail?id=${revisedRun.id}` });
assert.equal(r.json.ok, true);
assert.equal(r.json.run.id, revisedRun.id);
assert.equal(r.json.run.route, 'plan');
assert.ok(r.json.run.strategyText.includes('Draft the answer'));
assert.equal(r.json.run.revised, true);
assert.equal(r.json.run.reviewVerdict, 'revise');
assert.ok(r.json.run.reviewText.includes('tighten the intro'));
r = await call('GET', '/api/model-cascade/run-detail', { host: 'x', origin: 'http://x', url: '/api/model-cascade/run-detail?id=missing' });
assert.equal(r.status, 404);

// clear-history
r = await call('POST', '/api/model-cascade/clear-history', { host: 'x', origin: 'http://x', contentType: 'application/json', body: '{}' });
assert.equal(r.json.ok, true);
assert.equal(r.json.stats.runs, 0);
r = await call('GET', '/api/model-cascade/state', { host: 'x', origin: 'http://x' });
assert.equal(r.json.history.length, 0);
assert.equal(r.json.stats.simple, 0);
assert.equal(r.json.stats.plan, 0);

// 405s
r = await call('DELETE', '/api/model-cascade/state', { host: 'x', origin: 'http://x' });
assert.equal(r.status, 405);

console.log(`OK — ${calls.length} model calls, all ${routes.size} routes exercised.`);
rmSync(process.env.DSH_HOME, { recursive: true, force: true });
