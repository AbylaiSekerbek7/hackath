// settings.js — работа с chrome.storage.local (единый источник правды для ключей/моделей).
// Вызывается из sidepanel (get/set UI) и background (get при каждом fetch).

export const DEFAULTS = {
  openaiApiKey: '',
  routerModel: 'gpt-5-nano',
  parserModel: 'gpt-5-mini',
  whisperModel: 'whisper-1',
  voiceLang: 'ru-RU',
};

const KEY = 'aqbobekSettings';

export async function getSettings() {
  const res = await chrome.storage.local.get(KEY);
  return { ...DEFAULTS, ...(res[KEY] || {}) };
}

export async function setSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

export async function hasApiKey() {
  const s = await getSettings();
  return typeof s.openaiApiKey === 'string' && s.openaiApiKey.startsWith('sk-');
}
