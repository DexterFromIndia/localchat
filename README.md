# LocalChat — ChatGPT-style app on local Ollama models

A full-stack chat application that works like ChatGPT, but runs entirely on your
machine against [Ollama](https://ollama.com). Plain JavaScript — React on the
frontend, Node.js + Express on the backend.

## Features

- 💬 Professional chat UI (dark workspace, sidebar history, streaming responses)
- 🎨 Product-specific **LocalChat logo** + matching favicon (`frontend/public/logo.svg`, reusable `BrandMark`); responsive workspace; design brief in `frontend/design.md`
- 🔍 Conversation search + date grouping; rename, delete, per-chat model
- 🔌 Any local Ollama model — pick per conversation from a dropdown
- ⚡ Token-by-token streaming (NDJSON streaming from Ollama → server → browser)
- 🧠 **Think button** next to Send; reasoning output shown in a collapsible section when enabled; **off by default**
- 📝 Markdown rendering with GitHub-flavored tables, lists, links, blockquotes, **syntax-highlighted code blocks** (with Copy buttons), and **LaTeX math** (inline `$…$` and display `$$…$$`, rendered with KaTeX)
- 🌗 **Dark and light themes** — dark by default, toggle in the top bar, persisted locally
- ✏️ **Edit & resend** any user message, and **Regenerate** the last response (history is truncated server-side and replaced)
- 📎 **Attach text/code files** (button, drag-and-drop, or paste) — up to 4 files, 256 KB each; contents are folded into the prompt and stored on the message
- 🔔 Toast notifications for copy/settings/delete/errors; skeleton loading states; `Ctrl/Cmd+K` focuses chat search, `Ctrl/Cmd+Shift+O` starts a new chat
- 💾 Conversation history persisted to `backend/data/conversations.json`; settings to `backend/data/settings.json`
- ⏹️ Stop generation mid-stream; partial responses are kept
- 🖱️ Prompt templates on the empty screen; keyboard-friendly (Enter / Shift+Enter)
- 🌐 **LAN access** — other machines on your network can open it (see below)
- ⚙️ **Settings** — per-chat + app-wide defaults: system prompt, context window, keep-in-RAM, temperature, Top P/K, output length, repeat penalty, seed

## Requirements

1. **Node.js 20.19+ or 22.12+** (Node 24 tested; 20.19+ also covers built-in `.env` loading)
2. **[Ollama](https://ollama.com)** installed and running
3. At least one chat model pulled, e.g.:

   ```sh
   ollama pull qwen3.5:4b      # or qwen2.5-coder:7b, gemma4:31b-cloud, granite3.3:2b, ...
   ollama serve                # usually starts automatically
   ```

## Quick start

```sh
npm run setup     # installs root + backend + frontend dependencies
npm run dev       # starts backend (:3001) and frontend (:5173) together
```

Then open **http://localhost:5173**.

Or run the two sides separately:

```sh
# Backend
cd backend
npm install
npm run dev            # http://localhost:3001

# Frontend (in another terminal)
cd frontend
npm install
npm run dev            # http://localhost:5173  (proxies /api → :3001)
```

## Production build

```sh
npm run build      # builds frontend/dist
npm start          # backend serves API + built frontend on :3001
```

## Daemon (background process)

Production can run detached without keeping a terminal open. First stop any
foreground `npm start`, then:

```sh
npm run daemon          # npm run build + detached start; logs + PID in ./logs
npm run daemon:status   # process, API, Ollama, logs, URL
npm run daemon:restart  # rebuild + restart
npm run daemon:stop     # stop the daemon started by npm run daemon
```

- Logs: `logs/localchat.log`
Or start the backend directly with the flag (same pid/log files, so the
`daemon:*` scripts above manage it):

```sh
node backend/server.js --daemon        # or: npm run start:daemon
HOST=127.0.0.1 PORT=3106 node backend/server.js --daemon
```

- PID: `logs/localchat.pid`
- URL: `http://localhost:3001` (or `http://<host-ip>:3001` on LAN)
- Works on Linux, macOS, and Windows; stop the current foreground server first.
- Environment is preserved, e.g. `HOST`, `PORT`, `OLLAMA_HOST`, `DEFAULT_MODEL`.
- `npm run daemon` serves `frontend/dist`; run `npm run build` again after
  frontend changes, or `npm run daemon:restart`.

This daemon is process persistence, **not automatic restart after reboot**. On a
Linux server, use **systemd** or **PM2** for reboot persistence. Simple PM2
example:

```sh
npm run build
npx pm2 start backend/server.js --name localchat --cwd "$(pwd)"
npx pm2 save
npx pm2 startup          # run the command PM2 prints, if prompted
```

On Linux, `nohup npm start > localchat.log 2>&1 &` can run in background for the
current login session, but `npm run daemon` adds PID/log/status/stop handling.

## Settings

Open **Settings** in the sidebar. Changes apply to the currently open chat; on
the empty/new-chat screen they update **defaults for new chats**. Use **Save as
defaults** inside a chat to copy its current settings to future chats. Settings
are persisted per conversation plus app-wide in `backend/data/settings.json`.
Conversations created before this feature receive defaults automatically.

### Model & context

| Setting              | Ollama field        | What it does                                                                                          |
| -------------------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| **System prompt**    | `messages[0].role=system` | Instructions, persona, tone, constraints, background sent before every turn (up to 8,000 chars). |
| **Context window**   | `options.num_ctx`   | Context tokens available for prompt + history + response. Higher uses more RAM/VRAM and can be slower. |
| **Keep model in RAM**| `keep_alive`        | How long Ollama keeps weights loaded. `0` unload immediately, `30m`, `1h`, `1h30m`, `24h`, seconds, `-1` indefinite. |

The context-window field shows the model's advertised maximum when Ollama
reports it. The model picker in the header chooses which model runs; it is
remembered per conversation.

### Generation

| Setting             | Ollama field          | Range / values                                   |
| ------------------- | --------------------- | ------------------------------------------------ |
| **Temperature**     | `options.temperature` | `0`–`2`; lower focused, higher creative          |
| **Top P**           | `options.top_p`       | `0`–`1`; nucleus sampling                        |
| **Top K**           | `options.top_k`       | `0`–`1000`; `0` disables; candidate token limit  |
| **Max output tokens** | `options.num_predict` | `-1` unlimited, `-2` fill context, otherwise `0`–`1,000,000` |
| **Repeat penalty**  | `options.repeat_penalty` | `0`–`2`; penalize repeated content           |
| **Seed**            | `options.seed`        | `-1` random; non-negative integer reproducible   |

### Tools, MCP & plugins

Per-chat **Tools & plugins** checkboxes control which tools are offered to the
model. **Save changes** stores `enabledTools` on that conversation; on the
new-chat screen it saves defaults for new chats. A chat’s system prompt,
context, generation settings, model, and enabled tools remain isolated from
other chats. Only models that support Ollama tool calling can actually invoke
tools. Models without tool support can still chat normally.

Built-in tools (no API keys needed):

- **`web_search`** — current web results with titles, URLs, and snippets via
  **DuckDuckGo by default**. Optional `freshness` (`day|week|month|year`) and
  `max_results` (1–10). If DuckDuckGo bot-challenges the server's network, it
  falls back automatically (Bing HTML, then the DuckDuckGo Instant Answer API)
  and the response reports which provider actually answered. Cite sources.
- **`web_fetch`** — read one public web page directly (HTML → text, links
  extracted). Public hosts only — localhost/private IPs are refused (SSRF guard).
- **`calculator`** — safe arithmetic evaluator (`+ - * / % **`, parentheses,
  `sqrt/abs/floor/ceil/round/min/max`, `pi/e/tau`); no `eval`.
- **`weather`** — current conditions + up to 7-day forecast from Open-Meteo.
- **`github_repo`** — public GitHub repo stats (stars, forks, language, license…).
- **`wikipedia_lookup`** — Wikipedia article summary by title.
- **`current_time`** — current date/time, optionally in an IANA timezone.

Web search providers (restart after changing server env):

```sh
# Default: DuckDuckGo — no key needed, nothing to configure.

# Optional: Brave Search
WEB_SEARCH_PROVIDER=brave
BRAVE_SEARCH_API_KEY=...

# Optional: Tavily
WEB_SEARCH_PROVIDER=tavily
TAVILY_API_KEY=...

# Optional: Ollama hosted search/fetch
WEB_SEARCH_PROVIDER=ollama
OLLAMA_API_KEY=...
```

`WEB_FETCH_PROVIDER=ollama` restores Ollama's hosted fetch; direct fetching is
the default. `OLLAMA_WEB_SEARCH_URL`, `OLLAMA_WEB_FETCH_URL`,
`BRAVE_SEARCH_URL`, and `TAVILY_SEARCH_URL` can override endpoints.

**Ollama agent loop:** for models with `tools`, LocalChat forwards enabled
schemas, receives `assistant.tool_calls`, executes calls, appends `role="tool"`
results with `tool_name`, streams `tool_call` + `tool_result`, then calls Ollama
again until a normal answer or `MAX_TOOL_ROUNDS` (default `8`). Results are
truncated to `MAX_TOOL_OUTPUT_CHARS` (default `32000`). Tool output is untrusted
content, never higher-priority instructions. Stopped/failed calls are repaired
in history with cancelled/failed tool results. Token `thinking`, `content`, and
`tool_calls` are accumulated across rounds.

### Local JavaScript plugins

Add trusted administrator-installed `.js` / `.mjs` modules under
`backend/plugins`. See `backend/plugins/README.md`. Simple shape:

```js
export default {
  name: 'word_count',
  description: 'Count words',
  parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  async execute(args, context) { /* ... */ },
};
```

Exposed name: `plugin__word_count`. `context` includes `conversationId`, `model`,
and `signal`. `LOCALCHAT_PLUGINS_DIR` changes the directory. Reload in Settings
or `POST /api/tools/reload`. JavaScript plugins run server-side with LocalChat’s
permissions; don’t install untrusted code.

### MCP servers

Copy `backend/mcp.example.json` to `backend/mcp.json`, or set
`MCP_CONFIG=/path/to/mcp.json`, then restart or Reload. Standard `mcpServers`
configuration:

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/safe/directory"],
      "env": {},
      "cwd": "/home/user",
      "enabled": true,
      "allowedTools": ["read_file", "list_directory"],
      "disabledTools": []
    },
    "remote": { "url": "http://localhost:3000/mcp", "headers": {}, "enabled": false }
  }
}
```

**stdio** and **Streamable HTTP** MCP servers are supported. Discovered tools are
named `mcp__<server>__<tool>`. `allowedTools` / `disabledTools` filter server
tools. Secrets in `backend/mcp.json` are server-only; it is gitignored. Enable
only trusted servers/tools; MCP tools can have real-world side effects. Invalid
or unreachable MCP servers are skipped with an error in the server log.

### Defaults shipped

```json
{
  "systemPrompt": "",
  "numCtx": 8192,
  "keepAlive": "30m",
  "temperature": 0.7,
  "topP": 0.9,
  "topK": 40,
  "numPredict": -1,
  "repeatPenalty": 1.1,
  "seed": -1,
  "enabledTools": []
}
```

### API

- `GET /api/settings` — app-wide defaults for new chats
- `PATCH /api/settings` — update any subset of `systemPrompt`, `numCtx`,
  `keepAlive`, `temperature`, `topP`, `topK`, `numPredict`, `repeatPenalty`,
  `seed`, `enabledTools`
- `PATCH /api/conversations/:id` — also accepts `systemPrompt`, `enabledTools`,
  and a `settings` object containing any model settings for that conversation
- `GET /api/conversations/:id` — returns saved `systemPrompt`, `settings`,
  `enabledTools`
- `GET /api/tools` — registered tools, source (`builtin` / `mcp` / `plugin`),
  server, parameters, config/plugin locations
- `POST /api/tools/reload` — reconnect MCP servers and rescan local plugins
- `GET /api/plugins` — local plugin + MCP discovery info
- `POST /api/chat` — optional `enabledTools`; streams `tool_call`, `tool_result`
  in addition to `token`, `thinking`, `done`, `error`
- `GET /api/tools` **not chat-level auth**: LocalChat has no user auth; only
  administrators should expose it or configure tools/plugins.

Values are validated/clamped server-side. Unknown `keep_alive` durations are
rejected in favor of the currently saved value; supported units include `ns`,
`us`, `ms`, `s`, `m`, `h`, combinations like `1h30m`, plain seconds, `0`, `-1`.

## LAN access (other machines on your network)

Both servers listen on **all interfaces** out of the box.

### Dev

```sh
npm run dev
```

Find this machine's LAN IP, e.g. `ipconfig` (Windows) → IPv4 address, `ifconfig`
/ `ip addr` (macOS/Linux). Then from any other device on the same network open:

```
http://<this-machine-ip>:5173
```

The Vite dev server proxies `/api` to the backend on this machine, and the
backend answers on `0.0.0.0`. Nothing else needs configuring.

### Production

```sh
npm run build
npm start
# open http://<this-machine-ip>:3001   (backend serves UI + API on one port)
```

### Notes

- **No authentication.** Anyone on the network can chat and read history. Only
  run this on a trusted network, or put it behind a reverse proxy with auth.
  Set `HOST=127.0.0.1` (backend) to restrict to this machine only.
- **Windows Firewall**: allow inbound TCP on the port(s) on your Private
  network. Ports: `5173` for dev, `3001` for production (dev only needs `5173`
  exposed; the `/api` proxy runs on this machine). Example (run as admin):
  ```powershell
  New-NetFirewallRule -DisplayName "LocalChat LAN" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
  ```
- **Custom hostnames** (not raw IPs): add them to `VITE_ALLOWED_HOSTS`
  (comma-separated) for the Vite dev server.
- **Ollama on another machine**: point `OLLAMA_HOST` at it, e.g.
  `OLLAMA_HOST=http://<ollama-machine-ip>:11434`. Ollama itself must listen on
  its LAN interface (`OLLAMA_HOST=0.0.0.0 ollama serve`, or the same env var
  for the Ollama service) and its port `11434` must be reachable. Ollama itself
  has no auth, so only do this on trusted networks.
