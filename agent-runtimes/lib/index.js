/**
 * Host half of the Agent Runtimes bundle.
 *
 * Watches the mainstream agent runtimes installed on this machine — WorkBuddy,
 * CodeBuddy CN, Codex/Codex++ and Cursor — plus DeepSeek Harness itself, and
 * serves one live snapshot to the Client console. Approval reminders come from
 * each runtime's own pending-review state; this plugin observes and never
 * takes over another runtime's approval flow.
 *
 * Everything here is a derived cache: the plugin only reads files, processes
 * and its own DSH services. It never writes to another application's state.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HOME = homedir();
const API = '/api/agent-runtimes';
const POLL_MS = 3000;
const HEARTBEAT_MS = 3 * 60 * 1000;
const SESSION_ACTIVE_MS = 10 * 60 * 1000;
const APPROVAL_WINDOW_MS = 48 * 60 * 60 * 1000;
// An Axon run that paused on `pending_approval` stays in the panel only while
// it is fresh; Axon has no separate resolved record, so a stale waiting row
// would otherwise linger as a phantom approval forever.
const AXON_APPROVAL_WINDOW_MS = 24 * 60 * 60 * 1000;
const LIVE_FILE_MS = 2 * 60 * 1000;
const SQLITE_BUSY_MS = 2000;
const TAIL_BYTES = 512 * 1024;
const PGREP = '/usr/bin/pgrep';
const SQLITE = '/usr/bin/sqlite3';
const OPEN = '/usr/bin/open';
const DATA_DIR = process.env.DSH_HOME || join(HOME, '.dsh');
const SETTINGS_PATH = join(DATA_DIR, 'agent-runtimes-settings.json');
const DECISION_TIMEOUT_MS = 5 * 60 * 1000;
const RECENT_ACTIVITY_MS = 10 * 60 * 1000;
const TODO_ACTIVE_MS = 30 * 60 * 1000;
const STATUS_DEBOUNCE_MS = 30 * 1000;
const ACCESSIBILITY_PROBE_MS = 5 * 60 * 1000;

/**
 * External agent apps expose no approval API, so the console drives their
 * prompt through macOS UI scripting. Each target names the app plus the button
 * labels (and a keystroke fallback) its approval prompt uses.
 */
const EXTERNAL_APPROVAL_TARGETS = {
  workbuddy: {
    app: 'WorkBuddy',
    allow: ['允许', '允许一次', 'Allow', 'Allow Once', '继续', 'Continue', '是', 'Yes'],
    reject: ['拒绝', 'Reject', '否', 'No', '取消', 'Cancel'],
  },
  codebuddy: {
    app: 'CodeBuddy CN',
    allow: ['允许', '允许一次', 'Allow', 'Allow Once', '继续', 'Continue', '是', 'Yes'],
    reject: ['拒绝', 'Reject', '否', 'No', '取消', 'Cancel'],
  },
  cursor: {
    app: 'Cursor',
    allow: ['Allow', 'Allow Once', 'Yes', 'Continue', '允许', '继续'],
    reject: ['Reject', 'No', 'Cancel', '拒绝', '取消'],
  },
  codex: {
    app: 'Codex++',
    allow: ['Allow', 'Allow Once', 'Yes', '允许'],
    reject: ['Reject', 'No', '拒绝'],
  },
};

/**
 * Type a task into another app's prompt and submit it. The local agent apps
 * expose no task API, so this is the only channel they offer.
 */
function buildDispatchScript(target, task) {
  const escaped = String(task)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, '\\n');
  return [
    `tell application "${target.app}" to activate`,
    'delay 0.8',
    'tell application "System Events"',
    '  set frontmost of (first process whose frontmost is true) to true',
    '  delay 0.3',
    `  keystroke "${escaped}"`,
    '  delay 0.2',
    '  key code 36',
    'end tell',
  ].join('\n');
}

function buildApprovalScript(target, allow) {
  const labels = (allow ? target.allow : target.reject).map((label) => `"${label}"`).join(', ');
  const key = allow ? 'y' : 'n';
  return [
    `tell application "${target.app}" to activate`,
    'delay 0.6',
    'tell application "System Events"',
    '  set frontmost of (first process whose frontmost is true) to true',
    '  delay 0.3',
    '  set proc to (first process whose frontmost is true)',
    '  set clicked to false',
    '  try',
    `    click (first button of window 1 of proc whose name is in {${labels}})`,
    '    set clicked to true',
    '  end try',
    '  if not clicked then',
    '    try',
    `      click (first button of sheet 1 of window 1 of proc whose name is in {${labels}})`,
    '      set clicked to true',
    '    end try',
    '  end if',
    '  if not clicked then',
    `    keystroke "${key}"`,
    '  end if',
    'end tell',
  ].join('\n');
}

let accessibilityAvailable;
let accessibilityCheckedAt = 0;

/** Whether macOS lets this process read another app's UI elements. */
async function probeAccessibility(now) {
  if (accessibilityAvailable !== undefined && now - accessibilityCheckedAt < ACCESSIBILITY_PROBE_MS) return accessibilityAvailable;
  try {
    const { stdout } = await execFileAsync(
      '/usr/bin/osascript',
      ['-e', [
        'tell application "System Events"',
        '  set proc to (first process whose frontmost is true)',
        '  try',
        '    get name of every window of proc',
        '    return "ok"',
        '  on error',
        '    return "denied"',
        '  end try',
        'end tell',
      ].join('\n')],
      { timeout: 8000 },
    );
    accessibilityAvailable = String(stdout || '').includes('ok');
  } catch {
    accessibilityAvailable = false;
  }
  accessibilityCheckedAt = now;
  return accessibilityAvailable;
}

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

function pathExists(path) {
  try {
    return existsSync(path);
  } catch {
    return false;
  }
}

function writeText(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
}

