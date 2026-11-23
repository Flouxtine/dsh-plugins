/**
 * Host half of the Model Cascade bundle.
 *
 * Two cascade modes share this host:
 *
 * - Route mode — a strong "decision" model classifies the task, then either
 *   the small "simple" model or the strong "complex" model executes it.
 * - Plan mode — the "strategy" model writes a task-adaptive plan and the
 *   "executor" model carries it out; an optional review round lets the
 *   strategy model judge the draft and order exactly one revision.
 *
 * The panel reads state and triggers runs through the HTTP routes below.
 *
 * The cascade is an explicit run requested from the panel. It deliberately does
 * not intercept the agent loop: DeepSeek Harness freezes every agent-loop
 * request and treats the session log as the only source of truth, so silently
 * re-routing a logged request to another model would break replay.
 *
 * The routes are same-origin only. A browser page elsewhere on the internet can
 * otherwise POST here without a preflight (`text/plain` is CORS-safelisted) and
 * spend model credit or rewrite the configuration, so every handler rejects a
 * mismatched `Origin` and a non-JSON body.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DATA_DIR = process.env.DSH_HOME || join(homedir(), '.dsh');
const SETTINGS_PATH = join(DATA_DIR, 'model-cascade-settings.json');
const HISTORY_PATH = join(DATA_DIR, 'model-cascade-history.json');
const API = '/api/model-cascade';
const MAX_HISTORY = 50;
const MAX_PROMPT_CHARS = 20000;
const MAX_BODY_BYTES = 64 * 1024;
const TARGET_MAX_CHARS = 200;
const DECISION_MAX_TOKENS = 240;
const STRATEGY_MAX_TOKENS = 1000;
const REVIEW_MAX_TOKENS = 400;
const EXECUTION_MAX_TOKENS = 8192;
const ANSWER_MAX_CHARS = 20000;
const DECISION_TEXT_MAX_CHARS = 2000;
const STRATEGY_TEXT_MAX_CHARS = 6000;
const RUN_TIMEOUT_MS = 5 * 60 * 1000;
const RUN_WINDOW_MS = 60 * 1000;
const MAX_RUNS_PER_WINDOW = 20;
// Provider/model discovery can hit the network; the panel refetches /state
// after every run, so a short-lived cache keeps that loop cheap.
const CATALOG_TTL_MS = 60 * 1000;
// Identical prompts route identically; a bounded cache stops a rerun from
// paying the classifier twice. Never persisted — cache only lives in-process.
const DECISION_CACHE_MAX = 128;

const DEFAULT_SETTINGS = {
  enabled: true,
  mode: 'route',
  planReview: false,
  routeEscalate: false,
  decision: { provider: '', model: '' },
  complex: { provider: '', model: '' },
  simple: { provider: '', model: '' },
  strategy: { provider: '', model: '' },
  executor: { provider: '', model: '' },
};

const DECISION_SYSTEM = [
  'You are the routing stage of a two-stage model cascade.',
  'A user task is about to be executed by one of two models: a small fast model or a large capable model.',
  'Decide which one should execute it.',
  '',
  'Answer with ONLY a JSON object and nothing else. No markdown, no prose, no code fence.',
  '{"route":"simple"|"complex","reason":"one short sentence"}',
  '',
  'Choose "simple" when a small fast model is clearly enough: formatting or rewriting short text,',
  'summarising a short passage, simple transformations, looking up well-known facts,',
  'short generic replies, and other routine well-scoped work.',
  'Choose "complex" when the task needs reasoning, code, multi-step planning, judgement under',
  'ambiguity, specialised knowledge, or careful instruction following.',
  'When in doubt choose "complex".',
].join('\n');

/**
 * Plan mode mirrors the market's "prompt chaining" / planner-executor pattern:
 * one model writes the intermediate artifact (outline, spec, or step plan),
 * the next model executes from it. The strategy must be task-adaptive — a
 * fixed template would defeat the point — but bounded, so the stage stays fast.
 */