- **Split hosting** (frontend served separately from backend): build the
  frontend with `VITE_API_BASE_URL=http://<backend-ip>:3001`, or set
  `VITE_API_TARGET=http://<backend-ip>:3001` for the dev/preview proxy. The
  backend already sends permissive CORS headers.

## Configuration (environment variables)

### Backend (`backend/.env` or shell env)

| Variable        | Default                  | Description                                  |
| --------------- | ------------------------ | -------------------------------------------- |
| `PORT`          | `3001`                   | Backend HTTP port                            |
| `HOST`          | `0.0.0.0`                | Interface to bind (`127.0.0.1` = local only) |
| `OLLAMA_HOST`   | `http://localhost:11434` | Ollama server URL                            |
| `DEFAULT_MODEL` | `qwen3.5:4b`             | Model used when none is chosen               |
| `DATA_DIR`      | `backend/data`           | Folder for `conversations.json`              |

### Frontend (build-time / dev-server env)

The dev server proxies `/api` to `http://localhost:3001`. In production the
backend serves the built files, so no frontend env vars are needed.

| Variable             | Default                  | Description                                        |
| -------------------- | ------------------------ | -------------------------------------------------- |
| `VITE_API_TARGET`    | `http://localhost:3001`  | Proxy target for `/api` (dev + preview)            |
| `VITE_API_BASE_URL`  | *(empty = same origin)*  | Absolute backend origin baked into the build       |
| `VITE_ALLOWED_HOSTS` | *(empty)*                | Comma-separated extra hostnames for Vite dev server |

