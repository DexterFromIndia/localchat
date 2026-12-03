import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, FileText, Pencil, RotateCcw } from 'lucide-react';
import Markdown from './Markdown.jsx';
import { formatFileSize, textFileSize } from '../lib/chat.js';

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

function ToolCalls({ calls = [] }) {
  if (!calls.length) return null;
  return (
    <div className="tool-calls" aria-label="Tool calls">
      {calls.map((call, i) => {
        const args = toolArguments(call);
        const result = call.result || call.content || '';
        const status = call.status || (result ? 'done' : 'requested');
        return (
          <details className={`tool-call ${call.error || status === 'error' ? 'error' : ''}`} key={call.id || `${toolName(call)}-${i}`} open={status === 'running'}>
            <summary>
              <span className="tool-call-name">{toolName(call)}</span>
              <span className="tool-call-status">{status}</span>
            </summary>
            {formatToolValue(args) ? <pre className="tool-call-args">{formatToolValue(args)}</pre> : null}
            {result ? <pre className="tool-call-result">{result}</pre> : null}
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

  return (
    <article className="message assistant">
      <span className="sr-only">Assistant response:</span>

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
