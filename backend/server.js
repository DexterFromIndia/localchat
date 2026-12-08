import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import https from 'node:https';
import multer from 'multer';
import selfsigned from 'selfsigned';

import { runOllamaAgent } from './agent.js';
import {
  addMemory,
  addDocument,
  buildMemoryContext,
  clearMemories,
  extractAndStoreMemories,
  initMemory,
  listDocuments,
  listMemories,
  MEMORY_SETTINGS_DEFAULTS,
  MEMORY_TYPES,
  memoryConfig,
  removeConversationMemory,
  removeDocument,
  removeMemory,
  reindexDocuments,
  retrieveMemories,
  retrieveRagChunks,
  sanitizeMemorySettings,
  shutdownMemory,
  updateMemory,
} from './memory.js';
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
  memory: { ...MEMORY_SETTINGS_DEFAULTS },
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
    memory: sanitizeMemorySettings(src.memory, base.memory || MEMORY_SETTINGS_DEFAULTS),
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
    memory: sanitizeMemorySettings(source.memory, appSettings.memory || MEMORY_SETTINGS_DEFAULTS),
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
app.use(express.json({ limit: '4mb' }));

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

// --- Speech-to-text (Whisper) + text-to-speech (Piper) -------------------------
// STT engines, in priority order:
//   1. whisper.cpp — WHISPER_CPP_MODEL=/path/to/ggml-*.bin (binary: WHISPER_BIN,
//      else `whisper-cli`/`main` on PATH), or the bundled toolchain in
//      backend/whisper/ (see scripts/setup-speech.sh) with no config at all.
//   2. python openai-whisper — the `whisper` CLI on PATH; WHISPER_MODEL
//      (default "base", downloaded on first use).
// WHISPER_LANGUAGE: "auto" (default) or a language code such as "en".
// TTS: Piper neural voices (bundled in backend/tts/ by the setup script, or
// TTS_BIN/TTS_VOICE) rendered server-side to WAV; the browser's own voices
// are only a fallback when Piper is unavailable.

const WHISPER_CPP_MODEL = process.env.WHISPER_CPP_MODEL || '';
const WHISPER_BIN = process.env.WHISPER_BIN || '';
const WHISPER_MODEL = process.env.WHISPER_MODEL || 'base';
const WHISPER_LANGUAGE = (process.env.WHISPER_LANGUAGE || 'auto').trim();
const WHISPER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

function commandOnPath(cmd) {
  if (!cmd) return null;
  if (cmd.includes('/') || cmd.includes('\\')) return fs.existsSync(cmd) ? cmd : null;
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8' });
    if (r.status === 0) return (r.stdout || '').trim().split(/\r?\n/)[0] || cmd;
  } catch { /* fall through */ }
  return null;
}

function firstExisting(candidates) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return '';
}

// Bundled whisper.cpp toolchain (scripts/setup-speech.sh): binary in
// backend/whisper/build/bin, model in backend/whisper/models or DATA_DIR/whisper.
function bundledWhisperModel() {
  const dirs = [
    path.join(__dirname, 'whisper', 'models'),
    path.join(DATA_DIR, 'whisper'),
  ];
  const preferred = ['ggml-base.en.bin', 'ggml-base.bin', 'ggml-small.en.bin', 'ggml-small.bin', 'ggml-tiny.en.bin', 'ggml-tiny.bin'];
  for (const name of preferred) {
    const found = firstExisting(dirs.map((d) => path.join(d, name)));
    if (found) return found;
  }
  for (const dir of dirs) {
    try {
      const hit = fs.readdirSync(dir).filter((f) => /^ggml-.*\.bin$/i.test(f)).sort()[0];
      if (hit) return path.join(dir, hit);
    } catch { /* dir missing */ }
  }
  return '';
}

function bundledWhisperBin() {
  return firstExisting([
    path.join(__dirname, 'whisper', 'build', 'bin', 'whisper-cli'),
    path.join(__dirname, 'whisper', 'bin', 'whisper-cli'),
    path.join(__dirname, 'whisper', 'build', 'bin', 'main'),
  ]);
}