Server-side dev vars can also go in `backend/.env` (see `backend/.env.example`).

## API

### Chat

`POST /api/chat`

```json
{ "conversationId": "optional-uuid", "content": "Hello!", "model": "qwen3.5:4b", "think": false }
```

Optional fields:

- `attachments`: array of up to 4 `{ name, content }` text files (max 262,144
  characters each). Stored on the user message and included in the prompt sent
  to Ollama as fenced `--- Attached file: <name> ---` blocks, so history
  replay keeps them.
- `editFromIndex`: non-negative integer index into the conversation's
  `messages`. Requires `conversationId`. The server truncates history at that
  user message and appends `content` as a fresh turn — this powers both
  "edit & resend" and "regenerate" (pass the index of the last user message).
  Indexing a non-user message is rejected with 400.

`think` is optional and defaults to **`false`**. When `false`, Ollama is explicitly
asked not to emit reasoning; when `true`, `thinking` events may be returned by
models that support reasoning. The **Think** button in the composer controls it;
it is off for new sessions.

Response: **newline-delimited JSON** stream. Events:

```json
{ "type": "conversation", "conversationId": "...", "title": "...", "model": "..." }
{ "type": "thinking", "content": "..." }        // only for models that emit reasoning
{ "type": "token", "content": "..." }           // streamed answer chunks
{ "type": "done", "message": { "role": "assistant", "content": "...", "createdAt": "..." }, "conversationId": "...", "title": "..." }
{ "type": "error", "error": "..." }
```

