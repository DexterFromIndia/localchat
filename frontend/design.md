# LocalChat Frontend Design Brief

## 1. Product context

- **Product purpose:** Let a person chat with models served by Ollama, choose the model, tune per-conversation context/generation/system settings, keep conversation history, and verify whether local inference is available.
- **Primary users:** Technical individuals and small-team operators who run local or LAN-hosted Ollama models and want a precise, private chat/workbench interface.
- **Primary task(s):** Start a chat, select a model, send prompts, inspect streaming output/reasoning, resume past chats, configure context/memory/system prompts, stop or continue work.
- **Most important screens:** The single conversation workspace: sidebar history + new chat + search + settings; empty state; active streaming conversation; settings dialog; error/empty/model-unavailable states.
- **Brand / product constraints:** Product name **LocalChat**; product-specific `frontend/public/logo.svg` + reusable `BrandMark`. React + JavaScript + Vite. Keep the existing information architecture and working APIs. Dark-default interface with a light theme. No cloud assumptions: inference goes to the configured Ollama server, which may be local or remote; conversation persistence is on the LocalChat server.
- **Assumptions:** Most use is repeated technical work on a desktop, with narrow-screen access secondary but supported. System fonts are used; no proprietary typeface or external imagery is introduced. Real session details are shown only when known.

## 2. Design thesis

LocalChat should feel like a **warm local-model workbench** — a lamp-lit terminal desk, not a cloud SaaS clone: warm charcoal/paper surfaces, a single amber signal accent (local inference heat), serif display type on the empty state, monospace for model/tool/diagnostic data, and precise reading hierarchy over decoration.

### Design principles

1. **Conversation first, configuration second:** reading width, message rhythm, composer, and output states take precedence; settings remain one step away without dominating the transcript.
2. **Show real local state:** model, context window, memory retention, Ollama status, and streaming/thinking state use actual application data; no fabricated metrics, proof, or activity.
3. **Progressive control:** common actions (new chat, send, think, stop, copy, search, settings) are immediate; advanced sampling controls live in a structured dialog.
4. **Quiet instrumentation:** hairlines, semantic color, compact labels, and stable spacing replace decorative card piles; one accent marks action, selection, focus, and identity.
5. **Legible tools:** tool calls render as first-class transcript objects — icon chip, human label, one-line argument summary, status pill, and structured results (search result lists, key/value rows) instead of raw JSON blobs.
6. **Full states and access:** empty, loading, streaming, error, unavailable-model, disabled, active, search-no-results, rename/delete, and responsive states remain functional; keyboard, contrast, labels, focus, long content, and reduced motion are explicit.

### What this design is not

- A generic cloud-SaaS template with fake testimonials, customer logos, usage metrics, or marketing hero content.
- Promo/marketing card piles; suggested prompts are full-width hairline rows with icon chips and a hover arrow (no shadow, glow, or imagery), built-in tools are listed as mono chips, and session configuration is a compact factual strip.
- A decorative dark gradient/glow treatment or the generic blue-on-black cloud-chat palette; color communicates hierarchy, status, focus, or action.
- A dense admin dashboard; advanced Ollama controls are progressively disclosed in Settings.

## 3. Visual system

### Brand mark

- `frontend/public/logo.svg` and reusable `BrandMark`: rounded warm-brown square, geometric **L** (LocalChat), one amber **local-signal dot**.
- Consistent mark in sidebar, empty state, and browser favicon. No emoji, stock imagery, or generated bitmap.
- Wordmark **LocalChat**; supporting line **Ollama workspace**.

### Typography

- **Primary typeface:** `Inter` (loaded in `index.html`) with system sans fallbacks; **display serif:** `Newsreader` (Georgia fallback) for the empty-state headline only; **monospace:** platform monospace for code, keys, model names, tool arguments/results, and numeric diagnostic values.
- **Type scale:** body `15–16px`, UI `12–14px`, labels `11–12px`, chat title `14px`, empty title `27px`, section titles `13px`, settings title `19px`, markdown headings bounded relative to body.
- **Rules:** line height `1.55–1.65`, reading measure `~800px`, sentence case except small uppercase metadata, weights `400/550/600/650`, restrained negative letter spacing only on display titles; truncation reserved for secondary metadata, not primary message content. Long words/code wrap or scroll without page overflow.

### Color roles

