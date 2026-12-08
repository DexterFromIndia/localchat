import { MessageSquare, Plus, Search, Settings, Trash2, User, X } from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import { formatRelativeTime } from '../lib/chat.js';

function ConversationSkeleton() {
  return (
    <div aria-hidden="true">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="skeleton-row" />
      ))}
    </div>
  );
}

export default function Sidebar({
  groups,
  activeId,
  query,
  onQueryChange,
  searchRef,
  onNewChat,
  onOpen,
  onDelete,
  onOpenSettings,
  onClose,
  ollamaReachable,
  ollamaVersion,
  loadingConversations,
}) {
  const hasResults = groups.length > 0;

  return (
    <aside className="sidebar" aria-label="Chat history">
      <div className="brand">
        <span className="brand-mark"><BrandMark size={32} /></span>
        <span className="brand-text">
          <span className="brand-name">LocalChat</span>
          <span className="brand-sub">Ollama workspace</span>
        </span>
        <button type="button" className="icon-btn sidebar-close" onClick={onClose} title="Close sidebar" aria-label="Close sidebar">
          <X size={18} />
        </button>
      </div>

      <button type="button" className="new-chat" onClick={onNewChat}>
        <Plus size={16} aria-hidden="true" />
        <span>New chat</span>
      </button>

      <label className="search-box">
        <Search size={15} aria-hidden="true" />
        <input
          ref={searchRef}
          type="search"
          placeholder="Search chats"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          aria-label="Search chats"
        />
        <kbd className="search-kbd" aria-hidden="true">Ctrl K</kbd>
      </label>

      <nav className="conversations" aria-label="Conversations" aria-busy={loadingConversations || undefined}>
        {loadingConversations ? (
          <>
            <ConversationSkeleton />
            <span className="sr-only">Loading conversations…</span>
          </>
        ) : !hasResults ? (
          <p className="muted small sidebar-empty">
            {query.trim() ? 'No chats match your search' : 'No conversations yet'}
          </p>
        ) : (
          groups.map((group) => (
            <div className="conversation-group" key={group.label}>
              <div className="group-label">{group.label}</div>
              {group.items.map((c) => (
                <div key={c.id} className={`conversation-item ${c.id === activeId ? 'active' : ''}`}>
                  <button
                    type="button"
                    className="conversation-open"
                    onClick={() => onOpen(c.id)}
                    title={c.title}
                    aria-current={c.id === activeId ? 'true' : undefined}
                  >
                    <MessageSquare size={14} aria-hidden="true" />
                    <span className="conversation-title">{c.title}</span>
                  </button>
                  <span className="conversation-time">{formatRelativeTime(c.updatedAt)}</span>
                  <button
                    type="button"
                    className="conversation-delete"
                    onClick={(e) => onDelete(c.id, e)}
                    title="Delete chat"
                    aria-label={`Delete chat "${c.title}"`}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ))
        )}
      </nav>

      <button type="button" className="settings-button" onClick={onOpenSettings}>
        <Settings size={15} aria-hidden="true" />
        <span>Settings</span>
      </button>

      <button
        type="button"
        className="profile-row"
        onClick={onOpenSettings}
        title="Open settings"
        aria-label="Local user — open settings"
      >
        <span className="profile-avatar" aria-hidden="true">
          <User size={15} />
        </span>
        <span className="profile-text">
          <span className="profile-name">Local user</span>
          <span className="profile-sub">Local workspace</span>
        </span>
      </button>

      <div className="sidebar-footer">
        <div className="connection-status">
          <span className={`status-dot ${ollamaReachable ? 'ok' : ollamaReachable === false ? 'bad' : ''}`} aria-hidden="true" />
          <span className="connection-label">
            {ollamaReachable ? 'Ollama connected' : ollamaReachable === false ? 'Ollama unavailable' : 'Checking Ollama…'}
          </span>
        </div>
        {ollamaVersion ? <div className="muted small connection-version">v{ollamaVersion}</div> : null}
      </div>
    </aside>
  );
}
