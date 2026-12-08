import { AlertTriangle, ArrowUpRight, Code, Globe, Lightbulb, PenLine } from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import { formatKeepAlive, formatTokenCount } from '../lib/chat.js';
import { toolMetaFor } from '../lib/toolMeta.js';

const PROMPTS = [
  {
    Icon: PenLine,
    title: 'Draft professional communication',
    prompt: 'Help me draft a clear, professional email to my team about a project update.',
  },
  {
    Icon: Code,
    title: 'Review and improve code',
    prompt: 'Review this code for correctness, clarity, and edge cases. Suggest concrete improvements.',
  },
  {
    Icon: Globe,
    title: 'Research the latest',
    prompt: 'Search the web for the latest developments in local LLM tooling and summarize them with sources.',
  },
  {
    Icon: Lightbulb,
    title: 'Explain a complex topic',
    prompt: 'Explain this topic clearly, with a concise summary and key takeaways.',
  },
];

export default function EmptyState({ onPick, model, modelsError, settings, availableTools = [] }) {
  const builtinTools = availableTools.filter((t) => t.source === 'builtin' || !t.source);

  return (
    <div className="empty-state">
      <div className="empty-brand">
        <BrandMark size={48} />
      </div>
      <p className="eyebrow">Your machine · Your models · No cloud</p>
      <h1>Ask your local model<br />anything.</h1>
      <p className="empty-subtitle">
        Draft, review, explain, and plan against {model || 'your configured Ollama model'}. Everything runs on your configured Ollama server.
      </p>
      {modelsError ? (
        <p className="error small" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {modelsError}</p>
      ) : null}

      <div className="prompt-cards" aria-label="Suggested prompts">
        {PROMPTS.map(({ Icon, title, prompt }) => (
          <button key={title} type="button" className="prompt-card" onClick={() => onPick(prompt)}>
            <span className="prompt-card-icon" aria-hidden="true"><Icon size={17} /></span>
            <span className="prompt-card-main">
              <span className="prompt-card-title">{title}</span>
              <span className="prompt-card-preview">{prompt}</span>
            </span>
            <ArrowUpRight size={16} aria-hidden="true" className="prompt-card-arrow" />
          </button>
        ))}
      </div>

      {builtinTools.length > 0 ? (
        <div className="empty-tools" aria-label="Built-in tools">
          <span className="empty-tools-label">Built-in tools</span>
          {builtinTools.map((tool) => {
            const { label, Icon } = toolMetaFor(tool.name);
            return (
              <span className="empty-tool-chip" key={tool.name}>
                <Icon size={12} aria-hidden="true" />
                {label}
              </span>
            );
          })}
          <span className="empty-tools-note">Enable in Settings</span>
        </div>
      ) : null}

      <dl className="session-strip" aria-label="Current model configuration">
        <div className="session-item">
          <dt>Model</dt>
          <dd title={model}>{model || 'No model'}</dd>
        </div>
        <div className="session-item">
          <dt>Context window</dt>
          <dd>{formatTokenCount(settings?.numCtx)}</dd>
        </div>
        <div className="session-item">
          <dt>Keep in RAM</dt>
          <dd>{formatKeepAlive(settings?.keepAlive)}</dd>
        </div>
      </dl>
    </div>
  );
}
