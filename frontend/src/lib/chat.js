// Shared chat domain helpers: settings shapes, conversation grouping,
// relative times, and attachment limits (mirrored server-side in
// backend/server.js — keep the two in sync).

export const MEMORY_TYPES = ['fact', 'preference', 'instruction', 'episode', 'note', 'procedure', 'goal', 'context'];
export const MEMORY_DEFAULTS = {
  memoryEnabled: true,
  memoryTypes: [...MEMORY_TYPES],
  memoryTopK: 5,
  ragEnabled: true,
  ragTopK: 5,
  autoMemory: false,
  memoryScope: 'conversation',
};

export const SETTINGS_DEFAULTS = {
  systemPrompt: '',
  numCtx: 8192,
  keepAlive: '30m',
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  numPredict: -1,
  repeatPenalty: 1.1,
  seed: -1,
  enabledTools: [],   // built-in / MCP / local plugin tools enabled for this chat
  memory: { ...MEMORY_DEFAULTS },
};

export const MODEL_SETTING_KEYS = ['numCtx', 'keepAlive', 'temperature', 'topP', 'topK', 'numPredict', 'repeatPenalty', 'seed'];

export function cloneSettings(settings) {
  return { ...SETTINGS_DEFAULTS, ...(settings || {}), memory: { ...MEMORY_DEFAULTS, ...(settings?.memory || {}) } };
}

export function modelSettingsPayload(settings) {
  const payload = {};
  for (const key of MODEL_SETTING_KEYS) payload[key] = settings[key];
  return payload;
}

export function settingsFromConversation(conv, defaults = SETTINGS_DEFAULTS) {
  return {
    ...cloneSettings(defaults),
    ...(conv?.settings || {}),
    systemPrompt: typeof conv?.systemPrompt === 'string' ? conv.systemPrompt : (defaults.systemPrompt || ''),
    enabledTools: Array.isArray(conv?.enabledTools) ? conv.enabledTools : (defaults.enabledTools || []),
    memory: { ...MEMORY_DEFAULTS, ...(defaults.memory || {}), ...(conv?.memory || {}) },
  };
}

// ---------------------------------------------------------------------------
// Conversation list helpers
// ---------------------------------------------------------------------------

export function conversationGroups(list) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const weekAgo = new Date(today);
  weekAgo.setDate(today.getDate() - 7);
  const monthAgo = new Date(today);
  monthAgo.setDate(today.getDate() - 30);

  const groups = { Today: [], Yesterday: [], 'Previous 7 days': [], 'Previous 30 days': [], Older: [] };

  for (const c of list) {
    const date = new Date(c.updatedAt || c.createdAt || 0);
    const day = new Date(date);
    day.setHours(0, 0, 0, 0);
    if (day >= today) groups.Today.push(c);
    else if (day >= yesterday) groups.Yesterday.push(c);
    else if (day >= weekAgo) groups['Previous 7 days'].push(c);
    else if (day >= monthAgo) groups['Previous 30 days'].push(c);
    else groups.Older.push(c);
  }

  return Object.entries(groups)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

export function formatRelativeTime(iso) {
  const date = new Date(iso || 0);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatTokenCount(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toLocaleString()} tokens` : 'Not set';
}

export function formatKeepAlive(value) {
  if (value === 0 || value === '0') return 'Unload immediately';
  if (value === -1 || value === '-1') return 'Keep indefinitely';
  return value ? String(value) : 'Not set';
}

// ---------------------------------------------------------------------------
// Attachments (text/code files only — the backend accepts text content and
// folds it into the prompt; see sanitizeAttachments in backend/server.js)
// ---------------------------------------------------------------------------

export const MAX_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_BYTES = 256 * 1024;

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'log', 'tex',
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'svelte',
  'py', 'rb', 'go', 'rs', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'php', 'swift', 'kt', 'kts', 'scala', 'pl', 'lua', 'r',
  'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
  'json', 'jsonc', 'csv', 'tsv', 'xml', 'svg', 'html', 'htm', 'css', 'scss', 'sass', 'less',
  'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'env', 'sql', 'graphql', 'proto', 'dockerfile',
]);

export function isTextFile(file) {
  if (!file) return false;
  const type = (file.type || '').toLowerCase();
  if (type.startsWith('text/')) return true;
  if (['application/json', 'application/xml', 'application/javascript', 'application/typescript', 'application/x-sh'].includes(type)) {
    return true;
  }
  const name = (file.name || '').toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() : '';
  if (TEXT_EXTENSIONS.has(ext)) return true;
  // Extensionless files (Dockerfile, Makefile, LICENSE…) with no MIME type:
  // accept and let the binary sniff in the composer reject actual binaries.
  return !ext && !file.type;
}

export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function textFileSize(content) {
  return new Blob([content || '']).size;
}