let whisperEngineCache = null;

function detectWhisper() {
  if (whisperEngineCache) return whisperEngineCache;
  let result;
  const bundledModel = bundledWhisperModel();
  const bundledBin = bundledWhisperBin();
  const cppModel = WHISPER_CPP_MODEL && fs.existsSync(WHISPER_CPP_MODEL) ? WHISPER_CPP_MODEL : bundledModel;
  if (WHISPER_CPP_MODEL && !fs.existsSync(WHISPER_CPP_MODEL)) {
    result = { available: false, kind: 'whisper.cpp', model: WHISPER_CPP_MODEL, hint: `WHISPER_CPP_MODEL file not found: ${WHISPER_CPP_MODEL}` };
  } else if (cppModel && (bundledBin || WHISPER_BIN || commandOnPath('whisper-cli') || commandOnPath('main'))) {
    const bin = commandOnPath(WHISPER_BIN) || bundledBin || commandOnPath('whisper-cli') || commandOnPath('main');
    result = { available: true, kind: 'whisper.cpp', model: path.basename(cppModel), modelPath: cppModel, bin };
  } else if (cppModel) {
    result = { available: false, kind: 'whisper.cpp', model: path.basename(cppModel), hint: `whisper.cpp binary not found (looked for ${WHISPER_BIN || 'whisper-cli'}). Set WHISPER_BIN to its path.` };
  } else {
    const bin = commandOnPath('whisper');
    result = bin
      ? { available: true, kind: 'openai-whisper', model: WHISPER_MODEL, bin }
      : {
          available: false,
          kind: null,
          model: WHISPER_MODEL,
          hint: 'Whisper is not set up on the server. Run: bash scripts/setup-speech.sh (installs bundled whisper.cpp + model), or set WHISPER_CPP_MODEL=/path/to/ggml-base.en.bin, or run: pip install openai-whisper',
        };
  }
  whisperEngineCache = result;
  return result;
}

function runProcess(bin, args, { input = null, cwd = undefined, timeoutMs = WHISPER_TIMEOUT_MS, label = 'Whisper' } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, cwd });
    let settled = false;
    let stdout = '';
    let stderr = '';
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(reject, new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdin.on('error', () => { /* broken pipe surfaces via close code */ });
    if (input !== null) child.stdin.end(input);
    child.stdout.on('data', (c) => { stdout = (stdout + c).slice(-1_000_000); });
    child.stderr.on('data', (c) => { stderr = (stderr + c).slice(-1_000_000); });
    child.on('error', (err) => finish(reject, err));
    child.on('close', (code) => {
      if (code === 0) {
        finish(resolve, { stdout, stderr });
      } else {
        const tail = (stderr || stdout).trim().split('\n').filter(Boolean).slice(-3).join(' ');
        finish(reject, new Error(`${label} exited with code ${code}${tail ? `: ${tail}` : ''}`));
      }
    });
  });
}

async function transcribeAudio(buffer, originalName = 'audio.wav') {
  const engine = detectWhisper();
  if (!engine.available) {
    const err = new Error(engine.hint);
    err.status = 501;
    throw err;
  }

  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'localchat-whisper-'));
  try {
    const rawExt = path.extname(originalName || '').toLowerCase();
    const ext = ['.wav', '.mp3', '.ogg', '.opus', '.webm', '.flac', '.m4a', '.aac'].includes(rawExt) ? rawExt : '.wav';
    const audioPath = path.join(dir, `input${ext}`);
    await fsp.writeFile(audioPath, buffer);

    let text = '';
    if (engine.kind === 'whisper.cpp') {
      const prefix = path.join(dir, 'out');
      const args = ['-m', engine.modelPath, '-f', audioPath, '-oj', '-of', prefix];
      if (WHISPER_LANGUAGE && WHISPER_LANGUAGE !== 'auto') args.push('-l', WHISPER_LANGUAGE);
      await runProcess(engine.bin, args);
      const data = JSON.parse(await fsp.readFile(`${prefix}.json`, 'utf8'));
      if (Array.isArray(data.transcription)) {
        text = data.transcription.map((seg) => seg.text || '').join(' ');
      } else if (typeof data.text === 'string') {
        text = data.text;
      }
    } else {
      const args = [
        audioPath,
        '--model', engine.model,
        '--output_format', 'json',
        '--output_dir', dir,
        '--fp16', 'False',
        '--verbose', 'False',
      ];
      if (WHISPER_LANGUAGE && WHISPER_LANGUAGE !== 'auto') args.push('--language', WHISPER_LANGUAGE);
      await runProcess(engine.bin, args);
      const data = JSON.parse(await fsp.readFile(path.join(dir, `input${ext}.json`), 'utf8'));
      text = typeof data.text === 'string' ? data.text : '';
    }

    return { text: text.replace(/\s+/g, ' ').trim(), engine: engine.kind, model: engine.model };
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AUDIO_BYTES, files: 1 },
});

