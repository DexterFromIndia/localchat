import { useRef, useState } from 'react';
import { BookOpen, Brain, FileText, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { MEMORY_TYPES } from '../lib/chat.js';

const TEXT_ACCEPT = '.txt,.md,.markdown,.json,.csv,.tsv,.xml,.html,.htm,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.c,.h,.cpp,.cs,.php,.sh,.ps1,.sql,.yaml,.yml,.toml,.ini,.cfg,.conf,.log,.tex,.svelte,.vue,text/*,application/json';

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className={`memory-toggle ${checked ? 'enabled' : ''}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span><strong>{label}</strong>{hint ? <span className="setting-help">{hint}</span> : null}</span>
    </label>
  );
}

function ScopeSelect({ value, onChange, activeChat }) {
  return (
    <label className="memory-scope-label">Scope
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="global">Global / shared</option>
        {activeChat ? <option value="conversation">This chat only</option> : null}
      </select>
    </label>
  );
}

export default function MemoryRagPanel({ value = {}, onChange, activeChat, memories = [], documents = [], memoryInfo = {}, onAddMemory, onUpdateMemory, onDeleteMemory, onClearMemories, onAddDocument, onDeleteDocument, onReindexDocuments }) {
  const [memoryType, setMemoryType] = useState('fact');
  const [memoryContent, setMemoryContent] = useState('');
  const [memoryScope, setMemoryScope] = useState(activeChat ? 'conversation' : 'global');
  const [documentName, setDocumentName] = useState('');
  const [documentContent, setDocumentContent] = useState('');
  const [documentScope, setDocumentScope] = useState(activeChat ? 'conversation' : 'global');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const selectedTypes = Array.isArray(value.memoryTypes) ? value.memoryTypes : [...MEMORY_TYPES];
  function update(key, next) { onChange?.({ [key]: next }); }
  function toggleType(type, checked) { update('memoryTypes', checked ? [...new Set([...selectedTypes, type])] : selectedTypes.filter((t) => t !== type)); }

  async function run(action, name) { setError(''); setBusy(name); try { await action(); } catch (err) { setError(err.message || 'Memory action failed'); } finally { setBusy(''); } }

  async function saveMemory() {
    if (!memoryContent.trim()) return;
    await run(async () => { await onAddMemory?.({ content: memoryContent.trim(), type: memoryType, scope: activeChat ? memoryScope : 'global' }); setMemoryContent(''); }, 'memory');
  }

  async function saveDocument() {
    if (!documentContent.trim()) return;
    await run(async () => { await onAddDocument?.({ name: documentName || 'Pasted document', content: documentContent, scope: activeChat ? documentScope : 'global' }); setDocumentName(''); setDocumentContent(''); }, 'document');
  }

  async function readFile(file) {
    if (!file) return;
    try {
      const content = await file.text();
      if (content.slice(0, 8192).includes('\0')) { setError(`"${file.name}" looks like a binary file and can't be indexed`); return; }
      setError(''); setDocumentName(file.name); setDocumentContent(content);
    } catch { setError(`Could not read "${file.name}"`); }
  }

  return (
    <div className="memory-rag-panel">
      <section className="settings-section">
        <div className="section-heading"><h3><Brain size={15} aria-hidden="true" /> Memory</h3><span className="muted small">{memories.length} saved</span></div>
        <p className="setting-help">Durable facts, preferences, instructions, episodes, notes, procedures, goals, context. Retrieval includes global + this chat memories when enabled. Current conversation messages are short-term working memory.</p>

        <Toggle checked={Boolean(value.memoryEnabled)} onChange={(v) => update('memoryEnabled', v)} label="Memory retrieval" hint="Inject relevant saved memories into this chat." />
        <Toggle checked={Boolean(value.autoMemory)} onChange={(v) => update('autoMemory', v)} label="Automatic memory extraction" hint="Ask the model to save durable, non-sensitive memories after each turn. Review + clear memories below." />

        <div className="memory-grid">
          <label>Types retrieved</label>
          <div className="memory-type-grid">{MEMORY_TYPES.map((type) => <Toggle key={type} checked={selectedTypes.includes(type)} onChange={(checked) => toggleType(type, checked)} label={type} />)}</div>
        </div>

        <div className="memory-grid">
          <label htmlFor="memory-top-k">Memory results</label>
          <input id="memory-top-k" type="number" min={0} max={50} value={value.memoryTopK ?? 5} onChange={(e) => update('memoryTopK', e.target.value === '' ? 0 : Number(e.target.value))} />
        </div>
        {value.autoMemory ? <label className="memory-scope-label">Auto-memory destination<select value={value.memoryScope || 'conversation'} onChange={(e) => update('memoryScope', e.target.value)}><option value="conversation">This chat</option><option value="global">Global</option></select></label> : null}

        <div className="memory-add-card">
          <div className="memory-add-row">
            <select value={memoryType} onChange={(e) => setMemoryType(e.target.value)} aria-label="Memory type">{MEMORY_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select>
            {activeChat ? <ScopeSelect value={memoryScope} onChange={setMemoryScope} activeChat={activeChat} /> : null}
          </div>
          <textarea value={memoryContent} onChange={(e) => setMemoryContent(e.target.value)} rows={3} maxLength={8000} placeholder="Add a fact, preference, instruction, episode, note, procedure, goal…" />
          <div className="memory-actions"><button type="button" className="btn-secondary btn-small" disabled={!memoryContent.trim() || busy === 'memory'} onClick={saveMemory}><Plus size={13} /> Save memory</button></div>
        </div>

        <div className="memory-list" aria-label="Saved memories">
          {memories.length === 0 ? <p className="muted small">No memories saved yet.</p> : memories.slice(0, 100).map((memory) => (
            <div className={`memory-item ${memory.pinned ? 'pinned' : ''}`} key={memory.id}>
              <div className="memory-item-heading"><strong>{memory.type}</strong><span className="memory-meta">{memory.scope === 'conversation' ? 'this chat' : 'global'} · {memory.source || 'user'}</span></div>
              <p>{memory.content}</p>
              <div className="memory-actions">
                <label className="memory-pin"><input type="checkbox" checked={Boolean(memory.pinned)} onChange={(e) => onUpdateMemory?.(memory.id, { pinned: e.target.checked })} /> pinned</label>
                <button type="button" className="action-btn" onClick={() => onDeleteMemory?.(memory.id)} title="Delete memory" aria-label="Delete memory"><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn-secondary btn-small danger" onClick={() => onClearMemories?.()} disabled={memories.length === 0}>Clear memories</button>
      </section>

      <section className="settings-section">
        <div className="section-heading"><h3><BookOpen size={15} aria-hidden="true" /> RAG knowledge base</h3><span className="muted small">{documents.length} documents</span></div>
        <p className="setting-help">Add text/code/Markdown documents. Contents are chunked + embedded + retrieved for relevant questions. Global documents apply everywhere; per-chat documents only in their chat.</p>
        <Toggle checked={Boolean(value.ragEnabled)} onChange={(v) => update('ragEnabled', v)} label="Retrieval-augmented generation" hint="Inject relevant document excerpts with [D1], [D2] citations." />
        <div className="memory-grid"><label htmlFor="rag-top-k">Document chunks</label><input id="rag-top-k" type="number" min={0} max={50} value={value.ragTopK ?? 5} onChange={(e) => update('ragTopK', e.target.value === '' ? 0 : Number(e.target.value))} /></div>

        <div className="memory-add-card">
          <div className="memory-add-row"><input value={documentName} onChange={(e) => setDocumentName(e.target.value)} placeholder="Document name" />{activeChat ? <ScopeSelect value={documentScope} onChange={setDocumentScope} activeChat={activeChat} /> : null}</div>
          <textarea value={documentContent} onChange={(e) => setDocumentContent(e.target.value)} rows={5} placeholder="Paste document content…" />
          <div className="memory-actions">
            <button type="button" className="btn-secondary btn-small" onClick={() => fileInputRef.current?.click()}><Upload size={13} /> Upload text/code</button>
            <input ref={fileInputRef} className="sr-only" type="file" accept={TEXT_ACCEPT} onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" className="btn-primary btn-small" disabled={!documentContent.trim() || busy === 'document'} onClick={saveDocument}><FileText size={13} /> Index document</button>
          </div>
        </div>

        <div className="memory-list" aria-label="RAG documents">
          {documents.length === 0 ? <p className="muted small">No documents indexed.</p> : documents.slice(0, 100).map((document) => (
            <div className="memory-item" key={document.id}>
              <div className="memory-item-heading"><strong title={document.name}>{document.name}</strong><span className="memory-meta">{document.scope === 'conversation' ? 'this chat' : 'global'}</span></div>
              <p className="memory-meta">{document.chunkCount || 0} chunks · {(document.characterCount || 0).toLocaleString()} chars · {document.embeddingStatus || 'lexical'}</p>
              {document.embeddingError ? <p className="error small">Embeddings unavailable; lexical retrieval active.</p> : null}
              <div className="memory-actions"><button type="button" className="action-btn" onClick={() => onDeleteDocument?.(document.id)} title="Delete document" aria-label="Delete document"><Trash2 size={13} /></button></div>
            </div>
          ))}
        </div>
        <div className="memory-actions"><button type="button" className="btn-secondary btn-small" onClick={() => onReindexDocuments?.()}><RefreshCw size={13} /> Reindex all</button></div>
        <p className="setting-help">Embedding model: <code>{memoryInfo.embeddingModel || 'nomic-embed-text'}</code>. If embeddings aren’t available, keyword retrieval still works. <code>ollama pull nomic-embed-text</code> can enable semantic retrieval. Data: <code>{memoryInfo.dataFile || 'backend/data/memory-rag.json'}</code>.</p>
      </section>

      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
