# LocalChat Frontend Design Brief

## 1. Product context

- **Product purpose:** Let a person chat with models served by Ollama, choose the model, tune per-conversation context/generation/system settings, keep conversation history, and verify whether local inference is available.
- **Primary users:** Technical individuals and small-team operators who run local or LAN-hosted Ollama models and want a precise, private chat/workbench interface.
- **Primary task(s):** Start a chat, select a model, send prompts, inspect streaming output/reasoning, resume past chats, configure context/memory/system prompts, stop or continue work.
- **Most important screens:** The single conversation workspace: sidebar history + new chat + search + settings; empty state; active streaming conversation; settings dialog; error/empty/model-unavailable states.
- **Brand / product constraints:** Product name **LocalChat**; product-specific `frontend/public/logo.svg` + reusable `BrandMark`. React + JavaScript + Vite. Keep the existing information architecture and working APIs. Dark-default interface with a light theme. No cloud assumptions: inference goes to the configured Ollama server, which may be local or remote; conversation persistence is on the LocalChat server.
- **Assumptions:** Most use is repeated technical work on a desktop, with narrow-screen access secondary but supported. System fonts are used; no proprietary typeface or external imagery is introduced. Real session details are shown only when known.

## 2. Design thesis

LocalChat should feel like a **calm local-model workbench**: precise reading hierarchy, explicit model/context state, quiet controls, and restrained branding rather than a generic cloud-chat template.

### Design principles

1. **Conversation first, configuration second:** reading width, message rhythm, composer, and output states take precedence; settings remain one step away without dominating the transcript.
2. **Show real local state:** model, context window, memory retention, Ollama status, and streaming/thinking state use actual application data; no fabricated metrics, proof, or activity.
3. **Progressive control:** common actions (new chat, send, think, stop, copy, search, settings) are immediate; advanced sampling controls live in a structured dialog.
4. **Quiet instrumentation:** hairlines, semantic color, compact labels, and stable spacing replace decorative card piles; one accent marks action, selection, focus, and identity.
5. **Full states and access:** empty, loading, streaming, error, unavailable-model, disabled, active, search-no-results, rename/delete, and responsive states remain functional; keyboard, contrast, labels, focus, long content, and reduced motion are explicit.

### What this design is not

- A generic cloud-SaaS template with fake testimonials, customer logos, usage metrics, or marketing hero content.
- Promo/marketing card piles; suggested prompts are a minimal 2×2 grid of flat hairline cards (no shadow, glow, or imagery), while session configuration is a compact factual strip.
- A decorative dark gradient/glow treatment; color communicates hierarchy, status, focus, or action.
- A dense admin dashboard; advanced Ollama controls are progressively disclosed in Settings.

## 3. Visual system

### Brand mark

- `frontend/public/logo.svg` and reusable `BrandMark`: rounded graphite square, geometric **L** (LocalChat), one blue **local-signal dot**.
- Consistent mark in sidebar, empty state, and browser favicon. No emoji, stock imagery, or generated bitmap.
- Wordmark **LocalChat**; supporting line **Ollama workspace**.

### Typography

- **Primary typeface:** system sans (`Inter` when installed, then `ui-sans-serif`, platform fonts); **monospace:** platform monospace for code, keys, numeric diagnostic values when needed.
- **Type scale:** body `15–16px`, UI `12–14px`, labels `11–12px`, chat title `14px`, empty title `27px`, section titles `13px`, settings title `19px`, markdown headings bounded relative to body.
- **Rules:** line height `1.55–1.65`, reading measure `~800px`, sentence case except small uppercase metadata, weights `400/550/600/650`, restrained negative letter spacing only on display titles; truncation reserved for secondary metadata, not primary message content. Long words/code wrap or scroll without page overflow.

### Color roles

| Token / role | Value | Purpose / usage |
|---|---|---|
| `--bg` | `#0a0c10` | Main canvas |
| `--bg-subtle` | `#0f1218` | Topbar / modal chrome |
| `--sidebar` | `#0d1016` | Navigation rail |
| `--surface` | `#141821` | Composer, selected/popover surfaces |
| `--surface-2` | `#1a1f2a` | Active rows / fields |
| `--surface-hover` | `#202633` | Hover state |
| `--border` | `#232a36` | Hairline separation |
| `--border-strong` | `#323a4a` | Control outlines / stronger separation |
| `--text` | `#f3f4f6` | Primary content |
| `--text-secondary` | `#b7beca` | Secondary content |
| `--muted` | `#818a99` | Metadata / hints; check contrast in rendered audit |
| `--accent` | `#3b82f6` | Primary action, active selection, focus emphasis |
| `--accent-hover` | `#2f74e6` | Primary hover |
| `--accent-contrast` | `#07111f` | Text/icon color on accent-filled controls |
| `--accent-soft` | `rgba(59,130,246,.12)` | Quiet accent background |
| `--accent-border` | `rgba(59,130,246,.32)` | Accent outline |
| `--focus` | `#7aa7ff` | Keyboard focus indicator |
| `--success` | `#3fb984` | Connected status + confirmation |
| `--error` | `#f07178` | Errors + destructive hover |
| `--user-bubble` | `#1a2230` | User message bubble |

