import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { api, apiUrl, tempId } from './lib/api.js';
import {
  SETTINGS_DEFAULTS,
  cloneSettings,
  conversationGroups,
  modelSettingsPayload,
  settingsFromConversation,
} from './lib/chat.js';
import Sidebar from './components/Sidebar.jsx';
import Topbar from './components/Topbar.jsx';
import EmptyState from './components/EmptyState.jsx';
import Composer from './components/Composer.jsx';
import Message from './components/Message.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import Toasts from './components/Toasts.jsx';

const THEME_STORAGE_KEY = 'localchat-theme';

function initialTheme() {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export default function App() {
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [openingConversation, setOpeningConversation] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [activeTitle, setActiveTitle] = useState('New chat');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [model, setModel] = useState('');
  const [models, setModels] = useState([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [modelsError, setModelsError] = useState('');
  const [availableTools, setAvailableTools] = useState([]);
  const [toolsInfo, setToolsInfo] = useState({});
  const [memories, setMemories] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [memoryInfo, setMemoryInfo] = useState({});
  const [streaming, setStreaming] = useState(false);
  const [thinking, setThinking] = useState(false); // Ollama `think`; off by default
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 768);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [query, setQuery] = useState('');
  const [ollamaReachable, setOllamaReachable] = useState(null);
  const [ollamaVersion, setOllamaVersion] = useState('');
  const [settings, setSettings] = useState(cloneSettings(SETTINGS_DEFAULTS));
  const [appDefaults, setAppDefaults] = useState(cloneSettings(SETTINGS_DEFAULTS));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(cloneSettings(SETTINGS_DEFAULTS));
  const [settingsError, setSettingsError] = useState('');
  const [theme, setTheme] = useState(initialTheme);
  const [sttAvailable, setSttAvailable] = useState(null); // null = unknown (optimistic)
  const [ttsAvailable, setTtsAvailable] = useState(null); // Piper server voice; null = unknown
  const [toasts, setToasts] = useState([]);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const abortRef = useRef(null);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const searchRef = useRef(null);
  const chatRef = useRef(null);
  const pinnedRef = useRef(true);
  const newChatRef = useRef(null);

  // --- toasts ---------------------------------------------------------------

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((message, type = 'success') => {
    const id = tempId();
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    setTimeout(() => dismissToast(id), 3800);
  }, [dismissToast]);

  // --- theme ------------------------------------------------------------------

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch { /* storage unavailable (private mode) — theme still applies */ }
  }, [theme]);

  // --- data loading -----------------------------------------------------------

  const refreshConversations = useCallback(async () => {
    try {
      const list = await api('/api/conversations');
      setConversations(list);
    } catch { /* sidebar can stay stale */ }
  }, []);

  useEffect(() => {
    refreshConversations().finally(() => setLoadingConversations(false));

    api('/api/models')
      .then((data) => {
        const list = data.models || [];
        setModels(list);
        setModelsError(data.error || (list.length === 0 ? 'No models found. Pull one with: ollama pull qwen3.5:4b' : ''));
        setModel((prev) => prev || data.defaultModel || list[0]?.name || '');
      })
      .catch((err) => setModelsError(err.message))
      .finally(() => setModelsLoading(false));

    api('/api/tools')
      .then((data) => { setAvailableTools(data.tools || []); setToolsInfo(data); })
      .catch(() => { /* tools are optional */ });

    api('/api/settings')
      .then((defaults) => {
        const clean = cloneSettings(defaults);
        setAppDefaults(clean);
        setSettings((current) => (activeIdRef.current ? current : clean));
      })
      .catch(() => { /* keep built-in defaults */ });

    api('/api/health')
      .then((health) => {
        setOllamaReachable(Boolean(health.ollamaReachable));
        setOllamaVersion(health.ollamaVersion || '');
      })
      .catch(() => setOllamaReachable(false));

    api('/api/speech/status')
      .then((speech) => {
        setSttAvailable(Boolean(speech.stt?.available));
        setTtsAvailable(Boolean(speech.tts?.available && speech.tts?.engine === 'piper'));
      })
      .catch(() => { setSttAvailable(null); setTtsAvailable(null); }); // older backend: errors surface as toasts
  }, [refreshConversations]);

  const activeIdRef = useRef(null);
  activeIdRef.current = activeId;

  // --- scrolling ---------------------------------------------------------------
  // Stay pinned to the bottom while the user is at the bottom; never yank the
  // view away from someone reading earlier messages.

  useEffect(() => {
    if (!pinnedRef.current || messages.length === 0) return;
    messagesEndRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth', block: 'end' });
  }, [messages, streaming]);

  function handleChatScroll(e) {
    const el = e.currentTarget;
    const pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
    pinnedRef.current = pinned;
    setShowScrollButton(!pinned);
  }

  function scrollToBottom() {
    pinnedRef.current = true;
    setShowScrollButton(false);
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  // --- conversation actions -----------------------------------------------------

  function resetTransient() {
    setRenaming(false);
    setTitleDraft('');
  }

  function closeSidebarOnMobile() {
    if (window.innerWidth <= 768) setSidebarOpen(false);
  }

  function newChat() {
    if (streaming) abortRef.current?.abort();
    setActiveId(null);
    setActiveTitle('New chat');
    setMessages([]);
    setInput('');
    setAttachments([]);
    setThinking(false);
    setSettings(cloneSettings(appDefaults));
    pinnedRef.current = true;
    setShowScrollButton(false);
    requestAnimationFrame(() => chatRef.current?.scrollTo({ top: 0 }));
    resetTransient();
    closeSidebarOnMobile();
    textareaRef.current?.focus();
  }
  newChatRef.current = newChat;

  async function loadConversation(id) {
    const conv = await api(`/api/conversations/${id}`);
    setActiveId(conv.id);
    setActiveTitle(conv.title);
    setMessages((conv.messages || []).filter((m) => m.role !== 'system'));
    if (conv.model) setModel(conv.model);
    setSettings(settingsFromConversation(conv, appDefaults));
    resetTransient();
    return conv;
  }

  async function openConversation(id) {
    if (streaming) abortRef.current?.abort();
    setOpeningConversation(true);
    try {
      await loadConversation(id);
      pinnedRef.current = true;
      setShowScrollButton(false);
      closeSidebarOnMobile();
    } catch (err) {
      console.error('Failed to open conversation:', err);
      notify('Could not open that chat', 'error');
    } finally {
      setOpeningConversation(false);
    }
  }

  async function deleteConversation(id, e) {
    e.stopPropagation();
    if (!window.confirm('Delete this chat?')) return;
    try {
      await api(`/api/conversations/${id}`, { method: 'DELETE' });
      if (id === activeId) newChat();
      await refreshConversations();
      notify('Chat deleted');
    } catch (err) {
      console.error('Failed to delete conversation:', err);
      notify('Could not delete that chat', 'error');
    }
  }

  async function saveRename() {
    const title = titleDraft.trim();
    setRenaming(false);
    if (!title || !activeId || title === activeTitle) return;
    try {
      await api(`/api/conversations/${activeId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      setActiveTitle(title);
      refreshConversations();
    } catch (err) {
      console.error('Failed to rename:', err);
      notify('Could not rename that chat', 'error');
    }
  }

  async function onModelChange(e) {
    const next = e.target.value;
    setModel(next);
    if (activeId) {
      try {
        await api(`/api/conversations/${activeId}`, {
          method: 'PATCH',
          body: JSON.stringify({ model: next }),
        });
      } catch { /* non-critical */ }
    }
  }

  // --- persistent memory + RAG --------------------------------------------------

  async function refreshMemory() {
    const query = activeId ? `?conversationId=${encodeURIComponent(activeId)}` : '';
    try {
      const [memoryList, documentList, info] = await Promise.all([
        api(`/api/memories${query}`),
        api(`/api/documents${query}`),
        api('/api/memory/config').catch(() => ({})),
      ]);
      setMemories(memoryList || []);
      setDocuments(documentList || []);
      setMemoryInfo(info || {});
    } catch { /* memory can remain at last known state */ }
  }

  useEffect(() => { void refreshMemory(); }, [activeId]);   // eslint-disable-line react-hooks/exhaustive-deps

  async function addMemoryEntry(entry) {
    const scope = entry.scope === 'conversation' && activeId ? 'conversation' : 'global';
    await api('/api/memories', { method: 'POST', body: JSON.stringify({ ...entry, scope, conversationId: scope === 'conversation' ? activeId : undefined }) });
    await refreshMemory();
    notify('Memory saved');
  }

  async function updateMemoryEntry(id, patch) { await api(`/api/memories/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }); await refreshMemory(); }
  async function deleteMemoryEntry(id) { await api(`/api/memories/${id}`, { method: 'DELETE' }); await refreshMemory(); notify('Memory deleted'); }
  async function clearMemoryEntries() { await api('/api/memories/clear', { method: 'POST', body: JSON.stringify(activeId ? { conversationId: activeId } : {}) }); await refreshMemory(); notify('Memory cleared'); }

  async function addDocumentEntry(entry) {
    const scope = entry.scope === 'conversation' && activeId ? 'conversation' : 'global';
    await api('/api/documents', { method: 'POST', body: JSON.stringify({ ...entry, scope, conversationId: scope === 'conversation' ? activeId : undefined }) });
    await refreshMemory();
    notify('Document indexed');
  }

  async function deleteDocumentEntry(id) { await api(`/api/documents/${id}`, { method: 'DELETE' }); await refreshMemory(); notify('Document deleted'); }
  async function reindexDocuments() { await api('/api/documents/reindex', { method: 'POST' }); await refreshMemory(); notify('Documents reindexed'); }

  // --- settings -----------------------------------------------------------------

  function closeSettings() {
    setSettingsOpen(false);
    setSettingsError('');
  }

  function openSettings() {
    setSettingsDraft(cloneSettings(settings));
    setSettingsError('');
    setSettingsOpen(true);
  }

  async function applySettingsDraft() {
    const draft = cloneSettings(settingsDraft);
    setSettingsError('');
    try {
      if (activeId) {
        const saved = await api(`/api/conversations/${activeId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            systemPrompt: draft.systemPrompt || '',
            settings: modelSettingsPayload(draft),
            enabledTools: draft.enabledTools || [],
            memory: draft.memory || {},
          }),
        });
        setSettings(settingsFromConversation(saved, appDefaults));
      } else {
        const savedDefaults = await api('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify(draft),
        });
        const clean = cloneSettings(savedDefaults);
        setAppDefaults(clean);
        setSettings(clean);
      }
      setSettingsOpen(false);
      notify('Settings saved');
    } catch (err) {
      setSettingsError(err.message || 'Failed to save settings');
    }
  }

  async function reloadTools() {
    setSettingsError('');
    try {
      const data = await api('/api/tools/reload', { method: 'POST' });
      setAvailableTools(data.tools || []);
      const info = await api('/api/tools').catch(() => ({}));
      setToolsInfo(info);
      notify('Tools, MCP servers, and plugins reloaded');
    } catch (err) { setSettingsError(err.message || 'Failed to reload tools'); }
  }

  async function saveSettingsAsDefaults() {
    const draft = cloneSettings(settingsDraft);
    setSettingsError('');
    try {
      const savedDefaults = await api('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(draft),
      });
      setAppDefaults(cloneSettings(savedDefaults));
      notify('Saved as defaults for new chats');
    } catch (err) {
      setSettingsError(err.message || 'Failed to save defaults');
    }
  }

  // --- streaming ------------------------------------------------------------------

  function updateLastAssistant(updater) {
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      const copy = [...prev];
      const last = copy[copy.length - 1];
      if (last.role !== 'assistant') return prev;
      copy[copy.length - 1] = typeof updater === 'function' ? updater(last) : { ...last, ...updater };
      return copy;
    });
  }

  /**
   * Core send path. `editFromIndex`, when set, truncates the local transcript
   * (and the server-side history) at that user message before appending the
   * new content — this powers both "edit & resend" and "regenerate".
   * Returns true when a request was started.
   */
  async function performSend(content, { attachments: sendAttachments = [], editFromIndex = null } = {}) {
    const text = (content ?? '').trim();
    if ((!text && sendAttachments.length === 0) || streaming) return false;

    const payloadContent = text || 'Please review the attached file(s).';
    const conversationId = activeId;

    const userMessage = { id: tempId(), role: 'user', content: payloadContent, createdAt: new Date().toISOString() };
    if (sendAttachments.length > 0) userMessage.attachments = sendAttachments;
    const assistantMessage = {
      id: tempId(),
      role: 'assistant',
      content: '',
      thinking: '',
      streaming: true,
      createdAt: new Date().toISOString(),
    };

    if (editFromIndex != null) {
      setMessages((prev) => [...prev.slice(0, editFromIndex), userMessage, assistantMessage]);
    } else {
      setMessages((prev) => [...prev, userMessage, assistantMessage]);
    }
    pinnedRef.current = true;
    setShowScrollButton(false);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(apiUrl('/api/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: conversationId || undefined,
          content: payloadContent,
          model: model || undefined,
          think: thinking,
          enabledTools: settings.enabledTools || [],
          ...(sendAttachments.length > 0 ? { attachments: sendAttachments } : {}),
          ...(editFromIndex != null ? { editFromIndex } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const data = await res.json();
          if (data?.error) message = data.error;
        } catch { /* keep default */ }
        throw new Error(message);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const handleEvent = (event) => {
        switch (event.type) {
          case 'conversation': {
            if (event.conversationId && event.conversationId !== conversationId) {
              setActiveId(event.conversationId);
            }
            if (event.title) setActiveTitle(event.title);
            break;
          }
          case 'token': {
            const token = event.content || '';
            updateLastAssistant((m) => ({ ...m, content: (m.content || '') + token }));
            break;
          }
          case 'thinking': {
            const token = event.content || '';
            updateLastAssistant((m) => ({ ...m, thinking: (m.thinking || '') + token }));
            break;
          }
          case 'retrieval': {
            updateLastAssistant((m) => ({ ...m, sources: event.sources || [], retrievalMode: event.retrievalMode, embeddingErrors: event.embeddingErrors || [] }));
            break;
          }
          case 'memory_added': {
            notify(`Saved ${(event.memories || []).length} memories`);
            void refreshMemory();
            break;
          }
          case 'tool_call': {
            const call = event.call || {};
            updateLastAssistant((m) => ({
              ...m,
              toolCalls: [...(m.toolCalls || m.tool_calls || []), { ...call, status: call.status || 'running' }],
            }));
            break;
          }
          case 'tool_result': {
            updateLastAssistant((m) => ({
              ...m,
              toolCalls: (m.toolCalls || m.tool_calls || []).map((call) => (
                call.id === event.id
                  ? { ...call, status: event.error ? 'error' : 'done', result: event.result || '', error: event.error }
                  : call
              )),
            }));
            break;
          }
          case 'done': {
            updateLastAssistant((m) => ({
              ...m,
              ...(event.message || {}),
              id: m.id,
              streaming: false,
              error: undefined,
            }));
            if (event.title) setActiveTitle(event.title);
            break;
          }
          case 'error': {
            throw new Error(event.error || 'Unknown error');
          }
          default:
            break;
        }
      };

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          let event;
          try {
            event = JSON.parse(line);
          } catch {
            continue;
          }
          handleEvent(event);
        }
      }
      const tail = buffer.trim();
      if (tail) {
        try { handleEvent(JSON.parse(tail)); } catch { /* ignore */ }
      }

      updateLastAssistant((m) => ({ ...m, streaming: false }));
    } catch (err) {
      if (err.name === 'AbortError') {
        updateLastAssistant((m) => ({
          ...m,
          streaming: false,
          toolCalls: (m.toolCalls || []).map((call) => call.status === 'running' ? { ...call, status: 'stopped' } : call),
        }));
      } else {
        const message = err.message || 'Something went wrong';
        updateLastAssistant((m) => ({
          ...m,
          streaming: false,
          error: message,
          toolCalls: (m.toolCalls || []).map((call) => call.status === 'running' ? { ...call, status: 'error' } : call),
        }));
        notify(message, 'error');
        // An edit truncates server history before streaming; if the request
        // failed before the server applied it, reload the server truth so
        // the local transcript can't drift from the stored conversation.
        if (editFromIndex != null && conversationId) {
          try {
            await loadConversation(conversationId);
          } catch { /* keep local state */ }
        }
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      refreshConversations();
    }
    return true;
  }

  function submitComposer() {
    if (streaming) return;
    if (!input.trim() && attachments.length === 0) return;
    const pendingAttachments = attachments;
    const text = input;
    setInput('');
    setAttachments([]);
    void performSend(text, { attachments: pendingAttachments });
  }

  function pickPrompt(prompt) {
    setInput('');
    setAttachments([]);
    void performSend(prompt);
  }

  function lastUserIndex() {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') return i;
    }
    return -1;
  }

  function regenerateLast() {
    if (streaming) return;
    const idx = lastUserIndex();
    if (idx < 0) return;
    const original = messages[idx];
    void performSend(original.content || '', {
      attachments: original.attachments || [],
      editFromIndex: idx,
    });
  }

  function editAndResend(index, text, originalAttachments) {
    if (streaming) return;
    void performSend(text, {
      attachments: originalAttachments || [],
      editFromIndex: index,
    });
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  // --- keyboard shortcuts ---------------------------------------------------------

  useEffect(() => {
    function onKeyDown(e) {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setSidebarOpen(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      } else if (key === 'o' && e.shiftKey) {
        e.preventDefault();
        newChatRef.current?.();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- render ---------------------------------------------------------------------

  const modelOptions = [...models];
  if (model && !modelOptions.some((m) => m.name === model)) {
    modelOptions.unshift({ name: model });
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filteredConversations = normalizedQuery
    ? conversations.filter((c) => (c.title || '').toLowerCase().includes(normalizedQuery))
    : conversations;
  const groupedConversations = conversationGroups(filteredConversations);

  return (
    <div className={`app ${sidebarOpen ? '' : 'sidebar-closed'}`}>
      {sidebarOpen ? <div className="sidebar-backdrop" aria-hidden="true" onClick={() => setSidebarOpen(false)} /> : null}

      <Sidebar
        groups={groupedConversations}
        activeId={activeId}
        query={query}
        onQueryChange={setQuery}
        searchRef={searchRef}
        onNewChat={newChat}
        onOpen={openConversation}
        onDelete={deleteConversation}
        onOpenSettings={openSettings}
        onClose={() => setSidebarOpen(false)}
        ollamaReachable={ollamaReachable}
        ollamaVersion={ollamaVersion}
        loadingConversations={loadingConversations}
      />

      <main className="main">
        <Topbar
          title={activeTitle}
          renaming={renaming}
          titleDraft={titleDraft}
          onTitleDraftChange={setTitleDraft}
          onTitleCommit={saveRename}
          onTitleCancel={() => setRenaming(false)}
          onTitleStart={() => {
            setTitleDraft(activeTitle);
            setRenaming(true);
          }}
          hasActiveChat={Boolean(activeId)}
          modelOptions={modelOptions}
          model={model}
          modelsLoading={modelsLoading}
          onModelChange={onModelChange}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        />

        <div className="chat-wrap">
          <section
            ref={chatRef}
            className="chat"
            aria-label="Conversation"
            aria-busy={openingConversation || undefined}
            onScroll={handleChatScroll}
          >
            <div className="chat-inner">
              {openingConversation ? (
                <>
                  <div className="transcript-skeleton" aria-hidden="true">
                    <div className="skeleton-line short" />
                    <div className="skeleton-line" />
                    <div className="skeleton-line" />
                    <div className="skeleton-line short" />
                    <div className="skeleton-line" />
                  </div>
                  <span className="sr-only">Loading conversation…</span>
                </>
              ) : messages.length === 0 ? (
                <EmptyState onPick={pickPrompt} model={model} modelsError={modelsError} settings={settings} availableTools={availableTools} />
              ) : (
                messages.map((m, i) => (
                  <Message
                    key={m.id || `${m.role}-${m.createdAt}-${i}`}
                    message={m}
                    index={i}
                    busy={streaming}
                    isLastAssistant={i === messages.length - 1 && m.role === 'assistant' && !m.streaming}
                    onRegenerate={regenerateLast}
                    onEditResend={editAndResend}
                    notify={notify}
                    ttsAvailable={ttsAvailable}
                  />
                ))
              )}
              <div ref={messagesEndRef} />
            </div>
          </section>

          {showScrollButton && messages.length > 0 && !openingConversation ? (
            <button type="button" className="scroll-bottom-btn" onClick={scrollToBottom} aria-label="Scroll to bottom">
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <Composer
          value={input}
          onChange={setInput}
          onSubmit={submitComposer}
          streaming={streaming}
          onStop={stopStreaming}
          thinking={thinking}
          onToggleThinking={() => setThinking((value) => !value)}
          attachments={attachments}
          setAttachments={setAttachments}
          notify={notify}
          inputRef={textareaRef}
          model={model}
          sttAvailable={sttAvailable}
        />
      </main>

      {settingsOpen ? (
        <SettingsModal
          draft={settingsDraft}
          setDraft={setSettingsDraft}
          onClose={closeSettings}
          onSave={applySettingsDraft}
          onReset={() => setSettingsDraft(cloneSettings(appDefaults))}
          onSaveAsDefaults={saveSettingsAsDefaults}
          activeChat={Boolean(activeId)}
          scopeLabel={activeId ? `Applies to “${activeTitle}”` : 'Defaults for new chats'}
          maxContext={models.find((m) => m.name === model)?.contextLength || null}
          availableTools={availableTools}
          toolsInfo={toolsInfo}
          onReloadTools={reloadTools}
          memories={memories}
          documents={documents}
          memoryInfo={memoryInfo}
          onAddMemory={addMemoryEntry}
          onUpdateMemory={updateMemoryEntry}
          onDeleteMemory={deleteMemoryEntry}
          onClearMemories={clearMemoryEntries}
          onAddDocument={addDocumentEntry}
          onDeleteDocument={deleteDocumentEntry}
          onReindexDocuments={reindexDocuments}
          error={settingsError}
        />
      ) : null}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
