import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const directory = await mkdtemp(join(tmpdir(), 'ar-orchestration-'));
after(() => rm(directory, { force: true, recursive: true }));
const source = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8');
const anchor = 'const HOME = homedir();';
assert.ok(source.includes(anchor), 'test state must be isolated from the user profile');
const isolated = source.replace(anchor, `const HOME = ${JSON.stringify(directory)};`);
const host = await import(`data:text/javascript;base64,${Buffer.from(`${isolated}\nexport { dshTaskOutcome, axonTaskOutcome, spawnDshSession, parseAxonStream, decideAxonTask, advanceChains, readOrchestration, writeOrchestration };`).toString('base64')}`);

const begin = (turn) => ({ type: 'turn/start', data: { turn } });
const end = (turn, kind) => ({ type: 'turn/end', data: { turn, reason: { kind } } });
const message = (text) => ({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } });

test('DSH stays pending until its first turn ends, and ignores later replies', () => {
  assert.equal(host.dshTaskOutcome([message('unrelated')]), null);
  assert.equal(host.dshTaskOutcome([begin(1), message('still streaming')]), null);
  const longReply = 'reply '.repeat(200);
  assert.deepEqual(host.dshTaskOutcome([begin(1), message(longReply), end(1, 'completed'), begin(2), message('other'), end(2, 'completed')]), {
    status: 'done', result: longReply,
  });
});

test('DSH failure stays failed, even with a visible partial reply', () => {
  const partial = { type: 'assistant/attempt', data: { stream: [
    { type: 'text-chunks', texts: ['part', 'ial'] },
    { type: 'reasoning-chunks', texts: ['private'] },
    { type: 'chunk', chunk: { type: 'text-delta', text: '!' } },
  ] } };
  assert.deepEqual(host.dshTaskOutcome([begin(1), partial, end(1, 'aborted')]), {
    status: 'failed', result: 'partial!', error: 'dsh-turn-aborted',
  });
});

test('DSH prompt uses a signal and must actually be admitted', async () => {
  const controller = { create: async () => ({ sessionId: 'session' }), prompt: async (request, signal) => {
    assert.equal(request.sessionId, 'session');
    assert.ok(signal instanceof AbortSignal);
    return { accepted: true };
  } };
  const ctx = { get: () => controller };
  assert.equal(await host.spawnDshSession(ctx, 'hello'), 'session');
  controller.prompt = async () => ({ accepted: false });
  await assert.rejects(host.spawnDshSession(ctx, 'hello'), /not-accepted/);
});

test('Axon approval, HTTP error and unconfirmed completion do not complete a task', () => {
  const response = { status: 200, terminal: true, reply: 'partial', sessionId: 's', runId: 'r', approval: 'tool1' };
  assert.equal(host.axonTaskOutcome({ ...response, sessionStatus: 'pending_approval' }).status, 'waiting');
  assert.equal(host.axonTaskOutcome({ ...response, sessionStatus: 'running' }).status, 'failed');
  assert.equal(host.axonTaskOutcome({ ...response, status: 500, sessionStatus: 'completed' }).status, 'failed');
  assert.equal(host.axonTaskOutcome({ ...response, sessionStatus: 'completed' }).status, 'done');
  assert.equal(host.axonTaskOutcome({ ...response, terminal: false, sessionStatus: 'completed' }).status, 'failed');
});

test('Axon uses the official SSE terminal frame; an error before it still fails', () => {
  const frame = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  const completed = frame('invoke_completed', { session_status: 'completed', task_result: { messages: [
    { role: 'user', contents: [{ type: 'text', text: 'input' }] },
    { role: 'assistant', contents: [{ type: 'text', text: 'final' }] },
  ] } });
  const delta = frame('invoke_response_update', { task_result: { contents: [{ type: 'text', text: 'final' }] } });
  assert.equal(host.parseAxonStream(delta + completed).reply, 'final');
  const failed = host.parseAxonStream(frame('invoke_error', {}) + completed);
  assert.equal(host.axonTaskOutcome({ ...failed, status: 200, sessionStatus: failed.status }).status, 'failed');
  const paused = host.parseAxonStream(frame('invoke_completed', { session_status: 'pending_approval', session_id: 's', run_id: 'r',
    approvals: { a: 'pending', b: 'approved' } }));
  assert.equal(paused.approval, 'a');
});

test('an Axon decision cannot resolve a different approval revision', async () => {
  const response = { status: 200, terminal: true, sessionStatus: 'pending_approval', sessionId: 's', runId: 'r', approval: 'a' };
  const first = host.axonTaskOutcome(response);
  const second = host.axonTaskOutcome(response);
  assert.notEqual(first.decisionNonce, second.decisionNonce);
  host.writeOrchestration({ tasks: [{ ...second, id: 'task', runtimeId: 'axon' }], chains: [], automations: [] });
  await assert.rejects(host.decideAxonTask({}, 'task', first.decisionNonce, true), /decision-unavailable/);
});

test('handoff uses the pinned steps, preserves long text, and does not repeat within the same tick', async () => {
  const result = 'result '.repeat(600);
  const finished = { id: 'first', origin: 'chain', status: 'done', chainId: 'deleted-chain', chainRunId: 'run', stepIndex: 0,
    result, input: '{prev}', remainingSteps: [{ runtimeId: 'dsh', prompt: 'input={input}; result={prev}' }] };
  const writes = [];
  const controller = { create: async () => ({ sessionId: 'second' }), prompt: async ({ content }) => {
    writes.push(content[0].text);
    return { accepted: true };
  } };
  host.writeOrchestration({ tasks: [finished], chains: [], automations: [] });
  host.advanceChains({ get: () => controller });
  host.advanceChains({ get: () => controller });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, [`input={prev}; result=${result}`]);
  assert.deepEqual(host.readOrchestration().tasks.map((task) => task.stepIndex), [1, 0]);
});

test('empty handoff fails once, and failed or paused steps never dispatch successors', () => {
  const base = { origin: 'chain', stepIndex: 0, result: '', remainingSteps: [{ runtimeId: 'dsh', prompt: '{prev}' }] };
  const tasks = ['done', 'failed', 'waiting'].map((status) => ({ ...base, status, id: status, chainRunId: status }));
  host.writeOrchestration({ tasks, chains: [], automations: [] });
  const ctx = { get: () => assert.fail('no successor may dispatch') };
  host.advanceChains(ctx);
  host.advanceChains(ctx);
  const rows = host.readOrchestration().tasks;
  assert.deepEqual(rows.map(({ status }) => status), ['failed', 'failed', 'waiting']);
  assert.equal(rows[0].error, 'chain-empty-result');
});
