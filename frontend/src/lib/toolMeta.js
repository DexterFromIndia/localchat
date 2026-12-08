import {
  BookOpen,
  Calculator,
  Clock,
  CloudSun,
  GitBranch,
  Globe,
  Search,
  Wrench,
} from 'lucide-react';

// Human labels + icons for built-in tools, shared by the transcript
// tool-call cards, the Settings tool toggles, and the empty state.
export const TOOL_META = {
  web_search: { label: 'Web search', Icon: Search },
  web_fetch: { label: 'Fetch page', Icon: Globe },
  weather: { label: 'Weather', Icon: CloudSun },
  calculator: { label: 'Calculator', Icon: Calculator },
  github_repo: { label: 'GitHub repo', Icon: GitBranch },
  wikipedia_lookup: { label: 'Wikipedia', Icon: BookOpen },
  current_time: { label: 'Current time', Icon: Clock },
};

export function toolMetaFor(name) {
  return TOOL_META[name] || { label: name || 'Tool', Icon: Wrench };
}

// One-line human summary of a tool call's arguments, e.g. the query
// for web_search or the place for weather.
export function summarizeToolArgs(name, args) {
  if (!args || typeof args !== 'object') return '';
  const byTool = {
    web_search: args.query,
    web_fetch: args.url,
    weather: args.location,
    calculator: args.expression,
    github_repo: args.repo,
    wikipedia_lookup: args.title,
    current_time: args.timezone,
  };
  const value = byTool[name] ?? args.query ?? args.url ?? args.location ?? args.expression ?? args.repo ?? args.title;
  if (value == null || value === '') return '';
  const text = String(value);
  return text.length > 72 ? `${text.slice(0, 72)}…` : text;
}

export function humanizeToolKey(key) {
  return String(key || '').replace(/_/g, ' ');
}
