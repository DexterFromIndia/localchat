import { useEffect, useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { toolMetaFor } from '../lib/toolMeta.js';
import MemoryRagPanel from './MemoryRagPanel.jsx';

function NumberSetting({ id, label, hint, value, onChange, min, max, step = 1, suffix }) {
  return (
    <div className="setting-row">
      <label className="setting-label" htmlFor={id}>{label}</label>
      <div className="setting-input-wrap">
        <input
          id={id}
          type="number"
          value={value ?? ''}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
        {suffix ? <span className="setting-suffix">{suffix}</span> : null}
      </div>
      {hint ? <p className="setting-help">{hint}</p> : null}
    </div>
  );
}

export default function SettingsModal({
  draft,
  setDraft,
  onClose,
  onSave,
  onReset,
  onSaveAsDefaults,
  activeChat,
  scopeLabel,
  maxContext,
  availableTools = [],
  toolsInfo = {},
  onReloadTools,
  memories = [],
  documents = [],
  memoryInfo = {},
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearMemories,
  onAddDocument,
  onDeleteDocument,
  onReindexDocuments,
  error,
}) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const panel = panelRef.current;
    const previouslyFocused = document.activeElement;
    const focusableSelector = [
      'button:not([disabled])',
      'input:not([disabled])',
      'textarea:not([disabled])',
      'select:not([disabled])',
      'a[href]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');

    function getFocusable() {
      if (!panel) return [];
      return [...panel.querySelectorAll(focusableSelector)].filter((el) => !el.disabled);
    }

    getFocusable()[0]?.focus();

    function onKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = getFocusable();
      if (focusable.length === 0) { e.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (e.shiftKey && (active === first || !panel?.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !panel?.contains(active))) { e.preventDefault(); first.focus(); }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, []);

  function update(key, value) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  function toggleTool(name, checked) {
    setDraft((prev) => {
      // '*' means every tool is on; unchecking one expands to an explicit list minus it.
      const current = Array.isArray(prev.enabledTools) ? prev.enabledTools : [];
      const base = current.includes('*') ? availableTools.map((t) => t.name) : current;
      const next = checked ? [...new Set([...base, name])] : base.filter((toolName) => toolName !== name);
      return { ...prev, enabledTools: next };
    });
  }

  function setAllTools(names) {
    setDraft((prev) => ({ ...prev, enabledTools: names }));
  }

  return (
    <div
      className="modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section ref={panelRef} className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header className="settings-header">
          <div>
            <p className="eyebrow">Configuration</p>
            <h2 id="settings-title">Settings</h2>
            <p className="settings-scope"><strong>{activeChat ? 'This chat' : 'New-chat defaults'}</strong> · {scopeLabel}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={18} />
          </button>
        </header>

        <div className="settings-body">
          <section className="settings-section">
            <div className="section-heading">
              <h3>System prompt</h3>
              <span className="muted small">{(draft.systemPrompt || '').length}/8000</span>
            </div>
            <p className="setting-help">Instructions, persona, tone, constraints, and background sent before every message in this chat.</p>
            <textarea
              className="system-prompt-input"
              value={draft.systemPrompt || ''}
              maxLength={8000}
              rows={5}
              onChange={(e) => update('systemPrompt', e.target.value)}
              placeholder="e.g. You are a concise technical assistant. Prefer practical answers, cite trade-offs, and ask before making assumptions."
            />
          </section>

          <section className="settings-section">
            <h3>Context &amp; memory</h3>
            <NumberSetting
              id="setting-num-ctx"
              label="Context window"
              hint={
                <>
                  Tokens available for prompt + history + response (<code>num_ctx</code>). Larger windows use more RAM/VRAM and can slow responses.{' '}
                  {maxContext ? `Model maximum: ${Number(maxContext).toLocaleString()} tokens.` : 'Choose a model to see its advertised maximum.'}
                </>
              }
              value={draft.numCtx}
              onChange={(v) => update('numCtx', v)}
              min={128}
              max={maxContext || 1_000_000}
              step={256}
              suffix="tokens"
            />
            <div className="setting-row">
              <label className="setting-label" htmlFor="setting-keep-alive">Keep model in RAM</label>
              <input
                id="setting-keep-alive"
                type="text"
                list="keep-alive-presets"
                value={draft.keepAlive ?? ''}
                onChange={(e) => update('keepAlive', e.target.value)}
                placeholder="30m"
              />
              <datalist id="keep-alive-presets">
                <option value="0" />
                <option value="5m" />
                <option value="30m" />
                <option value="1h" />
                <option value="24h" />
                <option value="-1" />
              </datalist>
              <p className="setting-help">
                Ollama <code>keep_alive</code>. <code>0</code> unload immediately · <code>30m</code> keep loaded 30 minutes ·{' '}
                <code>1h30m</code> custom duration · numeric seconds · <code>-1</code> keep indefinitely.
              </p>
            </div>
          </section>

          <section className="settings-section">
            <h3>Generation</h3>
            <div className="settings-grid">
              <NumberSetting
                id="setting-temperature"
                label="Temperature"
                value={draft.temperature}
                onChange={(v) => update('temperature', v)}
                min={0}
                max={2}
                step={0.05}
                hint="Lower = focused; higher = creative."
              />
              <NumberSetting
                id="setting-top-p"
                label="Top P"
                value={draft.topP}
                onChange={(v) => update('topP', v)}
                min={0}
                max={1}
                step={0.05}
                hint="Nucleus sampling threshold."
              />
              <NumberSetting
                id="setting-top-k"
                label="Top K"
                value={draft.topK}
                onChange={(v) => update('topK', v)}
                min={0}
                max={1000}
                step={1}
                hint="Candidate tokens; 0 disables."
              />
              <NumberSetting
                id="setting-num-predict"
                label="Max output tokens"
                value={draft.numPredict}
                onChange={(v) => update('numPredict', v)}
                min={-2}
                step={1}
                hint="-1 unlimited · -2 fill context."
              />
              <NumberSetting
                id="setting-repeat-penalty"
                label="Repeat penalty"
                value={draft.repeatPenalty}
                onChange={(v) => update('repeatPenalty', v)}
                min={0}
                max={2}
                step={0.05}
                hint="Penalize repeated text."
              />
              <NumberSetting
                id="setting-seed"
                label="Seed"
                value={draft.seed}
                onChange={(v) => update('seed', v)}
                min={-1}
                step={1}
                hint="-1 random; fixed values aid reproducibility."
              />
            </div>
          </section>

          <section className="settings-section tools-section">
            <div className="section-heading">
              <h3>Tools &amp; plugins</h3>
              <span className="tools-section-actions">
                <button type="button" className="btn-secondary btn-small" onClick={() => setAllTools(availableTools.map((t) => t.name))}>Enable all</button>
                <button type="button" className="btn-secondary btn-small" onClick={() => setAllTools([])}>None</button>
                <button type="button" className="btn-secondary btn-small" onClick={onReloadTools}>Reload</button>
              </span>
            </div>
            <p className="setting-help">
              Enabled tools are available to models that support Ollama tool calling. Tool output is treated as untrusted content.
              {activeChat ? ' Choices are saved for this chat.' : ' Choices are defaults for new chats.'}
            </p>

            <div className="tool-list" aria-label="Available tools">
              {availableTools.length === 0 ? <p className="muted small">No tools registered.</p> : availableTools.map((tool) => {
                const allOn = (draft.enabledTools || []).includes('*');
                const checked = allOn || (draft.enabledTools || []).includes(tool.name);
                const { label, Icon } = toolMetaFor(tool.name);
                return (
                  <label className={`tool-toggle ${checked ? 'enabled' : ''}`} key={tool.name} title={tool.description}>
                    <input type="checkbox" checked={checked} onChange={(e) => toggleTool(tool.name, e.target.checked)} />
                    <span className="tool-toggle-icon" aria-hidden="true"><Icon size={16} /></span>
                    <span className="tool-toggle-body">
                      <span className="tool-toggle-heading">
                        <strong>{label}<span className="tool-toggle-raw"> · {tool.name}</span></strong>
                        <span className="tool-source">{tool.source || 'plugin'}{tool.server ? ` · ${tool.server}` : ''}</span>
                      </span>
                      <span className="tool-description">{tool.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>

            <details className="plugin-setup">
              <summary>Web search, MCP servers, local plugins</summary>
              <div className="plugin-setup-body">
                <p><strong>Web search:</strong> runs on DuckDuckGo by default — no API key. If DuckDuckGo rate-limits this network it falls back automatically. Optional providers: <code>WEB_SEARCH_PROVIDER=brave</code> with <code>BRAVE_SEARCH_API_KEY</code>, <code>=tavily</code> with <code>TAVILY_API_KEY</code>, or <code>=ollama</code> with <code>OLLAMA_API_KEY</code> (server env, restart after changing).</p>
                <p><strong>Provider status:</strong> search = <code>{toolsInfo.webSearchProvider || 'duckduckgo'}</code>{(toolsInfo.webSearchProvider || 'duckduckgo') === 'duckduckgo' ? ' · no key needed' : toolsInfo.ollamaApiKeyConfigured || toolsInfo.braveSearchConfigured || toolsInfo.tavilySearchConfigured ? ' · key configured' : ' · key NOT configured'} · fetch = <code>{toolsInfo.webFetchProvider || 'direct'}</code></p>
                <p><strong>MCP config:</strong> <code>{toolsInfo.mcpConfigPath || 'backend/mcp.json'}</code>. Add <code>mcpServers</code> entries for stdio <code>command</code>/<code>args</code>/<code>env</code> or HTTP <code>url</code>/<code>headers</code>, then Reload.</p>
                <p><strong>JS plugins:</strong> add <code>.js</code> / <code>.mjs</code> modules in <code>{toolsInfo.pluginsDir || 'backend/plugins'}</code>, then Reload. Server-side plugins are trusted administrator code.</p>
              </div>
            </details>
          </section>

          <MemoryRagPanel
            value={draft.memory || {}}
            onChange={(patch) => update('memory', { ...(draft.memory || {}), ...patch })}
            activeChat={activeChat}
            memories={memories}
            documents={documents}
            memoryInfo={memoryInfo}
            onAddMemory={onAddMemory}
            onUpdateMemory={onUpdateMemory}
            onDeleteMemory={onDeleteMemory}
            onClearMemories={onClearMemories}
            onAddDocument={onAddDocument}
            onDeleteDocument={onDeleteDocument}
            onReindexDocuments={onReindexDocuments}
          />
        </div>

        {error ? <p className="error settings-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /> {error}</p> : null}

        <footer className="settings-footer">
          <button type="button" className="btn-secondary" onClick={onReset}>Reset</button>
          <span className="settings-footer-spacer" />
          {activeChat ? (
            <button type="button" className="btn-secondary" onClick={onSaveAsDefaults}>Save as defaults</button>
          ) : null}
          <button type="button" className="btn-primary" onClick={onSave}>Save changes</button>
        </footer>
      </section>
    </div>
  );
}