| Token / role | Value | Purpose / usage |
|---|---|---|
| `--bg` | `#14110d` | Main canvas (warm charcoal) |
| `--bg-subtle` | `#1b1712` | Topbar / modal chrome |
| `--sidebar` | `#171310` | Navigation rail |
| `--surface` | `#221c16` | Composer, selected/popover surfaces |
| `--surface-2` | `#2c251d` | Active rows / fields |
| `--surface-hover` | `#372f24` | Hover state |
| `--border` | `#332b21` | Hairline separation |
| `--border-strong` | `#4a3d2c` | Control outlines / stronger separation |
| `--text` | `#f6efe3` | Primary content |
| `--text-secondary` | `#d3c5ae` | Secondary content |
| `--muted` | `#a08e73` | Metadata / hints |
| `--accent` | `#e9a13b` | Amber signal: primary action, active selection, focus emphasis |
| `--accent-hover` | `#f2b355` | Primary hover |
| `--accent-contrast` | `#241703` | Text/icon color on accent-filled controls |
| `--accent-soft` | `rgba(233,161,59,.13)` | Quiet accent background |
| `--accent-border` | `rgba(233,161,59,.4)` | Accent outline |
| `--focus` | `#f6c26b` | Keyboard focus indicator |
| `--success` | `#7fb069` | Connected status + confirmation |
| `--error` | `#e8745f` | Errors + destructive hover |
| `--user-bubble` | `#2e261b` | User message bubble |

Dark is the default (`color-scheme: dark`); a top-bar toggle switches to the light theme (`:root[data-theme='light']`: warm paper `#faf6ee` canvas, cream surfaces, `#241c11` text, deepened amber accent `#a86a12`), persisted in `localStorage` and applied before first paint from `index.html`. Syntax-highlight token colors have per-theme values; KaTeX inherits text color in both.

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
| Empty state | No messages | Actual model/context/RAM; product-specific prompts as flat rows; built-in tool chips; model-list errors; no invented content |
| Theme | Dark default, light on demand | Top-bar Sun/Moon toggle; `localStorage` persistence; pre-paint init script; both themes audited for contrast |
| Attachments | Text/code files on a user turn (button, drag-and-drop, paste) | Client gates type/size (binary sniff, 256 KB, max 4) with toasts; server re-validates (262,144 chars/file); stored on the message and folded into the Ollama prompt as named blocks; shown as chips with expandable content |
| Edit / regenerate | Revise a user message or redo the last reply | Inline editor on user turns (attachments kept); regenerate on the last assistant turn; server truncates at `editFromIndex` and re-appends, client truncates identically and reloads server truth if the request fails pre-flight |
| Toasts & scroll | Confirmations and errors; long transcripts | Stacked toasts (success/error/info, `aria-live`, auto-dismiss); auto-scroll only while pinned to the bottom, with a scroll-to-bottom button otherwise; skeleton rows while conversations/transcript load |
| Dictate (STT) | Hands-free prompt entry | Mic button records (red pulsing state + elapsed timer, 120 s cap), browser converts to 16 kHz WAV and posts to `/api/transcribe` (Whisper server-side: bundled whisper.cpp toolchain auto-detected, env override, or Python CLI); transcript appends to the composer for review before sending; when no engine/browser mic is available the button stays clickable and explains why via toast instead of sitting silently disabled |
| Listen (TTS) | Hear an assistant reply | Piper neural voice rendered server-side to WAV (`POST /api/tts`, cached, sentence-chunked + concatenated) played via `Audio`; markdown **and emoji stripped** so symbols are never read aloud by name; browser `speechSynthesis` only as fallback; Listen/Stop/Loading toggle with `aria-pressed`, starting one stops any other |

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
- **Layout:** persistent sidebar + reading column + bottom composer; empty state uses serif headline + factual session strip + prompt rows + built-in tool chips; active chat uses sequential turns — user bubble right-aligned, assistant text plain left-aligned with hover actions (copy/edit/regenerate), not nested cards. Message avatars were removed in favour of this cleaner transcript rhythm; the brand mark lives in the sidebar and empty state.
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

- **Decision:** Warm charcoal/paper + single amber signal accent — **Reason:** local inference has a specific feel (your own machine, warm and private); amber on warm neutrals reads as lamp/terminal light and separates LocalChat from the generic blue-on-black cloud-chat template without sacrificing long-form readability. (Supersedes the earlier graphite + blue decision.)
- **Decision:** Geometric `L` + amber signal dot logo — **Reason:** product-specific identity using no external assets and no claimed official Ollama branding; the dot carries the amber accent into the favicon.
- **Decision:** Minimal flat prompt cards instead of list rows — **Reason:** matches the premium-chat convention users expect (ChatGPT-style suggestions) while hairline borders, no shadow/glow/imagery, and the factual session strip keep it quiet and product-specific. (Supersedes the earlier list-row decision.)
- **Decision:** System + per-chat settings split — **Reason:** quick per-message Think stays in composer; slower Ollama configuration remains structured.
- **No open questions.**
