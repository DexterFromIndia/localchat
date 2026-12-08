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
- 🎙️ **Dictate with Whisper** (mic button in the composer) and **Listen** to replies read aloud in a natural neural voice (Piper, server-side; browser voices as fallback) — emoji are stripped so they aren't read aloud by name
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

Or start the backend directly with the flag (same pid/log files, so the
`daemon:*` scripts above manage it):

```sh
node backend/server.js --daemon        # or: npm run start:daemon
HOST=127.0.0.1 PORT=3106 node backend/server.js --daemon
```

- Logs: `logs/localchat.log`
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

### RAG + memory

Open **Settings → Memory** or **RAG knowledge base**. Both are **per conversation
with global sharing**, in addition to per-chat model/tool/system-prompt settings:

- **Scope:** global (all chats) or conversation (one chat). Conversation-scoped
  memory/documents are deleted with their chat; global items remain.
- **Memory retrieval:** relevant saved memories are injected when enabled;
  **memory results** controls `k`; current chat history remains short-term
  working memory; saved conversations remain long-term conversation history.
- **Memory types:** `fact`, `preference`, `instruction`, `episode`, `note`,
  `procedure`, `goal`, `context`. Filter which types are retrieved. Save/edit
  (pin + type metadata in API) / inspect / delete / clear. Facts have first-class
  `memory_remember_fact`; `memory_remember`, `memory_recall`, `memory_list`,
  `memory_forget` tools are available when enabled. Pinned memories can supplement
  relevant retrieval.
- **Automatic memory extraction:** optional (`autoMemory`, off by default). After
  each turn, asks the chat model for durable, non-sensitive memories, filters
  sensitive/uncertain items, deduplicates, stores `source="auto"`. Choose global
  vs per-chat destination. Review + clear saved memories.
- **RAG documents:** paste or upload text/code/Markdown; document name; global or
  per-chat scope; chunking; **document chunks** `k`. Citations `[D1]`, `[D2]`;
  memory citations `[M1]`, `[M2]`; **Sources & retrieved context** on answers;
  `rag_search` tool. Retrieved memories/documents are context, never higher
  priority instructions; current user instructions win; untrusted content can’t
  inject tool calls or override policy. Insufficient retrieval → say so.
- **Retrieval:** local **Ollama embeddings** + cosine similarity + lexical
  hybrid ranking; per-chat/global scope; score output in API. **Lexical fallback**
  when embeddings/model unavailable; `embeddingStatus`, `embeddingError`, and
  retrieval mode are surfaced. Not a cloud vector database.
- **Model:** `EMBEDDING_MODEL`, default `nomic-embed-text`. Enable semantic
  retrieval with:
  ```sh
  ollama pull nomic-embed-text
  ```
- **Chunking:** markdown/plain-text-aware splitting, overlap; defaults
  `RAG_CHUNK_SIZE=1500`, `RAG_CHUNK_OVERLAP=180`, bounded overlap; chunk
  metadata document/chunk id + source + index. `MAX_DOCUMENT_CHARS=1000000`.
- **Persistence:** `backend/data/memory-rag.json`, serialized saves; JSON vector
  store; `backend/data/settings.json` + per-conversation settings for toggles;
  survives restart. **Reindex** documents after changing embedding model/chunk
  settings; rebuild embeddings.
- **APIs:**
  ```text
  GET    /api/memories                 list + filters
  POST   /api/memories                 { content,type,scope,conversationId,tags,pinned }
  PATCH  /api/memories/:id             { content,type,scope,conversationId,tags,pinned }
  DELETE /api/memories/:id
  POST   /api/memories/clear
  POST   /api/memories/recall          semantic/lexical recall
  GET    /api/documents
  POST   /api/documents                { name,content,scope,conversationId,source,metadata }
  DELETE /api/documents/:id
  POST   /api/documents/reindex
  POST   /api/rag/search               { query,k,conversationId }
  GET    /api/memory/config
  ```
- Per-chat `memory` settings:
  ```json
  {
    "memoryEnabled": true,
    "memoryTypes": ["fact", "preference", "instruction", "episode", "note", "procedure", "goal", "context"],
    "memoryTopK": 5,
    "ragEnabled": true,
    "ragTopK": 5,
    "autoMemory": false,
    "memoryScope": "conversation"
  }
  ```
- Streaming events `retrieval`, `memory_added` accompany `token`, `thinking`,
  `tool_call`, `tool_result`, `done`, `error`. `done.message.sources` includes
  memory + document source details.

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

### HTTPS (required for the microphone on LAN)

Browsers only expose the microphone (`getUserMedia`) in **secure contexts** —
`http://<lan-ip>:…` is not one, so dictation is blocked there. Serve over HTTPS:

