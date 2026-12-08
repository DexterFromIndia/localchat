import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { runOllamaAgent } from './agent.js';
import {
  initializeTools,
  listTools,
  mcpConfigLocation,
  normalizeEnabledTools,
  pluginsLocation,
  reloadTools,
  shutdownTools,
} from './tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Optional backend/.env file (real environment variables take precedence).
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
} catch (err) {
  console.warn('Could not load .env:', err.message);
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const PORT = Number(process.env.PORT) || 3001;
// Bind on all interfaces so other machines on your LAN can reach it.
// Set HOST=127.0.0.1 to restrict to this machine only.
const HOST = process.env.HOST || '0.0.0.0';
const OLLAMA_HOST = (process.env.OLLAMA_HOST || 'http://localhost:11434').replace(/\/+$/, '');
const DEFAULT_MODEL = process.env.DEFAULT_MODEL || 'qwen3.5:4b';
// HTTPS (needed for microphone access over LAN — getUserMedia requires a
// secure context). Set HTTPS=1 to serve over TLS; a self-signed cert is
// generated once into DATA_DIR/certs unless SSL_CERT/SSL_KEY point at files.
const HTTPS_ENABLED = /^(1|true|yes)$/i.test(process.env.HTTPS || '');
const HTTPS_PORT = Number(process.env.HTTPS_PORT) || PORT;
const HTTP_REDIRECT_PORT = Number(process.env.HTTP_REDIRECT_PORT) || 0; // 0 = no HTTP listener
const SSL_CERT_FILE = process.env.SSL_CERT || '';
const SSL_KEY_FILE = process.env.SSL_KEY || '';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const CONVERSATIONS_FILE = path.join(DATA_DIR, 'conversations.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

// ---------------------------------------------------------------------------
// Conversation storage (simple JSON file persistence)
// ---------------------------------------------------------------------------

/**
 * Conversation shape:
 * {
 *   id: string,
 *   title: string,
 *   model: string,
 *   systemPrompt?: string,
 *   settings?: ModelSettings,
 *   createdAt: string,   // ISO timestamp
 *   updatedAt: string,   // ISO timestamp
 *   messages: [{ role: 'user'|'assistant'|'system', content: string, thinking?: string, createdAt: string,
 *                attachments?: [{ name: string, content: string }] }] // text/code files on user messages
 * }
 *
 * ModelSettings:
 * {
 *   numCtx: number,       // Ollama options.num_ctx — context window in tokens
 *   keepAlive: string|number, // Ollama keep_alive — RAM retention ("30m", "1h", 300, 0, -1)
 *   temperature: number,  // Ollama options.temperature
 *   topP: number,         // Ollama options.top_p
 *   topK: number,         // Ollama options.top_k
 *   numPredict: number,   // Ollama options.num_predict (-1 unlimited, -2 fill context)
 *   repeatPenalty: number,// Ollama options.repeat_penalty
 *   seed: number,         // Ollama options.seed (-1 = random)
 * }
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// --- --daemon flag ----------------------------------------------------------------
// `node backend/server.js --daemon` re-executes detached, using the same
// logs/localchat.log + logs/localchat.pid as scripts/daemon.js, so
// `npm run daemon:stop|status|restart` manage it too.
if (process.argv.includes('--daemon') && process.env.LOCALCHAT_DAEMON !== '1') {
  const rootDir = path.join(__dirname, '..');
  const logsDir = process.env.LOCALCHAT_LOG_DIR || path.join(rootDir, 'logs');
  const pidPath = path.join(logsDir, 'localchat.pid');
  const logPath = path.join(logsDir, 'localchat.log');
  fs.mkdirSync(logsDir, { recursive: true });

  let existingPid = null;
  try {
    const value = Number(fs.readFileSync(pidPath, 'utf8').trim());
    if (Number.isInteger(value) && value > 0) existingPid = value;
  } catch { /* no pid file yet */ }
  let alreadyRunning = false;
  if (existingPid) {
    try { process.kill(existingPid, 0); alreadyRunning = true; }
    catch (err) { if (err.code === 'EPERM') alreadyRunning = true; }
  }
  if (alreadyRunning) {
    console.log(`LocalChat is already running (PID ${existingPid}). Logs: ${logPath}`);
    process.exit(0);
  }

  const logFd = fs.openSync(logPath, 'a');
  const childArgs = process.argv.slice(2).filter((a) => a !== '--daemon');
  let child;
  try {
    child = spawn(process.execPath, [path.join(__dirname, 'server.js'), ...childArgs], {
      cwd: rootDir,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env, LOCALCHAT_DAEMON: '1' },
    });
    child.unref();
  } finally {
    fs.closeSync(logFd);
  }
  if (!child?.pid) {
    console.error('Failed to start LocalChat daemon');
    process.exit(1);
  }
  fs.writeFileSync(pidPath, `${child.pid}\n`, 'utf8');
  const displayHost = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;
  const daemonScheme = HTTPS_ENABLED ? 'https' : 'http';
  const daemonPort = HTTPS_ENABLED ? HTTPS_PORT : PORT;
  console.log(`Started LocalChat daemon (PID ${child.pid})`);
  console.log(`URL:  ${daemonScheme}://${displayHost}:${daemonPort}`);
  console.log(`Logs: ${logPath}`);
  process.exit(0);
}