const STRATEGY_SYSTEM = [
  'You are the strategy stage of a two-stage model cascade.',
  'A cheaper executor model will carry out the task after you, following your strategy: it fixes the approach, the order of work, and the output format.',
  'Write the strategy the task actually needs — an outline for a document, a spec for code, a step plan for a procedure — not a fixed template.',
  '',
  'Rules:',
  '- Open with one line starting "Goal:" that states the deliverable.',
  '- Then the strategy itself: numbered steps or a short outline, whatever fits.',
  '- Name the constraints or pitfalls that matter, if any.',
  '- End with one line starting "Output:" describing the exact output format.',
  '- Stay under 200 words. No filler, no restating the task, no code fence.',
].join('\n');

const EXECUTE_WITH_PLAN_SYSTEM = [
  'You are the execution stage of a two-stage model cascade.',
  'The task arrives together with a strategy written by an upstream planning model.',
  'Follow the strategy: it fixes the approach, the order of the steps, and the output format.',
  'If the strategy conflicts with the task itself, the task wins.',
].join('\n');

/**
 * Optional evaluator-optimizer round: the same model that wrote the strategy
 * reviews the executor's draft against it and can order one revision.
 */
const REVIEW_SYSTEM = [
  'You are the review stage of a two-stage model cascade.',
  'You wrote the strategy for the task below; an executor model has now produced a draft answer.',
  'Check whether the draft satisfies the task and follows your strategy.',
  '',
  'Answer with ONLY a JSON object and nothing else. No markdown, no code fence.',
  '{"pass":true}',
  'or',
  '{"pass":false,"feedback":"one or two short sentences naming what to fix"}',
  '',
  'Judge substance, not style. If the draft does the job, pass it.',
].join('\n');

/**
 * Route mode's counterpart of the review round: the FrugalGPT quality gate.
 * The decision model judges the cheap executor's draft; a fail escalates the
 * task to the strong model instead of leaving a weak answer in place.
 */
const ESCALATE_SYSTEM = [
  'You are the quality gate of a model cascade.',
  'A user task was executed by a small fast model; its draft answer is below.',
  'Judge whether the draft fully satisfies the task.',
  '',
  'Answer with ONLY a JSON object and nothing else. No markdown, no code fence.',
  '{"pass":true}',
  'or',
  '{"pass":false,"feedback":"one short sentence naming the gap"}',
  '',
  'Judge substance and correctness, not style. Routine work by a small model usually passes.',
].join('\n');

/** Required for the HTTP routes; the Client half never runs without the Web server. */
export const inject = ['webServer'];

function readJson(path, fallback) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // A missing or unreadable file starts from the fallback.
  }
  return fallback;
}

function writeJson(path, value) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  } catch {
    // Persistence is a derived cache; losing it must not break the panel.
  }
}