// --- Text-to-speech (Piper neural voices) ---------------------------------------
// Piper renders natural neural speech locally. Bundled by
// scripts/setup-speech.sh into backend/tts/ (binary + voice); override with
// TTS_BIN / TTS_VOICE. When Piper is unavailable the client falls back to
// browser system voices.

const TTS_BIN = process.env.TTS_BIN || '';
const TTS_VOICE = process.env.TTS_VOICE || '';
const TTS_TIMEOUT_MS = 120 * 1000;
const MAX_TTS_CHARS = 20000;

let ttsEngineCache = null;

function detectTts() {
  if (ttsEngineCache) return ttsEngineCache;
  let result;
  const voiceDirs = [
    path.join(__dirname, 'tts', 'voices'),
    path.join(DATA_DIR, 'tts'),
  ];
  let voice = '';
  if (TTS_VOICE) {
    voice = fs.existsSync(TTS_VOICE) ? TTS_VOICE : '';
    if (!voice) {
      result = { available: false, voice: TTS_VOICE, hint: `TTS_VOICE file not found: ${TTS_VOICE}` };
      ttsEngineCache = result;
      return result;
    }
  } else {
    voice = firstExisting([
      path.join(__dirname, 'tts', 'voices', 'en_US-lessac-medium.onnx'),
      path.join(DATA_DIR, 'tts', 'en_US-lessac-medium.onnx'),
    ]);
    if (!voice) {
      for (const dir of voiceDirs) {
        try {
          const hit = fs.readdirSync(dir).filter((f) => f.endsWith('.onnx')).sort()[0];
          if (hit) { voice = path.join(dir, hit); break; }
        } catch { /* dir missing */ }
      }
    }
  }
  const bin = commandOnPath(TTS_BIN)
    || firstExisting([
      path.join(__dirname, 'tts', 'piper', 'piper'),
      path.join(__dirname, 'tts', 'bin', 'piper'),
    ])
    || commandOnPath('piper');
  result = bin && voice
    ? { available: true, bin, voice, voiceName: path.basename(voice).replace(/\.onnx$/, '') }
    : {
        available: false,
        hint: 'Natural TTS (Piper) is not set up on the server. Run: bash scripts/setup-speech.sh, or set TTS_BIN/TTS_VOICE. Falling back to browser voices.',
      };
  ttsEngineCache = result;
  return result;
}

