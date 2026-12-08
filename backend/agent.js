import crypto from 'node:crypto';
import { executeTool, getOllamaTools, stringifyToolResult, truncateToolResult, MAX_TOOL_ROUNDS, toolSystemInstructions } from './tools.js';

function now() { return new Date().toISOString(); }

function modelContent(message) {
  let text = message.content || '';
  if (Array.isArray(message.attachments)) {
    for (const file of message.attachments) {
      text += `\n\n--- Attached file: ${file.name} ---\n${file.content}\n--- End of attached file: ${file.name} ---`;
    }
  }
  return text;
}

function toOllamaMessage(message) {
  if (message.role === 'user') return { role: 'user', content: modelContent(message) };
  if (message.role === 'assistant') {
    const out = { role: 'assistant', content: message.content || '' };
    if (message.thinking) out.thinking = message.thinking;
    if (Array.isArray(message.tool_calls) && message.tool_calls.length) out.tool_calls = message.tool_calls;
    return out;
  }
  if (message.role === 'tool') return { role: 'tool', content: message.content || '', tool_name: message.tool_name || message.name || '' };
  if (message.role === 'system') return { role: 'system', content: message.content || '' };
  return null;
}

function callName(call) { return call?.function?.name || call?.name || ''; }
function callArguments(call) {
  const value = call?.function?.arguments ?? call?.arguments ?? {};
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return { raw: value }; }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function makeAbortError(message = 'Stopped') { const err = new Error(message); err.name = 'AbortError'; return err; }
function throwIfAborted(signal) { if (signal?.aborted) throw makeAbortError(); }

async function readOllamaError(res) {
  const errText = await res.text().catch(() => '');
  let errMessage = errText || `Ollama responded with HTTP ${res.status}`;
  try { const parsed = JSON.parse(errText); if (parsed.error) errMessage = parsed.error; } catch { /* raw */ }
  return errMessage;
}

/**
 * Run a full Ollama tool-calling agent loop and append canonical Ollama
 * messages (`assistant.tool_calls`, `role="tool"`, final assistant) to conv.
 * `send` receives streaming `token`, `thinking`, `tool_call`, `tool_result`.
 */