Dark is the default (`color-scheme: dark`); a top-bar toggle switches to the light theme (`:root[data-theme='light']`: `#f9f9f9` canvas, white surfaces, `#171717` text, same accent role), persisted in `localStorage` and applied before first paint from `index.html`. Syntax-highlight token colors have per-theme values; KaTeX inherits text color in both.

### Layout and spacing

- **Content width / grid:** full-height app shell; `272px` sidebar; `~800px` conversation/composer; two-column generated-control grid only inside Settings; three-column factual session strip on empty state.
- **Spacing scale:** `4 / 8 / 10 / 12 / 14 / 16 / 18 / 20 / 24 / 26 / 28` px; related controls grouped at `8–10px`, sections at `18–26px`.
- **Page rhythm:** sidebar = brand → primary action → search → grouped history → settings → runtime status; conversation = title/model header → transcript → composer; empty = mark → purpose → real session facts → suggested tasks.
- **Density:** balanced for reading, compact for navigation and controls; advanced settings use visible help rather than hidden behavior.
- **Responsive changes:** at `900px`, secondary keyboard hints hide; at `768px`, sidebar becomes an overlay, generated settings become one column, session facts stack, suggested prompts stack, composer simplifies, titles truncate, message/touch spacing tightens. Sidebar remains keyboard reachable.

### Surfaces and shapes

- **Border radius:** `8px` small controls, `12px` standard, `16px` composer/settings, pill only for compact badges/hints; logo uses `8.5px`.
- **Borders and shadows:** hairline borders establish structure; shadow reserved for floating composer and modal. No glassmorphism or glow.
- **Background treatments:** solid colors; no decorative gradient.
- **Containers:** sidebar, transcript, composer, modal, compact session facts, hairline-separated prompt list; avoid nested repeated card grids.

### Imagery and icons

- Lucide icons (`lucide-react`), `2px` stroke, `24px` viewbox, `13–18px` rendered sizes; logo separate `32px`. Icons cover navigation, actions, status; no filler icons.
- Icons are decorative when adjacent text exists; icon-only buttons need accessible names; status cannot rely on color alone.

## 4. Components and interaction patterns

| Pattern / component | When to use | Behavior and states |
|---|---|---|
| Primary action | Send, Save changes | Hover, active, disabled, streaming→stop alternative, inline errors; Enter sends, Shift+Enter newline |
| Secondary action | New chat, Reset, Save as defaults, Copy | Clear hierarchy; copy confirmation; no fake action |
| Think | Ollama reasoning per next message | Off by default; `aria-pressed`; active state; sends `think=true`; streaming independently toggles for next message |
| Model picker | Choose model per conversation | Real pulled Ollama models; unavailable/empty/error states; persisted per chat; advertised max context when known |
| Conversation list | Resume / manage history | Search, date groups, relative time, active row, rename current, confirm delete; no nested interactive content; long titles truncate |
| System + generation settings | Per-chat or new-chat defaults | Labels + help; numeric validation server-side; context/RAM/system prompt prominent; save/reset/save-as-defaults; error display; Escape/overlay close |
| Feedback | Streaming, reasoning, copy, error | Typing, streaming cursor, collapsible reasoning, inline alerts, stopped/partial preserved; conversation state restored safely |
| Empty state | No messages | Actual model/context/RAM; product-specific prompts in a 2×2 flat card grid; model-list errors; no invented content |
| Theme | Dark default, light on demand | Top-bar Sun/Moon toggle; `localStorage` persistence; pre-paint init script; both themes audited for contrast |
| Attachments | Text/code files on a user turn (button, drag-and-drop, paste) | Client gates type/size (binary sniff, 256 KB, max 4) with toasts; server re-validates (262,144 chars/file); stored on the message and folded into the Ollama prompt as named blocks; shown as chips with expandable content |
| Edit / regenerate | Revise a user message or redo the last reply | Inline editor on user turns (attachments kept); regenerate on the last assistant turn; server truncates at `editFromIndex` and re-appends, client truncates identically and reloads server truth if the request fails pre-flight |
| Toasts & scroll | Confirmations and errors; long transcripts | Stacked toasts (success/error/info, `aria-live`, auto-dismiss); auto-scroll only while pinned to the bottom, with a scroll-to-bottom button otherwise; skeleton rows while conversations/transcript load |

