// Service worker. OpenAI proxy + side panel registration.
// Ключ читается из chrome.storage.local — никогда не хардкодится.

import { getSettings, hasApiKey } from './core/settings.js';

const LOG = '[Aqbobek:bg]';
const OPENAI_BASE = 'https://api.openai.com/v1';

chrome.runtime.onInstalled.addListener(() => {
  console.log(LOG, 'installed');
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error(LOG, 'setPanelBehavior failed', err));
});

// ── Router ──────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg?.type) {
        case 'ping':
          sendResponse({ ok: true, pong: Date.now() });
          return;
        case 'aq.settings.get':
          sendResponse({ ok: true, settings: await getSettings() });
          return;
        case 'aq.settings.hasKey':
          sendResponse({ ok: true, hasKey: await hasApiKey() });
          return;
        case 'aq.llm.chat':
          sendResponse({ ok: true, data: await openaiChat(msg.payload) });
          return;
        case 'aq.llm.whisper':
          sendResponse({ ok: true, data: await openaiWhisper(msg.payload) });
          return;
        case 'aq.llm.testKey':
          sendResponse(await testKey(msg.key));
          return;
        default:
          sendResponse({ ok: false, error: `unknown message type: ${msg?.type}` });
      }
    } catch (err) {
      console.error(LOG, 'handler error', msg?.type, err);
      sendResponse({ ok: false, error: err.message || String(err) });
    }
  })();
  return true; // async response
});

// ── OpenAI Chat Completions ─────────────────────────────────────────────
// payload: { model, messages, tools?, tool_choice?, response_format?, temperature? }
async function openaiChat(payload) {
  const s = await getSettings();
  if (!s.openaiApiKey) throw new Error('OPENAI_API_KEY не задан (Settings в sidepanel)');
  const model = payload.model || s.routerModel;
  // GPT-5 семейство поддерживает только temperature=1 (дефолт). Не шлём параметр.
  const supportsTemperature = !/^gpt-5/i.test(model) && !/^o\d/i.test(model);
  const body = {
    model,
    messages: payload.messages,
  };
  if (supportsTemperature) body.temperature = payload.temperature ?? 0.1;
  if (payload.tools) body.tools = payload.tools;
  if (payload.tool_choice) body.tool_choice = payload.tool_choice;
  if (payload.response_format) body.response_format = payload.response_format;

  const res = await fetch(`${OPENAI_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${s.openaiApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI chat ${res.status}: ${errText.slice(0, 300)}`);
  }
  return await res.json();
}

// ── OpenAI Whisper (audio/transcriptions) ───────────────────────────────
// payload: { audioBase64, mimeType, filename?, language? }
async function openaiWhisper(payload) {
  const s = await getSettings();
  if (!s.openaiApiKey) throw new Error('OPENAI_API_KEY не задан');
  const binary = base64ToBytes(payload.audioBase64);
  const blob = new Blob([binary], { type: payload.mimeType || 'audio/webm' });

  const form = new FormData();
  form.append('file', blob, payload.filename || 'clip.webm');
  form.append('model', s.whisperModel);
  if (payload.language) form.append('language', payload.language);
  form.append('response_format', 'json');

  const res = await fetch(`${OPENAI_BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.openaiApiKey}` },
    body: form,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI whisper ${res.status}: ${errText.slice(0, 300)}`);
  }
  return await res.json();
}

// ── Test key: дешёвый GET /models ───────────────────────────────────────
async function testKey(key) {
  if (!key || !key.startsWith('sk-')) return { ok: false, error: 'Ключ должен начинаться с sk-' };
  try {
    const res = await fetch(`${OPENAI_BASE}/models`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      return { ok: false, error: `${res.status}: ${t.slice(0, 200)}` };
    }
    const data = await res.json();
    return { ok: true, models: (data.data || []).length };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// ── Utils ───────────────────────────────────────────────────────────────
function base64ToBytes(b64) {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  const raw = atob(clean);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