export async function runOllamaAgent(conv, {
  chosenModel,
  think = false,
  modelSettings,
  enabledTools = [],
  send = () => {},
  signal,
  persist = async () => {},
  ollamaHost,
  additionalSystemMessages = [],
  responseMetadata = {},
}) {
  const ollamaTools = getOllamaTools(enabledTools);
  const initialMessageCount = conv.messages.length;
  let totalContent = '';
  let totalThinking = '';
  const totalToolCalls = [];

  async function save() { conv.updatedAt = now(); await persist(); }

  async function streamRound(workingMessages) {
    let roundContent = '';
    let roundThinking = '';
    let roundToolCalls = [];

    try {
      throwIfAborted(signal);
      const body = {
        model: chosenModel,
        messages: workingMessages,
        stream: true,
        think: think === true,
        keep_alive: modelSettings.keepAlive,
        options: {
          num_ctx: modelSettings.numCtx,
          temperature: modelSettings.temperature,
          top_p: modelSettings.topP,
          top_k: modelSettings.topK,
          num_predict: modelSettings.numPredict,
          repeat_penalty: modelSettings.repeatPenalty,
          ...(modelSettings.seed !== -1 ? { seed: modelSettings.seed } : {}),
        },
      };
      if (ollamaTools.length > 0) body.tools = ollamaTools;

      const ollamaRes = await fetch(`${ollamaHost}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!ollamaRes.ok) throw new Error(await readOllamaError(ollamaRes));

      let buffer = '';
      const decoder = new TextDecoder();

      function handleLine(line) {
        let data;
        try { data = JSON.parse(line); } catch { return; }
        if (data.error) throw new Error(data.error);
        const msg = data.message || {};
        if (msg.content) { roundContent += msg.content; totalContent += msg.content; send({ type: 'token', content: msg.content }); }
        if (msg.thinking) { roundThinking += msg.thinking; totalThinking += msg.thinking; send({ type: 'thinking', content: msg.thinking }); }
        if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) roundToolCalls.push(...msg.tool_calls);
      }

      for await (const chunk of ollamaRes.body) {
        throwIfAborted(signal);
        buffer += decoder.decode(chunk, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (line) handleLine(line);
        }
      }
      const tail = buffer.trim();
      if (tail) handleLine(tail);
    } catch (err) {
      if (roundContent || roundThinking || roundToolCalls.length > 0) {
        err.partialAssistant = { role: 'assistant', content: roundContent, createdAt: now() };
        if (roundThinking) err.partialAssistant.thinking = roundThinking;
        if (roundToolCalls.length) err.partialAssistant.tool_calls = roundToolCalls;
      }
      throw err;
    }

    return { content: roundContent, thinking: roundThinking, toolCalls: roundToolCalls };
  }

  // Rebuild canonical history, including prior tool calls/results.
  const workingMessages = [];
  const toolInstructions = toolSystemInstructions(enabledTools);
  if (toolInstructions) workingMessages.push({ role: 'system', content: toolInstructions });
  if (typeof conv.systemPrompt === 'string' && conv.systemPrompt.trim()) workingMessages.push({ role: 'system', content: conv.systemPrompt.trim() });
  for (const extraSystemMessage of additionalSystemMessages) { if (typeof extraSystemMessage === 'string' && extraSystemMessage.trim()) workingMessages.push({ role: 'system', content: extraSystemMessage }); }
  for (const message of conv.messages) { const converted = toOllamaMessage(message); if (converted) workingMessages.push(converted); }

  let rounds = 0;

  try {
    while (true) {
      rounds += 1;
      const round = await streamRound(workingMessages);
      const roundToolCalls = round.toolCalls;
      let assistantStored = null;

      if (round.content || round.thinking || roundToolCalls.length > 0) {
        assistantStored = { role: 'assistant', content: round.content, createdAt: now() };
        if (round.thinking) assistantStored.thinking = round.thinking;
        if (roundToolCalls.length) assistantStored.tool_calls = roundToolCalls;
        conv.messages.push(assistantStored);
        await save();
      }

      if (roundToolCalls.length === 0) break;

      // Keep both rendered and Ollama transcripts aligned. `workingMessages`
      // receives the same assistant + tool messages stored in `conv.messages`.
      const assistantForOllama = { role: 'assistant', content: round.content };
      if (round.thinking) assistantForOllama.thinking = round.thinking;
      assistantForOllama.tool_calls = roundToolCalls;
      workingMessages.push(assistantForOllama);

      if (rounds >= MAX_TOOL_ROUNDS) throw new Error(`Maximum tool rounds reached (${MAX_TOOL_ROUNDS}); stopping agent loop.`);

      for (const rawCall of roundToolCalls) {
        throwIfAborted(signal);
        const name = callName(rawCall);
        const args = callArguments(rawCall);
        const id = rawCall?.id || rawCall?.function?.id || crypto.randomUUID();
        const displayCall = { id, name, arguments: args, status: 'running' };
        totalToolCalls.push(displayCall);
        send({ type: 'tool_call', call: displayCall });

        let resultText = '';
        let isError = false;
        try {
          if (!name) throw new Error('Tool call is missing a function name');
          const output = await executeTool(name, args, { conversationId: conv.id, model: chosenModel, signal });
          resultText = truncateToolResult(output);
        } catch (err) {
          if (signal?.aborted || err?.name === 'AbortError') throw err;
          isError = true;
          resultText = truncateToolResult(`ERROR: ${err.message || String(err)}`);
        }

        displayCall.status = isError ? 'error' : 'done';
        displayCall.result = resultText;
        send({ type: 'tool_result', id, name, result: resultText, error: isError });

        const toolMessage = { role: 'tool', content: resultText, tool_name: name, createdAt: now() };
        conv.messages.push(toolMessage);
        workingMessages.push({ role: 'tool', content: resultText, tool_name: name });
        await save();
      }
    }
  } catch (err) {
    // If we appended `assistant.tool_calls`, ensure every call has a matching
    // `role=tool` result so future turns don't send a dangling call chain.
    if (err.partialAssistant) conv.messages.push(err.partialAssistant);
    repairDanglingToolCalls(conv.messages, err?.name === 'AbortError' ? 'Tool call cancelled.' : 'Tool call failed.');
    await save();
    throw err;
  }

  const finalMessage = { role: 'assistant', content: totalContent, createdAt: now(), ...responseMetadata }; // display synthesis for NDJSON `done`; canonical conversation has per-round messages
  if (totalThinking) finalMessage.thinking = totalThinking;
  if (totalToolCalls.length) finalMessage.toolCalls = totalToolCalls;
  const lastConversationAssistant = [...conv.messages.slice(initialMessageCount)].reverse().find((m) => m.role === 'assistant');
  if (lastConversationAssistant && Object.keys(responseMetadata).length > 0) { Object.assign(lastConversationAssistant, responseMetadata); await persist(); }
  return { message: finalMessage, content: totalContent, thinking: totalThinking, toolCalls: totalToolCalls, rounds, ...responseMetadata };
}

function repairDanglingToolCalls(messages, reason) {
  // Walk trailing structure conservatively. Most failures happen at the end;
  // repair every assistant.tool_calls chain that lacks matching tool outputs.
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (message.role !== 'assistant' || !Array.isArray(message.tool_calls) || message.tool_calls.length === 0) continue;

    const names = message.tool_calls.map(callName).filter(Boolean);
    if (names.length === 0) continue;

    let j = i + 1;
    const followingTools = [];
    while (j < messages.length && messages[j].role === 'tool') { followingTools.push(messages[j]); j += 1; }

    const resultNames = followingTools.map((m) => m.tool_name || m.name || '');
    const uniqueNames = [...new Set(names)];
    for (const name of uniqueNames) {
      const needed = names.filter((n) => n === name).length;
      let actual = resultNames.filter((n) => n === name).length;
      while (actual < needed) {
        // Insert immediately after already-present tool results.
        messages.splice(i + 1 + followingTools.length, 0, { role: 'tool', content: reason, tool_name: name, createdAt: now() });
        followingTools.push({ tool_name: name });
        resultNames.push(name);
        actual += 1;
      }
    }
  }
}

export function canonicalOllamaMessages(messages = []) { return messages.map(toOllamaMessage).filter(Boolean); }
export function toolResultPreview(value) { return truncateToolResult(stringifyToolResult(value), 500); }
