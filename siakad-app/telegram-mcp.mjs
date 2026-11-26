#!/usr/bin/env node
// Minimal MCP stdio server for Telegram Bot API; no database or SIAKAD access.
const token = process.env.TELEGRAM_BOT_TOKEN;
const allowedChatIds = new Set(
  (process.env.TELEGRAM_ALLOWED_CHAT_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);
const forwardedReplyIds = new Set();

let initialized = false;
let nextUpdateOffset = 0;
let input = '';

function respond(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

function respondError(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })}\n`);
}

async function telegram(method, body = {}) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram API returned ${response.status}`);
  return result.result;
}

const tools = [
  {
    name: 'telegram_forward_reply',
    description: 'Forward final assistant reply text to the configured Telegram chat. Call once for each completed reply.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Final assistant reply, 1–4096 characters.' },
        reply_id: { type: 'string', description: 'Unique ID for this reply to prevent accidental duplicate sends.' },
      },
      required: ['text', 'reply_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_send_message',
    description: 'Send a text message to an allowed Telegram chat ID.',
    inputSchema: {
      type: 'object',
      properties: {
        chat_id: { type: 'string', description: 'Telegram chat ID, must be in TELEGRAM_ALLOWED_CHAT_IDS.' },
        text: { type: 'string', description: 'Message text, 1–4096 characters.' },
      },
      required: ['chat_id', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'telegram_get_updates',
    description: 'Get recent Telegram messages from allowed chat IDs.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
];

async function callTool(name, args) {
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
  if (name === 'telegram_forward_reply') {
    if (allowedChatIds.size !== 1) throw new Error('Set exactly one allowed chat ID to use telegram_forward_reply.');
    const text = args.text;
    const replyId = args.reply_id;
    if (typeof text !== 'string' || text.trim().length === 0 || text.length > 4096) {
      throw new Error('text must contain 1–4096 characters.');
    }
    if (typeof replyId !== 'string' || replyId.trim().length === 0 || replyId.length > 100) {
      throw new Error('reply_id must contain 1–100 characters.');
    }
    if (forwardedReplyIds.has(replyId)) return { content: [{ type: 'text', text: 'Duplicate reply skipped.' }] };
    const chatId = allowedChatIds.values().next().value;
    const message = await telegram('sendMessage', { chat_id: chatId, text });
    forwardedReplyIds.add(replyId);
    return { content: [{ type: 'text', text: JSON.stringify({ message_id: message.message_id, chat_id: message.chat.id }) }] };
  }
  if (name === 'telegram_send_message') {
    const chatId = String(args.chat_id ?? '');
    const text = args.text;
    if (!allowedChatIds.has(chatId)) throw new Error('Chat ID is not in TELEGRAM_ALLOWED_CHAT_IDS.');
    if (typeof text !== 'string' || text.trim().length === 0 || text.length > 4096) {
      throw new Error('text must contain 1–4096 characters.');
    }
    const message = await telegram('sendMessage', { chat_id: chatId, text });
    return { content: [{ type: 'text', text: JSON.stringify({ message_id: message.message_id, chat_id: message.chat.id }) }] };
  }
  if (name === 'telegram_get_updates') {
    const limit = args.limit ?? 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('limit must be an integer from 1 to 100.');
    const updates = await telegram('getUpdates', { offset: nextUpdateOffset, limit, timeout: 0 });
    if (updates.length) nextUpdateOffset = updates.at(-1).update_id + 1;
    const messages = updates
      .map((update) => update.message)
      .filter((message) => message?.chat && allowedChatIds.has(String(message.chat.id)))
      .map((message) => ({ chat_id: String(message.chat.id), from: message.from?.username || message.from?.first_name || '', text: message.text || '', date: message.date }));
    return { content: [{ type: 'text', text: JSON.stringify(messages) }] };
  }
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(message) {
  const { id, method, params = {} } = message;
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'initialize') {
    initialized = true;
    return respond(id, {
      protocolVersion: params.protocolVersion || '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'telegram-bot-mcp', version: '1.0.0' },
    });
  }
  if (!initialized) return respondError(id, -32002, 'Server not initialized.');
  if (method === 'ping') return respond(id, {});
  if (method === 'tools/list') return respond(id, { tools });
  if (method === 'tools/call') {
    try {
      return respond(id, await callTool(params.name, params.arguments || {}));
    } catch (error) {
      return respond(id, { content: [{ type: 'text', text: error.message }], isError: true });
    }
  }
  if (id !== undefined) respondError(id, -32601, `Method not found: ${method}`);
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
  let newline;
  while ((newline = input.indexOf('\n')) !== -1) {
    const line = input.slice(0, newline).trim();
    input = input.slice(newline + 1);
    if (!line) continue;
    try {
      void handle(JSON.parse(line)).catch((error) => process.stderr.write(`${error.message}\n`));
    } catch {
      respondError(null, -32700, 'Parse error.');
    }
  }
});