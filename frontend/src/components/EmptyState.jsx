import { AlertTriangle, Code, Lightbulb, ListChecks, PenLine } from 'lucide-react';
import BrandMark from './BrandMark.jsx';
import { formatKeepAlive, formatTokenCount } from '../lib/chat.js';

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
    Icon: Lightbulb,
    title: 'Explain a complex topic',
    prompt: 'Explain this topic clearly, with a concise summary and key takeaways.',
  },
  {
    Icon: ListChecks,
    title: 'Create a project plan',
    prompt: 'Help me create a practical project plan with milestones, tasks, and risks.',
  },
];

export default function EmptyState({ onPick, model, modelsError, settings }) {
  return (
    <div className="empty-state">
      <div className="empty-brand">
        <BrandMark size={44} />
      </div>
      <p className="eyebrow">Local model workspace</p>
      <h1>Work with your local model.</h1>
      <p className="empty-subtitle">
        Draft, review, explain, and plan against {model || 'your configured Ollama model'}. Prompts are sent to your configured Ollama server.
      </p>
      {modelsError ? (
        <p className="error small" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {modelsError}</p>
      ) : null}

      <div className="prompt-cards" aria-label="Suggested prompts">
        {PROMPTS.map(({ Icon, title, prompt }) => (
          <button key={title} type="button" className="prompt-card" onClick={() => onPick(prompt)}>
            <span className="prompt-card-icon" aria-hidden="true"><Icon size={17} /></span>
            <span className="prompt-card-title">{title}</span>
            <span className="prompt-card-preview">{prompt}</span>
          </button>
        ))}
      </div>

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
