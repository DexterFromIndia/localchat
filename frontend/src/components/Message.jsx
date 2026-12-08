import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, FileText, Loader2, Pencil, RotateCcw, Square } from 'lucide-react';
import Markdown from './Markdown.jsx';
import BrandMark from './BrandMark.jsx';
import { formatFileSize, textFileSize } from '../lib/chat.js';
import { humanizeToolKey, summarizeToolArgs, toolMetaFor } from '../lib/toolMeta.js';

function Typing() {
  return (
    <div className="typing" aria-label="Assistant is typing">
      <span />
      <span />
      <span />
    </div>
  );
}

function AttachmentList({ attachments }) {
  if (!attachments?.length) return null;
  return (
    <div className="msg-attachments">
      {attachments.map((file, i) => (
        <details key={`${file.name}-${i}`} className="msg-attachment">
          <summary>
            <FileText size={13} aria-hidden="true" />
            <span className="msg-attachment-name">{file.name}</span>
            <span className="muted small">{formatFileSize(textFileSize(file.content))}</span>
          </summary>
          <pre>{file.content}</pre>
        </details>
      ))}
    </div>
  );
}

function UserMessage({ message, index, busy, onEditResend, notify }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const textareaRef = useRef(null);

  useEffect(() => {
    if (editing) {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }
  }, [editing]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content || '');
      notify?.('Message copied');
    } catch {
      notify?.('Could not copy message', 'error');
    }
  }

  function startEdit() {
    setDraft(message.content || '');
    setEditing(true);
  }

  function saveEdit() {
    const next = draft.trim();
    if (!next || next === (message.content || '').trim()) return;
    setEditing(false);
    onEditResend?.(index, next, message.attachments || []);
  }

  if (editing) {
    return (
      <article className="message user editing">
        <span className="sr-only">You said (editing):</span>
        <div className="edit-box">
          <label className="sr-only" htmlFor={`edit-message-${index}`}>Edit message</label>
          <textarea
            id={`edit-message-${index}`}
            ref={textareaRef}
            value={draft}
            rows={4}
            maxLength={32000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
          {message.attachments?.length ? (
            <p className="muted small edit-note">
              Attached files are kept unchanged. Edit them by starting a new chat if needed.
            </p>
          ) : null}
          <div className="edit-actions">
            <button type="button" className="btn-secondary btn-small" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary btn-small"
              disabled={!draft.trim() || draft.trim() === (message.content || '').trim()}
              onClick={saveEdit}
            >
              Save &amp; resend
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="message user">
      <span className="sr-only">You said:</span>
      <AttachmentList attachments={message.attachments} />
      <div className="user-text">{message.content}</div>
      <div className="message-actions user-actions">
        <button
          type="button"
          className="action-btn icon-only"
          onClick={copy}
          title="Copy message"
          aria-label="Copy message"
        >
          <Copy size={14} />
        </button>
        <button
          type="button"
          className="action-btn icon-only"
          onClick={startEdit}
          disabled={busy}
          title="Edit message"
          aria-label="Edit message"
        >
          <Pencil size={14} />
        </button>
      </div>
    </article>
  );
}

function formatToolValue(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

function toolName(call) { return call?.name || call?.function?.name || 'tool'; }
function toolArguments(call) { return call?.arguments ?? call?.function?.arguments ?? {}; }

function toolStatusMeta(status) {
  switch (status) {
    case 'running': return { label: 'Running', Icon: Loader2, className: 'running' };
    case 'error': return { label: 'Failed', Icon: AlertTriangle, className: 'error' };
    case 'stopped': return { label: 'Stopped', Icon: Square, className: 'stopped' };
    default: return { label: 'Done', Icon: Check, className: 'done' };
  }
}

function tryParseJson(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
}

function resultHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function ToolResultBody({ raw }) {
  const parsed = tryParseJson(raw);

  // Search results render as a real result list, not a JSON blob.
  if (parsed && Array.isArray(parsed.results) && parsed.results.length > 0) {
    return (
      <ul className="tool-result-list">
        {parsed.results.slice(0, 10).map((r, i) => (
          <li key={`${r.url || r.title}-${i}`}>
            <a href={r.url} target="_blank" rel="noreferrer noopener">
              <span className="tool-result-title">{r.title || r.url}</span>
              <ExternalLink size={12} aria-hidden="true" className="tool-result-ext" />
            </a>
            {resultHost(r.url) ? <span className="tool-result-host">{resultHost(r.url)}</span> : null}
            {r.content ? <p>{r.content}</p> : null}
          </li>
        ))}
      </ul>
    );
  }

  // Plain object results (weather, calculator, github…) render as key/value rows,
  // flattening one level of nesting (weather.current.temperature_c etc).
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const entries = [];
    for (const [key, value] of Object.entries(parsed)) {
      if (value === null || value === undefined || value === '') continue;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [subKey, subValue] of Object.entries(value)) {
          if (subValue === null || subValue === undefined || subValue === '') continue;
          entries.push([`${key}.${subKey}`, subValue]);
        }
      } else {
        entries.push([key, value]);
      }
    }
    if (entries.length > 0) {
      return (
        <dl className="tool-kv">
          {entries.slice(0, 16).map(([key, value]) => (
            <div className="tool-kv-row" key={key}>
              <dt>{humanizeToolKey(key)}</dt>
              <dd>{Array.isArray(value) ? value.map((v) => formatToolValue(v)).join(', ') : formatToolValue(value)}</dd>
            </div>
          ))}
        </dl>
      );
    }
  }

  return <pre>{formatToolValue(parsed ?? raw)}</pre>;
}

