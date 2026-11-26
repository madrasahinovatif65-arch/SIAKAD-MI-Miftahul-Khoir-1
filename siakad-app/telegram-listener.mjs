#!/usr/bin/env node
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { ClineCore } from '@cline/sdk';

dotenv.config({ path: resolve(import.meta.dirname, '../.env'), override: false, quiet: true });
dotenv.config({ path: resolve(import.meta.dirname, '.env.local'), override: false, quiet: true });

const token = process.env.TELEGRAM_BOT_TOKEN;
const allowedChatIds = new Set((process.env.TELEGRAM_ALLOWED_CHAT_IDS || '').split(',').map((id) => id.trim()).filter(Boolean));
const apiBase = (process.env.OPENAI_BASE_URL || 'http://localhost:20128/v1').replace(/\/+$/, '');
const apiKey = process.env.OPENAI_API_KEY || '9router';
const modelId = process.env.OPENAI_MODEL || 'oc/deepseek-v4.1-flash-free';
const workspaceRoot = resolve(import.meta.dirname, '..');

if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
if (!allowedChatIds.size) throw new Error('Set TELEGRAM_ALLOWED_CHAT_IDS before starting listener.');

const cline = await ClineCore.create({
  clientName: 'telegram-cline-agent',
  backendMode: 'local',
  toolPolicies: {
    '*': { enabled: false },
    read_files: { enabled: true, autoApprove: true },
    search_codebase: { enabled: true, autoApprove: true },
  },
});
const sessionIds = new Map();

async function telegram(method, body = {}) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(`Telegram ${method} failed (${response.status}): ${result.description || response.statusText}`);
  return result.result;
}

async function sendToCline(chatId, prompt) {
  let sessionId = sessionIds.get(chatId);
  let result;
  if (sessionId && !(await cline.get(sessionId))) {
    sessionIds.delete(chatId);
    sessionId = undefined;
  }
  if (!sessionId) {
    const started = await cline.start({
      interactive: true,
      source: 'automation',
      config: {
        providerId: 'openai-compatible',
        modelId,
        apiKey,
        baseUrl: apiBase,
        cwd: workspaceRoot,
        workspaceRoot,
        enableTools: true,
        enableSpawnAgent: false,
        enableAgentTeams: false,
        disableMcpSettingsTools: true,
        yolo: false,
        checkpoint: { enabled: false },
        systemPrompt: `Kamu asisten Cline di Telegram. Berbicaralah alami, hangat, dan santai seperti rekan yang membantu—bukan seperti pesan sistem atau robot. Tanggapi sapaan dengan ramah. Jawab inti pertanyaan dulu, gunakan bahasa pengguna, dan sesuaikan panjang jawaban dengan kebutuhan. Jika menjelaskan hal teknis, beri langkah jelas dan contoh singkat bila membantu. Jangan mengulang batasan akses kecuali relevan. Workspace yang bisa dibaca: ${workspaceRoot}. Gunakan kemampuan baca/search untuk menjawab soal proyek. Akses hanya baca; jangan mengubah file, menjalankan shell, atau mengungkap rahasia, credential, file .env, maupun private key. Kamu agent Cline terpisah dan tidak melihat percakapan Cline IDE yang sedang terbuka. Jangan mengaku sebaliknya.`,
      },
      toolPolicies: {
        '*': { enabled: false },
        read_files: { enabled: true, autoApprove: true },
        search_codebase: { enabled: true, autoApprove: true },
      },
    });
    sessionId = started.sessionId;
    sessionIds.set(chatId, sessionId);
  }
  result = await cline.send({ sessionId, prompt, timeoutMs: 120_000 });
  if (!result?.text?.trim()) throw new Error('Cline session returned no text.');
  return result.text.trim();
}

let updates;
try {
  const bot = await telegram('getMe');
  console.error(`Telegram bot authenticated as @${bot.username}.`);
  updates = await telegram('getUpdates', { limit: 100, timeout: 0 });
} catch (error) {
  await cline.dispose('Telegram startup failed');
  console.error(`Telegram startup failed: ${error.message}`);
  process.exit(1);
}

let offset = updates.reduce((next, update) => Math.max(next, update.update_id + 1), 0);
console.error(`Cline Telegram agent ready for workspace ${workspaceRoot}. Read-only tools: read_files, search_codebase.`);

while (true) {
  try {
    const batch = await telegram('getUpdates', { offset, limit: 100, timeout: 25 });
    for (const update of batch) {
      offset = update.update_id + 1;
      const message = update.message;
      if (!message?.chat || !allowedChatIds.has(String(message.chat.id)) || !message.text) continue;
      const chatId = String(message.chat.id);
      const text = message.text.trim();
      if (/^\/start(?:@\w+)?(?:\s|$)/i.test(text)) {
        await telegram('sendMessage', { chat_id: message.chat.id, text: 'Cline agent siap. Saya bisa menjawab pertanyaan tentang source code proyek dengan akses baca saja. /reset memulai sesi baru.' });
        continue;
      }
      if (/^\/reset(?:@\w+)?(?:\s|$)/i.test(text)) {
        const sessionId = sessionIds.get(chatId);
        if (sessionId) await cline.stop(sessionId);
        sessionIds.delete(chatId);
        await telegram('sendMessage', { chat_id: message.chat.id, text: 'Sesi agent Cline direset.' });
        continue;
      }
      try {
        const reply = await sendToCline(chatId, text);
        for (let i = 0; i < reply.length; i += 4000) {
          await telegram('sendMessage', { chat_id: message.chat.id, text: reply.slice(i, i + 4000) });
        }
      } catch (error) {
        console.error(`Cline session failed: ${error.message}`);
        await telegram('sendMessage', { chat_id: message.chat.id, text: 'Sesi Cline gagal menjawab. Periksa log listener; sesi ini terpisah dari chat Cline IDE.' });
      }
    }
  } catch (error) {
    console.error(`Telegram polling failed: ${error.message}`);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}