// Strip emoji/symbols so they are never read aloud by name ("flexed biceps").
function stripEmojiForSpeech(text) {
  return String(text || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu, ' ')
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitForTts(text, maxChars = 180) {
  const plain = (text || '').trim();
  if (!plain) return [];
  const sentences = plain.match(/[^.!?\n]+[.!?]+["')\]]*\s*|[^.!?\n]+$/g) || [plain];
  const chunks = [];
  let current = '';
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (sentence.length > maxChars) {
      if (current) { chunks.push(current); current = ''; }
      for (let i = 0; i < sentence.length; i += maxChars) chunks.push(sentence.slice(i, i + maxChars).trim());
      continue;
    }
    if ((current ? `${current} ` : '').length + sentence.length > maxChars) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

// Minimal WAV handling: extract the PCM data chunk, then join chunks into one.
function parseWav(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Piper did not produce a WAV file');
  }
  let sampleRate = 22050;
  let channels = 1;
  let bitsPerSample = 16;
  let offset = 12;
  let pcm = null;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (id === 'fmt ') {
      channels = buffer.readUInt16LE(dataStart + 2);
      sampleRate = buffer.readUInt32LE(dataStart + 4);
      bitsPerSample = buffer.readUInt16LE(dataStart + 14);
    } else if (id === 'data') {
      pcm = buffer.subarray(dataStart, dataStart + size);
      break;
    }
    offset = dataStart + size + (size % 2);
  }
  if (!pcm) throw new Error('Piper WAV has no audio data');
  return { pcm, sampleRate, channels, bitsPerSample };
}

function concatWav(buffers) {
  const parts = buffers.map(parseWav);
  const { sampleRate, channels, bitsPerSample } = parts[0];
  const bytesPerSample = Math.max(1, Math.floor(bitsPerSample / 8));
  const blockAlign = channels * bytesPerSample;
  const pcm = Buffer.concat(parts.map((p) => p.pcm));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeSpeech(rawText) {
  const engine = detectTts();
  if (!engine.available) {
    const err = new Error(engine.hint);
    err.status = 501;
    throw err;
  }
  const clean = stripEmojiForSpeech(rawText).replace(/\s+/g, ' ').trim();
  if (!clean) {
    const err = new Error('Nothing to speak after removing emoji/symbols');
    err.status = 400;
    throw err;
  }

  const cacheDir = path.join(DATA_DIR, 'tts-cache');
  const cacheKey = crypto.createHash('sha256').update(`${engine.voice}\n${clean}`).digest('hex');
  const cachePath = path.join(cacheDir, `${cacheKey}.wav`);
  try {
    return await fsp.readFile(cachePath);
  } catch { /* synthesize below */ }

  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'localchat-tts-'));
  try {
    const chunks = splitForTts(clean);
    const buffers = [];
    const binDir = path.dirname(engine.bin);
    for (let i = 0; i < chunks.length; i += 1) {
      const out = path.join(dir, `chunk-${i}.wav`);
      await runProcess(engine.bin, ['--model', engine.voice, '--output_file', out], {
        input: `${chunks[i]}\n`,
        cwd: fs.existsSync(binDir) ? binDir : undefined,
        timeoutMs: TTS_TIMEOUT_MS,
        label: 'Piper',
      });
      buffers.push(await fsp.readFile(out));
    }
    const wav = chunks.length === 1 ? buffers[0] : concatWav(buffers);
    try {
      await fsp.mkdir(cacheDir, { recursive: true });
      await fsp.writeFile(cachePath, wav);
    } catch { /* cache is best-effort */ }
    return wav;
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

app.get('/api/speech/status', (req, res) => {
  const stt = detectWhisper();
  const tts = detectTts();
  res.json({
    stt: {
      available: stt.available,
      engine: stt.kind,
      model: stt.model || null,
      hint: stt.available ? null : stt.hint,
    },
    tts: {
      available: tts.available,
      engine: tts.available ? 'piper' : 'browser',
      voice: tts.available ? tts.voiceName : null,
      hint: tts.available ? null : tts.hint,
    },
  });
});

app.post('/api/tts', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim()) return res.status(400).json({ error: 'text is required' });
  if (text.length > MAX_TTS_CHARS) return res.status(413).json({ error: `text is too long (max ${MAX_TTS_CHARS} characters)` });
  try {
    const wav = await synthesizeSpeech(text);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(wav);
  } catch (e) {
    res.status(e.status || 502).json({ error: e.message || 'Text-to-speech failed' });
  }
});

app.post('/api/transcribe', (req, res) => {
  audioUpload.single('audio')(req, res, async (err) => {
    if (err) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return res.status(status).json({ error: err.message || 'Audio upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'An audio file is required (multipart field "audio")' });
    }
    try {
      const result = await transcribeAudio(req.file.buffer, req.file.originalname);
      res.json(result);
    } catch (e) {
      res.status(e.status || 502).json({ error: e.message || 'Transcription failed' });
    }
  });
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

// --- Persistent memories (facts, preferences, episodes, procedures…) --------

app.get('/api/memories', (req, res) => {
  const { conversationId, type, scope, query, includeConversation } = req.query;
  if (type && !MEMORY_TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${MEMORY_TYPES.join(', ')}` });
  res.json(listMemories({ conversationId, type, scope, query: query || '', includeConversation: includeConversation !== 'false' }));
});

app.post('/api/memories', async (req, res) => {
  try {
    const { content, type = 'note', scope = 'global', conversationId, tags, pinned, confidence, source = 'user' } = req.body ?? {};
    if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: 'content is required' });
    if (!MEMORY_TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${MEMORY_TYPES.join(', ')}` });
    if (scope !== 'global' && scope !== 'conversation') return res.status(400).json({ error: 'scope must be global or conversation' });
    if (scope === 'conversation') { if (!conversationId) return res.status(400).json({ error: 'conversationId is required' }); if (!findConversation(conversationId)) return res.status(404).json({ error: 'Conversation not found' }); }
    const memory = await addMemory({ content, type, scope, conversationId: scope === 'conversation' ? conversationId : null, tags, pinned, confidence, source });
    res.status(201).json(memory);
  } catch (err) { res.status(400).json({ error: err.message || 'Failed to add memory' }); }
});

app.post('/api/memories/clear', async (req, res) => { try { await clearMemories(req.body || {}); res.json({ ok: true }); } catch (err) { res.status(400).json({ error: err.message }); } });

app.patch('/api/memories/:id', async (req, res) => {
  try { const updated = await updateMemory(req.params.id, req.body || {}); if (!updated) return res.status(404).json({ error: 'Memory not found' }); res.json(updated); }
  catch (err) { res.status(400).json({ error: err.message || 'Failed to update memory' }); }
});

app.delete('/api/memories/:id', async (req, res) => { const removed = await removeMemory(req.params.id); if (!removed) return res.status(404).json({ error: 'Memory not found' }); res.json({ ok: true }); });

app.get('/api/memory/config', (req, res) => res.json({ ...memoryConfig(), settings: appSettings.memory || MEMORY_SETTINGS_DEFAULTS }));

// --- Retrieval-augmented generation (RAG documents / knowledge base) --------

app.get('/api/documents', (req, res) => { const { conversationId, scope, query } = req.query; res.json(listDocuments({ conversationId, scope, query: query || '' })); });

app.post('/api/documents', async (req, res) => {
  try {
    const { name, content, scope = 'global', conversationId, source = 'upload', metadata } = req.body ?? {};
    if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: 'content is required' });
    if (scope !== 'global' && scope !== 'conversation') return res.status(400).json({ error: 'scope must be global or conversation' });
    if (scope === 'conversation') { if (!conversationId) return res.status(400).json({ error: 'conversationId is required' }); if (!findConversation(conversationId)) return res.status(404).json({ error: 'Conversation not found' }); }
    const document = await addDocument({ name, content, scope, conversationId: scope === 'conversation' ? conversationId : null, source, metadata });
    res.status(201).json(document);
  } catch (err) { res.status(400).json({ error: err.message || 'Failed to add document' }); }
});