const MODEL_SETTINGS_DEFAULTS = {
  numCtx: 8192,
  keepAlive: '30m',
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  numPredict: -1,
  repeatPenalty: 1.1,
  seed: -1,
};

const SETTINGS_DEFAULTS = {
  systemPrompt: '',
  ...MODEL_SETTINGS_DEFAULTS,
  enabledTools: [],
};

let appSettings = { ...SETTINGS_DEFAULTS };

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function numberValue(value, fallback, min, max) {
  if (value === '' || value === null || value === undefined) return clampNumber(fallback, min, max);
  const n = Number(value);
  if (!Number.isFinite(n)) return clampNumber(Number(fallback) || 0, min, max);
  return clampNumber(n, min, max);
}

function intValue(value, fallback, min, max) {
  return Math.round(numberValue(value, fallback, min, max));
}

const DURATION_PART = String.raw`\d+(?:\.\d+)?(?:ns|us|µs|μs|ms|s|m|h)`;
const DURATION_RE = new RegExp(`^(?:${DURATION_PART})+$`);

function sanitizeKeepAlive(value, fallback = MODEL_SETTINGS_DEFAULTS.keepAlive) {
  if (value === -1 || value === '-1') return -1;
  if (value === 0 || value === '0') return 0;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '-1') return -1;
    if (trimmed === '0') return 0;
    if (trimmed === '') return fallback;
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed); // seconds
    if (DURATION_RE.test(trimmed)) return trimmed;
  }
  return fallback;
}

function sanitizeModelSettings(input = {}, base = MODEL_SETTINGS_DEFAULTS) {
  const src = { ...base, ...(input || {}) };
  return {
    numCtx: intValue(src.numCtx, base.numCtx ?? MODEL_SETTINGS_DEFAULTS.numCtx, 128, 1_000_000),
    keepAlive: sanitizeKeepAlive(src.keepAlive, base.keepAlive ?? MODEL_SETTINGS_DEFAULTS.keepAlive),
    temperature: numberValue(src.temperature, base.temperature ?? MODEL_SETTINGS_DEFAULTS.temperature, 0, 2),
    topP: numberValue(src.topP, base.topP ?? MODEL_SETTINGS_DEFAULTS.topP, 0, 1),
    topK: intValue(src.topK, base.topK ?? MODEL_SETTINGS_DEFAULTS.topK, 0, 1000),
    numPredict: intValue(src.numPredict, base.numPredict ?? MODEL_SETTINGS_DEFAULTS.numPredict, -2, 1_000_000),
    repeatPenalty: numberValue(src.repeatPenalty, base.repeatPenalty ?? MODEL_SETTINGS_DEFAULTS.repeatPenalty, 0, 2),
    seed: intValue(src.seed, base.seed ?? MODEL_SETTINGS_DEFAULTS.seed, -1, 2_147_483_647),
  };
}

function sanitizeSystemPrompt(value) {
  return typeof value === 'string' ? value.slice(0, 8000) : '';
}

function sanitizeAppSettings(input = {}, base = SETTINGS_DEFAULTS) {
  const src = { ...base, ...(input || {}) };
  return {
    systemPrompt: sanitizeSystemPrompt(src.systemPrompt),
    ...sanitizeModelSettings(src, base),
    enabledTools: normalizeEnabledTools(src.enabledTools),
  };
}

