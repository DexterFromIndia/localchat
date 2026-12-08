import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Brain, FileText, Loader2, Mic, Paperclip, Square, X } from 'lucide-react';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  formatFileSize,
  isTextFile,
  textFileSize,
} from '../lib/chat.js';
import { apiUrl } from '../lib/api.js';
import { blobToWav16k, micSupported, pickMicMimeType } from '../lib/speech.js';

const MAX_RECORDING_SECS = 120;

function formatRecordTime(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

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
  sttAvailable,
}) {
  const fileInputRef = useRef(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);

  // --- microphone dictation (Whisper STT) -----------------------------------
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const recordTimerRef = useRef(null);
  const recordStartedAtRef = useRef(0);
  const discardRecordingRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const canRecord = micSupported();
  const sttConfigured = sttAvailable !== false;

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

  // --- dictation --------------------------------------------------------------

  function stopRecordTracks() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  function clearRecordTimer() {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }

  async function startRecording() {
    if (recording || transcribing) return;
    if (!canRecord) {
      notify?.('Microphone recording is not supported in this browser (a secure context is required)', 'error');
      return;
    }
    if (!sttConfigured) {
      notify?.('Speech-to-text is not configured on the server — see README', 'error');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (err) {
      const name = err?.name || '';
      notify?.(
        name === 'NotAllowedError'
          ? 'Microphone permission was denied'
          : name === 'NotFoundError'
            ? 'No microphone was found'
            : 'Could not access the microphone',
        'error',
      );
      return;
    }

    const mimeType = pickMicMimeType();
    let recorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      notify?.('Recording is not supported in this browser', 'error');
      return;
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    chunksRef.current = [];
    discardRecordingRef.current = false;
    recorder.ondataavailable = (e) => {
      if (e.data?.size) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => { void finalizeRecording(recorder); };
    recorder.start(250);

    recordStartedAtRef.current = Date.now();
    setRecordSecs(0);
    setRecording(true);
    clearRecordTimer();
    recordTimerRef.current = setInterval(() => {
      const secs = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
      setRecordSecs(secs);
      if (secs >= MAX_RECORDING_SECS) void stopRecording();
    }, 500);
  }

  function stopRecording() {
    const rec = recorderRef.current;
    clearRecordTimer();
    if (!rec || rec.state === 'inactive') {
      setRecording(false);
      stopRecordTracks();
      return;
    }
    discardRecordingRef.current = false;
    try { rec.stop(); } catch { /* onstop still finalizes via state check */ }
  }

  async function finalizeRecording(recorder) {
    clearRecordTimer();
    setRecording(false);
    recorderRef.current = null;
    stopRecordTracks();
    if (discardRecordingRef.current) {
      chunksRef.current = [];
      return;
    }
    const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
    chunksRef.current = [];
    if (!blob.size) {
      notify?.('Recording was empty', 'error');
      return;
    }
    await transcribeBlob(blob);
  }

  async function transcribeBlob(blob) {
    setTranscribing(true);
    try {
      let uploadBlob;
      let fileName = 'recording.wav';
      try {
        uploadBlob = await blobToWav16k(blob);
      } catch {
        // Browser couldn't decode its own recording format — send it as-is
        // (the python Whisper engine can usually handle webm/m4a).
        uploadBlob = blob;
        fileName = blob.type.includes('mp4') ? 'recording.m4a' : blob.type.includes('ogg') ? 'recording.ogg' : 'recording.webm';
      }
      const form = new FormData();
      form.append('audio', uploadBlob, fileName);
      const res = await fetch(apiUrl('/api/transcribe'), { method: 'POST', body: form });
      let data = {};
      try { data = await res.json(); } catch { /* keep defaults */ }
      if (!res.ok) throw new Error(data.error || `Transcription failed (${res.status})`);
      const text = (data.text || '').trim();
      if (!text) {
        notify?.('No speech detected in that recording', 'error');
        return;
      }
      const current = valueRef.current || '';
      onChange(current && !/\s$/.test(current) ? `${current} ${text}` : `${current}${text}`);
      inputRef.current?.focus();
    } catch (err) {
      notify?.(err?.message || 'Transcription failed', 'error');
    } finally {
      setTranscribing(false);
    }
  }

  // Stop capture if the composer unmounts mid-recording (discard, don't send).
  useEffect(() => () => {
    discardRecordingRef.current = true;
    clearRecordTimer();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try { rec.stop(); } catch { /* noop */ }
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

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
              className={`composer-tool-btn mic-btn ${recording ? 'recording' : ''} ${!sttConfigured || !canRecord ? 'unavailable' : ''}`}
              onClick={recording ? () => stopRecording() : () => void startRecording()}
              disabled={streaming || transcribing}
              title={
                recording
                  ? 'Stop recording and transcribe'
                  : transcribing
                    ? 'Transcribing with Whisper…'
                    : !sttConfigured
                      ? 'Speech-to-text is not configured on the server (see README)'
                      : !canRecord
                        ? 'Microphone recording is not supported in this browser (a secure context is required)'
                        : 'Dictate — transcribed by Whisper'
              }
              aria-label={recording ? 'Stop recording and transcribe' : transcribing ? 'Transcribing' : 'Dictate with microphone'}
              aria-pressed={recording}
            >
              {transcribing ? (
                <Loader2 size={17} className="spin" aria-hidden="true" />
              ) : (
                <Mic size={17} aria-hidden="true" />
              )}
              {recording ? (
                <span className="mic-state" aria-hidden="true">
                  <span className="mic-dot" />
                  <span className="mic-timer">{formatRecordTime(recordSecs)}</span>
                </span>
              ) : null}
            </button>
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
        {recording
          ? 'Recording… click the microphone again to transcribe'
          : transcribing
            ? 'Transcribing with Whisper…'
            : dragging
              ? 'Drop text or code files to attach them'
              : `${model ? `${model} · ` : ''}Responses are generated locally. Verify important information.`}
      </p>
    </footer>
  );
}