function ToolCalls({ calls = [] }) {
  if (!calls.length) return null;
  return (
    <div className="tool-calls" aria-label="Tool calls">
      {calls.map((call, i) => {
        const name = toolName(call);
        const { label, Icon } = toolMetaFor(name);
        const args = toolArguments(call);
        const result = call.result || call.content || '';
        const status = call.status || (result ? 'done' : 'running');
        const Status = toolStatusMeta(status);
        const summary = summarizeToolArgs(name, args);
        return (
          <details className={`tool-call ${Status.className}`} key={call.id || `${name}-${i}`} open={status === 'running'}>
            <summary>
              <span className="tool-chip" aria-hidden="true"><Icon size={15} /></span>
              <span className="tool-call-text">
                <span className="tool-call-name">{label}</span>
                {summary ? <span className="tool-call-summary" title={summary}>{summary}</span> : null}
              </span>
              <span className={`tool-status-pill ${Status.className}`}>
                <Status.Icon size={12} aria-hidden="true" className={status === 'running' ? 'spin' : undefined} />
                {Status.label}
              </span>
            </summary>
            {formatToolValue(args) ? <pre className="tool-call-args">{formatToolValue(args)}</pre> : null}
            {result ? <div className="tool-call-result"><ToolResultBody raw={result} /></div> : null}
          </details>
        );
      })}
    </div>
  );
}

function ToolMessage({ message }) {
  return (
    <article className="message tool" aria-label={`Tool result from ${message.tool_name || message.name || 'tool'}`}>
      <details className="tool-output">
        <summary>Tool result · {message.tool_name || message.name || 'tool'}</summary>
        <pre>{message.content || ''}</pre>
      </details>
    </article>
  );
}

function AssistantMessage({ message, isLastAssistant, busy, onRegenerate, notify }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content || '');
      setCopied(true);
      notify?.('Response copied');
      setTimeout(() => setCopied(false), 1500);
    } catch {
      notify?.('Could not copy response', 'error');
    }
  }

  const showActions = !message.streaming && Boolean(message.content || message.error);
  const sentAt = message.createdAt
    ? new Date(message.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : '';

  return (
    <article className="message assistant">
      <span className="sr-only">Assistant response:</span>
      <div className="assistant-id">
        <BrandMark size={20} />
        <span>LocalChat</span>
        {sentAt ? <time dateTime={message.createdAt}>{sentAt}</time> : null}
      </div>

      {message.thinking ? (
        <details className="thinking">
          <summary>Reasoning</summary>
          <div className="thinking-body">
            <Markdown content={message.thinking} notify={notify} />
          </div>
        </details>
      ) : null}

      <ToolCalls calls={message.toolCalls || message.tool_calls || []} />

      {message.content ? (
        <div className="markdown">
          <Markdown content={message.content} notify={notify} />
          {message.streaming ? <span className="cursor" aria-hidden="true" /> : null}
        </div>
      ) : null}

      {message.streaming && !message.content && !message.thinking ? <Typing /> : null}

      {!message.streaming && !message.content && !message.error && !message.thinking ? (
        <p className="muted">(no response)</p>
      ) : null}

      {message.error ? (
        <div className="error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{message.error}</span>
        </div>
      ) : null}

      {showActions ? (
        <div className="message-actions">
          {message.content ? (
            <button
              type="button"
              className="action-btn"
              onClick={copy}
              title="Copy response"
              aria-label={copied ? 'Copied' : 'Copy response'}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          ) : null}
          {isLastAssistant && onRegenerate ? (
            <button
              type="button"
              className="action-btn"
              onClick={onRegenerate}
              disabled={busy}
              title={message.error ? 'Retry response' : 'Regenerate response'}
              aria-label={message.error ? 'Retry response' : 'Regenerate response'}
            >
              <RotateCcw size={14} />
              {message.error ? 'Retry' : 'Regenerate'}
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export default function Message(props) {
  const { message } = props;
  if (message.role === 'system') return null;
  if (message.role === 'tool') return <ToolMessage message={message} />;
  if (message.role === 'user') return <UserMessage {...props} />;
  return <AssistantMessage {...props} />;
}