async function loadAppSettings() {
  try {
    const raw = await fsp.readFile(SETTINGS_FILE, 'utf8');
    appSettings = sanitizeAppSettings(JSON.parse(raw), SETTINGS_DEFAULTS);
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('Failed to load settings, using defaults:', err.message);
    appSettings = { ...SETTINGS_DEFAULTS };
  }
}

let settingsSaveChain = Promise.resolve();

function persistAppSettings() {
  const snapshot = JSON.stringify(appSettings, null, 2);
  settingsSaveChain = settingsSaveChain
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      await fsp.writeFile(SETTINGS_FILE, snapshot, 'utf8');
    })
    .catch((err) => console.error('Failed to save settings:', err.message));
  return settingsSaveChain;
}

let conversations = [];

function now() {
  return new Date().toISOString();
}

async function loadConversations() {
  try {
    const raw = await fsp.readFile(CONVERSATIONS_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (Array.isArray(data)) conversations = data;
    else if (Array.isArray(data?.conversations)) conversations = data.conversations;
    else conversations = [];
  } catch (err) {
    if (err.code === 'ENOENT') conversations = [];
    else {
      console.error('Failed to load conversations, starting fresh:', err.message);
      conversations = [];
    }
  }
}

// Serialized writes so concurrent saves can't clobber each other.
let saveChain = Promise.resolve();

function persist() {
  const snapshot = JSON.stringify(conversations, null, 2);
  saveChain = saveChain
    .then(async () => {
      await fsp.mkdir(DATA_DIR, { recursive: true });
      await fsp.writeFile(CONVERSATIONS_FILE, snapshot, 'utf8');
    })
    .catch((err) => console.error('Failed to save conversations:', err.message));
  return saveChain;
}

function findConversation(id) {
  return conversations.find((c) => c.id === id);
}

function createConversation(model, sourceSettings = appSettings) {
  const source = sourceSettings || appSettings;
  const sourceModelSettings = { ...source, ...(source.settings || {}) };
  const conv = {
    id: crypto.randomUUID(),
    title: 'New chat',
    model: model || DEFAULT_MODEL,
    systemPrompt: sanitizeSystemPrompt(source.systemPrompt),
    settings: sanitizeModelSettings(sourceModelSettings, MODEL_SETTINGS_DEFAULTS),
    enabledTools: normalizeEnabledTools(source.enabledTools || source.settings?.enabledTools || appSettings.enabledTools || []),
    createdAt: now(),
    updatedAt: now(),
    messages: [],
  };
  conversations.push(conv);
  return conv;
}

function titleFromMessage(content) {
  const cleaned = String(content).replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New chat';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trimEnd()}…` : cleaned;
}

function conversationSummary(c) {
  return {
    id: c.id,
    title: c.title,
    model: c.model,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    messageCount: c.messages.length,
  };
}

function sortedConversations() {
  return [...conversations].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

// ---------------------------------------------------------------------------
// Attachments (text/code files attached to a user message)
// ---------------------------------------------------------------------------

const MAX_ATTACHMENTS = 4;
const MAX_ATTACHMENT_CHARS = 262144; // 256K characters per file

function sanitizeAttachments(input) {
  if (input === undefined) return { attachments: [] };
  if (!Array.isArray(input)) return { error: 'attachments must be an array' };
  if (input.length > MAX_ATTACHMENTS) {
    return { error: `attachments must contain at most ${MAX_ATTACHMENTS} files` };
  }
  const attachments = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') {
      return { error: 'each attachment must be an object with a name and text content' };
    }
    const name = typeof item.name === 'string'
      ? item.name.replace(/[\r\n]+/g, ' ').trim().slice(0, 255)
      : '';
    if (!name) return { error: 'each attachment must have a name' };
    if (typeof item.content !== 'string') {
      return { error: `attachment "${name}" must have text content` };
    }
    if (item.content.length > MAX_ATTACHMENT_CHARS) {
      return { error: `attachment "${name}" is too large (max ${MAX_ATTACHMENT_CHARS} characters)` };
    }
    attachments.push({ name, content: item.content });
  }
  return { attachments };
}