## 5. Motion and feedback

- **Motion principle:** restrained; motion clarifies state changes only.
- **Allowed transitions:** `120–180ms` hover/background/color, sidebar movement, streaming cursor, typing dots; no entrance animation or transform-heavy hover.
- **Reduced motion:** `prefers-reduced-motion: reduce` disables animation/transition.
- **Feedback rules:** immediate hover/focus, explicit active/pressed, disabled, loading, success confirmation, actionable error messages; don't announce every streamed token aggressively.

## 6. Accessibility and responsive behavior

- **Keyboard and focus:** native buttons/inputs/selects; visible `:focus-visible`; Enter / Shift+Enter; Escape closes settings; conversation rows are separate real buttons; delete has accessible name; dialog has `aria-modal`, label, error; disabled controls explained nearby where relevant.
- **Semantics and labels:** app/navigation/main landmarks; heading order; `label` / `htmlFor`; `aria-label`, `aria-pressed`, `role="alert"`, `dl` for session facts; icons `aria-hidden`.
- **Contrast:** semantic foreground/background roles checked; accent reserved; muted text checked in rendered audit; color never sole status.
- **Screen readers:** accessible names; conversation title; model selector; typing indicator; error alerts; copy confirmation; current active row.
- **Mobile:** overlay navigation; usable touch targets; no intentional page horizontal overflow; tables/code scroll internally; full-width controls; prompts wrap; session facts stack; modal scrolls; actions remain reachable; content order retained.
- **Zoom / long content:** long titles truncate only where full title remains available; long messages wrap; code scrolls; buttons tolerate longer translated labels; no viewport-scaled type.

## 7. Page-specific composition

### Conversation workspace

- **User goal:** Ask or refine; inspect output; resume prior work; control local model behavior.
- **Primary hierarchy:** current request/answer first; model + chat context second; history/navigation third; advanced settings on demand; branding minimal.
- **Layout:** persistent sidebar + reading column + bottom composer; empty state uses factual session strip + minimal prompt cards; active chat uses sequential turns — user bubble right-aligned, assistant text plain left-aligned with hover actions (copy/edit/regenerate), not nested cards. Message avatars were removed in favour of this cleaner transcript rhythm; the brand mark lives in the sidebar and empty state.
- **Primary action:** Send; secondary per message Copy; per conversation Think; Stop while streaming.
- **States to support:** no conversations, search empty, no models, Ollama unavailable, model missing, empty chat, streaming, reasoning, error, stopped/partial, copy success, rename, delete confirm, settings invalid/saved, long content, narrow screens, light theme, editing a message, attached files (chips/preview), loading skeletons, drag-over composer.

## 8. Anti-slop acceptance checks

- [x] The design reflects this product's actual purpose, users, and content.
- [x] A coherent visual idea is visible without relying on generic decoration.
- [x] Layout is chosen for the information and task, not defaulted to repeated cards.
- [x] Typography, color, spacing, shapes, and icons follow explicit roles.
- [x] No fabricated social proof, metrics, customer identities, or real-looking sample data.
- [x] Mobile has deliberate composition rather than simply shrinking desktop.
- [x] Focus, contrast, labels, keyboard behavior, and important UI states are covered.
- [x] Rendered desktop + mobile DOM, layout, overflow, contrast, clicks, focus, empty + alternate states checked; screenshots captured and visually inspected. Re-verified after the premium-chat pass (dark + light, seeded code/math chat, attachment/edit/regenerate flows at 1440px and 390px).

## 9. Decisions and open questions

- **Decision:** Graphite + single blue accent — **Reason:** readable long-form output and quiet local-model tooling without cloud SaaS decoration.
- **Decision:** Geometric `L` + signal dot logo — **Reason:** product-specific identity using no external assets and no claimed official Ollama branding.
- **Decision:** Minimal flat prompt cards instead of list rows — **Reason:** matches the premium-chat convention users expect (ChatGPT-style suggestions) while hairline borders, no shadow/glow/imagery, and the factual session strip keep it quiet and product-specific. (Supersedes the earlier list-row decision.)
- **Decision:** System + per-chat settings split — **Reason:** quick per-message Think stays in composer; slower Ollama configuration remains structured.
- **No open questions.**
