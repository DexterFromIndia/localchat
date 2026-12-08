import { Cpu, Menu, Moon, Pencil, Sun } from 'lucide-react';

export default function Topbar({
  title,
  renaming,
  titleDraft,
  onTitleDraftChange,
  onTitleCommit,
  onTitleCancel,
  onTitleStart,
  hasActiveChat,
  modelOptions,
  model,
  modelsLoading,
  onModelChange,
  onToggleSidebar,
  theme,
  onToggleTheme,
}) {
  return (
    <header className="topbar">
      <button type="button" className="icon-btn" onClick={onToggleSidebar} title="Toggle sidebar" aria-label="Toggle sidebar">
        <Menu size={18} />
      </button>

      {renaming && hasActiveChat ? (
        <input
          className="title-input"
          value={titleDraft}
          autoFocus
          onChange={(e) => onTitleDraftChange(e.target.value)}
          onBlur={onTitleCommit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onTitleCommit();
            if (e.key === 'Escape') onTitleCancel();
          }}
          maxLength={200}
          aria-label="Chat title"
        />
      ) : (
        <h1
          className={`chat-title ${hasActiveChat ? 'editable' : ''}`}
          title={hasActiveChat ? 'Click to rename' : undefined}
          onClick={hasActiveChat ? onTitleStart : undefined}
        >
          {title}
          {hasActiveChat ? <Pencil size={13} aria-hidden="true" /> : null}
        </h1>
      )}

      <div className="topbar-actions">
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        >
          {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
        </button>

        <div className="model-picker">
          <span className={`model-dot ${model ? 'on' : ''}`} aria-hidden="true" />
          <Cpu size={15} aria-hidden="true" />
          <select
            value={model}
            onChange={onModelChange}
            disabled={modelsLoading || modelOptions.length === 0}
            title="Choose model"
            aria-label="Choose model"
          >
            {modelsLoading && modelOptions.length === 0 ? <option value="">Loading models…</option> : null}
            {!modelsLoading && modelOptions.length === 0 ? <option value="">No models</option> : null}
            {modelOptions.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </header>
  );
}