// ---------------------------------------------------------------------------
// Ollama helpers
// ---------------------------------------------------------------------------

function friendlyOllamaError(err, model) {
  const msg = err?.message || String(err);
  const causeCode = err?.cause?.code || '';

  if (causeCode === 'ECONNREFUSED' || /fetch failed|ECONNREFUSED|connect/i.test(msg)) {
    return `Cannot reach Ollama at ${OLLAMA_HOST}. Is Ollama running? (Start it with "ollama serve".)`;
  }
  if (/not found/i.test(msg)) {
    if (/pull/i.test(msg)) return msg; // Ollama already suggests pulling
    const base = msg.replace(/[.!?\s]+$/, '');
    const hint = model ? `. Try pulling it first: ollama pull ${model}` : '';
    return `${base}${hint}`;
  }
  return msg;
}

async function fetchOllamaModels() {
  const res = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Ollama /api/tags responded with ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data.models) ? data.models : [];

  return list
    .map((m) => ({
      name: m.name || m.model,
      model: m.model || m.name,
      size: m.size ?? null,
      family: m.details?.family ?? '',
      parameterSize: m.details?.parameter_size ?? '',
      quantization: m.details?.quantization_level ?? '',
      contextLength: m.details?.context_length ?? null,
      capabilities: Array.isArray(m.capabilities) ? m.capabilities : [],
      modifiedAt: m.modified_at ?? '',
      remote: Boolean(m.remote_model || m.remote_host),
    }))
    .filter((m) => {
      // Hide embedding-only models; keep anything that can chat/complete.
      const caps = m.capabilities;
      if (caps.length === 0) return true;
      if (caps.includes('completion')) return true;
      return !caps.includes('embedding');
    })
    .filter((m) => Boolean(m.name));
}