app.post('/api/documents/reindex', async (req, res) => { try { const documents = await reindexDocuments(); res.json({ ok: true, documents }); } catch (err) { res.status(500).json({ error: err.message || 'Failed to reindex documents' }); } });
app.delete('/api/documents/:id', async (req, res) => { const removed = await removeDocument(req.params.id); if (!removed) return res.status(404).json({ error: 'Document not found' }); res.json({ ok: true }); });

app.post('/api/rag/search', async (req, res) => { try { const { query, k = 5, conversationId } = req.body ?? {}; if (typeof query !== 'string' || !query.trim()) return res.status(400).json({ error: 'query is required' }); res.json(await retrieveRagChunks(query, { k, conversationId })); } catch (err) { res.status(500).json({ error: err.message || 'RAG search failed' }); } });
app.post('/api/memories/recall', async (req, res) => { try { const { query, k = 5, type, types, conversationId } = req.body ?? {}; res.json(await retrieveMemories(query || '', { k, types: types || (type ? [type] : MEMORY_TYPES), conversationId })); } catch (err) { res.status(500).json({ error: err.message || 'Memory recall failed' }); } });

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

  const { title, model, systemPrompt, settings, enabledTools, memory } = req.body ?? {};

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
  if (memory !== undefined) {
    if (typeof memory !== 'object' || memory === null || Array.isArray(memory)) return res.status(400).json({ error: 'memory must be an object' });
    conv.memory = sanitizeMemorySettings({ ...(conv.memory || MEMORY_SETTINGS_DEFAULTS), ...memory }, conv.memory || MEMORY_SETTINGS_DEFAULTS);
  }

  conv.updatedAt = now();
  await persist();
  res.json(conv);
});