function writeResponse(res, status, payload) {
  if (res.writableEnded) return;
  // A peer that goes away mid-response must not turn into an unhandled error.
  res.on('error', () => {});
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

/**
 * Reject requests whose browser origin is not this server. A missing `Origin`
 * is allowed so non-browser clients (and same-origin navigations) still work;
 * a present but mismatched one is a cross-site request.
 */
function isSameOrigin(req) {
  const host = req.headers.host;
  const origin = req.headers.origin;
  if (typeof host !== 'string' || host === '') return false;
  if (typeof origin !== 'string' || origin === '') return true;
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  return originHost === host;
}

/** Only an explicit JSON body is accepted, so a cross-site form post is rejected. */
function isJsonBody(req) {
  const type = req.headers['content-type'];
  if (typeof type !== 'string' || type === '') return false;
  return type.split(';', 1)[0].trim().toLowerCase() === 'application/json';
}

/**
 * Read a bounded request body. Chunks past the limit are dropped rather than
 * buffered, and the rejection happens on `end` so the handler can still answer.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let received = 0;
    let overLimit = false;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      received += chunk.byteLength;
      if (received > MAX_BODY_BYTES) {
        overLimit = true;
        body = '';
        return;
      }
      if (!overLimit) body += String(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (overLimit) reject(new Error('payload-too-large'));
      else resolve(body);
    });
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

function sanitizeTarget(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { provider: '', model: '' };
  }
  return {
    provider: typeof value.provider === 'string' ? value.provider.slice(0, TARGET_MAX_CHARS) : '',
    model: typeof value.model === 'string' ? value.model.slice(0, TARGET_MAX_CHARS) : '',
  };
}

function sanitizeSettings(value) {
  const source = value === null || typeof value !== 'object' || Array.isArray(value) ? {} : value;
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : true,
    // Unknown or missing modes keep the original route behaviour.
    mode: source.mode === 'plan' ? 'plan' : 'route',
    planReview: typeof source.planReview === 'boolean' ? source.planReview : false,
    routeEscalate: typeof source.routeEscalate === 'boolean' ? source.routeEscalate : false,
    decision: sanitizeTarget(source.decision),
    complex: sanitizeTarget(source.complex),
    simple: sanitizeTarget(source.simple),
    strategy: sanitizeTarget(source.strategy),
    executor: sanitizeTarget(source.executor),
  };
}

function isTarget(target) {
  return target.provider !== '' && target.model !== '';
}

function readHistory() {
  const parsed = readJson(HISTORY_PATH, {});
  const runs = Array.isArray(parsed.runs) ? parsed.runs : [];
  return runs
    .filter((run) => run !== null && typeof run === 'object' && typeof run.id === 'string')
    .slice(0, MAX_HISTORY);
}

function totalTokens(usage) {
  if (usage === null || typeof usage !== 'object') return 0;
  if (Number.isFinite(usage.totalTokens)) return usage.totalTokens;
  const input = Number.isFinite(usage.inputTokens) ? usage.inputTokens : 0;
  const output = Number.isFinite(usage.outputTokens) ? usage.outputTokens : 0;
  return input + output;
}

/** Collect the provider directory and the models each provider advertises. */
let catalogCache = null;
let catalogCacheAt = 0;
async function collectModels(llm) {
  if (llm === undefined) return { providers: [], models: {} };
  const now = Date.now();
  if (catalogCache !== null && now - catalogCacheAt < CATALOG_TTL_MS) return catalogCache;
  const providers = [];
  try {
    for (const info of llm.listProviders()) {
      if (info === null || typeof info !== 'object') continue;
      const id = typeof info.id === 'string' ? info.id : '';
      if (id === '') continue;
      providers.push({ id, name: typeof info.name === 'string' && info.name !== '' ? info.name : id });
    }
  } catch {
    // A provider directory that cannot be read leaves the picker empty.
  }
  const entries = await Promise.all(providers.map(async (provider) => {
    try {
      const list = await llm.listModels(provider.id);
      const models = (Array.isArray(list) ? list : [])
        .filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.id === 'string')
        .map((entry) => ({
          id: entry.id,
          name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id,
        }));
      return [provider.id, models];
    } catch {
      return [provider.id, []];
    }
  }));
  catalogCache = { providers, models: Object.fromEntries(entries) };
  catalogCacheAt = now;
  return catalogCache;
}

