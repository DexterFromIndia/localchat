# LocalChat local JavaScript tools

Place trusted server-side `.js` or `.mjs` modules here. They are loaded when
LocalChat starts, or when you choose **Reload** in **Settings → Tools & plugins**.
Only a server administrator should add plugins; plugins run with LocalChat's
filesystem, environment, network, and process permissions.

## Simple plugin

```js
export default {
  name: 'word_count',
  description: 'Count words in a text string.',
  parameters: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  async execute(args, context) {
    return { count: String(args.text || '').trim().split(/\s+/).filter(Boolean).length };
  },
};
```

The exposed tool name is `plugin__word_count`. Enable it per chat in Settings.

## Register several tools

```js
export default {
  register({ registerTool }) {
    registerTool({ name: 'hello', description: 'Say hello', parameters: { type: 'object', properties: {} }, execute: async () => 'hello' });
  },
};
```

Registered names are exposed as `plugin__<name>`. `context` includes
`conversationId`, `model`, and an `AbortSignal` named `signal`. Return a string,
JSON-compatible value, or MCP-style content you want shown to the model. Tool
output is truncated and is treated as untrusted data.

## MCP servers

Copy `backend/mcp.example.json` to `backend/mcp.json`, or set
`MCP_CONFIG=/path/to/mcp.json`, then add standard `mcpServers` entries:

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/safe/directory"],
      "env": {},
      "cwd": "/home/user",
      "allowedTools": ["read_file", "list_directory"],
      "enabled": true
    },
    "remote": { "url": "http://localhost:3000/mcp", "headers": {}, "enabled": false }
  }
}
```

Stdio and Streamable HTTP MCP servers are supported. Discovered tools are exposed
as `mcp__<server>__<tool>`. `allowedTools` / `disabledTools` can restrict a
server. Never expose this LocalChat instance on an untrusted network with
untrusted administrator access; tools can have real-world side effects.