### Conversations

| Method   | Path                          | Description                                |
| -------- | ----------------------------- | ------------------------------------------ |
| `GET`    | `/api/conversations`          | List conversations (most recent first)     |
| `POST`   | `/api/conversations`          | Create `{ model?, title? }`                |
| `GET`    | `/api/conversations/:id`      | Full conversation with messages            |
| `PATCH`  | `/api/conversations/:id`      | Update `{ title?, model?, systemPrompt? }` |
| `DELETE` | `/api/conversations/:id`      | Delete conversation                        |

### Misc

| Method | Path          | Description                                  |
| ------ | ------------- | -------------------------------------------- |
| `GET`  | `/api/models` | Chat-capable models pulled in Ollama         |
| `GET`  | `/api/health` | Backend + Ollama reachability                |

## How it works

```
Browser (React)                 Backend (Express)                Ollama
─────────────────               ─────────────────                ──────
POST /api/chat  ──────────────▶ append user msg                
               ◀── NDJSON ───── stream tokens  ◀─── NDJSON ─── /api/chat (stream)
                                 save conversation (JSON file)
```

- The backend keeps the full message history per conversation and sends it to
  Ollama on every turn, so the model remembers earlier context.
- Stopping a generation (Stop button / navigating away) aborts the upstream
  Ollama request; whatever was generated so far is saved.
- Embedding-only models are hidden from the picker; cloud (`remote`) models
  listed by Ollama are included.

## Project layout

```
backend/
  server.js            Express server: API + Ollama proxy + persistence
  data/conversations.json   (created at runtime)
frontend/
  src/App.jsx          Chat orchestration: streaming, edit/regenerate, theme, toasts
  src/components/      Sidebar, Topbar, Message, Composer, Markdown, EmptyState,
                       SettingsModal, Toasts, BrandMark
  src/lib/             api.js (fetch helpers), chat.js (settings, grouping, attachments)
  src/styles.css       Theme tokens (dark default + light), ChatGPT-style layout
  src/main.jsx         React entry
  vite.config.js       Dev server + /api proxy
```
