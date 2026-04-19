// context-store.js — загрузка PDF/TXT/MD файлов врача для Модуля 5 ТЗ
// (шаблоны историй болезни, результаты анализов, справки).
// Хранит извлечённый текст в chrome.storage.local.aqbobekContext.

const KEY = 'aqbobekContext';
const MAX_CHARS = 20000; // лимит на один файл чтобы не перегружать токены

export async function getContext() {
  const resp = await new Promise((r) => chrome.storage.local.get(KEY, r));
  return resp[KEY] || { files: [], enabled: true };
}

export async function addContextFile({ name, text }) {
  const ctx = await getContext();
  const trimmed = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '\n… [обрезано]' : text;
  ctx.files.push({ name, text: trimmed, addedAt: new Date().toISOString() });
  await new Promise((r) => chrome.storage.local.set({ [KEY]: ctx }, r));
  return ctx;
}

export async function removeContextFile(idx) {
  const ctx = await getContext();
  ctx.files.splice(idx, 1);
  await new Promise((r) => chrome.storage.local.set({ [KEY]: ctx }, r));
  return ctx;
}

export async function setContextEnabled(enabled) {
  const ctx = await getContext();
  ctx.enabled = enabled;
  await new Promise((r) => chrome.storage.local.set({ [KEY]: ctx }, r));
}

// Извлечь текст из файла. Поддерживает pdf, txt, md, json.
export async function extractFileText(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.pdf')) return await extractPdf(file);
  if (name.endsWith('.txt') || name.endsWith('.md') || name.endsWith('.json')) {
    return await file.text();
  }
  throw new Error(`Неподдерживаемый формат: ${name}. Используйте .pdf/.txt/.md/.json`);
}

async function extractPdf(file) {
  // Lazy import pdfjs — только если загружен PDF
  const pdfjs = await import(chrome.runtime.getURL('extension/vendor/pdf.min.mjs'));
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('extension/vendor/pdf.worker.min.mjs');
  const buf = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    const txt = await p.getTextContent();
    pages.push(txt.items.map((it) => it.str).join(' '));
  }
  return pages.join('\n\n');
}

// Собрать единую строку контекста для парсера
export async function getContextPrompt() {
  const ctx = await getContext();
  if (!ctx.enabled || !ctx.files.length) return '';
  return ctx.files
    .map((f) => `--- Файл: ${f.name} ---\n${f.text}`)
    .join('\n\n');
}