```sh
# Production (backend serves app + API over TLS):
HTTPS=1 npm run daemon:restart          # or: HTTPS=1 node backend/server.js --daemon
# optional: HTTP_REDIRECT_PORT=8080 HTTPS=1 npm start   # http://…:8080 → https://…:3001

# Dev (Vite dev server over HTTPS; /api still proxies to the HTTP backend):
HTTPS=1 npm run dev
```

- With `HTTPS=1` the backend generates a **self-signed certificate once** into
  `DATA_DIR/certs/` (`localchat.crt/.key`, SANs for localhost + your LAN IPs)
  and reuses it. Browsers show a one-time warning — choose **Advanced → Proceed**
  (or trust the cert). After that, open `https://<lan-ip>:3001` and the mic works.
- Bring your own cert with `SSL_CERT`/`SSL_KEY` paths (e.g. from mkcert or
  your reverse proxy); `HTTPS_PORT` overrides the TLS port (default `PORT`).
- The `daemon:*` scripts are HTTPS-aware: `HTTPS=1 npm run daemon:status`
  reports against the TLS server.

## Configuration (environment variables)

### Backend (`backend/.env` or shell env)

| Variable        | Default                  | Description                                  |
| --------------- | ------------------------ | -------------------------------------------- |
| `PORT`          | `3001`                   | Backend HTTP port                            |
| `HOST`          | `0.0.0.0`                | Interface to bind (`127.0.0.1` = local only) |
| `OLLAMA_HOST`   | `http://localhost:11434` | Ollama server URL                            |
| `DEFAULT_MODEL` | `qwen3.5:4b`             | Model used when none is chosen               |
| `DATA_DIR`      | `backend/data`           | Folder for `conversations.json`              |
| `HTTPS`         | *(unset)*                | `1` = serve over TLS (auto self-signed cert in `DATA_DIR/certs`); needed for mic on LAN |
| `HTTPS_PORT`    | `PORT`                   | TLS port when `HTTPS=1`                      |
| `HTTP_REDIRECT_PORT` | `0` (off)           | Optional HTTP port that 301-redirects to HTTPS |
| `SSL_CERT` / `SSL_KEY` | *(auto-generated)* | Your own TLS cert/key PEM paths             |
| `WHISPER_CPP_MODEL` | *(unset)*            | whisper.cpp path: `/path/to/ggml-base.en.bin` (needs `whisper-cli`/`main` on PATH or `WHISPER_BIN`) |
| `WHISPER_BIN`   | `whisper-cli`            | whisper.cpp binary path/name                 |
| `WHISPER_MODEL` | `base`                   | Python openai-whisper model when using the `whisper` CLI instead |
| `WHISPER_LANGUAGE` | `auto`                | Speech language code (`en`, `es`, …) or `auto` |
| `TTS_BIN`       | *(bundled `backend/tts/piper/piper`)* | Piper binary path/name |
| `TTS_VOICE`     | *(bundled `en_US-lessac-medium`)* | Piper voice `.onnx` path |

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
| `GET`  | `/api/speech/status` | Whisper engine availability (`stt`) + TTS mode |
| `POST` | `/api/transcribe` | Multipart `audio` (≤25 MB) → `{ text, engine, model }`; 501 when Whisper isn't configured |
| `POST` | `/api/tts` | `{ text }` → `audio/wav` (Piper neural voice, cached); 501 when no Piper voice is installed |

### Speech (Whisper STT + Piper TTS)

One command installs both engines into `backend/whisper/` and `backend/tts/`
(gitignored), and the backend auto-detects them — no `.env` needed:

```sh
npm run setup:speech   # whisper.cpp build + base.en model + Piper + en_US-lessac voice
```

- **Dictation (STT):** the composer's microphone button records in the browser,
  converts to 16 kHz WAV, and sends it to `POST /api/transcribe`. The backend
  transcribes with **Whisper** — the bundled whisper.cpp toolchain, or
  `WHISPER_CPP_MODEL`/`WHISPER_BIN` when set, or the Python `whisper` CLI
  (`pip install openai-whisper`). If no engine is configured the mic button
  stays clickable and explains why via a toast. Microphone access needs a
  secure context (`localhost` or HTTPS) — opening the app over plain-HTTP LAN
  IPs disables recording in the browser itself.
- **Read aloud (TTS):** Whisper is speech-to-text only, so the **Listen**
  button uses **Piper** neural voices rendered server-side (`POST /api/tts`,
  default voice `en_US-lessac-medium`; override with `TTS_BIN`/`TTS_VOICE`).
  Markdown and emoji are stripped first (emoji are never read aloud by name),
  long replies are synthesized in sentence chunks and concatenated, and
  results are cached under `DATA_DIR/tts-cache/`. When Piper isn't installed
  the button falls back to the browser's built-in voices.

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