app.delete('/api/conversations/:id', async (req, res) => {
  const idx = conversations.findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Conversation not found' });
  const conversationId = req.params.id;
  conversations.splice(idx, 1);
  await persist();
  try { await removeConversationMemory(conversationId); } catch (err) { console.error('Failed to remove conversation memory:', err.message); }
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
    const turnStartMessageCount = conv.messages.length;
    const modelSettings = sanitizeModelSettings(
      { ...appSettings, ...(conv.settings || {}) },
      MODEL_SETTINGS_DEFAULTS,
    );
    const enabledTools = Array.isArray(body.enabledTools)
      ? normalizeEnabledTools(body.enabledTools)
      : normalizeEnabledTools(conv.enabledTools || appSettings.enabledTools || []);
    const memSettings = sanitizeMemorySettings(
      { ...(appSettings.memory || MEMORY_SETTINGS_DEFAULTS), ...(conv.memory || {}) },
      appSettings.memory || MEMORY_SETTINGS_DEFAULTS,
    );

    let retrieval = { context: '', sources: [], retrievalMode: { memories: 'disabled', documents: 'disabled' }, embeddingErrors: [] };
    try { retrieval = await buildMemoryContext(content, conv.id, memSettings); }
    catch (err) { console.warn('Memory/RAG retrieval failed; continuing without it:', err.message); retrieval.embeddingErrors = [err.message]; }

    send({ type: 'retrieval', sources: retrieval.sources, retrievalMode: retrieval.retrievalMode, embeddingErrors: retrieval.embeddingErrors || [] });

    const result = await runOllamaAgent(conv, {
      chosenModel,
      think: think === true,
      modelSettings,
      enabledTools,
      send,
      signal: ollamaController.signal,
      persist,
      ollamaHost: OLLAMA_HOST,
      additionalSystemMessages: retrieval.context ? [retrieval.context] : [],
      responseMetadata: { sources: retrieval.sources, retrievalMode: retrieval.retrievalMode, embeddingErrors: retrieval.embeddingErrors || [] },
    });

    if (memSettings.autoMemory && !ollamaController.signal.aborted) {
      try {
        const memoriesAdded = await extractAndStoreMemories({
          userText: content,
          assistantText: result.content || result.message.content,
          conversationId: conv.id,
          scope: memSettings.memoryScope,
          model: chosenModel,
          ollamaHost: OLLAMA_HOST,
          keepAlive: modelSettings.keepAlive,
          signal: ollamaController.signal,
        });
        if (memoriesAdded.length > 0) {
          result.message.memoriesAdded = memoriesAdded;
          const lastAssistant = [...conv.messages.slice(turnStartMessageCount)].reverse().find((m) => m.role === 'assistant');
          if (lastAssistant) { lastAssistant.memoriesAdded = memoriesAdded; conv.updatedAt = now(); await persist(); }
          send({ type: 'memory_added', memories: memoriesAdded });
        }
      } catch (err) { console.warn('Auto memory extraction failed:', err.message); }
    }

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
await initMemory({ dataDir: DATA_DIR, ollamaHost: OLLAMA_HOST, embeddingModel: process.env.EMBEDDING_MODEL || 'nomic-embed-text' });
await initializeTools();

async function loadOrCreateTlsCredentials() {
  if (SSL_CERT_FILE || SSL_KEY_FILE) {
    const [key, cert] = await Promise.all([
      fsp.readFile(SSL_KEY_FILE, 'utf8'),
      fsp.readFile(SSL_CERT_FILE, 'utf8'),
    ]);
    return { key, cert };
  }
  const certDir = path.join(DATA_DIR, 'certs');
  const keyPath = path.join(certDir, 'localchat.key');
  const certPath = path.join(certDir, 'localchat.crt');
  try {
    const [key, cert] = await Promise.all([
      fsp.readFile(keyPath, 'utf8'),
      fsp.readFile(certPath, 'utf8'),
    ]);
    return { key, cert };
  } catch { /* generate below */ }

  await fsp.mkdir(certDir, { recursive: true });
  const altNames = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
  ];
  for (const ip of lanAddresses()) altNames.push({ type: 7, ip });
  const hostName = os.hostname().split('.')[0];
  if (hostName) altNames.push({ type: 2, value: hostName });

  const { private: key, cert } = await selfsigned.generate(
    [{ name: 'commonName', value: 'localhost' }],
    {
      days: 825,
      keySize: 2048,
      extensions: [{ name: 'subjectAltName', altNames }],
    },
  );
  await Promise.all([
    fsp.writeFile(keyPath, key, { mode: 0o600 }),
    fsp.writeFile(certPath, cert),
  ]);
  console.log(`Generated self-signed TLS certificate in ${certDir} (accept the browser warning once)`);
  return { key, cert };
}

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

const scheme = HTTPS_ENABLED ? 'https' : 'http';
const listenPort = HTTPS_ENABLED ? HTTPS_PORT : PORT;
let redirectServer = null;

function onListening() {
  console.log(`Backend listening on ${scheme}://localhost:${listenPort}`);
  if (HOST === '0.0.0.0' || HOST === '::') {
    for (const address of lanAddresses()) console.log(`  → LAN:    ${scheme}://${address}:${listenPort}`);
  }
  if (HTTPS_ENABLED) {
    console.log('  → TLS:      self-signed cert (browser warning on first visit is expected)');
  }
  console.log(`Bound host: ${HOST}`);
  console.log(`Ollama host: ${OLLAMA_HOST}`);
  console.log(`Conversations file: ${CONVERSATIONS_FILE}`);
}

let server;
if (HTTPS_ENABLED) {
  const { key, cert } = await loadOrCreateTlsCredentials();
  server = https.createServer({ key, cert }, app).listen(listenPort, HOST, onListening);
  if (HTTP_REDIRECT_PORT > 0) {
    redirectServer = http.createServer((req, res) => {
      const hostOnly = String(req.headers.host || 'localhost').split(':')[0];
      res.writeHead(301, { Location: `https://${hostOnly}:${HTTPS_PORT}${req.url || '/'}` });
      res.end();
    }).listen(HTTP_REDIRECT_PORT, HOST, () => {
      console.log(`HTTP→HTTPS redirect listening on http://localhost:${HTTP_REDIRECT_PORT}`);
    });
  }
} else {
  server = app.listen(listenPort, HOST, onListening);
}

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal}: shutting down…`);
  const forceTimer = setTimeout(() => process.exit(0), 5_000);
  forceTimer.unref();
  try { await persist(); } catch (err) { console.error('Failed to persist conversations:', err.message); }
  try { await shutdownMemory(); } catch (err) { console.error('Failed to persist memory/RAG:', err.message); }
  try { await shutdownTools(); } catch (err) { console.error('Failed to stop tools/MCP:', err.message); }
  try { redirectServer?.close(); } catch { /* noop */ }
  server.close(() => process.exit(0));
}

process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('SIGINT', () => { void shutdown('SIGINT'); });
