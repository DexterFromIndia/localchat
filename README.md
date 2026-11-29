# LocalChat

ChatGPT-style chat app running entirely on local [Ollama](https://ollama.com) models.
React + Vite frontend, Node/Express backend. Plain JavaScript.

## Quick start

```sh
npm run setup   # install root + backend + frontend deps
npm run dev     # backend :3001, frontend :5173
```

Then open http://localhost:5173

## Requirements

- Node 20.19+ / 22.12+
- Ollama running with at least one chat model pulled (`ollama pull qwen3:8b`)

More docs coming — settings, streaming, themes, tools are being added incrementally.
