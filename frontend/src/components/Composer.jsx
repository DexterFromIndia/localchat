import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Brain, FileText, Paperclip, Square, X } from 'lucide-react';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  formatFileSize,
  isTextFile,
  textFileSize,
} from '../lib/chat.js';

const ACCEPTED_TYPES = [
  '.txt', '.md', '.markdown', '.log', '.tex',
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte',
  '.py', '.rb', '.go', '.rs', '.java', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.swift', '.kt', '.scala', '.pl', '.lua', '.r',
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd',
  '.json', '.jsonc', '.csv', '.tsv', '.xml', '.svg', '.html', '.htm', '.css', '.scss', '.sass', '.less',
  '.yml', '.yaml', '.toml', '.ini', '.cfg', '.conf', '.env', '.sql', '.graphql', '.proto',
  'text/*',
].join(',');

export default function Composer({
  value,
  onChange,
  onSubmit,
  streaming,
  onStop,
  thinking,
  onToggleThinking,
  attachments,
  setAttachments,
  notify,
  inputRef,
  model,
}) {
  const fileInputRef = useRef(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);

  // Auto-resize the textarea up to a readable cap.
  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
  }, [value, inputRef]);

  const canSend = !streaming && (value.trim() || attachments.length > 0);

  async function handleFiles(fileList) {
    const files = [...(fileList || [])];
    if (files.length === 0) return;
    const accepted = [];

    for (const file of files) {
      if (attachments.length + accepted.length >= MAX_ATTACHMENTS) {
        notify?.(`You can attach up to ${MAX_ATTACHMENTS} files`, 'error');
        break;
      }
      if (!isTextFile(file)) {
        notify?.(`"${file.name}" is not a text file and can't be attached`, 'error');
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        notify?.(`"${file.name}" is larger than ${formatFileSize(MAX_ATTACHMENT_BYTES)}`, 'error');
        continue;
      }
      try {
        const content = await file.text();
        // Binary sniff: text files never contain NUL bytes.
        if (content.slice(0, 8192).includes('\0')) {
          notify?.(`"${file.name}" looks like a binary file and can't be attached`, 'error');
          continue;
        }
        accepted.push({ name: file.name, content });
      } catch {
        notify?.(`Could not read "${file.name}"`, 'error');
      }
    }

    if (accepted.length > 0) {
      setAttachments((prev) => [...prev, ...accepted].slice(0, MAX_ATTACHMENTS));
    }
  }

  function removeAttachment(index) {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }

  function onTextareaKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!streaming) onSubmit();
    }
    if (e.key === 'Escape' && streaming) {
      onStop();
    }
  }

  function onPaste(e) {
    const files = e.clipboardData?.files;
    if (files && files.length > 0) {
      e.preventDefault();
      handleFiles(files);
    }
  }

  return (
    <footer className="composer">
      <div
        className={`composer-inner ${dragging ? 'dragging' : ''}`}
        onDragEnter={(e) => {
          e.preventDefault();
          dragDepthRef.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => {
          e.preventDefault();
          dragDepthRef.current -= 1;
          if (dragDepthRef.current <= 0) {
            dragDepthRef.current = 0;
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragDepthRef.current = 0;
          setDragging(false);
          if (!streaming) handleFiles(e.dataTransfer.files);
        }}
      >
        {attachments.length > 0 ? (
          <div className="attachment-chips" aria-label="Attached files">
            {attachments.map((file, i) => (
              <span className="attachment-chip" key={`${file.name}-${i}`}>
                <FileText size={13} aria-hidden="true" />
                <span className="chip-name" title={file.name}>{file.name}</span>
                <span className="chip-size">{formatFileSize(textFileSize(file.content))}</span>
                <button
                  type="button"
                  className="chip-remove"
                  onClick={() => removeAttachment(i)}
                  aria-label={`Remove attachment ${file.name}`}
                  title="Remove attachment"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <label className="sr-only" htmlFor="composer-input">Message</label>
        <textarea
          id="composer-input"
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onTextareaKeyDown}
          onPaste={onPaste}
          placeholder="Message LocalChat…"
          rows={1}
          aria-label="Message"
        />

        <div className="composer-actions">
          <div className="composer-actions-left">
            <button
              type="button"
              className="composer-tool-btn attach-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={streaming}
              title="Attach text or code files"
              aria-label="Attach files"
            >
              <Paperclip size={17} aria-hidden="true" />
              <span className="attach-label">Attach</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_TYPES}
              className="sr-only"
              aria-label="Attach text or code files"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className={`think-button ${thinking ? 'active' : ''}`}
              onClick={onToggleThinking}
              aria-pressed={thinking}
              title={thinking ? 'Thinking on for next message' : 'Thinking off'}
            >
              <Brain size={15} aria-hidden="true" />
              <span>Think</span>
            </button>
          </div>

          <div className="composer-actions-right">
            <span className="composer-hint">
              <kbd>Enter</kbd> send <span className="hint-sep">·</span> <kbd>Shift + Enter</kbd> new line
            </span>
            {streaming ? (
              <button type="button" className="send-button stop" onClick={onStop} title="Stop generating" aria-label="Stop generating">
                <Square size={13} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="send-button"
                onClick={onSubmit}
                disabled={!canSend}
                title="Send message"
                aria-label="Send message"
              >
                <ArrowUp size={17} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="footer-note">
        {dragging
          ? 'Drop text or code files to attach them'
          : `${model ? `${model} · ` : ''}Responses are generated locally. Verify important information.`}
      </p>
    </footer>
  );
}