/** A short, single-line label for a piece of text. */
function shortTitle(text, limit = 48) {
  const line = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
  if (line === '') return '';
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function readJsonFile(path) {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readJsonLines(path) {
  const out = [];
  for (const line of readText(path).split('\n')) {
    const text = line.trim();
    if (text === '') continue;
    try {
      const parsed = JSON.parse(text);
      if (parsed !== null && typeof parsed === 'object') out.push(parsed);
    } catch {
      // A partially written last line is normal for an append-only log.
    }
  }
  return out;
}

function listDir(path) {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

function mtimeMs(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

/** Show the user's home directory as `~` in the console. */
function shortenPath(path) {
  if (typeof path !== 'string' || path === '') return '';
  if (path === HOME) return '~';
  if (path.startsWith(`${HOME}/`)) return `~/${path.slice(HOME.length + 1)}`;
  return path;
}

/** Last lines of a growing file, without reading the whole thing. */
function readTailLines(path, maxLines) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    if (size === 0) return [];
    const chunk = Math.min(size, TAIL_BYTES);
    const offset = Math.max(0, size - chunk);
    const buffer = Buffer.alloc(chunk);
    readSync(fd, buffer, 0, chunk, offset);
    const lines = buffer.toString('utf8').split('\n');
    // Only a read that started mid-file can begin with a partial record.
    if (offset > 0 && lines.length > 1) lines.shift();
    return lines.slice(-maxLines);
  } catch {
    return [];
  } finally {
    try {
      if (fd !== undefined) closeSync(fd);
    } catch {
      // Already closed.
    }
  }
}

/** `pgrep -f` presence check; a non-zero exit simply means "not running". */
async function isRunning(pattern) {
  try {
    await execFileAsync(PGREP, ['-f', pattern], { timeout: 2500 });
    return true;
  } catch {
    return false;
  }
}

async function runCommand(argv) {
  try {
    await execFileAsync(argv[0], argv.slice(1), { timeout: 8000 });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
}

/* ------------------------------------------------------------------ */
/* SQLite (node:sqlite with a sqlite3 CLI fallback)                    */
/* ------------------------------------------------------------------ */

let sqliteModule; // undefined = not attempted, null = unavailable

async function loadSqlite() {
  if (sqliteModule !== undefined) return sqliteModule;
  try {
    sqliteModule = await import('node:sqlite');
  } catch {
    sqliteModule = null;
  }
  return sqliteModule;
}

/** Memoised SQLite read: the app rewrites the DB only when its state changes. */
const sqliteCache = new Map();

async function cachedQuerySqlite(path, sql) {
  const stamp = mtimeMs(path);
  const cached = sqliteCache.get(path);
  if (cached !== undefined && cached.stamp === stamp) return cached.rows;
  const rows = await querySqlite(path, sql);
  sqliteCache.set(path, { stamp, rows });
  if (sqliteCache.size > 16) sqliteCache.delete(sqliteCache.keys().next().value);
  return rows;
}

async function querySqlite(path, sql) {
  const sqlite = await loadSqlite();
  if (sqlite !== null) {
    let db;
    try {
      db = new sqlite.DatabaseSync(path, { readOnly: true });
      db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_MS}`);
      return db.prepare(sql).all();
    } catch {
      // Fall through to the CLI reader.
    } finally {
      try {
        if (db !== undefined) db.close();
      } catch {
        // Already closed.
      }
    }
  }
  const { stdout } = await execFileAsync(
    SQLITE,
    ['-json', `-cmd`, `PRAGMA busy_timeout=${SQLITE_BUSY_MS}`, path, sql],
    { timeout: 10000, maxBuffer: 32 * 1024 * 1024 },
  );
  return JSON.parse(stdout || '[]');
}

/* ------------------------------------------------------------------ */
/* runtime collectors                                                  */
/* ------------------------------------------------------------------ */

function absentRuntime(id, name) {
  return {
    id,
    name,
    installed: false,
    running: false,
    status: 'absent',
    active: null,
    sessions: [],
    approvals: [],
    extra: {},
  };
}

function normalizeRows(rows, map) {
  const out = [];
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue;
    const mapped = map(row);
    if (mapped) out.push(mapped);
  }
  return out;
}

/* --------------------------- WorkBuddy ----------------------------- */

function workbuddyPaths() {
  const dir = join(HOME, '.workbuddy');
  return {
    app: '/Applications/WorkBuddy.app',
    dir,
    db: join(dir, 'workbuddy.db'),
    sessions: join(dir, 'sessions'),
  };
}

async function collectWorkBuddy() {
  const paths = workbuddyPaths();
  const installed = pathExists(paths.app) || pathExists(paths.dir);
  if (!installed) return absentRuntime('workbuddy', 'WorkBuddy');

  const now = Date.now();
  const running = await isRunning('/Applications/WorkBuddy.app');

  // One heartbeat file per live window; the newest one is the active session.
  const heartbeats = [];
  for (const file of listDir(paths.sessions)) {
    if (!file.endsWith('.json')) continue;
    const parsed = readJsonFile(join(paths.sessions, file));
    if (parsed !== null) heartbeats.push(parsed);
  }
  heartbeats.sort((a, b) => (b.lastHeartbeat || b.updatedAt || 0) - (a.lastHeartbeat || a.updatedAt || 0));
  const heartbeat = heartbeats[0] || null;
  const heartbeatFresh = heartbeat !== null
    && now - (heartbeat.lastHeartbeat || heartbeat.updatedAt || 0) < HEARTBEAT_MS;

  let sessions = [];
  let automations = [];
  let usage = [];
  if (pathExists(paths.db)) {
    try {
      sessions = await querySqlite(paths.db, [
        'SELECT id, title, status, model, cwd, updated_at, last_activity_at, permission_mode, unread',
        'FROM sessions WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 40',
      ].join(' '));
    } catch {
      sessions = [];
    }
    try {
      automations = await querySqlite(paths.db, [
        'SELECT thread_id, thread_title, status, updated_at, created_at',
        'FROM automation_runs ORDER BY updated_at DESC LIMIT 40',
      ].join(' '));
    } catch {
      automations = [];
    }
    try {
      usage = await querySqlite(paths.db, 'SELECT session_id, used, size, updated_at, credit_json FROM session_usage');
    } catch {
      usage = [];
    }
  }

  // credit_json accumulates one entry per billable request (id → credits), so
  // a session's spend is the sum of its values. The row's updated_at is when
  // the last request landed, which drives the day and week rollups; the quota
  // itself lives on the account server, so the panel can only report the
  // spend, never the balance.
  const usageById = new Map();
  let creditToday = 0;
  let creditWeek = 0;
  let creditTotal = 0;
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const dayStartMs = midnight.getTime();
  const weekStartMs = now - 7 * 24 * 60 * 60 * 1000;
  for (const row of usage) {
    if (typeof row.session_id !== 'string' || typeof row.used !== 'number') continue;
    let credits = 0;
    if (typeof row.credit_json === 'string' && row.credit_json !== '') {
      try {
        const parsed = JSON.parse(row.credit_json);
        if (parsed !== null && typeof parsed === 'object') {
          for (const value of Object.values(parsed)) {
            if (typeof value === 'number' && value > 0) credits += value;
          }
        }
      } catch {
        credits = 0;
      }
    }
    const usageAt = typeof row.updated_at === 'number' ? row.updated_at : 0;
    usageById.set(row.session_id, {
      tokens: row.used,
      context: typeof row.size === 'number' ? row.size : 0,
      credits,
    });
    creditTotal += credits;
    if (usageAt >= dayStartMs) creditToday += credits;
    if (usageAt >= weekStartMs) creditWeek += credits;
  }

  const rows = normalizeRows(sessions, (row) => ({
    sessionId: typeof row.id === 'string' ? row.id : '',
    title: typeof row.title === 'string' && row.title !== '' ? row.title : (typeof row.id === 'string' ? row.id : 'Session'),
    status: typeof row.status === 'string' ? row.status : 'unknown',
    model: typeof row.model === 'string' ? row.model : '',
    cwd: typeof row.cwd === 'string' ? row.cwd : '',
    updatedAt: typeof row.updated_at === 'number' ? row.updated_at : 0,
    lastActivityAt: typeof row.last_activity_at === 'number' ? row.last_activity_at : 0,
    permissionMode: typeof row.permission_mode === 'string' ? row.permission_mode : '',
    unread: Boolean(row.unread),
    tokens: (typeof row.id === 'string' ? usageById.get(row.id) : undefined)?.tokens || 0,
    context: (typeof row.id === 'string' ? usageById.get(row.id) : undefined)?.context || 0,
    credits: Math.round(((typeof row.id === 'string' ? usageById.get(row.id) : undefined)?.credits || 0) * 100) / 100,
    kind: 'session',
  })).filter((row) => row.sessionId !== '');

  // Only a session the app itself calls active counts as the current one; a
  // recently finished session must not be presented as "now".
  const active = rows.find((row) => row.status === 'working')
    || rows.find((row) => row.unread)
    || null;

  // WorkBuddy flags a session `unread` when the agent has stopped and is
  // waiting on the user to read the result or answer a question. That is the
  // app's own "needs you" signal — its status enum is active/working/completed/
  // error/archived and has no `pending`, so the unread flag is the only reliable
  // reminder that a decision is owed.
  const pendingSessions = rows.filter((row) => row.unread
    && now - (row.updatedAt || 0) < APPROVAL_WINDOW_MS);
  const pendingApprovals = pendingSessions.map((row) => ({
    id: `session:${row.sessionId}`,
    tool: 'question',
    reason: row.title,
    since: row.updatedAt || 0,
    sessionId: row.sessionId,
  }));

  const approvals = [
    ...pendingApprovals,
    ...normalizeRows(
      automations.filter((row) => row.status === 'PENDING_REVIEW'
        && now - (typeof row.updated_at === 'number' ? row.updated_at : 0) < APPROVAL_WINDOW_MS),
      (row) => ({
        id: `automation:${row.thread_id}`,
        tool: 'automation review',
        reason: typeof row.thread_title === 'string' && row.thread_title !== ''
          ? row.thread_title
          : 'Background automation waiting for review',
        since: typeof row.updated_at === 'number' ? row.updated_at : (typeof row.created_at === 'number' ? row.created_at : 0),
        sessionId: typeof row.thread_id === 'string' ? row.thread_id : '',
      }),
    ).filter((row) => row.id !== 'automation:undefined'),
  ];

  const sessionActive = active !== null
    && active.status === 'working'
    && now - (active.lastActivityAt || active.updatedAt || 0) < SESSION_ACTIVE_MS;
  const status = pendingSessions.length > 0
    ? 'waiting'
    : (heartbeatFresh || sessionActive)
      ? 'running'
      : (active !== null && active.status === 'error' ? 'error' : (running ? 'idle' : 'stopped'));

  const extra = heartbeat !== null
    ? { heartbeatAt: heartbeat.lastHeartbeat || heartbeat.updatedAt || 0, pid: heartbeat.pid }
    : {};
  if (creditTotal > 0) {
    extra.creditUse = {
      today: Math.round(creditToday * 100) / 100,
      week: Math.round(creditWeek * 100) / 100,
      total: Math.round(creditTotal * 100) / 100,
    };
  }

  return {
    id: 'workbuddy',
    name: 'WorkBuddy',
    installed: true,
    running,
    status,
    active,
    sessions: rows.slice(0, 12),
    approvals,
    extra,
  };
}

/* --------------------------- CodeBuddy ----------------------------- */

function codeBuddyPaths() {
  const dir = join(HOME, 'Library', 'Application Support', 'CodeBuddy CN');
  const globals = join(dir, 'User', 'globalStorage');
  const extension = join(globals, 'tencent-cloud.coding-copilot');
  return {
    app: '/Applications/CodeBuddy CN.app',
    dir,
    globalState: join(globals, 'state.vscdb'),
    genie: join(extension, 'genie-history'),
    queue: join(extension, 'message-queue'),
    edits: join(extension, 'edit-sessions'),
    todos: join(extension, 'todos'),
    logs: join(dir, 'logs'),
  };
}

/**
 * Tool approvals CodeBuddy currently owes the user, read from its extension
 * log. The extension appends a `pendingDialogToolIds changed:` line whenever a
 * conversation's set of tools awaiting confirmation changes — non-empty `ids`
 * means a decision is owed, an empty `[]` means it was resolved. That line is
 * the only place this approval state reaches disk; the live decision itself
 * lives in the webview.
 *
 * The log grows by roughly a thousand lines per hour per window while agents
 * run, so no fixed tail is long enough: an approval that waits a few hours
 * would scroll out and the panel would drop it exactly when the user has
 * forgotten it. The parsed state is therefore kept across polls and each poll
 * reads only the bytes appended since the previous one, remembered by offset.
 * A file that shrank rotated, so reading restarts from the top of the fresh
 * file with the parsed state kept as the base.
 *
 * The state is per window (a conversation is bound to the window it opened in),
 * so every window of the newest launch keeps its own cache entry; caches of an
 * older launch are dropped because that launch's dialogs are gone with it.
 */
const codeBuddyLogCaches = new Map();

function codeBuddyPendingApprovals(paths) {
  const launchDirs = listDir(paths.logs)
    .filter((name) => /^\d{8}T\d{6}$/.test(name))
    .sort();
  const launchDir = launchDirs[launchDirs.length - 1];
  if (launchDir === undefined) return [];

  const windowRoot = join(paths.logs, launchDir);
  for (const cached of [...codeBuddyLogCaches.keys()]) {
    if (!cached.startsWith(`${windowRoot}/`)) codeBuddyLogCaches.delete(cached);
  }

  const now = Date.now();
  const approvals = [];
  for (const windowDir of listDir(windowRoot)) {
    if (!windowDir.startsWith('window')) continue;
    const logDir = join(windowRoot, windowDir, 'exthost', 'Tencent-Cloud.coding-copilot');
    for (const file of listDir(logDir)) {
      // Only the live log; the rotated `*.N.log` files are earlier generations
      // whose approvals were already decided before this launch.
      if (file !== '腾讯云代码助手.log') continue;
      const logPath = join(logDir, file);
      let cache = codeBuddyLogCaches.get(logPath);
      if (cache === undefined) {
        cache = {
          offset: 0,
          pending: new Map(),
          tools: new Map(),
          commands: new Map(),
          sinceById: new Map(),
        };
        codeBuddyLogCaches.set(logPath, cache);
      }
      for (const line of readNewLogLines(logPath, cache)) {
        parseCodeBuddyLogLine(line, cache);
      }
      for (const [conversationId, ids] of cache.pending) {
        for (const callId of ids) {
          const since = cache.sinceById.get(callId) || now;
          // A dialog dismissed without a logged resolution must not linger as
          // a phantom reminder forever; CodeBuddy re-asks on the next launch.
          if (now - since > APPROVAL_WINDOW_MS) continue;
          approvals.push({
            conversationId,
            callId,
            tool: cache.tools.get(callId) || 'tool approval',
            command: cache.commands.get(callId) || '',
            since,
          });
        }
      }
    }
  }
  return approvals;
}

/**
 * Log lines appended since the previous call, tracked by byte offset in
 * `cache`. A partial trailing line is left unread and picked up next time,
 * so a line is never parsed mid-write.
 */
function readNewLogLines(path, cache) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const size = fstatSync(fd).size;
    if (size < cache.offset) cache.offset = 0;
    if (size === cache.offset) return [];
    const chunk = Buffer.alloc(size - cache.offset);
    readSync(fd, chunk, 0, chunk.length, cache.offset);
    const text = chunk.toString('utf8');
    const lastNewline = text.lastIndexOf('\n');
    if (lastNewline === -1) return [];
    cache.offset += lastNewline + 1;
    return text.slice(0, lastNewline).split('\n');
  } catch {
    return [];
  } finally {
    try {
      if (fd !== undefined) closeSync(fd);
    } catch {
      // A closed descriptor is all this best-effort read needs.
    }
  }
}

/** Fold one log line into a window's parsed approval state. */
function parseCodeBuddyLogLine(line, cache) {
  let match = line.match(/请求用户确认: (\S+) - ([^-]+?) -/);
  if (match !== null) {
    cache.tools.set(match[1], match[2].trim());
    pruneLogCacheMap(cache.tools, cache.sinceById);
    return;
  }
  match = line.match(/参数解析完成: (\S+) - 参数: command - 值: (.+)$/);
  if (match !== null) {
    // Long values are logged as `<string length=N> <preview>`; the length
    // marker is log noise, the preview is the readable part.
    const value = match[2].replace(/^<string length=\d+>\s*/, '').trim();
    cache.commands.set(match[1], value);
    pruneLogCacheMap(cache.commands, cache.sinceById);
    return;
  }
  match = line.match(/pendingDialogToolIds changed: conversationId=(\S+?), ids=\[([^\]]*)\]/);
  if (match === null) return;
  const conversationId = match[1];
  const ids = match[2].trim() === '' ? [] : match[2].split(',').map((id) => id.trim()).filter((id) => id !== '');
  const previous = cache.pending.get(conversationId) || [];
  cache.pending.set(conversationId, ids);
  // Line head is `YYYY-MM-DD HH:MM:SS.mmm` in local time — the moment the
  // wait started, which is worth reporting exactly instead of the poll time.
  const stamp = line.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  const since = stamp !== null
    ? new Date(Number(stamp[1]), Number(stamp[2]) - 1, Number(stamp[3]), Number(stamp[4]), Number(stamp[5]), Number(stamp[6])).getTime()
    : Date.now();
  for (const id of ids) cache.sinceById.set(id, since);
  // A resolved call never comes back, so its lookup entries can go.
  for (const id of previous) {
    if (ids.includes(id)) continue;
    cache.sinceById.delete(id);
  }
  pruneLogCacheMap(cache.sinceById, cache.sinceById);
}

/**
 * Keep a parsed-state map bounded: entries for auto-approved calls would
 * otherwise pile up for the life of the host. Calls still pending are always
 * kept; `keep` is the pending set.
 */
function pruneLogCacheMap(map, keep) {
  for (const key of map.keys()) {
    if (map.size <= 256) break;
    if (keep.has(key)) continue;
    map.delete(key);
  }
}

/** The extension names workspace history directories with base64url(path). */
function decodeWorkspaceName(name) {
  try {
    let text = name;
    // Trailing underscores stand in for base64 padding.
    const padding = text.length - text.replace(/_+$/, '').length;
    if (padding > 0) text = `${text.slice(0, text.length - padding)}${'='.repeat(padding)}`;
    text = text.replace(/-/g, '+').replace(/_/g, '/');
    text += '='.repeat((4 - (text.length % 4)) % 4);
    const decoded = Buffer.from(text, 'base64').toString('utf8');
    return decoded.startsWith('/') ? decoded : '';
  } catch {
    return '';
  }
}

async function collectCodeBuddy() {
  const paths = codeBuddyPaths();
  const installed = pathExists(paths.app) || pathExists(paths.dir);
  if (!installed) return absentRuntime('codebuddy', 'CodeBuddy CN');

  const now = Date.now();
  const running = await isRunning('/Applications/CodeBuddy CN.app');
  const conversations = new Map();

  const touch = (id, patch) => {
    if (typeof id !== 'string' || id === '') return;
    let entry = conversations.get(id);
    if (entry === undefined) {
      entry = { id, cwd: '', updatedAt: 0, model: '', items: [] };
      conversations.set(id, entry);
    }
    if (patch === undefined) return;
    if (typeof patch.cwd === 'string' && patch.cwd !== '') entry.cwd = patch.cwd;
    if (typeof patch.updatedAt === 'number' && patch.updatedAt > entry.updatedAt) entry.updatedAt = patch.updatedAt;
    if (typeof patch.model === 'string' && patch.model !== '') entry.model = patch.model;
    if (Array.isArray(patch.items) && patch.items.length > 0) entry.items = patch.items;
  };

  // genie-history/<base64url workspace>/current.json maps a workspace to its
  // most recent conversation id.
  for (const workspaceKey of listDir(paths.genie)) {
    const current = readJsonFile(join(paths.genie, workspaceKey, 'current.json'));
    if (current === null || typeof current.conversationId !== 'string') continue;
    touch(current.conversationId, {
      cwd: decodeWorkspaceName(workspaceKey),
      updatedAt: Date.parse(current.lastUpdated || '') || 0,
    });
  }

  // message-queue/<hash>.json carries each live conversation's runtime state
  // and its queued user messages.
  for (const file of listDir(paths.queue)) {
    if (!file.endsWith('.json')) continue;
    const parsed = readJsonFile(join(paths.queue, file));
    const map = parsed !== null && parsed.conversations !== null && parsed.conversations !== undefined
      && typeof parsed.conversations === 'object' ? parsed.conversations : null;
    if (map === null) continue;
    for (const id of Object.keys(map)) {
      const row = map[id];
      if (row === null || typeof row !== 'object') continue;
      const items = Array.isArray(row.items) ? row.items : [];
      const last = items.length > 0 ? items[items.length - 1] : null;
      touch(id, {
        updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
        model: last !== null && typeof last.modelId === 'string' ? last.modelId : '',
        items,
      });
    }
  }

  // edit-sessions/<conversationId>.json is rewritten whenever the agent edits
  // a file, so its mtime is the freshest activity signal.
  for (const file of listDir(paths.edits)) {
    if (!file.endsWith('.json')) continue;
    const id = file.slice(0, -'.json'.length);
    if (id === '') continue;
    touch(id, { updatedAt: mtimeMs(join(paths.edits, file)) });
  }

  // todos/<conversationId>.json is the agent's own task list; an in_progress
  // entry is the most stable "this agent is working" signal CodeBuddy exposes.
  const todosById = new Map();
  for (const id of conversations.keys()) {
    const parsed = readJsonFile(join(paths.todos, `${id}.json`));
    const list = parsed !== null && Array.isArray(parsed.todos) ? parsed.todos : [];
    if (list.length === 0) continue;
    let done = 0;
    let inProgress = 0;
    for (const item of list) {
      if (item.status === 'completed') done += 1;
      else if (item.status === 'in_progress') inProgress += 1;
    }
    todosById.set(id, {
      done,
      total: list.length,
      inProgress,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    });
  }

  const sessions = [];
  for (const entry of conversations.values()) {
    const todo = todosById.get(entry.id) || null;
    const updatedAt = Math.max(entry.updatedAt, todo !== null ? todo.updatedAt : 0);
    const lastItem = entry.items.length > 0 ? entry.items[entry.items.length - 1] : null;
    const preview = lastItem !== null && typeof lastItem.previewText === 'string' ? lastItem.previewText.trim() : '';
    const placeholder = entry.cwd !== '' ? entry.cwd.split('/').pop() : `Conversation ${entry.id.slice(0, 8)}`;
    const rawTitle = preview !== '' ? preview : placeholder;
    const workingOnTodos = todo !== null && todo.inProgress > 0 && now - todo.updatedAt < TODO_ACTIVE_MS;
    const recentlyActive = updatedAt > 0 && now - updatedAt < RECENT_ACTIVITY_MS;
    sessions.push({
      sessionId: entry.id,
      title: rawTitle.length > 80 ? `${rawTitle.slice(0, 77)}\u2026` : rawTitle,
      status: (workingOnTodos || recentlyActive) ? 'running' : 'idle',
      model: entry.model,
      cwd: entry.cwd,
      updatedAt,
      lastActivityAt: updatedAt,
      permissionMode: '',
      unread: false,
      tokens: 0,
      context: 0,
      kind: 'conversation',
      progress: todo !== null ? { done: todo.done, total: todo.total } : null,
    });
  }

  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  const activeSession = sessions[0] || null;
  const runningCount = sessions.filter((row) => row.status === 'running').length;

  // The chat mode (Agent / Plan / Ask) is the closest thing CodeBuddy exposes
  // to a configured route.
  let mode = '';
  if (pathExists(paths.globalState)) {
    try {
      const rows = await cachedQuerySqlite(paths.globalState, "SELECT value FROM ItemTable WHERE key = 'CodeBuddy.settings'");
      if (rows.length > 0 && typeof rows[0].value === 'string') {
        const settings = JSON.parse(rows[0].value);
        const chat = settings !== null && typeof settings === 'object' ? settings.chat : null;
        if (chat !== null && typeof chat === 'object' && typeof chat.defaultMode === 'string') mode = chat.defaultMode;
      }
    } catch {
      mode = '';
    }
  }

  // Each pending confirmation is a distinct tool call, so the id carries the
// call as well as the conversation — two waiting tools in one conversation are
// two approvals, not one.
const pendingApprovals = codeBuddyPendingApprovals(paths).map((pending) => ({
  id: `codebuddy:${pending.conversationId}:${pending.callId}`,
  tool: pending.tool,
  reason: pending.command !== '' ? pending.command : pending.tool,
  since: pending.since,
  sessionId: pending.conversationId,
}));

return {
    id: 'codebuddy',
    name: 'CodeBuddy CN',
    installed: true,
    running,
    status: running ? (runningCount > 0 ? 'running' : 'idle') : 'stopped',
    active: activeSession,
    sessions: sessions.slice(0, 12),
    approvals: pendingApprovals,
    extra: { source: 'storage', mode, conversations: sessions.length },
  };
}

/* ----------------------------- Codex ------------------------------- */

function codexPaths() {
  const dir = join(HOME, '.codex');
  return {
    app: '/Applications/Codex.app',
    appPlus: '/Applications/Codex++.app',
    dir,
    index: join(dir, 'session_index.jsonl'),
    sessions: join(dir, 'sessions'),
  };
}

let codexRolloutIndex = { at: 0, map: new Map() };

function codexRolloutFile(sessionsDir, sessionId) {
  const now = Date.now();
  if (now - codexRolloutIndex.at > 60000) {
    const map = new Map();
    for (const year of listDir(sessionsDir)) {
      for (const month of listDir(join(sessionsDir, year))) {
        for (const day of listDir(join(sessionsDir, year, month))) {
          const dir = join(sessionsDir, year, month, day);
          for (const file of listDir(dir)) {
            if (!file.endsWith('.jsonl')) continue;
            const match = file.match(/rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/);
            if (match !== null) map.set(match[1], join(dir, file));
          }
        }
      }
    }
    codexRolloutIndex = { at: now, map };
  }
  return codexRolloutIndex.map.get(sessionId) || null;
}

function analyzeRollout(lines) {
  let lastEvent = '';
  let turnContext = null;
  let totalTokens = 0;
  const itemTail = [];
  for (const line of lines) {
    if (line.trim() === '') continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (parsed.type === 'turn_context' && parsed.payload !== null && typeof parsed.payload === 'object') {
      turnContext = parsed.payload;
      continue;
    }
    if (parsed.type === 'event_msg' && parsed.payload !== null && typeof parsed.payload === 'object') {
      if (typeof parsed.payload.type === 'string') lastEvent = parsed.payload.type;
      if (parsed.payload.type === 'token_count') {
        const usage = parsed.payload.info && parsed.payload.info.total_token_usage;
        if (usage !== null && typeof usage === 'object' && typeof usage.total_tokens === 'number') {
          totalTokens = usage.total_tokens;
        }
      }
      continue;
    }
    if (parsed.type === 'response_item' && parsed.payload !== null && typeof parsed.payload === 'object') {
      const kind = parsed.payload.type;
      if (kind === 'function_call' || kind === 'custom_tool_call') itemTail.push('call');
      else if (kind === 'function_call_output' || kind === 'custom_tool_call_output') itemTail.push('output');
      else itemTail.push('other');
      if (itemTail.length > 10) itemTail.shift();
    }
  }
  const pendingTool = itemTail.length > 0 && itemTail[itemTail.length - 1] === 'call';
  const done = lastEvent === 'task_complete';
  return {
    lastEvent,
    turnContext,
    pendingTool,
    totalTokens,
    status: done ? 'idle' : (pendingTool || lastEvent === 'task_started' ? 'running' : 'idle'),
  };
}

async function collectCodex() {
  const paths = codexPaths();
  const installed = pathExists(paths.dir) || pathExists(paths.appPlus) || pathExists(paths.app);
  if (!installed) return absentRuntime('codex', 'Codex++');

  const running = (await isRunning('/Applications/Codex++'))
    || (await isRunning('/Applications/Codex.app'))
    || (await isRunning('codex app-server'));

  const threads = readJsonLines(paths.index).sort((a, b) => {
    const left = Date.parse(a.updated_at || '') || 0;
    const right = Date.parse(b.updated_at || '') || 0;
    return right - left;
  });

  const now = Date.now();
  const sessions = [];
  const approvals = [];
  let active = null;

  for (const thread of threads.slice(0, 8)) {
    if (typeof thread.id !== 'string' || thread.id === '') continue;
    const updatedAt = Date.parse(thread.updated_at || '') || 0;
    const file = codexRolloutFile(paths.sessions, thread.id);
    if (file === null) continue;
    const analysis = analyzeRollout(readTailLines(file, 500));
    const context = analysis.turnContext || {};
    const fileFresh = mtimeMs(file) > 0 && now - mtimeMs(file) < LIVE_FILE_MS;
    const row = {
      sessionId: thread.id,
      title: typeof thread.thread_name === 'string' && thread.thread_name !== '' ? thread.thread_name : thread.id,
      status: analysis.status === 'running' && fileFresh ? 'running' : 'idle',
      model: typeof context.model === 'string' ? context.model : '',
      cwd: typeof context.cwd === 'string' ? context.cwd : '',
      updatedAt,
      lastActivityAt: mtimeMs(file),
      permissionMode: typeof context.approval_policy === 'string' ? context.approval_policy : '',
      unread: false,
      tokens: analysis.totalTokens,
      context: 0,
      kind: 'thread',
    };
    sessions.push(row);
    if (active === null && (row.status === 'running' || (row.lastActivityAt > 0 && now - row.lastActivityAt < LIVE_FILE_MS))) {
      active = row;
    }
    // A function call with no output after it means the turn is waiting on the
    // user; with an approval policy that asks, that is an approval reminder.
    if (analysis.pendingTool && analysis.status === 'running' && fileFresh
      && row.permissionMode !== '' && row.permissionMode !== 'never') {
      approvals.push({
        id: `codex:${row.sessionId}`,
        tool: 'tool approval',
        reason: row.title,
        since: row.lastActivityAt || row.updatedAt || now,
        sessionId: row.sessionId,
      });
    }
  }

  if (active === null && sessions.length > 0) active = sessions[0];
  const status = active !== null && active.status === 'running' ? 'running' : (running ? 'idle' : 'stopped');

  return {
    id: 'codex',
    name: 'Codex++',
    installed: true,
    running,
    status,
    active,
    sessions: sessions.slice(0, 12),
    approvals,
    extra: { approvalPolicy: active !== null ? active.permissionMode : '' },
  };
}

/* ----------------------------- Cursor ------------------------------ */

function cursorPaths() {
  const dir = join(HOME, 'Library', 'Application Support', 'Cursor');
  return {
    app: '/Applications/Cursor.app',
    dir,
    state: join(dir, 'User', 'globalStorage', 'state.vscdb'),
    search: join(dir, 'User', 'globalStorage', 'conversation-search.db'),
  };
}

async function collectCursor() {
  const paths = cursorPaths();
  const installed = pathExists(paths.app) || pathExists(paths.dir);
  if (!installed) return absentRuntime('cursor', 'Cursor');

  const now = Date.now();
  const running = await isRunning('/Applications/Cursor.app');

  let titles = new Map();
  if (pathExists(paths.search)) {
    try {
      const rows = await querySqlite(paths.search, 'SELECT id, title FROM conversations WHERE is_archived = 0');
      for (const row of rows) {
        if (typeof row.id === 'string' && typeof row.title === 'string' && row.title !== '') titles.set(row.id, row.title);
      }
    } catch {
      titles = new Map();
    }
  }

  let sessions = [];
  if (pathExists(paths.state)) {
    try {
      const rows = await querySqlite(paths.state, [
        'SELECT composerId, workspaceId, lastUpdatedAt, isArchived, isSubagent, value',
        'FROM composerHeaders ORDER BY lastUpdatedAt DESC LIMIT 60',
      ].join(' '));
      sessions = normalizeRows(rows, (row) => {
        if (typeof row.composerId !== 'string' || row.composerId === '' || row.composerId === 'empty-state-draft') return null;
        let value = null;
        if (typeof row.value === 'string' && row.value !== '') {
          try {
            value = JSON.parse(row.value);
          } catch {
            value = null;
          }
        }
        const isDraft = value !== null && value.isDraft === true;
        if (isDraft) return null;
        const id = row.composerId;
        return {
          sessionId: id,
          title: titles.get(id) || `Conversation ${id.slice(0, 8)}`,
          status: value !== null && value.hasBlockingPendingActions === true ? 'waiting' : 'idle',
          model: '',
          cwd: typeof row.workspaceId === 'string' ? row.workspaceId : '',
          updatedAt: typeof row.lastUpdatedAt === 'number' ? row.lastUpdatedAt : 0,
          lastActivityAt: typeof row.lastUpdatedAt === 'number' ? row.lastUpdatedAt : 0,
          permissionMode: value !== null && value.unifiedMode === 'agent' ? 'agent' : '',
          unread: false,
          kind: 'composer',
          pendingActions: value !== null && value.hasBlockingPendingActions === true,
        };
      }).filter((row) => row.sessionId !== '');
    } catch {
      sessions = [];
    }
  }

  const active = sessions[0] || null;
  const approvals = sessions
    .filter((row) => row.pendingActions === true)
    .map((row) => ({
      id: `cursor:${row.sessionId}`,
      tool: 'pending action',
      reason: row.title,
      since: row.updatedAt || now,
      sessionId: row.sessionId,
    }));

  const status = active !== null && active.status === 'waiting'
    ? 'waiting'
    : (active !== null && now - active.updatedAt < LIVE_FILE_MS ? 'running' : (running ? 'idle' : 'stopped'));

  return {
    id: 'cursor',
    name: 'Cursor',
    installed: true,
    running,
    status,
    active,
    sessions: sessions.slice(0, 12),
    approvals,
    extra: {},
  };
}

/* ------------------------------ DSH -------------------------------- */

async function collectDsh(ctx) {
  let sessions = [];
  try {
    const all = ctx.sessions && typeof ctx.sessions.list === 'function' ? ctx.sessions.list() : [];
    sessions = all.map((session) => {
      const id = session.id;
      const header = session.header;
      let lastEventTime = 0;
      let running = false;
      let openTurnFlag = false;
      try {
        const events = session.ownEvents();
        if (events.length > 0) lastEventTime = events[events.length - 1].time || 0;
      } catch {
        // Fall back to the creation time.
      }
      try {
        if (ctx.agents && typeof ctx.agents.turnBoundaryOf === 'function') {
          const boundary = ctx.agents.turnBoundaryOf(session);
          const openTurn = boundary.openTurnStartSeq !== null && boundary.openTurnStartSeq !== undefined;
          const openStep = boundary.lastStepBoundary !== null
            && boundary.lastStepBoundary !== undefined
            && boundary.lastStepBoundary.kind === 'start';
          running = openTurn || openStep;
          openTurnFlag = running;
        }
      } catch {
        // A session without a readable turn boundary counts as idle.
      }
      const seq = typeof session.seq === 'number' ? session.seq : 0;
      const createdAt = header && typeof header.createdAt === 'number' ? header.createdAt : 0;
      return {
        sessionId: id,
        title: '',
        status: running ? 'running' : 'idle',
        model: '',
        cwd: header && typeof header.cwd === 'string' ? header.cwd : '',
        updatedAt: Math.max(lastEventTime, createdAt),
        lastActivityAt: lastEventTime,
        permissionMode: '',
        unread: false,
        tokens: 0,
        context: 0,
        kind: 'session',
        parentSession: header && typeof header.parentSession === 'string' ? header.parentSession : '',
        agentPreset: header && typeof header.agentPreset === 'string' ? header.agentPreset : '',
        blank: seq <= 0,
        openTurn: openTurnFlag,
        pending: [],
      };
    });
  } catch {
    sessions = [];
  }

  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  const visible = sessions.filter((row) => row.blank !== true);
  const shown = visible.slice(0, 12);

  // `sessionController.state` is the authoritative passive state. Its
  // `running` flag only holds while the loop is between steps, so it is used to
  // *clear* an open turn, never to open one: the turn boundary is the stable
  // "this agent has work" signal.
  const controller = typeof ctx.get === 'function' ? ctx.get('sessionController') : undefined;
  if (controller !== undefined && typeof controller.state === 'function') {
    const signal = new AbortController().signal;
    for (const row of shown) {
      try {
        const state = await controller.state({ sessionId: row.sessionId }, signal);
        if (state !== null && typeof state === 'object') {
          const pending = Array.isArray(state.pendingInput) ? state.pendingInput : [];
          for (const kind of pending) {
            if ((kind === 'approval' || kind === 'question') && !row.pending.includes(kind)) row.pending.push(kind);
          }
          if (pending.length > 0) {
            row.status = 'waiting';
          } else if (state.running === true) {
            row.status = 'running';
          } else if (row.status === 'running' && state.running === false && !row.openTurn) {
            row.status = 'idle';
          }
        }
      } catch {
        // Keep the turn-boundary fallback for this session.
      }
    }
  }

  const approvals = [];
  for (const row of shown) {
    for (const kind of row.pending) {
      approvals.push({
        id: `dsh:${row.sessionId}:${kind}`,
        tool: kind,
        reason: row.cwd !== '' ? row.cwd.split('/').pop() : '',
        since: row.updatedAt,
        sessionId: row.sessionId,
      });
    }
  }

  const active = visible[0] || sessions[0] || null;
  const runningCount = visible.filter((row) => row.status === 'running').length;

  return {
    id: 'dsh',
    name: 'DeepSeek Harness',
    installed: true,
    running: true,
    status: runningCount > 0 ? 'running' : 'idle',
    active,
    sessions: shown,
    approvals,
    extra: { runningCount, sessionCount: visible.length, self: true },
  };
}

/* ------------------------------------------------------------------ */
/* snapshot                                                            */
/* ------------------------------------------------------------------ */

/* ----------------------------- Orca -------------------------------- */

function orcaPaths() {
  const dir = join(HOME, 'Library', 'Application Support', 'orca');
  return {
    dir,
    app: '/Applications/Orca.app',
    usage: join(dir, 'orca-usage-readings.json'),
    worktrees: join(dir, 'orca-usage-worktree-history.json'),
    stats: join(dir, 'orca-stats.json'),
    terminals: join(dir, 'terminal-history'),
  };
}

/* Terminal-history dirs are URL-encoded `${worktreeId}::${path}@@${terminal}`;
   companion hex-named dirs carry a meta.json naming the same worktree. A
   worktree is live while any of its terminal files was just written. */
function orcaTerminalActivity(paths) {
  const perWorktree = new Map();
  for (const entry of listDir(paths.terminals)) {
    const dirPath = join(paths.terminals, entry);
    const meta = readJsonFile(join(dirPath, 'meta.json'));
    let worktreeId = null;
    if (meta !== null && typeof meta.worktreeId === 'string') {
      worktreeId = meta.worktreeId;
    } else {
      try {
        const decoded = decodeURIComponent(entry);
        const cut = decoded.indexOf('::');
        if (cut > 0) worktreeId = decoded.slice(0, cut);
      } catch {
        // A malformed name simply has no owning worktree.
      }
    }
    if (worktreeId === null) continue;
    let last = mtimeMs(dirPath);
    for (const file of listDir(dirPath)) {
      const fileMs = mtimeMs(join(dirPath, file));
      if (fileMs > last) last = fileMs;
    }
    const current = perWorktree.get(worktreeId) || { last: 0, terminals: 0 };
    perWorktree.set(worktreeId, {
      last: Math.max(current.last, last),
      terminals: current.terminals + 1,
    });
  }
  return perWorktree;
}

/* Keys are `profile|provider|workspace|feature`; points are
   `[unixSeconds, used, windowEndUnixSeconds]`. Orca itself never labels the
   numbers beyond the feature name, so neither do we. */
function orcaUsage(paths) {
  const parsed = readJsonFile(paths.usage);
  if (parsed === null || parsed.series === null || typeof parsed.series !== 'object') return [];
  const out = [];
  for (const [key, series] of Object.entries(parsed.series)) {
    const parts = key.split('|');
    if (parts.length < 4 || series === null || typeof series !== 'object' || !Array.isArray(series.points) || series.points.length === 0) continue;
    const latest = series.points[series.points.length - 1];
    // A zero reading carries no signal; the freshest non-zero feature first.
    if (!Array.isArray(latest) || typeof latest[1] !== 'number' || latest[1] === 0) continue;
    out.push({
      provider: parts[1],
      feature: parts[3],
      used: latest[1],
      resetAt: typeof latest[2] === 'number' ? latest[2] * 1000 : 0,
    });
  }
  return out.sort((a, b) => b.used - a.used);
}

async function collectOrca() {
  const paths = orcaPaths();
  const installed = pathExists(paths.dir) || pathExists(paths.app);
  if (!installed) return absentRuntime('orca', 'Orca');

  const now = Date.now();
  // The desktop app can be closed while its daemon keeps serving terminals,
  // so the daemon — not the app — is what "running" means here.
  const running = await isRunning('orca/daemon');

  const perWorktree = orcaTerminalActivity(paths);
  let terminals = 0;
  for (const info of perWorktree.values()) terminals += info.terminals;

  const history = readJsonFile(paths.worktrees);
  const entries = history !== null && Array.isArray(history.worktrees) ? history.worktrees : [];
  const rows = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || entry[0] === '') continue;
    const key = entry[0];
    const cut = key.indexOf('::');
    const id = cut > 0 ? key.slice(0, cut) : key;
    const cwd = cut > 0 ? key.slice(cut + 2) : '';
    const info = perWorktree.get(id);
    const last = info !== undefined ? info.last : 0;
    const name = typeof entry[1] === 'string' && entry[1] !== ''
      ? entry[1]
      : (cwd.split('/').pop() || 'worktree');
    rows.push({
      sessionId: key,
      title: name,
      status: last > 0 && now - last < LIVE_FILE_MS ? 'running' : 'idle',
      model: '',
      cwd,
      updatedAt: last,
      lastActivityAt: last,
      permissionMode: '',
      unread: false,
      tokens: 0,
      context: 0,
      credits: 0,
      kind: 'worktree',
    });
  }
  rows.sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));

  const active = rows.find((row) => row.status === 'running') || null;
  const stats = readJsonFile(paths.stats);
  const extra = { usage: orcaUsage(paths), terminals };
  if (stats !== null && stats.aggregates !== null && typeof stats.aggregates === 'object'
    && typeof stats.aggregates.totalAgentsSpawned === 'number') {
    extra.agentsSpawned = stats.aggregates.totalAgentsSpawned;
  }

  return {
    id: 'orca',
    name: 'Orca',
    installed: true,
    running,
    status: active !== null ? 'running' : (running ? 'idle' : 'stopped'),
    active,
    sessions: rows.slice(0, 12),
    approvals: [],
    extra,
  };
}

/* ----------------------------- Alma -------------------------------- */

function almaPaths() {
  const dir = join(HOME, 'Library', 'Application Support', 'alma');
  return {
    dir,
    app: '/Applications/Alma.app',
    db: join(dir, 'chat_threads.db'),
  };
}

async function collectAlma() {
  const paths = almaPaths();
  // The data directory outlives the app bundle (an update can remove the
  // bundle for minutes), so either one counts as installed.
  const installed = pathExists(paths.dir) || pathExists(paths.app);
  if (!installed) return absentRuntime('alma', 'Alma');

  const running = await isRunning('Alma.app');

  let threads = [];
  if (pathExists(paths.db)) {
    try {
      threads = await querySqlite(paths.db, [
        'SELECT id, title, model, is_generating, updated_at FROM chat_threads',
        'ORDER BY updated_at DESC LIMIT 12',
      ].join(' '));
    } catch {
      threads = [];
    }
  }

  const rows = normalizeRows(threads, (row) => ({
    sessionId: typeof row.id === 'string' ? row.id : '',
    title: typeof row.title === 'string' && row.title !== '' ? row.title : 'Thread',
    status: row.is_generating === 1 || row.is_generating === true ? 'running' : 'idle',
    model: typeof row.model === 'string' ? row.model : '',
    cwd: '',
    updatedAt: Date.parse(typeof row.updated_at === 'string' ? row.updated_at : '') || 0,
    lastActivityAt: Date.parse(typeof row.updated_at === 'string' ? row.updated_at : '') || 0,
    permissionMode: '',
    unread: false,
    tokens: 0,
    context: 0,
    credits: 0,
    kind: 'thread',
  })).filter((row) => row.sessionId !== '');

  const active = rows.find((row) => row.status === 'running') || null;

  return {
    id: 'alma',
    name: 'Alma',
    installed: true,
    running,
    status: active !== null ? 'running' : (running ? 'idle' : 'stopped'),
    active,
    sessions: rows,
    approvals: [],
    extra: {},
  };
}

/* ------------------------ Orchestration ----------------------------- */

const ORCH_FILE = 'agent-runtimes-orchestration.json';
const ORCH_TASK_CAP = 60;
const ORCH_PROMPT_MAX = 4000;
const ORCH_RESULT_MAX = 64000;
const ORCH_CHAIN_PROMPT_MAX = ORCH_RESULT_MAX + ORCH_PROMPT_MAX * 2;
// Chains hand each step's output to the next, so only channels that report a
// result take part: the UI-scripting targets submit a task but never hear
// back, and a silent step would stall the whole chain.
const CHAIN_RUNTIMES = ['dsh', 'axon'];

let orchSeq = 0;

/** Monotonic id, unique enough for a single machine's task log. */
function orchId(prefix) {
  orchSeq += 1;
  return `${prefix}${Date.now().toString(36)}${orchSeq.toString(36)}`;
}

function orchPath() {
  return join(HOME, '.dsh', ORCH_FILE);
}

function readOrchestration() {
  const parsed = readJsonFile(orchPath());
  if (parsed === null || typeof parsed !== 'object') return { tasks: [], chains: [], automations: [] };
  return {
    tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
    chains: Array.isArray(parsed.chains) ? parsed.chains : [],
    automations: Array.isArray(parsed.automations) ? parsed.automations : [],
  };
}

function writeOrchestration(state) {
  try {
    mkdirSync(dirname(orchPath()), { recursive: true });
    writeFileSync(orchPath(), JSON.stringify(state, null, 2));
  } catch {
    // An unwritable home only means the deck forgets tasks on restart.
  }
}

/** Merge one task's fields by id so slow dispatches never clobber peers. */
function updateTask(taskId, patch) {
  const state = readOrchestration();
  const task = state.tasks.find((row) => row.id === taskId);
  if (task === undefined) return;
  Object.assign(task, patch);
  writeOrchestration(state);
}

/** {input} is the chain's original ask; {prev} is the last step's output. */
function fillTemplate(template, vars) {
  return String(template || '').replace(/\{(input|prev)\}/g, (_, key) => vars[key] ?? '');
}

function normalizeChainRow(input) {
  if (input === null || typeof input !== 'object') return null;
  const steps = [];
  const raw = Array.isArray(input.steps) ? input.steps.slice(0, 8) : [];
  for (const step of raw) {
    if (step === null || typeof step !== 'object') continue;
    const runtimeId = typeof step.runtimeId === 'string' ? step.runtimeId : '';
    const prompt = typeof step.prompt === 'string' ? step.prompt.trim() : '';
    if (runtimeId === '' || prompt === '') continue;
    steps.push({ runtimeId, prompt: prompt.slice(0, ORCH_PROMPT_MAX) });
  }
  if (steps.length === 0) return null;
  return {
    id: typeof input.id === 'string' && input.id !== '' ? input.id : orchId('ch'),
    name: (typeof input.name === 'string' && input.name.trim() !== '' ? input.name.trim() : 'Chain').slice(0, 80),
    steps,
  };
}

function normalizeAutomationRow(input, existing) {
  if (input === null || typeof input !== 'object') return null;
  const minutes = Math.round(Number(input.intervalMinutes));
  if (!Number.isFinite(minutes) || minutes < 1) return null;
  const row = {
    id: typeof input.id === 'string' && input.id !== '' ? input.id : orchId('a'),
    name: (typeof input.name === 'string' && input.name.trim() !== '' ? input.name.trim() : 'Automation').slice(0, 80),
    intervalMinutes: minutes,
    enabled: input.enabled === true,
    lastRunAt: existing !== undefined && typeof existing.lastRunAt === 'number' ? existing.lastRunAt : 0,
  };
  if (typeof input.chainId === 'string' && input.chainId !== '') {
    row.chainId = input.chainId;
    row.input = typeof input.input === 'string' ? input.input.slice(0, ORCH_PROMPT_MAX) : '';
    return row;
  }
  const runtimeId = typeof input.runtimeId === 'string' ? input.runtimeId : '';
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (runtimeId === '' || prompt === '') return null;
  row.runtimeId = runtimeId;
  row.prompt = prompt.slice(0, ORCH_PROMPT_MAX);
  return row;
}

/** Spawn a Harness session and hand it the prompt; the task stays `running`. */
async function spawnDshSession(ctx, prompt) {
  const controller = ctx.get('sessionController');
  if (controller === undefined || typeof controller.create !== 'function' || typeof controller.prompt !== 'function') {
    throw new Error('session-controller-unavailable');
  }
  const created = await controller.create({});
  const sessionId = created !== null && typeof created === 'object' && typeof created.sessionId === 'string' ? created.sessionId : '';
  if (sessionId === '') throw new Error('session-create-failed');
  const receipt = await controller.prompt({
    requestId: orchId('r'),
    sessionId,
    mode: 'queue',
    content: [{ type: 'text', text: prompt }],
  }, new AbortController().signal);
  if (receipt?.accepted !== true) throw new Error('session-prompt-not-accepted');
  return sessionId;
}

/**
 * Run one task through its runtime's channel and return the status patch.
 * Harness spawns a tracked session; Axon answers synchronously; the local
 * agent apps are driven by UI scripting, which submits blind.
 */
async function dispatchTaskInto(ctx, task) {
  if (task.runtimeId === 'dsh') {
    const sessionId = await spawnDshSession(ctx, task.prompt);
    return { status: 'running', sessionId };
  }
  if (task.runtimeId === 'axon') {
    const result = await axonInvoke(ctx, { task: task.prompt, mode: 'new', trackSession: false });
    return axonTaskOutcome(result);
  }
  const target = EXTERNAL_APPROVAL_TARGETS[task.runtimeId];
  if (target !== undefined) {
    if (accessibilityAvailable !== true) throw new Error('accessibility-denied');
    await execFileAsync('/usr/bin/osascript', ['-e', buildDispatchScript(target, task.prompt)], { timeout: 30000 });
    return { status: 'sent', finishedAt: Date.now() };
  }
  throw new Error('unsupported-runtime');
}

function axonTaskOutcome(response, previous = '') {
  const now = Date.now();
  const result = (response.reply || '').slice(0, ORCH_RESULT_MAX);
  if (response.status < 200 || response.status >= 300) {
    return { status: 'failed', error: `axon-http-${response.status}`, finishedAt: now };
  }
  if (response.failure) return { status: 'failed', result, sessionId: response.sessionId, error: response.failure, finishedAt: now };
  if (response.terminal && response.sessionStatus === 'completed') return { status: 'done', result, sessionId: response.sessionId, finishedAt: now };
  if (response.terminal && response.sessionStatus === 'pending_approval' && response.sessionId && response.runId && response.approval) {
    return { status: 'waiting', result: result || previous, sessionId: response.sessionId, runId: response.runId,
      approval: response.approval, decisionNonce: randomUUID() };
  }
  return { status: 'failed', result, sessionId: response.sessionId, error: 'axon-completion-not-confirmed', finishedAt: now };
}

function isActiveTask(task) {
  return ['pending', 'running', 'waiting'].includes(task.status);
}

function isWaitingHandoff(task, state) {
  if (!task.chainRunId || task.status !== 'done') return false;
  const steps = task.remainingSteps ?? state.chains.find((chain) => chain.id === task.chainId)?.steps.slice(task.stepIndex + 1);
  return !!steps?.length && !state.tasks.some((row) => row.chainRunId === task.chainRunId && row.stepIndex > task.stepIndex);
}

function canDecideAxon(task) {
  return task.runtimeId === 'axon' && task.status === 'waiting' && !!task.runId && !!task.approval && !!task.decisionNonce;
}

const axonDecisionInFlight = new Set();

async function decideAxonTask(ctx, id, nonce, allow) {
  const task = readOrchestration().tasks.find((row) => row.id === id);
  if (!task || !canDecideAxon(task) || task.decisionNonce !== nonce || typeof allow !== 'boolean' || axonDecisionInFlight.has(id)) {
    throw new Error('axon-decision-unavailable');
  }
  const ids = task.approval.split(',').map((part) => part.trim()).filter(Boolean);
  if (ids.length === 0) throw new Error('axon-decision-unavailable');
  axonDecisionInFlight.add(id);
  try {
    const response = await axonInvoke(ctx, {
      mode: 'continue', sessionId: task.sessionId, runId: task.runId, trackSession: false,
      approved: Object.fromEntries(ids.map((key) => [key, allow])),
    });
    if (response.status < 200 || response.status >= 300) throw new Error(`axon-http-${response.status}`);
    if (!response.terminal && !response.failure) throw new Error('axon-decision-not-confirmed');
    const outcome = axonTaskOutcome({ ...response, sessionId: response.sessionId || task.sessionId }, task.result);
    const rejected = !allow || task.approvalRejected === true;
    if (rejected && outcome.status !== 'waiting') {
      updateTask(id, { ...outcome, status: 'failed', error: response.failure || 'axon-approval-rejected', finishedAt: Date.now() });
    } else updateTask(id, { ...outcome, approvalRejected: rejected });
  } finally {
    axonDecisionInFlight.delete(id);
  }
}

function startTask(ctx, runtimeId, prompt, origin, meta = {}) {
  const state = readOrchestration();
  const text = String(prompt);
  if (!CHAIN_RUNTIMES.includes(runtimeId) && !Object.hasOwn(EXTERNAL_APPROVAL_TARGETS, runtimeId)) throw new Error('unsupported-runtime');
  if (state.tasks.filter(isActiveTask).length >= ORCH_TASK_CAP) throw new Error('task-capacity-reached');
  if (text.trim() === '') throw new Error('missing-prompt');
  if (text.length > (origin === 'chain' ? ORCH_CHAIN_PROMPT_MAX : ORCH_PROMPT_MAX)) throw new Error('prompt-too-long');
  const task = {
    id: orchId('t'),
    seq: Date.now(),
    runtimeId,
    prompt: text,
    origin,
    chainRunId: typeof meta.chainRunId === 'string' ? meta.chainRunId : '',
    chainId: typeof meta.chainId === 'string' ? meta.chainId : '',
    stepIndex: typeof meta.stepIndex === 'number' ? meta.stepIndex : -1,
    chainName: meta.chainName,
    stepCount: meta.remainingSteps === undefined ? undefined : meta.stepIndex + 1 + meta.remainingSteps.length,
    remainingSteps: meta.remainingSteps,
    input: typeof meta.input === 'string' ? meta.input.slice(0, ORCH_PROMPT_MAX) : '',
    status: 'pending',
    sessionId: '',
    result: '',
    error: '',
    createdAt: Date.now(),
    startedAt: 0,
    finishedAt: 0,
  };
  state.tasks.unshift(task);
  let historical = 0;
  state.tasks = state.tasks.filter((row) => isActiveTask(row) || isWaitingHandoff(row, state) || historical++ < ORCH_TASK_CAP);
  writeOrchestration(state);
  void executeTask(ctx, task.id);
  return task;
}

async function executeTask(ctx, taskId) {
  const state = readOrchestration();
  const task = state.tasks.find((row) => row.id === taskId);
  if (task === undefined) return;
  updateTask(taskId, { status: 'running', startedAt: Date.now() });
  try {
    const patch = await dispatchTaskInto(ctx, task);
    updateTask(taskId, patch);
  } catch (error) {
    updateTask(taskId, {
      status: 'failed',
      error: error && error.message ? error.message : String(error),
      finishedAt: Date.now(),
    });
  }
}

function runChain(ctx, chainId, input) {
  const state = readOrchestration();
  const chain = state.chains.find((row) => row.id === chainId);
  if (chain === undefined) return { ok: false, error: 'unknown-chain' };
  if (!Array.isArray(chain.steps) || chain.steps.length === 0) return { ok: false, error: 'empty-chain' };
  for (const step of chain.steps) {
    if (CHAIN_RUNTIMES.indexOf(step.runtimeId) === -1) return { ok: false, error: 'chain-step-unsupported' };
  }
  const chainRunId = orchId('c');
  const first = chain.steps[0];
  input = input.slice(0, ORCH_PROMPT_MAX);
  try {
    startTask(ctx, first.runtimeId, fillTemplate(first.prompt, { input, prev: input }), 'chain', {
      chainRunId, chainId: chain.id, chainName: chain.name, stepIndex: 0, input, remainingSteps: chain.steps.slice(1),
    });
  } catch (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, chainRunId };
}

/**
 * One poll pass over the deck: after a step finishes, its chain's next step
 * goes out with the finished step's result as {prev}.
 */
function advanceChains(ctx) {
  const state = readOrchestration();
  if (state.tasks.length === 0) return;
  const latest = new Map();
  for (const task of state.tasks) {
    if (task.origin !== 'chain' || task.chainRunId === '') continue;
    const current = latest.get(task.chainRunId);
    if (current === undefined || task.stepIndex > current.stepIndex) latest.set(task.chainRunId, task);
  }
  for (const task of latest.values()) {
    if (task.status !== 'done' || task.handoffError) continue;
    const chain = state.chains.find((row) => row.id === task.chainId);
    const [next, ...remainingSteps] = task.remainingSteps ?? chain?.steps.slice(task.stepIndex + 1) ?? [];
    if (next === undefined) continue;
    const input = task.input ?? '';
    try {
      // A requested handoff must not silently substitute an empty reply.
      if (next.prompt.includes('{prev}') && !task.result?.trim()) throw new Error('chain-empty-result');
      startTask(ctx, next.runtimeId, fillTemplate(next.prompt, { input, prev: task.result }), 'chain', {
        chainRunId: task.chainRunId, chainId: task.chainId, chainName: task.chainName ?? chain?.name,
        stepIndex: task.stepIndex + 1, input, remainingSteps,
      });
    } catch (error) {
      updateTask(task.id, { handoffError: true, status: 'failed', error: error.message });
    }
  }
}

/**
 * The deck's result preview follows the subagent seam's canonical rule: the
 * last non-empty assistant message wins, else the accumulated stream text.
 * Only text blocks carry preview text; tool calls do not.
 */
function dshTaskReply(events) {
  let messageText = '';
  let streamText = '';
  for (const event of events) {
    if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') continue;
    const data = event.data !== null && typeof event.data === 'object' ? event.data : null;
    if (event.type === 'assistant/message' && data !== null && data.message !== null && typeof data.message === 'object') {
      const content = Array.isArray(data.message.content) ? data.message.content : [];
      const text = content
        .filter((block) => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text)
        .join('');
      if (text !== '') messageText = text;
    }
    if (data !== null && Array.isArray(data.stream)) {
      for (const piece of data.stream) {
        if (piece?.type === 'text-chunks' && Array.isArray(piece.texts)) streamText += piece.texts.join('');
        else if (piece?.type === 'chunk' && piece.chunk?.type === 'text-delta') streamText += piece.chunk.text;
      }
    }
  }
  return messageText !== '' ? messageText : streamText;
}

/** The task owns the first turn of its freshly created Session, not later chat turns. */
function dshTaskOutcome(events) {
  const start = events.findIndex((event) => event.type === 'turn/start');
  if (start === -1) return null;
  const turn = events[start].data.turn;
  const end = events.findIndex((event, index) => index > start && event.type === 'turn/end' && event.data.turn === turn);
  if (end === -1) return null;
  const reason = events[end].data.reason;
  const result = dshTaskReply(events.slice(start + 1, end)).slice(0, ORCH_RESULT_MAX);
  return reason?.kind === 'completed'
    ? { status: 'done', result }
    : { status: 'failed', result, error: reason?.error?.message || `dsh-turn-${reason?.kind ?? 'unknown'}` };
}

function settleDshTasks(ctx) {
  const state = readOrchestration();
  const pending = state.tasks.filter((task) => task.runtimeId === 'dsh'
    && task.status === 'running'
    && typeof task.sessionId === 'string'
    && task.sessionId !== '');
  if (pending.length === 0) return;
  let sessions = [];
  try {
    sessions = ctx.sessions && typeof ctx.sessions.list === 'function' ? ctx.sessions.list() : [];
  } catch {
    return;
  }
  const byId = new Map(sessions.map((session) => [session.id, session]));
  for (const task of pending) {
    const session = byId.get(task.sessionId);
    if (session === undefined) continue;
    let outcome;
    try {
      outcome = dshTaskOutcome(session.ownEvents());
    } catch {
      continue;
    }
    if (outcome !== null) updateTask(task.id, { ...outcome, finishedAt: Date.now() });
  }
}

/** Interval-scheduled dispatches, checked on every snapshot poll. */
function runDueAutomations(ctx) {
  const state = readOrchestration();
  const now = Date.now();
  const fires = [];
  for (const automation of state.automations) {
    if (automation.enabled !== true) continue;
    const minutes = Number(automation.intervalMinutes);
    if (!Number.isFinite(minutes) || minutes < 1) continue;
    if (now - (automation.lastRunAt || 0) < minutes * 60000) continue;
    automation.lastRunAt = now;
    // Dispatching re-reads and rewrites the store, so the schedule lands
    // first; otherwise this stale copy would erase the task it just created.
    fires.push(typeof automation.chainId === 'string' && automation.chainId !== ''
      ? () => runChain(ctx, automation.chainId, typeof automation.input === 'string' ? automation.input : '')
      : () => { void startTask(ctx, automation.runtimeId, automation.prompt, 'automation', {}); });
  }
  if (fires.length === 0) return;
  writeOrchestration(state);
  for (const fire of fires) {
    try { fire(); } catch { /* A stale schedule must not stop snapshot polling. */ }
  }
}

const COLLECTORS = [
  { id: 'workbuddy', name: 'WorkBuddy', app: '/Applications/WorkBuddy.app', collect: () => collectWorkBuddy() },
  { id: 'codebuddy', name: 'CodeBuddy CN', app: '/Applications/CodeBuddy CN.app', collect: () => collectCodeBuddy() },
  { id: 'codex', name: 'Codex++', app: '/Applications/Codex++.app', collect: () => collectCodex() },
  { id: 'cursor', name: 'Cursor', app: '/Applications/Cursor.app', collect: () => collectCursor() },
  { id: 'dsh', name: 'DeepSeek Harness', app: '', collect: (ctx) => collectDsh(ctx) },
  { id: 'axon', name: 'Axon', app: '', collect: (ctx) => collectAxon(ctx) },
  { id: 'orca', name: 'Orca', app: '/Applications/Orca.app', collect: () => collectOrca() },
  { id: 'alma', name: 'Alma', app: '/Applications/Alma.app', collect: () => collectAlma() },
];

async function collectSnapshot(ctx) {
  const now = Date.now();
  const runtimes = [];
  for (const entry of COLLECTORS) {
    try {
      runtimes.push(await entry.collect(ctx));
    } catch (error) {
      runtimes.push({
        id: entry.id,
        name: entry.name,
        installed: true,
        running: false,
        status: 'error',
        active: null,
        sessions: [],
        approvals: [],
        extra: { error: error && error.message ? error.message : String(error) },
      });
    }
  }

  const approvals = [];
  for (const runtime of runtimes) {
    if (runtime.active !== null && typeof runtime.active === 'object') {
      runtime.active = { ...runtime.active, cwd: shortenPath(runtime.active.cwd) };
    }
    if (Array.isArray(runtime.sessions)) {
      runtime.sessions = runtime.sessions.map((session) => ({ ...session, cwd: shortenPath(session.cwd) }));
    }
    for (const approval of runtime.approvals || []) {
      approvals.push({
        runtimeId: runtime.id,
        runtimeName: runtime.name,
        approvalId: approval.id,
        tool: approval.tool,
        reason: approval.reason,
        since: approval.since,
        sessionId: approval.sessionId,
      });
    }
  }
  approvals.sort((a, b) => a.since - b.since);

  return { now, schemaVersion: 1, runtimes, approvals };
}

/* ------------------------------------------------------------------ */
/* activity feed                                                       */
/* ------------------------------------------------------------------ */

const MAX_ACTIVITY = 40;
const statusMemory = new Map();

/**
 * Hold a status change for STATUS_DEBOUNCE_MS before reporting it. Signals such
 * as "did a file change in the last two minutes" oscillate, and without this the
 * panel flickers and the activity feed fills with running -> idle -> running.
 * `waiting` is exempt: a user decision must surface immediately.
 */
function debouncedStatus(key, next, now) {
  const state = statusMemory.get(key);
  if (next === 'waiting' || state === undefined) {
    statusMemory.set(key, { status: next, pending: undefined, pendingSince: 0 });
    return next;
  }
  if (next === state.status) {
    state.pending = undefined;
    return next;
  }
  if (state.pending !== next) {
    state.pending = next;
    state.pendingSince = now;
    return state.status;
  }
  if (now - state.pendingSince < STATUS_DEBOUNCE_MS) return state.status;
  const from = state.status;
  state.status = next;
  state.pending = undefined;
  return from === next ? state.status : next;
}

/**
 * Compare two snapshots and describe what changed. The first comparison is
 * skipped so a fresh start does not flood the feed with "new session" rows.
 */
function diffActivity(prev, next) {
  const events = [];
  const previousRuntimes = Array.isArray(prev.runtimes) ? prev.runtimes : [];
  if (previousRuntimes.length === 0) return events;
  const before = new Map(previousRuntimes.map((runtime) => [runtime.id, runtime]));

  for (const runtime of next.runtimes) {
    const earlier = before.get(runtime.id);
    if (earlier === undefined) continue;

    if (earlier.status !== runtime.status) {
      events.push({
        id: `${runtime.id}:status:${next.now}`,
        at: next.now,
        kind: 'status',
        runtimeId: runtime.id,
        runtimeName: runtime.name,
        from: earlier.status,
        to: runtime.status,
      });
    }

    const earlierSessions = new Map(
      (Array.isArray(earlier.sessions) ? earlier.sessions : []).map((session) => [session.sessionId, session]),
    );
    for (const session of Array.isArray(runtime.sessions) ? runtime.sessions : []) {
      const beforeSession = earlierSessions.get(session.sessionId);
      if (beforeSession === undefined) {
        events.push({
          id: `${runtime.id}:session:${session.sessionId}:${next.now}`,
          at: next.now,
          kind: 'session',
          runtimeId: runtime.id,
          runtimeName: runtime.name,
          title: session.title || session.sessionId,
        });
      } else if (beforeSession.status !== session.status) {
        events.push({
          id: `${runtime.id}:session:${session.sessionId}:status:${next.now}`,
          at: next.now,
          kind: 'session-status',
          runtimeId: runtime.id,
          runtimeName: runtime.name,
          title: session.title || session.sessionId,
          from: beforeSession.status,
          to: session.status,
        });
      }
    }
  }

  const earlierApprovals = new Set(
    (Array.isArray(prev.approvals) ? prev.approvals : []).map((approval) => approval.approvalId),
  );
  for (const approval of next.approvals) {
    if (earlierApprovals.has(approval.approvalId)) continue;
    events.push({
      id: `approval:${approval.approvalId}:${next.now}`,
      at: next.now,
      kind: 'approval',
      runtimeId: approval.runtimeId,
      runtimeName: approval.runtimeName,
      reason: approval.reason || approval.tool,
    });
  }

  return events;
}

/* ------------------------------------------------------------------ */
/* console approval interception (opt-in)                              */
/* ------------------------------------------------------------------ */

function readSettings() {
  try {
    const parsed = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(settings) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(SETTINGS_PATH, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  } catch {
    // The preference is a nicety; losing it must not break the console.
  }
}

/** Pick the most human-readable reason an approval request carries. */
function displayReasonOf(req) {
  const display = req.displayReason;
  if (typeof display === 'string' && display !== '') return display;
  if (display !== null && typeof display === 'object') {
    const first = display.en;
    if (typeof first === 'string' && first !== '') return first;
  }
  if (typeof req.reason === 'string' && req.reason !== '') return req.reason;
  return req.toolName;
}

/* ------------------------------------------------------------------ */
/* plugin                                                              */
/* ------------------------------------------------------------------ */

/** Required for the HTTP routes, the live Session store, the agent turn boundaries and the credential store. */
export const inject = ['webServer', 'sessions', 'agents', 'credentials'];

/* ------------------------------------------------------------------ */
/* Axon — a cloud agent reached over its SSE invoke endpoint           */
/* ------------------------------------------------------------------ */

const AXON_DEFAULT_BASE = 'https://api.aiops.anchnet.com';

/** An active board ticks quickly; a quiet one can afford to breathe. */
function pollIntervalFor(snapshot) {
  if (snapshot === null || typeof snapshot !== 'object') return POLL_MS;
  const runtimes = Array.isArray(snapshot.runtimes) ? snapshot.runtimes : [];
  const busy = runtimes.some((runtime) => runtime.status === 'running' || runtime.status === 'waiting' || runtime.status === 'error');
  const pending = (snapshot.approvals || []).length > 0;
  return busy || pending ? POLL_MS : POLL_MS * 3;
}
const AXON_STATE_FILE = 'agent-runtimes-axon.json';

function axonStatePath() {
  return join(homedir(), '.dsh', AXON_STATE_FILE);
}

function readAxonState() {
  const fallback = { sessions: [], lastSession: '', lastReply: '', lastRunId: '', lastApproval: '' };
  try {
    const parsed = JSON.parse(readText(axonStatePath()));
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      lastSession: typeof parsed.lastSession === 'string' ? parsed.lastSession : '',
      lastReply: typeof parsed.lastReply === 'string' ? parsed.lastReply : '',
      lastRunId: typeof parsed.lastRunId === 'string' ? parsed.lastRunId : '',
      lastApproval: typeof parsed.lastApproval === 'string' ? parsed.lastApproval : '',
    };
  } catch {
    return fallback;
  }
}

function writeAxonState(patch) {
  const next = { ...readAxonState(), ...patch };
  try {
    writeText(axonStatePath(), `${JSON.stringify(next, null, 2)}\n`);
  } catch {
    // A read-only home must not break the snapshot.
  }
  return next;
}

/** The stored credential that carries the Axon API key. */
async function axonCredential(ctx) {
  const credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined;
  if (credentials === undefined) return null;
  const entries = await credentials.listRecords();
  for (const entry of entries) {
    if (!String(entry.key).startsWith(CREDENTIAL_PREFIX)) continue;
    let payload;
    try {
      payload = credentialPayloadOf(await credentials.readRecord(entry.key));
    } catch {
      continue;
    }
    if (payload === null) continue;
    if (payload.agent === 'axon' || payload.name === 'axon') return { credentials, payload };
  }
  return null;
}

async function collectAxon(ctx) {
  const settings = readSettings();
  const configured = settings.axon !== null && typeof settings.axon === 'object' ? settings.axon : {};
  const baseUrl = String(configured.baseUrl || AXON_DEFAULT_BASE).replace(/\/+$/, '');
  const teamId = typeof configured.teamId === 'string' ? configured.teamId.trim() : '';
  const state = readAxonState();

  let apiKey = '';
  let credentialName = '';
  const binding = await axonCredential(ctx);
  if (binding !== null) {
    credentialName = binding.payload.name || '';
    try {
      const resolved = await binding.credentials.resolve(binding.payload.ref);
      apiKey = resolved !== undefined ? resolved.value : '';
    } catch {
      apiKey = '';
    }
  }

  const ready = apiKey !== '' && teamId !== '' && /^https:\/\//i.test(baseUrl);
  const sessions = state.sessions.map((session) => ({
    sessionId: session.sessionId,
    title: session.title || session.sessionId,
    status: session.status || 'idle',
    model: 'axon',
    cwd: baseUrl,
    updatedAt: session.updatedAt || 0,
  }));

  // A run that came back `pending_approval` is waiting on a decision. Surface
  // each waiting session as an approval so the console can remind and decide
  // inline; the call_ids from the last approval notice identify the tools.
  const now = Date.now();
  const approvals = ready
    ? sessions
      .filter((session) => session.status === 'waiting'
        && now - session.updatedAt < AXON_APPROVAL_WINDOW_MS)
      .map((session) => ({
        id: `session:${session.sessionId}`,
        tool: 'tool approval',
        reason: session.title,
        since: session.updatedAt,
        sessionId: session.sessionId,
      }))
    : [];
  const waiting = approvals.length > 0;
  const running = sessions.some((session) => session.status === 'running');
  const status = !ready
    ? 'stopped'
    : waiting
      ? 'waiting'
      : running
        ? 'running'
        : 'idle';

  return {
    id: 'axon',
    name: 'Axon',
    app: '',
    installed: ready,
    running: ready,
    status,
    active: ready
      ? {
        sessionId: state.lastSession,
        title: state.lastReply ? shortTitle(state.lastReply) : '',
        model: 'axon',
        cwd: baseUrl,
        status: waiting ? 'waiting' : (running ? 'running' : 'idle'),
      }
      : null,
    sessions,
    approvals,
    extra: {
      baseUrl,
      teamId,
      credentialName,
      hasCredential: apiKey !== '',
      lastSession: state.lastSession,
      lastRunId: state.lastRunId,
      lastApproval: state.lastApproval,
      lastReply: state.lastReply,
    },
  };
}

/** Dispatch a task, or continue/cancel a run that is waiting on an approval. */
async function axonInvoke(ctx, request) {
  const settings = readSettings();
  const configured = settings.axon !== null && typeof settings.axon === 'object' ? settings.axon : {};
  const baseUrl = String(configured.baseUrl || AXON_DEFAULT_BASE).replace(/\/+$/, '');
  const teamId = typeof configured.teamId === 'string' ? configured.teamId.trim() : '';
  const binding = await axonCredential(ctx);
  if (binding === null) throw new Error('axon-credential-missing');
  const resolved = await binding.credentials.resolve(binding.payload.ref);
  if (resolved === undefined || resolved.value === '') throw new Error('axon-credential-missing');

  const body = {
    team_id: teamId,
    type: 'agent',
    task: typeof request.task === 'string' ? request.task : null,
    session_id: typeof request.sessionId === 'string' && request.sessionId !== '' ? request.sessionId : null,
    mode: request.mode === 'continue' || request.mode === 'cancel' ? request.mode : 'new',
    run_id: typeof request.runId === 'string' ? request.runId : null,
    approved: request.approved !== null && typeof request.approved === 'object' ? request.approved : null,
  };

  const response = await fetch(`${baseUrl}/invoke/sse`, {
    method: 'POST',
    headers: { authorization: `Bearer ${resolved.value}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await readResponse(response, 120000, 200000);
  const parsed = parseAxonStream(text);

  // Deck-dispatched runs pass trackSession: false so they stay inside the
  // task deck: the runtime card must not mirror them as approvals, and its
  // lastRunId must not offer a nonce-bypassing resume of a deck run.
  if (request.trackSession !== false) {
    if (parsed.sessionId !== '') {
      writeAxonState({ lastSession: parsed.sessionId });
      upsertAxonSession(parsed.sessionId, parsed.reply, parsed.status, typeof request.task === 'string' ? request.task : '');
    }
    if (parsed.runId !== '') writeAxonState({ lastRunId: parsed.runId });
    if (parsed.approval !== '') writeAxonState({ lastApproval: parsed.approval });
  }

  return {
    status: response.status,
    sessionId: parsed.sessionId,
    runId: parsed.runId,
    approval: parsed.approval,
    terminal: parsed.terminal,
    failure: parsed.failure,
    sessionStatus: parsed.status,
    reply: parsed.reply,
    raw: text,
  };
}

function upsertAxonSession(sessionId, reply, status, task) {
  const state = readAxonState();
  const sessions = [...state.sessions];
  const at = sessions.findIndex((session) => session.sessionId === sessionId);
  const title = task !== '' ? shortTitle(task) : shortTitle(reply);
  // Axon reports session_status as running | pending_approval | completed. Map
  // each onto the panel's own vocabulary instead of collapsing everything that
  // is not an approval into `idle` — a finished run must stay distinguishable
  // from one that never started.
  const row = { sessionId, title, status: axonSessionStatus(status), updatedAt: Date.now() };
  if (at >= 0) sessions[at] = { ...sessions[at], ...row };
  else sessions.unshift(row);
  writeAxonState({ sessions: sessions.slice(0, 20), lastReply: reply });
}

/** Map an Axon `session_status` onto the panel's runtime status vocabulary. */
function axonSessionStatus(status) {
  if (status === 'pending_approval') return 'waiting';
  if (status === 'completed') return 'completed';
  if (status === 'running') return 'running';
  return 'idle';
}

/**
 * Pull the pieces the console needs out of an SSE stream: the reply text, the
 * session and run ids, and any tool call waiting on a decision.
 */
function parseAxonStream(text) {
  let reply = '';
  let finalReply = '';
  let sessionId = '';
  let runId = '';
  let approval = '';
  let status = '';
  let terminal = false;
  let failure = '';
  const blockText = (blocks) => Array.isArray(blocks) ? blocks
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text).join('') : '';
  for (const frame of text.split(/\r?\n\r?\n/)) {
    const lines = frame.split(/\r?\n/);
    const payload = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n').trim();
    if (payload === '' || payload === '[DONE]') continue;
    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object') continue;
    const type = lines.find((line) => line.startsWith('event:'))?.slice(6).trim() || event.type;
    if (type === 'invoke_error' || type === 'invoke_cancelled' || type === 'error') failure = `axon-${type.replaceAll('_', '-')}`;
    if (typeof event.session_id === 'string' && event.session_id !== '') sessionId = event.session_id;
    if (typeof event.run_id === 'string' && event.run_id !== '') runId = event.run_id;
    if (typeof event.session_status === 'string' && event.session_status !== '') status = event.session_status;
    if (event.approval_notice !== null && typeof event.approval_notice === 'object') {
      const calls = event.approval_notice.call_ids || event.approval_notice.callIds;
      if (Array.isArray(calls) && calls.length > 0) approval = calls.join(',');
    }
    if (type === 'invoke_response_update') reply += blockText(event.task_result?.contents);
    if (type === 'invoke_completed') {
      terminal = true;
      status = typeof event.session_status === 'string' ? event.session_status : '';
      if (event.approvals && typeof event.approvals === 'object') {
        approval = Object.entries(event.approvals).filter(([, value]) => value === 'pending').map(([id]) => id).join(',');
      }
      const messages = event.task_result?.messages;
      if (Array.isArray(messages)) {
        finalReply = messages.filter((message) => message?.role === 'assistant').map((message) => blockText(message.contents)).join('');
      }
      finalReply ||= blockText(event.task_result?.contents);
      break;
    }
  }
  return { reply: finalReply || reply, sessionId, runId, approval, status, terminal, failure };
}

/* ------------------------------------------------------------------ */
/* credential bindings (API key ↔ runtime ↔ purpose)                   */
/* ------------------------------------------------------------------ */

const CREDENTIAL_PREFIX = 'agent-runtimes/';

function credentialKeyOf(id) {
  return `${CREDENTIAL_PREFIX}${id}`;
}

function credentialRefOf(name) {
  const slug = String(name).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return `AGENT_RUNTIMES_${slug === '' ? 'KEY' : slug}`;
}

function credentialPayloadOf(record) {
  if (record === null || typeof record !== 'object' || record.kind !== 'grant') return null;
  return record.payload !== null && typeof record.payload === 'object' ? record.payload : null;
}

/** Find another binding by the name the user gave it, and resolve its secret. */
async function resolveCredentialByName(credentials, name) {
  const entries = await credentials.listRecords();
  for (const entry of entries) {
    if (!String(entry.key).startsWith(CREDENTIAL_PREFIX)) continue;
    let payload;
    try {
      payload = credentialPayloadOf(await credentials.readRecord(entry.key));
    } catch {
      continue;
    }
    if (payload === null || payload.name !== name || typeof payload.ref !== 'string' || payload.ref === '') continue;
    const resolved = await credentials.resolve(payload.ref);
    if (resolved !== undefined && resolved.value !== '') return resolved.value;
  }
  return undefined;
}

/**
 * Read a response, capping both bytes and wall-clock time. Server-sent event
 * streams stay open, so a plain `text()` would wait for the task to finish.
 */
async function readResponse(response, timeoutMs, limit) {
  if (response.body === null) return await response.text();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const step = await Promise.race([
      reader.read(),
      new Promise((resolve) => { setTimeout(() => resolve({ timedOut: true }), remaining); }),
    ]);
    if (step.timedOut === true) break;
    if (step.done === true) break;
    chunks.push(Buffer.from(step.value));
    total += step.value.byteLength;
    if (total >= limit) break;
  }
  try {
    reader.cancel();
  } catch {
    // The stream may already be closed.
  }
  return Buffer.concat(chunks).toString('utf-8');
}

export function apply(ctx) {
  const settings = readSettings();
  let intercept = settings.intercept === true;
  const names = settings.names !== null && typeof settings.names === 'object' ? { ...settings.names } : {};
  const decisions = new Map();

  let snapshot = { now: Date.now(), runtimes: [], approvals: [], activity: [], intercept, names };

  const setName = (runtimeId, name) => {
    if (typeof runtimeId !== 'string' || runtimeId === '') return;
    const trimmed = String(name === undefined || name === null ? '' : name).trim();
    if (trimmed === '') delete names[runtimeId];
    else names[runtimeId] = trimmed.slice(0, 40);
    writeSettings({ ...readSettings(), intercept, names });
    void refresh();
  };
  const activity = [];
  let collecting = false;

  const settle = (id, outcome) => {
    const record = decisions.get(id);
    if (record === undefined) return;
    decisions.delete(id);
    if (record.timer !== undefined) clearTimeout(record.timer);
    record.status = 'done';
    record.resolve(outcome);
    void refresh();
  };

  const setIntercept = (enabled) => {
    intercept = enabled === true;
    writeSettings({ ...readSettings(), intercept });
    if (!intercept) {
      // Hand every pending decision back to the normal answerer chain.
      for (const [id, record] of Array.from(decisions.entries())) {
        Promise.resolve()
          .then(() => record.next())
          .then((outcome) => settle(id, outcome), () => settle(id, 'unavailable'));
      }
    }
    void refresh();
  };

  const requestConsoleDecision = (req, next) => new Promise((resolve) => {
    const id = `${req.agent.id}:${req.callId !== undefined ? String(req.callId) : `call-${Date.now()}`}`;
    const record = {
      id,
      sessionId: req.agent.id,
      tool: req.toolName,
      reason: displayReasonOf(req),
      since: Date.now(),
      status: 'pending',
      resolve,
      next,
      timer: undefined,
    };
    // A closed page must fail closed rather than hang the agent forever.
    record.timer = setTimeout(() => settle(id, 'unavailable'), DECISION_TIMEOUT_MS);
    if (req.signal !== undefined) {
      req.signal.addEventListener('abort', () => settle(id, 'cancelled'), { once: true });
    }
    decisions.set(id, record);
    void refresh();
  });

  // Approval requests are dispatched on the requesting agent's scope. A plugin
  // context is unscoped, so it already receives every dispatch; the per-agent
  // copy is a fallback for a deployment that tags its plugin contexts. Both
  // paths are prepended: a later answerer would otherwise decide first and the
  // console would never see the request. While interception is off the listener
  // defers to `next()`, so the normal chain is untouched.
  const approvalListener = (req, next) => (intercept ? requestConsoleDecision(req, next) : next());
  ctx.effect(() => ctx.on('approval/request', approvalListener, { prepend: true }), 'agent-runtimes: approval console');
  ctx.effect(() => ctx.on('agent/created', (payload) => {
    const agent = payload !== null && typeof payload === 'object' ? payload.agent : undefined;
    if (agent === undefined || agent.ctx === undefined) return;
    agent.ctx.effect(() => agent.ctx.on('approval/request', approvalListener, { prepend: true }), 'agent-runtimes: approval');
  }), 'agent-runtimes: approval intercept');

  const refresh = async () => {
    if (collecting || polling) return;
    collecting = true;
    polling = true;
    try {
      const next = await collectSnapshot(ctx);

      // Stabilise every reported status before it reaches the panel or the feed.
      for (const runtime of next.runtimes) {
        runtime.status = debouncedStatus(`runtime:${runtime.id}`, runtime.status, next.now);
        for (const session of runtime.sessions) {
          session.status = debouncedStatus(`session:${session.sessionId}`, session.status, next.now);
        }
      }

      // Console-pending approvals are injected so the reminder centre and the
      // decision buttons see them like any other runtime's approval.
      const dsh = next.runtimes.find((runtime) => runtime.id === 'dsh');
      for (const record of decisions.values()) {
        if (record.status !== 'pending') continue;
        const approval = {
          id: `dsh:decision:${record.id}`,
          tool: 'approval',
          reason: record.reason,
          since: record.since,
          sessionId: record.sessionId,
          decisionId: record.id,
          actionable: true,
        };
        next.approvals.push({
          runtimeId: 'dsh',
          runtimeName: 'DeepSeek Harness',
          approvalId: approval.id,
          tool: approval.tool,
          reason: approval.reason,
          since: approval.since,
          sessionId: approval.sessionId,
          decisionId: approval.decisionId,
          actionable: true,
        });
        if (dsh !== undefined) dsh.approvals.push(approval);
      }
      // A user-assigned display name wins over the built-in label.
      for (const runtime of next.runtimes) {
        runtime.builtinName = runtime.name;
        const alias = names[runtime.id];
        if (typeof alias === 'string' && alias !== '') runtime.name = alias;
      }
      next.intercept = intercept;
      next.names = { ...names };
      const accessibility = await probeAccessibility(next.now);
      next.accessibility = accessibility;
      for (const approval of next.approvals) {
        if (approval.decisionId === undefined && approval.runtimeId !== 'dsh') {
          approval.actionable = accessibility === true;
          approval.via = 'ui';
        }
      }

      const events = diffActivity(snapshot, next);
      if (events.length > 0) {
        activity.unshift(...events);
        if (activity.length > MAX_ACTIVITY) activity.splice(MAX_ACTIVITY);
      }
      next.activity = activity.slice();
      // The deck advances on the same cadence the board polls: due
      // automations fire, spawned Harness sessions settle, finished chain
      // steps hand their output to the next one.
      runDueAutomations(ctx);
      settleDshTasks(ctx);
      advanceChains(ctx);
      const orch = readOrchestration();
      next.tasks = [...orch.tasks.filter(isActiveTask), ...orch.tasks.filter((task) => !isActiveTask(task)).slice(0, 20)]
        .map(({ approval, runId, remainingSteps, input, ...task }) => ({ ...task, canDecide: canDecideAxon({ ...task, approval, runId }) }));
      next.chains = orch.chains;
      next.automations = orch.automations;
      snapshot = next;
      arm(pollIntervalFor(next));
    } finally {
      collecting = false;
      polling = false;
    }
  };

  // A quiet board (nothing running, waiting or erroring) is polled far less
  // often than an active one, so an idle console costs almost nothing.
  let timer;
  let polling = false;
  const arm = (ms) => {
    if (timer !== undefined) clearInterval(timer);
    timer = setInterval(() => { void refresh(); }, ms);
  };
  ctx.effect(() => () => { if (timer !== undefined) clearInterval(timer); }, 'agent-runtimes: poll');
  void refresh();

  const routes = [
    {
      kind: 'exact',
      path: `${API}/snapshot`,
      handler: (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405);
          res.end();
          return;
        }
        const body = JSON.stringify(snapshot);
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(body);
      },
    },
    {
      kind: 'exact',
      path: `${API}/action`,
      handler: (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405);
          res.end();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
          if (body.length > 16 * 1024) req.destroy();
        });
        req.on('end', () => {
          const reply = (status, payload) => {
            res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
            res.end(JSON.stringify(payload));
          };
          let parsed;
          try {
            parsed = JSON.parse(body || '{}');
          } catch {
            reply(400, { ok: false, error: 'invalid-json' });
            return;
          }
          const action = typeof parsed.action === 'string' ? parsed.action : '';
          const runtimeId = typeof parsed.runtimeId === 'string' ? parsed.runtimeId : '';
          const sessionId = typeof parsed.sessionId === 'string' ? parsed.sessionId : '';

          if (action === 'invoke') {
            const id = typeof parsed.id === 'string' ? parsed.id : '';
            const url = typeof parsed.url === 'string' ? parsed.url.trim() : '';
            const method = typeof parsed.method === 'string' ? parsed.method.toUpperCase() : 'POST';
            if (id === '' || url === '') {
              reply(200, { ok: false, error: 'missing-fields' });
              return;
            }
            if (!/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(url)) {
              reply(200, { ok: false, error: 'https-required' });
              return;
            }
            void (async () => {
              try {
                const credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined;
                if (credentials === undefined) {
                  reply(200, { ok: false, error: 'credentials-unavailable' });
                  return;
                }
                const payload = credentialPayloadOf(await credentials.readRecord(credentialKeyOf(id)));
                const ref = payload !== null && typeof payload.ref === 'string' ? payload.ref : '';
                if (ref === '') {
                  reply(200, { ok: false, error: 'unknown-credential' });
                  return;
                }
                const resolved = await credentials.resolve(ref);
                if (resolved === undefined || resolved.value === '') {
                  reply(200, { ok: false, error: 'credential-missing' });
                  return;
                }
                const init = {
                  method,
                  headers: { authorization: `Bearer ${resolved.value}` },
                };
                if (method !== 'GET' && method !== 'HEAD') init.headers['content-type'] = 'application/json';
                if (method !== 'GET' && method !== 'HEAD' && typeof parsed.body === 'string' && parsed.body.trim() !== '') {
                  init.body = parsed.body;
                }
                // Extra headers may reference another stored credential as {{name}},
                // so one binding can carry the signature keys a second one owns.
                const headerSource = parsed.headers !== null && typeof parsed.headers === 'object' ? parsed.headers : payload.headers;
                for (const [name, raw] of Object.entries(headerSource !== null && typeof headerSource === 'object' ? headerSource : {})) {
                  if (typeof raw !== 'string' || raw === '') continue;
                  let value = raw;
                  const reference = /^\{\{([^{}]+)\}\}$/.exec(raw.trim());
                  if (reference !== null) {
                    const target = await resolveCredentialByName(credentials, reference[1]);
                    if (target === undefined) {
                      reply(200, { ok: false, error: `unknown-credential:${reference[1]}` });
                      return;
                    }
                    value = target;
                  }
                  init.headers[String(name).toLowerCase()] = value;
                }
                const timeoutMs = typeof parsed.timeoutMs === 'number' ? Math.min(Math.max(parsed.timeoutMs, 1000), 300000) : 60000;
                const response = await fetch(url, init);
                const limit = typeof parsed.limit === 'number' ? Math.min(Math.max(parsed.limit, 1024), 200000) : 50000;
                const text = await readResponse(response, timeoutMs, limit);
                reply(200, {
                  ok: true,
                  status: response.status,
                  contentType: response.headers.get('content-type') || '',
                  body: text.slice(0, 200000),
                });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          if (action === 'axonConfig') {
            const next = {
              ...readSettings(),
              axon: {
                teamId: typeof parsed.teamId === 'string' ? parsed.teamId.trim() : '',
                baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim() : AXON_DEFAULT_BASE,
              },
            };
            writeSettings(next);
            void refresh();
            reply(200, { ok: true, axon: next.axon });
            return;
          }
          if (action === 'axonTask') {
            void (async () => {
              try {
                const result = await axonInvoke(ctx, {
                  task: typeof parsed.task === 'string' ? parsed.task : '',
                  sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : '',
                  mode: typeof parsed.mode === 'string' ? parsed.mode : 'new',
                  runId: typeof parsed.runId === 'string' ? parsed.runId : '',
                  approved: parsed.approved !== null && typeof parsed.approved === 'object' ? parsed.approved : null,
                });
                reply(200, { ok: true, ...result });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          if (action === 'setName') {
            setName(parsed.runtimeId, parsed.name);
            reply(200, { ok: true, names: { ...names } });
            return;
          }
          if (action === 'setIntercept') {
            setIntercept(parsed.enabled === true);
            reply(200, { ok: true, intercept });
            return;
          }
          if (action === 'decide') {
            const decisionId = typeof parsed.decisionId === 'string' ? parsed.decisionId : '';
            const decision = typeof parsed.decision === 'string' ? parsed.decision : '';
            if (decisionId === '' || !decisions.has(decisionId)) {
              reply(200, { ok: false, error: 'unknown-decision' });
              return;
            }
            const outcome = decision === 'allowed-once' || decision === 'rejected' || decision === 'cancelled'
              ? decision
              : 'unavailable';
            settle(decisionId, outcome);
            reply(200, { ok: true, outcome });
            return;
          }
          if (action === 'dispatchTask') {
            const runtimeId = typeof parsed.runtimeId === 'string' ? parsed.runtimeId : '';
            const task = typeof parsed.task === 'string' ? parsed.task : '';
            const target = EXTERNAL_APPROVAL_TARGETS[runtimeId];
            if (target === undefined || task.trim() === '') {
              reply(200, { ok: false, error: 'unsupported-runtime' });
              return;
            }
            if (accessibilityAvailable !== true) {
              reply(200, { ok: false, error: 'accessibility-denied' });
              return;
            }
            void (async () => {
              try {
                await execFileAsync('/usr/bin/osascript', ['-e', buildDispatchScript(target, task)], { timeout: 30000 });
                reply(200, { ok: true });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          if (action === 'dispatch') {
            void (async () => {
              try {
                const runtimeId = typeof parsed.runtimeId === 'string' ? parsed.runtimeId : '';
                const prompt = typeof parsed.prompt === 'string' ? parsed.prompt.trim() : '';
                if (runtimeId === '' || prompt === '') {
                  reply(200, { ok: false, error: 'missing-fields' });
                  return;
                }
                const task = await startTask(ctx, runtimeId, prompt, 'manual', {});
                reply(200, { ok: true, taskId: task.id });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          if (action === 'task.axonDecision') {
            void (async () => {
              try {
                await decideAxonTask(ctx, parsed.taskId, parsed.decisionNonce, parsed.allow);
                reply(200, { ok: true });
                void refresh();
              } catch (error) {
                reply(200, { ok: false, error: error.message });
              }
            })();
            return;
          }
          if (action === 'runChain') {
            const chainId = typeof parsed.chainId === 'string' ? parsed.chainId : '';
            const input = typeof parsed.input === 'string' ? parsed.input : '';
            if (chainId === '') {
              reply(200, { ok: false, error: 'unknown-chain' });
              return;
            }
            const result = runChain(ctx, chainId, input);
            if (result.ok === true) {
              void refresh();
            }
            reply(200, result);
            return;
          }
          if (action === 'chain.save') {
            const chain = normalizeChainRow(parsed.chain);
            if (chain === null) {
              reply(200, { ok: false, error: 'invalid-chain' });
              return;
            }
            const state = readOrchestration();
            const at = state.chains.findIndex((row) => row.id === chain.id);
            if (at >= 0) state.chains[at] = chain;
            else state.chains.push(chain);
            writeOrchestration(state);
            reply(200, { ok: true, chain });
            return;
          }
          if (action === 'chain.delete') {
            const chainId = typeof parsed.chainId === 'string' ? parsed.chainId : '';
            const state = readOrchestration();
            const chains = state.chains.filter((row) => row.id !== chainId);
            if (chains.length === state.chains.length) {
              reply(200, { ok: false, error: 'unknown-chain' });
              return;
            }
            state.chains = chains;
            // Automations pointing at the deleted chain would fire into the
            // void on every tick, so they go with it.
            state.automations = state.automations.filter((row) => row.chainId !== chainId);
            writeOrchestration(state);
            reply(200, { ok: true });
            return;
          }
          if (action === 'automation.save') {
            const automation = normalizeAutomationRow(parsed.automation,
              parsed.automation !== null && typeof parsed.automation === 'object' && typeof parsed.automation.id === 'string'
                ? readOrchestration().automations.find((row) => row.id === parsed.automation.id)
                : undefined);
            if (automation === null) {
              reply(200, { ok: false, error: 'invalid-automation' });
              return;
            }
            const state = readOrchestration();
            const at = state.automations.findIndex((row) => row.id === automation.id);
            if (at >= 0) state.automations[at] = automation;
            else state.automations.push(automation);
            writeOrchestration(state);
            reply(200, { ok: true, automation });
            return;
          }
          if (action === 'automation.delete') {
            const automationId = typeof parsed.automationId === 'string' ? parsed.automationId : '';
            const state = readOrchestration();
            const automations = state.automations.filter((row) => row.id !== automationId);
            if (automations.length === state.automations.length) {
              reply(200, { ok: false, error: 'unknown-automation' });
              return;
            }
            state.automations = automations;
            writeOrchestration(state);
            reply(200, { ok: true });
            return;
          }
          if (action === 'task.clear') {
            const state = readOrchestration();
            state.tasks = state.tasks.filter((row) => isActiveTask(row) || isWaitingHandoff(row, state));
            writeOrchestration(state);
            reply(200, { ok: true });
            return;
          }
          if (action === 'inspectUi') {
            if (accessibilityAvailable !== true && parsed.force !== true) {
              reply(200, { ok: false, error: 'accessibility-denied' });
              return;
            }
            void (async () => {
              try {
                const script = [
                  'tell application "System Events"',
                  '  set out to ""',
                  '  try',
                  '    set proc to (first process whose frontmost is true)',
                  '    set out to out & "process=" & (name of proc)',
                  '  on error e',
                  '    set out to out & "process-error=" & e',
                  '  end try',
                  '  try',
                  '    set out to out & " windows=" & ((count of windows of proc) as string)',
                  '  on error e',
                  '    set out to out & " windows-error=" & e',
                  '  end try',
                  '  try',
                  '    set out to out & " buttons=" & ((count of buttons of window 1 of proc) as string)',
                  '  on error e',
                  '    set out to out & " buttons-error=" & e',
                  '  end try',
                  '  try',
                  '    set x to "abc"',
                  '    keystroke x',
                  '    set out to out & " keystroke=ok"',
                  '  on error e',
                  '    set out to out & " keystroke-error=" & e',
                  '  end try',
                  '  return out',
                  'end tell',
                ].join('\n');
                const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script], { timeout: 20000 });
                reply(200, { ok: true, report: String(stdout || '').trim() });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          if (action === 'approveExternal') {
            const runtimeId = typeof parsed.runtimeId === 'string' ? parsed.runtimeId : '';
            const target = EXTERNAL_APPROVAL_TARGETS[runtimeId];
            if (target === undefined) {
              reply(200, { ok: false, error: 'unsupported-runtime' });
              return;
            }
            if (accessibilityAvailable !== true) {
              reply(200, { ok: false, error: 'accessibility-denied' });
              return;
            }
            void (async () => {
              try {
                await execFileAsync('/usr/bin/osascript', ['-e', buildApprovalScript(target, parsed.decision !== 'rejected')], { timeout: 20000 });
                reply(200, { ok: true });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }

          const entry = COLLECTORS.find((item) => item.id === runtimeId);
          if (entry === undefined) {
            reply(404, { ok: false, error: 'unknown-runtime' });
            return;
          }
          if (action === 'open' || action === 'activate') {
            if (entry.app === '' || runtimeId === 'dsh') {
              // The Client opens its own session; the Host has nothing to launch.
              reply(200, { ok: true, handledByClient: true });
              return;
            }
            void runCommand([OPEN, '-a', entry.app]).then((result) => reply(200, result));
            return;
          }
          if (action === 'interrupt') {
            if (runtimeId !== 'dsh' || sessionId === '') {
              reply(200, { ok: false, error: 'not-supported' });
              return;
            }
            void (async () => {
              try {
                const controller = ctx.get('sessionController');
                if (controller === undefined || typeof controller.cancel !== 'function') {
                  reply(200, { ok: false, error: 'interrupt-unavailable' });
                  return;
                }
                const result = await controller.cancel({ sessionId });
                reply(200, { ok: true, result });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          reply(400, { ok: false, error: 'unknown-action' });
        });
      },
    },
    {
      kind: 'exact',
      path: `${API}/credentials`,
      handler: (req, res) => {
        const reply = (status, payload) => {
          res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
          res.end(JSON.stringify(payload));
        };
        const credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined;
        if (credentials === undefined) {
          reply(200, { ok: false, error: 'credentials-unavailable', items: [] });
          return;
        }
        if (req.method === 'GET') {
          void (async () => {
            try {
              const entries = await credentials.listRecords();
              const items = [];
              for (const entry of entries) {
                const key = String(entry.key);
                if (!key.startsWith(CREDENTIAL_PREFIX)) continue;
                let record;
                try {
                  record = await credentials.readRecord(entry.key);
                } catch {
                  // A key written by an older build may no longer validate.
                  continue;
                }
                const payload = credentialPayloadOf(record);
                if (payload === null) continue;
                const ref = typeof payload.ref === 'string' ? payload.ref : '';
                let configured = false;
                if (ref !== '') {
                  try {
                    const info = await credentials.describe(ref);
                    configured = info !== null && info.configured === true;
                  } catch {
                    configured = false;
                  }
                }
                items.push({
                  id: typeof payload.id === 'string' ? payload.id : key.slice(CREDENTIAL_PREFIX.length),
                  name: typeof payload.name === 'string' ? payload.name : '',
                  agent: typeof payload.agent === 'string' ? payload.agent : '',
                  purpose: typeof payload.purpose === 'string' ? payload.purpose : '',
                  createdAt: typeof payload.createdAt === 'number' ? payload.createdAt : 0,
                  ref,
                  configured,
                  headers: payload.headers !== null && typeof payload.headers === 'object' ? payload.headers : {},
                });
              }
              items.sort((a, b) => b.createdAt - a.createdAt);
              reply(200, { ok: true, items });
            } catch (error) {
              reply(200, { ok: false, error: error && error.message ? error.message : String(error), items: [] });
            }
          })();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += String(chunk);
          if (body.length > 16 * 1024) req.destroy();
        });
        req.on('end', () => {
          let parsed;
          try {
            parsed = JSON.parse(body || '{}');
          } catch {
            reply(400, { ok: false, error: 'invalid-json' });
            return;
          }
          if (req.method === 'POST') {
            const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
            const secret = typeof parsed.secret === 'string' ? parsed.secret.trim() : '';
            if (name === '' || secret === '') {
              reply(200, { ok: false, error: 'missing-fields' });
              return;
            }
            const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
            const ref = credentialRefOf(name);
            void (async () => {
              try {
                await credentials.set(ref, secret);
                const headers = parsed.headers !== null && typeof parsed.headers === 'object' ? { ...parsed.headers } : {};
                for (const [name, value] of Object.entries(headers)) {
                  if (typeof value !== 'string') delete headers[name];
                }
                const stored = {
                  id,
                  name,
                  agent: typeof parsed.agent === 'string' ? parsed.agent : '',
                  purpose: typeof parsed.purpose === 'string' ? parsed.purpose.trim() : '',
                  ref,
                  createdAt: Date.now(),
                };
                if (Object.keys(headers).length > 0) stored.headers = headers;
                await credentials.modifyRecord(credentialKeyOf(id), async () => ({
                  kind: 'grant',
                  payload: stored,
                }));
                reply(200, { ok: true, id, ref });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          if (req.method === 'DELETE') {
            const rawKey = typeof parsed.key === 'string' ? parsed.key : '';
            const id = typeof parsed.id === 'string' ? parsed.id : '';
            if (rawKey === '' && id === '') {
              reply(400, { ok: false, error: 'missing-id' });
              return;
            }
            void (async () => {
              try {
                const key = rawKey !== '' ? rawKey : credentialKeyOf(id);
                if (!String(key).startsWith(CREDENTIAL_PREFIX)) {
                  reply(200, { ok: false, error: 'unknown-key' });
                  return;
                }
                let payload = null;
                try {
                  payload = credentialPayloadOf(await credentials.readRecord(key));
                } catch {
                  payload = null;
                }
                await credentials.deleteRecord(key);
                if (payload !== null && typeof payload.ref === 'string' && payload.ref !== '') {
                  try {
                    await credentials.unset(payload.ref);
                  } catch {
                    // Ambient fallbacks may still supply the value.
                  }
                }
                reply(200, { ok: true });
              } catch (error) {
                reply(200, { ok: false, error: error && error.message ? error.message : String(error) });
              }
            })();
            return;
          }
          reply(405, { ok: false, error: 'method-not-allowed' });
        });
      },
    },
  ];

  for (const route of routes) {
    ctx.effect(() => ctx.webServer.register(route), `agent-runtimes: ${route.path}`);
  }
}