/** Stream one model call and accumulate its text and usage. */
async function callModel(llm, target, { system = '', prompt, maxTokens = 0, signal }) {
  const options = {
    provider: target.provider,
    model: target.model,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
  };
  if (system !== '') options.system = system;
  if (maxTokens > 0) options.maxTokens = maxTokens;
  if (signal !== undefined) options.signal = signal;
  if (signal !== undefined && signal.aborted) throw new Error('run cancelled');

  let text = '';
  let usage = null;
  let failure = null;
  try {
    for await (const chunk of llm.stream(options)) {
      if (chunk === null || typeof chunk !== 'object') continue;
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text;
      else if (chunk.type === 'usage' && chunk.usage !== null && typeof chunk.usage === 'object') usage = chunk.usage;
      else if (chunk.type === 'finish' && chunk.reason !== null && typeof chunk.reason === 'object') {
        if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') failure = chunk.reason;
      }
    }
  } catch (error) {
    if (signal !== undefined && signal.aborted) throw new Error('run cancelled');
    throw error instanceof Error ? error : new Error(String(error));
  }
  if (failure !== null) {
    if (failure.kind === 'aborted' || (signal !== undefined && signal.aborted)) throw new Error('run cancelled');
    const detail = failure.failure !== null && typeof failure.failure === 'object' ? failure.failure : {};
    throw new Error(
      typeof detail.message === 'string' && detail.message !== '' ? detail.message : `model call ${failure.kind}`,
    );
  }
  return { text: text.trim(), usage };
}

/** Read the route and reason out of the decision model's reply, or null. */
function parseDecision(text) {
  const match = /\{[\s\S]*\}/.exec(text);
  if (match === null) return null;
  try {
    const parsed = JSON.parse(match[0]);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (parsed.route !== 'simple' && parsed.route !== 'complex') return null;
    return {
      route: parsed.route,
      reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 400) : '',
    };
  } catch {
    return null;
  }
}

/**
 * Model output is embedded in a downstream prompt inside <task>/<strategy>/
 * <draft>/<feedback> delimiters, so anything that looks like one of those tags
 * is stripped first: model output must not be able to forge a second section.
 */
function stripDelimiters(text) {
  return text.replace(/<\/?(?:task|strategy|draft|feedback)>/gi, '');
}

/** Compose the executor prompt: the task plus the upstream strategy, fenced. */
function composePlanPrompt(task, strategy) {
  const lines = ['<task>', stripDelimiters(task), '</task>'];
  if (strategy !== '') {
    lines.push('', '<strategy>', stripDelimiters(strategy), '</strategy>', '', 'Execute the task by following the strategy.');
  }
  return lines.join('\n');
}

/** Compose the reviewer prompt: task, strategy, and the draft to judge. */
function composeReviewPrompt(task, strategy, draft) {
  return [
    '<task>', stripDelimiters(task), '</task>',
    '', '<strategy>', stripDelimiters(strategy), '</strategy>',
    '', '<draft>', stripDelimiters(draft), '</draft>',
    '', 'Review the draft.',
  ].join('\n');
}

/** Compose the quality-gate prompt for the route-mode draft. */
function composeEscalatePrompt(task, draft) {
  return [
    '<task>', stripDelimiters(task), '</task>',
    '', '<draft>', stripDelimiters(draft), '</draft>',
    '', 'Judge the draft.',
  ].join('\n');
}

/** Compose the revision prompt: the executor revises its own draft once. */
function composeRevisionPrompt(task, strategy, draft, feedback) {
  return [
    '<task>', stripDelimiters(task), '</task>',
    '', '<strategy>', stripDelimiters(strategy), '</strategy>',
    '', '<draft>', stripDelimiters(draft), '</draft>',
    '', '<feedback>', stripDelimiters(feedback), '</feedback>',
    '', 'Revise the draft to address the feedback while following the strategy.',
  ].join('\n');
}

/** Read the pass verdict and feedback out of the reviewer's reply, or null. */
function parseReview(text) {
  const match = /\{[\s\S]*\}/.exec(text);
  if (match === null) return null;
  try {
    const parsed = JSON.parse(match[0]);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (typeof parsed.pass !== 'boolean') return null;
    return {
      pass: parsed.pass,
      feedback: typeof parsed.feedback === 'string' ? parsed.feedback.trim().slice(0, 400) : '',
    };
  } catch {
    return null;
  }
}

export function apply(ctx) {
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined;
  let settings = sanitizeSettings(readJson(SETTINGS_PATH, DEFAULT_SETTINGS));
  let history = readHistory();
  let running = false;
  const runTimestamps = [];
  const decisionCache = new Map();

  const saveSettings = () => writeJson(SETTINGS_PATH, { savedAt: Date.now(), settings });
  const saveHistory = () => writeJson(HISTORY_PATH, { savedAt: Date.now(), runs: history });

  const stats = () => {
    let simple = 0;
    let complex = 0;
    let plan = 0;
    let escalated = 0;
    let tokens = 0;
    let decisionTokens = 0;
    let durationMs = 0;
    for (const run of history) {
      if (run.route === 'simple') simple += 1;
      else if (run.route === 'complex') complex += 1;
      else if (run.route === 'plan') plan += 1;
      if (run.escalated === true) escalated += 1;
      tokens += totalTokens(run.usage) + totalTokens(run.revisionUsage) + totalTokens(run.escalatedUsage);
      decisionTokens += totalTokens(run.decisionUsage) + totalTokens(run.strategyUsage)
        + totalTokens(run.reviewUsage) + totalTokens(run.gateUsage);
      if (Number.isFinite(run.durationMs)) durationMs += run.durationMs;
    }
    return {
      runs: history.length,
      simple,
      complex,
      plan,
      escalated,
      tokens,
      decisionTokens,
      avgDurationMs: history.length > 0 ? Math.round(durationMs / history.length) : 0,
      simpleShare: simple + complex > 0 ? simple / (simple + complex) : 0,
    };
  };

  /** The list only needs enough to draw a row; full answers stay in the run record. */
  const summarize = (run) => ({
    id: run.id,
    createdAt: run.createdAt,
    prompt: run.prompt,
    route: run.route,
    durationMs: run.durationMs,
    error: run.error,
  });

  const tooManyRuns = () => {
    const now = Date.now();
    while (runTimestamps.length > 0 && now - runTimestamps[0] > RUN_WINDOW_MS) runTimestamps.shift();
    return runTimestamps.length >= MAX_RUNS_PER_WINDOW;
  };

  const runCascade = async (prompt, signal) => {
    const startedAt = Date.now();
    const record = {
      id: randomUUID(),
      createdAt: startedAt,
      prompt: prompt.slice(0, MAX_PROMPT_CHARS),
      enabled: settings.enabled,
      mode: settings.mode,
      route: 'complex',
      reason: '',
      decisionText: '',
      decisionProvider: '',
      decisionModel: '',
      decisionCached: false,
      strategyText: '',
      strategyProvider: '',
      strategyModel: '',
      reviewText: '',
      reviewVerdict: '',
      reviewFeedback: '',
      gateText: '',
      gateVerdict: '',
      gateFeedback: '',
      executorProvider: '',
      executorModel: '',
      answer: '',
      revised: false,
      escalated: false,
      escalatedProvider: '',
      escalatedModel: '',
      usage: null,
      decisionUsage: null,
      strategyUsage: null,
      reviewUsage: null,
      revisionUsage: null,
      gateUsage: null,
      escalatedUsage: null,
      durationMs: 0,
      decisionDurationMs: 0,
      strategyDurationMs: 0,
      reviewDurationMs: 0,
      revisionDurationMs: 0,
      gateDurationMs: 0,
      escalatedDurationMs: 0,
      executionDurationMs: 0,
      error: '',
    };
    try {
      if (llm === undefined) throw new Error('the LLM service is unavailable in this profile');
      if (settings.mode === 'plan') {
        // Plan mode: a relay, not a branch. The strategy model thinks first,
        // and the executor receives the task together with that strategy.
        if (!isTarget(settings.strategy)) throw new Error('configure the strategy model first');
        if (!isTarget(settings.executor)) throw new Error('configure the executor model first');
        const strategyStart = Date.now();
        const strategy = await callModel(llm, settings.strategy, {
          system: STRATEGY_SYSTEM,
          prompt: record.prompt,
          maxTokens: STRATEGY_MAX_TOKENS,
          signal,
        });
        record.strategyDurationMs = Date.now() - strategyStart;
        record.strategyText = strategy.text.slice(0, STRATEGY_TEXT_MAX_CHARS);
        record.strategyUsage = strategy.usage;
        record.strategyProvider = settings.strategy.provider;
        record.strategyModel = settings.strategy.model;
        const strategyText = strategy.text.trim().slice(0, STRATEGY_TEXT_MAX_CHARS);
        if (strategyText === '') record.reason = 'strategy empty; executed the task directly';
        const executionStart = Date.now();
        const answer = await callModel(llm, settings.executor, {
          system: EXECUTE_WITH_PLAN_SYSTEM,
          prompt: composePlanPrompt(record.prompt, strategyText),
          maxTokens: EXECUTION_MAX_TOKENS,
          signal,
        });
        record.executionDurationMs = Date.now() - executionStart;
        record.route = 'plan';
        record.executorProvider = settings.executor.provider;
        record.executorModel = settings.executor.model;
        record.answer = answer.text.slice(0, ANSWER_MAX_CHARS);
        record.usage = answer.usage;
        // Evaluator-optimizer round: the strategy model judges the draft and
        // can order exactly one revision. An unparseable review passes, so a
        // broken review never burns extra model calls.
        if (settings.planReview && record.answer !== '') {
          const reviewStart = Date.now();
          const review = await callModel(llm, settings.strategy, {
            system: REVIEW_SYSTEM,
            prompt: composeReviewPrompt(record.prompt, strategyText, record.answer),
            maxTokens: REVIEW_MAX_TOKENS,
            signal,
          });
          record.reviewDurationMs = Date.now() - reviewStart;
          record.reviewText = review.text.slice(0, DECISION_TEXT_MAX_CHARS);
          record.reviewUsage = review.usage;
          const verdict = parseReview(review.text);
          if (verdict === null) {
            record.reviewVerdict = 'pass';
            record.reason = 'review unparsed; kept the draft';
          } else if (verdict.pass || verdict.feedback === '') {
            // A fail without feedback has nothing to revise against, so it
            // passes; this also keeps the invariant: verdict "revise" always
            // means a revision actually happened.
            record.reviewVerdict = 'pass';
            if (!verdict.pass) record.reason = 'review failed without feedback; kept the draft';
          } else {
            record.reviewVerdict = 'revise';
            record.reviewFeedback = verdict.feedback;
            const revisionStart = Date.now();
            const revision = await callModel(llm, settings.executor, {
              system: EXECUTE_WITH_PLAN_SYSTEM,
              prompt: composeRevisionPrompt(record.prompt, strategyText, record.answer, verdict.feedback),
              maxTokens: EXECUTION_MAX_TOKENS,
              signal,
            });
            record.revisionDurationMs = Date.now() - revisionStart;
            record.revised = true;
            record.answer = revision.text.slice(0, ANSWER_MAX_CHARS);
            record.revisionUsage = revision.usage;
          }
        }
      } else {
        let target = settings.complex;
        if (settings.enabled) {
          if (!isTarget(settings.decision)) throw new Error('configure the decision model first');
          let parsed = null;
          const cached = decisionCache.get(record.prompt);
          if (cached !== undefined) {
            // LRU touch: delete and reinsert so the entry moves to the end.
            decisionCache.delete(record.prompt);
            decisionCache.set(record.prompt, cached);
            parsed = cached;
            record.decisionCached = true;
            record.decisionProvider = settings.decision.provider;
            record.decisionModel = settings.decision.model;
          } else {
            const decisionStart = Date.now();
            const decision = await callModel(llm, settings.decision, {
              system: DECISION_SYSTEM,
              prompt: record.prompt,
              maxTokens: DECISION_MAX_TOKENS,
              signal,
            });
            record.decisionDurationMs = Date.now() - decisionStart;
            record.decisionText = decision.text.slice(0, DECISION_TEXT_MAX_CHARS);
            record.decisionUsage = decision.usage;
            record.decisionProvider = settings.decision.provider;
            record.decisionModel = settings.decision.model;
            parsed = parseDecision(decision.text);
            // Only parsed decisions enter the cache; failures stay uncached so
            // the next identical prompt retries the classifier.
            if (parsed !== null) {
              if (decisionCache.size >= DECISION_CACHE_MAX) {
                decisionCache.delete(decisionCache.keys().next().value);
              }
              decisionCache.set(record.prompt, parsed);
            }
          }
          // Fail closed: an unreadable decision keeps the strong model.
          record.route = parsed === null ? 'complex' : parsed.route;
          record.reason = parsed === null ? 'decision unparsed; kept the strong model' : parsed.reason;
          target = record.route === 'simple' ? settings.simple : settings.complex;
        }
        if (!isTarget(target)) {
          throw new Error(record.route === 'simple' ? 'configure the simple model first' : 'configure the complex model first');
        }
        const executionStart = Date.now();
        const answer = await callModel(llm, target, {
          prompt: record.prompt,
          maxTokens: EXECUTION_MAX_TOKENS,
          signal,
        });
        record.executionDurationMs = Date.now() - executionStart;
        record.executorProvider = target.provider;
        record.executorModel = target.model;
        record.answer = answer.text.slice(0, ANSWER_MAX_CHARS);
        record.usage = answer.usage;
        // FrugalGPT-style quality gate: when the cheap model answered, the
        // decision model can judge the draft and escalate to the strong model.
        // The gate only runs when escalation is possible (complex configured),
        // which keeps the invariant: verdict "escalate" implies it happened.
        if (settings.enabled && settings.routeEscalate && record.route === 'simple' && record.answer !== '' && isTarget(settings.complex)) {
          const gateStart = Date.now();
          const gate = await callModel(llm, settings.decision, {
            system: ESCALATE_SYSTEM,
            prompt: composeEscalatePrompt(record.prompt, record.answer),
            maxTokens: REVIEW_MAX_TOKENS,
            signal,
          });
          record.gateDurationMs = Date.now() - gateStart;
          record.gateText = gate.text.slice(0, DECISION_TEXT_MAX_CHARS);
          record.gateUsage = gate.usage;
          const verdict = parseReview(gate.text);
          if (verdict === null) {
            record.gateVerdict = 'pass';
            record.reason = 'quality check unparsed; kept the simple answer';
          } else if (verdict.pass || verdict.feedback === '') {
            record.gateVerdict = 'pass';
            if (!verdict.pass) record.reason = 'quality check failed without specifics; kept the simple answer';
          } else {
            record.gateVerdict = 'escalate';
            record.gateFeedback = verdict.feedback;
            const escalateStart = Date.now();
            const escalatedAnswer = await callModel(llm, settings.complex, {
              prompt: record.prompt,
              maxTokens: EXECUTION_MAX_TOKENS,
              signal,
            });
            record.escalatedDurationMs = Date.now() - escalateStart;
            record.escalated = true;
            record.escalatedProvider = settings.complex.provider;
            record.escalatedModel = settings.complex.model;
            record.answer = escalatedAnswer.text.slice(0, ANSWER_MAX_CHARS);
            record.escalatedUsage = escalatedAnswer.usage;
          }
        }
      }
    } catch (error) {
      record.route = 'error';
      record.error = signal !== undefined && signal.aborted
        ? 'run cancelled'
        : (error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500));
    }
    record.durationMs = Date.now() - startedAt;
    history = [record, ...history].slice(0, MAX_HISTORY);
    saveHistory();
    return record;
  };

  const routes = [
    {
      kind: 'exact',
      path: `${API}/state`,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405, { allow: 'GET' });
          res.end();
          return;
        }
        if (!isSameOrigin(req)) {
          writeResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        const catalog = await collectModels(llm);
        writeResponse(res, 200, {
          settings,
          providers: catalog.providers,
          models: catalog.models,
          history: history.map(summarize),
          stats: stats(),
          llmAvailable: llm !== undefined,
        });
      },
    },
    {
      kind: 'exact',
      path: `${API}/run`,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST' });
          res.end();
          return;
        }
        if (!isSameOrigin(req) || !isJsonBody(req)) {
          writeResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        try {
          const parsed = JSON.parse((await readBody(req)) || '{}');
          const prompt = typeof parsed.prompt === 'string' ? parsed.prompt.trim() : '';
          if (prompt === '') {
            writeResponse(res, 200, { ok: false, error: 'prompt-required' });
            return;
          }
          if (running) {
            writeResponse(res, 200, { ok: false, error: 'run-in-progress' });
            return;
          }
          if (tooManyRuns()) {
            writeResponse(res, 429, { ok: false, error: 'rate-limited' });
            return;
          }
          running = true;
          const controller = new AbortController();
          let settled = false;
          // A peer that disconnects mid-run must not keep spending tokens.
          const onClose = () => { if (!settled) controller.abort(); };
          res.on('close', onClose);
          const timer = setTimeout(() => { if (!settled) controller.abort(); }, RUN_TIMEOUT_MS);
          try {
            runTimestamps.push(Date.now());
            const record = await runCascade(prompt.slice(0, MAX_PROMPT_CHARS), controller.signal);
            settled = true;
            writeResponse(res, 200, { ok: true, run: record, stats: stats() });
          } finally {
            settled = true;
            clearTimeout(timer);
            res.removeListener('close', onClose);
            running = false;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
          writeResponse(res, message === 'payload-too-large' ? 413 : 200, { ok: false, error: message });
        }
      },
    },
    {
      kind: 'exact',
      path: `${API}/settings`,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST' });
          res.end();
          return;
        }
        if (!isSameOrigin(req) || !isJsonBody(req)) {
          writeResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        try {
          const parsed = JSON.parse((await readBody(req)) || '{}');
          // Merge, never replace: a partial or buggy payload must not wipe the
          // models that are already configured. Absent fields keep their
          // current value; present fields are sanitized as usual.
          settings = sanitizeSettings({ ...settings, ...parsed });
          saveSettings();
          writeResponse(res, 200, { ok: true, settings });
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
          writeResponse(res, message === 'payload-too-large' ? 413 : 200, { ok: false, error: message });
        }
      },
    },
    {
      kind: 'exact',
      path: `${API}/run-detail`,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405, { allow: 'GET' });
          res.end();
          return;
        }
        if (!isSameOrigin(req)) {
          writeResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        let id = '';
        try {
          id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
        } catch {
          id = '';
        }
        const run = id === '' ? undefined : history.find((entry) => entry.id === id);
        if (run === undefined) {
          writeResponse(res, 404, { ok: false, error: 'not-found' });
          return;
        }
        writeResponse(res, 200, { ok: true, run });
      },
    },
    {
      kind: 'exact',
      path: `${API}/clear-history`,
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST' });
          res.end();
          return;
        }
        if (!isSameOrigin(req) || !isJsonBody(req)) {
          writeResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        try {
          await readBody(req);
          history = [];
          saveHistory();
          writeResponse(res, 200, { ok: true, stats: stats() });
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
          writeResponse(res, message === 'payload-too-large' ? 413 : 200, { ok: false, error: message });
        }
      },
    },
    {
      kind: 'exact',
      path: `${API}/export-history`,
      handler: async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405, { allow: 'GET' });
          res.end();
          return;
        }
        if (!isSameOrigin(req)) {
          writeResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        writeResponse(res, 200, { ok: true, exportedAt: Date.now(), runs: history });
      },
    },
  ];

  for (const route of routes) {
    ctx.effect(() => ctx.webServer.register(route), `model-cascade: ${route.path}`);
  }
}