async function pickDefaultModel() {
  if (process.env.DEFAULT_MODEL) return DEFAULT_MODEL;
  try {
    const models = await fetchOllamaModels();
    if (models.length > 0) return models[0].name;
  } catch {
    /* fall through to static default */
  }
  return DEFAULT_MODEL;
}

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', async (req, res) => {
  let ollamaReachable = false;
  let ollamaVersion = null;
  let error = null;
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/version`, { signal: AbortSignal.timeout(5_000) });
    ollamaReachable = r.ok;
    if (r.ok) {
      const data = await r.json().catch(() => ({}));
      ollamaVersion = data.version ?? null;
    }
  } catch (err) {
    error = friendlyOllamaError(err);
  }
  res.json({ ok: true, ollamaReachable, ollamaVersion, ollamaHost: OLLAMA_HOST, error });
});

app.get('/api/models', async (req, res) => {
  try {
    const models = await fetchOllamaModels();
    const defaultModel = process.env.DEFAULT_MODEL
      ? DEFAULT_MODEL
      : models.some((m) => m.name === DEFAULT_MODEL)
        ? DEFAULT_MODEL
        : models[0]?.name || DEFAULT_MODEL;
    res.json({ models, defaultModel });
  } catch (err) {
    res.json({ models: [], defaultModel: DEFAULT_MODEL, error: friendlyOllamaError(err) });
  }
});

// --- Tools / plugins -----------------------------------------------------------

app.get('/api/tools', (req, res) => {
  res.json({
    tools: listTools(),
    mcpConfigPath: mcpConfigLocation(),
    pluginsDir: pluginsLocation(),
    maxToolRounds: Number(process.env.MAX_TOOL_ROUNDS) || 8,
    webSearchProvider: (process.env.WEB_SEARCH_PROVIDER || 'duckduckgo').toLowerCase(),
    webFetchProvider: (process.env.WEB_FETCH_PROVIDER || 'direct').toLowerCase(),
    duckduckgoConfigured: true,
    ollamaApiKeyConfigured: Boolean(process.env.OLLAMA_API_KEY),
    braveSearchConfigured: Boolean(process.env.BRAVE_SEARCH_API_KEY),
    tavilySearchConfigured: Boolean(process.env.TAVILY_API_KEY),
  });
});

app.post('/api/tools/reload', async (req, res) => {
  try { await reloadTools(); res.json({ ok: true, tools: listTools() }); }
  catch (err) { res.status(500).json({ error: err.message || 'Failed to reload tools' }); }
});

app.get('/api/plugins', (req, res) => {
  res.json({ tools: listTools(), pluginsDir: pluginsLocation(), mcpConfigPath: mcpConfigLocation() });
});

// --- App settings ------------------------------------------------------------

app.get('/api/settings', (req, res) => {
  res.json(appSettings);
});

app.patch('/api/settings', async (req, res) => {
  const patch = req.body ?? {};
  if (typeof patch !== 'object' || Array.isArray(patch)) return res.status(400).json({ error: 'settings must be an object' });
  appSettings = sanitizeAppSettings({ ...appSettings, ...patch }, appSettings);
  await persistAppSettings();
  res.json(appSettings);
});

// --- Conversations CRUD ----------------------------------------------------

app.get('/api/conversations', (req, res) => {
  res.json(sortedConversations().map(conversationSummary));
});

app.post('/api/conversations', async (req, res) => {
  const model = typeof req.body?.model === 'string' && req.body.model.trim() ? req.body.model.trim() : undefined;
  const conv = createConversation(model || (await pickDefaultModel()));
  if (typeof req.body?.title === 'string' && req.body.title.trim()) conv.title = req.body.title.trim();
  await persist();
  res.status(201).json(conv);
});

app.get('/api/conversations/:id', (req, res) => {
  const conv = findConversation(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  res.json(conv);
});

app.patch('/api/conversations/:id', async (req, res) => {
  const conv = findConversation(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });

  const { title, model, systemPrompt, settings, enabledTools } = req.body ?? {};

  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'title must be a non-empty string' });
    conv.title = title.trim().slice(0, 200);
  }
  if (model !== undefined) {
    if (typeof model !== 'string' || !model.trim()) return res.status(400).json({ error: 'model must be a non-empty string' });
    conv.model = model.trim();
  }
  if (systemPrompt !== undefined) {
    if (typeof systemPrompt !== 'string') return res.status(400).json({ error: 'systemPrompt must be a string' });
    conv.systemPrompt = systemPrompt.slice(0, 8000);
  }
  if (settings !== undefined) {
    if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
      return res.status(400).json({ error: 'settings must be an object' });
    }
    const base = conv.settings || MODEL_SETTINGS_DEFAULTS;
    conv.settings = sanitizeModelSettings({ ...base, ...settings }, base);
  }
  if (enabledTools !== undefined) {
    if (!Array.isArray(enabledTools)) return res.status(400).json({ error: 'enabledTools must be an array' });
    conv.enabledTools = normalizeEnabledTools(enabledTools);
  }

  conv.updatedAt = now();
  await persist();
  res.json(conv);
});

app.delete('/api/conversations/:id', async (req, res) => {
  const idx = conversations.findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Conversation not found' });
  conversations.splice(idx, 1);
  await persist();
  res.json({ ok: true });
});

// --- Chat (streaming) -------------------------------------------------------

app.post('/api/chat', async (req, res) => {
  const body = req.body ?? {};
  const { conversationId, content, model, think, attachments, editFromIndex } = body;

  if (typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ error: 'content is required and must be a non-empty string' });
  }
  if (conversationId !== undefined && typeof conversationId !== 'string') {
    return res.status(400).json({ error: 'conversationId must be a string' });
  }
  if (model !== undefined && typeof model !== 'string') {
    return res.status(400).json({ error: 'model must be a string' });
  }
  if (think !== undefined && typeof think !== 'boolean') {
    return res.status(400).json({ error: 'think must be a boolean' });
  }
  if (body.enabledTools !== undefined && !Array.isArray(body.enabledTools)) {
    return res.status(400).json({ error: 'enabledTools must be an array' });
  }

  const sanitized = sanitizeAttachments(attachments);
  if (sanitized.error) return res.status(400).json({ error: sanitized.error });

  if (editFromIndex !== undefined) {
    if (!Number.isInteger(editFromIndex) || editFromIndex < 0) {
      return res.status(400).json({ error: 'editFromIndex must be a non-negative integer' });
    }
    if (!conversationId) {
      return res.status(400).json({ error: 'editFromIndex requires a conversationId' });
    }
  }

  // Find or create the conversation
  let conv;
  if (conversationId) {
    conv = findConversation(conversationId);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  } else {
    conv = createConversation(undefined, appSettings);
  }

  // Edit & resend / regenerate: truncate the conversation at the edited user
  // message, then append the new content as a fresh turn. This keeps the
  // stored history in sync with the client, which truncates its local copy
  // to the same index before streaming the replacement response.
  if (editFromIndex !== undefined) {
    const target = conv.messages[editFromIndex];
    if (!target || target.role !== 'user') {
      return res.status(400).json({ error: 'editFromIndex must point to a user message' });
    }
    conv.messages = conv.messages.slice(0, editFromIndex);
    if (conv.messages.length === 0) conv.title = 'New chat';
  }

  const requestedModel = typeof model === 'string' && model.trim() ? model.trim() : '';
  const chosenModel = requestedModel || conv.model || DEFAULT_MODEL;
  conv.model = chosenModel;

  const isFirstUserMessage = !conv.messages.some((m) => m.role === 'user');
  const userMessage = { role: 'user', content, createdAt: now() };
  if (sanitized.attachments.length > 0) userMessage.attachments = sanitized.attachments;
  conv.messages.push(userMessage);
  if (isFirstUserMessage && (!conv.title || conv.title === 'New chat')) {
    conv.title = titleFromMessage(content);
  }
  conv.updatedAt = now();
  await persist();

  // --- streaming response (newline-delimited JSON) ---
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const send = (obj) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(JSON.stringify(obj) + '\n');
  };

  send({ type: 'conversation', conversationId: conv.id, title: conv.title, model: conv.model });

  let clientAborted = false;

  const ollamaController = new AbortController();

  // If the client disconnects mid-stream, stop generation upstream.
  res.on('close', () => {
    if (!res.writableEnded) {
      clientAborted = true;
      ollamaController.abort();
    }
  });

  try {
    const modelSettings = sanitizeModelSettings(
      { ...appSettings, ...(conv.settings || {}) },
      MODEL_SETTINGS_DEFAULTS,
    );
    const enabledTools = Array.isArray(body.enabledTools)
      ? normalizeEnabledTools(body.enabledTools)
      : normalizeEnabledTools(conv.enabledTools || appSettings.enabledTools || []);

    const result = await runOllamaAgent(conv, {
      chosenModel,
      think: think === true,
      modelSettings,
      enabledTools,
      send,
      signal: ollamaController.signal,
      persist,
      ollamaHost: OLLAMA_HOST,
    });

    send({ type: 'done', message: result.message, conversationId: conv.id, title: conv.title });
    res.end();
  } catch (err) {
    const aborted = err?.name === 'AbortError' || clientAborted;
    conv.updatedAt = now();
    await persist();

    if (aborted && clientAborted) {
      try { res.end(); } catch { /* client already gone */ }
    } else if (!res.writableEnded) {
      const message = friendlyOllamaError(err, chosenModel);
      send({ type: 'error', error: message });
      res.end();
    } else {
      try { res.end(); } catch { /* noop */ }
    }
  }
});

// ---------------------------------------------------------------------------
// Serve built frontend in production (if present)
// ---------------------------------------------------------------------------

const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(frontendDist, 'index.html'), (err) => err && next());
  });
}

// 404 for unknown API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Error handler
app.use((err, req, res, next) => {  // eslint-disable-line no-unused-vars
  console.error('Unhandled error:', err);
  if (res.headersSent) return res.end();
  const status = Number(err.status || err.statusCode) || 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

await loadConversations();
await loadAppSettings();
await initializeTools();

function lanAddresses() {
  const addresses = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) addresses.push(info.address);
    }
  }
  return [...new Set(addresses)];
}

const server = app.listen(PORT, HOST, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const address of lanAddresses()) console.log(`  → LAN:    http://${address}:${PORT}`);
  }
  console.log(`Bound host: ${HOST}`);
  console.log(`Ollama host: ${OLLAMA_HOST}`);
  console.log(`Conversations file: ${CONVERSATIONS_FILE}`);
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal}: shutting down…`);
  const forceTimer = setTimeout(() => process.exit(0), 5_000);
  forceTimer.unref();
  try { await persist(); } catch (err) { console.error('Failed to persist conversations:', err.message); }
  try { await shutdownTools(); } catch (err) { console.error('Failed to stop tools/MCP:', err.message); }
  server.close(() => process.exit(0));
}

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });
