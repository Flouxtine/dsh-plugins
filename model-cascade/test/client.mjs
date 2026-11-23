/**
 * Client-half render smoke test. Loads lib/client.js with a stub module
 * loader and a stub React, exercises every component with realistic and
 * legacy props, and audits the en/zh dictionaries against the t() calls.
 * Run from the plugin root: node test/client.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const rawSource = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

// Leak the component functions to the test without touching the shipped file:
// the injected line runs inside the factory scope just before its return.
const leak = "globalThis.__mcComponents = { CascadePanel, FlowDiagram, PlanFlow, TargetPicker, ResultCard, StatsRow, HistoryList, normalizeSettings };";
const anchor = "return {\n      inject: ['slots', 'locale'],";
assert.ok(rawSource.includes(anchor), 'client factory return anchor not found');
const source = rawSource.replace(anchor, `${leak}\n    ${anchor}`);

// --- stub React: enough hooks for a render pass, elements as plain objects ----
const React = {
  createElement(type, props, ...children) {
    return {
      type,
      props: props === null || props === undefined ? {} : props,
      children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false && child !== true),
    };
  },
  useState(initial) {
    let value = typeof initial === 'function' ? initial() : initial;
    return [value, (next) => { value = typeof next === 'function' ? next(value) : next; }];
  },
  useRef(initial) {
    return { current: initial };
  },
  useEffect() { return undefined; },
};
const h = (type, props, ...children) => React.createElement(type, props, ...children);

// --- load the client module ---------------------------------------------------
let definition = null;
globalThis.window = { __ModuleLoader__: { load(def) { definition = def; } } };
const require = (name) => {
  if (name === 'react') return React;
  throw new Error(`unexpected require: ${name}`);
};
// eslint-disable-next-line no-new-func
new Function('window', 'require', source)(globalThis.window, require);
assert.equal(definition.id, '@local/model-cascade');
const clientModule = definition.factory(require);
// The injected leak runs inside the factory body, so it is only visible now.
const C = globalThis.__mcComponents;
assert.ok(C !== undefined && typeof C.CascadePanel === 'function', 'component leak did not run');

// --- apply with a stub context --------------------------------------------------
const registrations = {};
const ctx = {
  effect: (fn) => fn(),
  locale: {
    register: (ns, dictionaries) => { registrations.locale = { ns, dictionaries }; },
    bind: () => (key, params) => {
      const template = registrations.locale.dictionaries.en[key];
      if (template === undefined) throw new Error(`missing en locale key: ${key}`);
      if (typeof params !== 'object' || params === null) return template;
      return template.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
    },
  },
  slots: {
    inject: (slot, thunk) => { registrations[slot] = thunk(); },
    register: (options, component) => ({ options, component }),
  },
};
clientModule.apply(ctx);
assert.equal(registrations.locale.ns, 'model-cascade');
const { dictionaries } = registrations.locale;
assert.ok(registrations['sidebar.panellist'].component, 'sidebar icon missing');
assert.equal(typeof registrations.main.component, 'function', 'main panel component missing');
assert.equal(registrations.main.options.key, 'model-cascade', 'panel slot key mismatch');

// --- dictionary audit -----------------------------------------------------------
const enKeys = Object.keys(dictionaries.en).sort();
const zhKeys = Object.keys(dictionaries.zh).sort();
assert.deepEqual(zhKeys, enKeys, 'en and zh dictionaries must have identical key sets');

const usedKeys = new Set();
for (const match of rawSource.matchAll(/\bt\('([^']+)'/g)) usedKeys.add(match[1]);
for (const key of usedKeys) {
  assert.ok(dictionaries.en[key] !== undefined, `t('${key}') is used but missing from the dictionaries`);
}

// --- render helper: walk the tree and call every function component --------------
function renderTree(element, t) {
  if (Array.isArray(element)) {
    for (const entry of element) renderTree(entry, t);
    return;
  }
  if (element === null || element === undefined || typeof element !== 'object') return;
  if (typeof element.type === 'function') renderTree(element.type(element.props), t);
  renderTree(element.children, t);
}

const t = ctx.locale.bind('model-cascade');

// --- component matrix: current shapes, plan mode, and legacy records ------------
const baseSettings = {
  enabled: true,
  mode: 'route',
  planReview: false,
  decision: { provider: 'a', model: 'a-big' },
  complex: { provider: 'a', model: 'a-big' },
  simple: { provider: 'b', model: 'b-small' },
  strategy: { provider: 'a', model: 'a-big' },
  executor: { provider: 'b', model: 'b-small' },
};

const routeRun = {
  id: 'r1', createdAt: Date.now(), prompt: 'p', enabled: true, mode: 'route', route: 'simple',
  reason: 'why', decisionText: '{"route":"simple"}', decisionProvider: 'a', decisionModel: 'a-big',
  strategyText: '', strategyProvider: '', strategyModel: '', reviewText: '', reviewVerdict: '',
  reviewFeedback: '', executorProvider: 'b', executorModel: 'b-small', answer: 'ans', revised: false,
  usage: { inputTokens: 1, outputTokens: 2 }, decisionUsage: { inputTokens: 3, outputTokens: 4 },
  strategyUsage: null, reviewUsage: null, revisionUsage: null, durationMs: 1500,
  decisionDurationMs: 400, strategyDurationMs: 0, reviewDurationMs: 0, revisionDurationMs: 0,
  executionDurationMs: 1000, error: '',
};

const planRun = {
  ...routeRun, id: 'r2', mode: 'plan', route: 'plan', reason: '', decisionText: '',
  strategyText: '1. step', strategyProvider: 'a', strategyModel: 'a-big', reviewText: '{"pass":false}',
  reviewVerdict: 'revise', reviewFeedback: 'tighten', revised: true, strategyUsage: { inputTokens: 5, outputTokens: 6 },
  reviewUsage: { inputTokens: 7, outputTokens: 8 }, revisionUsage: { inputTokens: 9, outputTokens: 10 },
  strategyDurationMs: 300, reviewDurationMs: 200, revisionDurationMs: 250,
};

// Records written before plan mode lack every plan/review field.
const legacyRun = {
  id: 'r3', createdAt: Date.now() - 5000, prompt: 'old', enabled: true, route: 'complex',
  reason: '', decisionText: '', decisionProvider: '', decisionModel: '',
  executorProvider: 'a', executorModel: 'a-big', answer: 'old answer', usage: null,
  decisionUsage: null, durationMs: 900, decisionDurationMs: 300, executionDurationMs: 600, error: '',
};

// A plan-mode record whose strategy fields are entirely absent.
const legacyPlanRun = { ...legacyRun, id: 'r5', route: 'plan', mode: 'plan' };

// A route-mode run that went through the quality gate and was escalated.
const gateRun = {
  ...routeRun, id: 'r6', gateText: '{"pass":false}', gateVerdict: 'escalate', gateFeedback: 'missing depth',
  decisionCached: true, escalated: true, escalatedProvider: 'a', escalatedModel: 'a-big',
  gateUsage: { inputTokens: 11, outputTokens: 12 }, escalatedUsage: { inputTokens: 13, outputTokens: 14 },
  gateDurationMs: 150, escalatedDurationMs: 800,
};

// A route-mode run that passed the gate.
const gatePassedRun = { ...routeRun, id: 'r7', gateText: '{"pass":true}', gateVerdict: 'pass', gateUsage: { inputTokens: 11, outputTokens: 12 }, gateDurationMs: 120 };

// The exact white-screen repro: an older host returns settings without the
// mode/planReview/strategy/executor fields; the client flips to plan mode.
const oldHostSettings = { enabled: true, decision: { provider: 'a', model: 'a-big' }, complex: { provider: 'a', model: 'a-big' }, simple: { provider: 'b', model: 'b-small' } };
const flippedToPlan = { ...oldHostSettings, mode: 'plan' };

const errorRun = { ...routeRun, id: 'r4', route: 'error', answer: '', error: 'boom' };

const stats = {
  runs: 4, simple: 1, complex: 1, plan: 1, tokens: 100, decisionTokens: 30,
  avgDurationMs: 1200, simpleShare: 0.5,
};

const runs = [
  { id: 'r1', createdAt: Date.now(), prompt: 'a', route: 'simple', durationMs: 1, error: '' },
  { id: 'r2', createdAt: Date.now(), prompt: 'b', route: 'plan', durationMs: 1, error: '' },
  { id: 'r3', createdAt: Date.now(), prompt: 'c', route: 'error', durationMs: 1, error: '' },
];

const providers = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
const models = { a: [{ id: 'a-big', name: 'Big' }], b: [{ id: 'b-small', name: 'Small' }] };

const cases = [
  ['panel', h(C.CascadePanel, { t })],
  ['flow simple', h(C.FlowDiagram, { t, route: 'simple', settings: baseSettings })],
  ['flow complex', h(C.FlowDiagram, { t, route: 'complex', settings: baseSettings })],
  ['flow null', h(C.FlowDiagram, { t, route: null, settings: baseSettings })],
  ['flow gate', h(C.FlowDiagram, { t, route: 'simple', settings: { ...baseSettings, routeEscalate: true } })],
  ['planflow off', h(C.PlanFlow, { t, settings: baseSettings, active: false })],
  ['planflow review', h(C.PlanFlow, { t, settings: { ...baseSettings, planReview: true }, active: true })],
  ['picker empty', h(C.TargetPicker, { t, id: 'x', label: 'L', value: { provider: '', model: '' }, providers: [], models: {}, onChange: () => {} })],
  ['picker set', h(C.TargetPicker, { t, id: 'x', label: 'L', value: baseSettings.decision, providers, models, onChange: () => {} })],
  ['result route', h(C.ResultCard, { t, run: routeRun })],
  ['result route again', h(C.ResultCard, { t, run: routeRun, onAgain: () => {} })],
  ['result plan revised', h(C.ResultCard, { t, run: planRun })],
  ['result legacy', h(C.ResultCard, { t, run: legacyRun })],
  ['result legacy plan', h(C.ResultCard, { t, run: legacyPlanRun })],
  ['result error', h(C.ResultCard, { t, run: errorRun })],
  ['result gate escalated', h(C.ResultCard, { t, run: gateRun })],
  ['result gate passed', h(C.ResultCard, { t, run: gatePassedRun })],
  ['result gate legacy', h(C.ResultCard, { t, run: { ...legacyRun, id: 'r8', route: 'simple' } })],
  ['stats', h(C.StatsRow, { t, stats })],
  ['history', h(C.HistoryList, { t, runs, selectedId: 'r2', onSelect: () => {} })],
  // Regression for the white screen: undefined values must not crash pickers,
  // and an old-host settings shape flipped to plan mode must still render.
  ['picker undefined', h(C.TargetPicker, { t, id: 'x', label: 'L', value: undefined, providers, models, onChange: () => {} })],
  ['planflow old-host plan', h(C.PlanFlow, { t, settings: flippedToPlan, active: true })],
  ['panel old-host plan', (() => {
    const normalized = C.normalizeSettings(flippedToPlan);
    assert.equal(normalized.mode, 'plan');
    assert.deepEqual(normalized.strategy, { provider: '', model: '' });
    assert.deepEqual(normalized.executor, { provider: '', model: '' });
    assert.equal(normalized.planReview, false);
    return h(C.PlanFlow, { t, settings: { ...normalized, mode: 'plan' }, active: true });
  })()],
];

// normalizeSettings completes any host shape and never trusts field types.
const normalized = C.normalizeSettings(undefined);
assert.deepEqual(normalized, {
  enabled: true, mode: 'route', planReview: false, routeEscalate: false,
  decision: { provider: '', model: '' }, complex: { provider: '', model: '' },
  simple: { provider: '', model: '' }, strategy: { provider: '', model: '' }, executor: { provider: '', model: '' },
});
const messy = C.normalizeSettings({ enabled: 'yes', mode: 'plan', decision: { provider: 1, model: 2 }, strategy: 'bogus' });
assert.equal(messy.enabled, true, 'non-boolean enabled falls back to the default');
assert.equal(messy.mode, 'plan');
assert.deepEqual(messy.decision, { provider: '', model: '' }, 'non-string target fields are rejected');
assert.deepEqual(messy.strategy, { provider: '', model: '' }, 'non-object target is rejected');
assert.equal(messy.routeEscalate, false, 'routeEscalate must default off');
const oldShape = C.normalizeSettings(oldHostSettings);
assert.equal(oldShape.routeEscalate, false, 'older host settings normalize with the gate off');

for (const [name, tree] of cases) {
  try {
    renderTree(tree, t);
  } catch (error) {
    error.message = `[${name}] ${error.message}`;
    throw error;
  }
}

console.log(`OK — client loads, dictionaries match (${enKeys.length} keys), all ${cases.length} render cases pass.`);
