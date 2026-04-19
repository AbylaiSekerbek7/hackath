// Sidepanel controller (vanilla). Управление табами, настройками, голосом, действиями.

const LOG = '[Aqbobek:sp]';
const logEl = document.getElementById('log');
const logFooter = document.getElementById('log-footer');
const statusEl = document.getElementById('status');
const transcriptEl = document.getElementById('transcript');
const keyStatusEl = document.getElementById('keyStatus');

function log(...args) {
  // В консоль — всё подробно. На экран — одна строка, человеку понятная.
  console.log(LOG, ...args);
  const humanized = args
    .map((a) => {
      if (typeof a === 'string') return a;
      if (a && typeof a === 'object') {
        // Достаём короткое резюме из типичных объектов (intent/result).
        if (a.intent) return `${a.intent}${a.target_page ? ` → ${a.target_page}` : ''}`;
        if (Array.isArray(a)) return `[${a.length}]`;
      }
      return '';
    })
    .filter(Boolean)
    .join(' ');
  if (logEl) { logEl.textContent += humanized + '\n'; logEl.scrollTop = logEl.scrollHeight; }
  if (logFooter) {
    const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    logFooter.textContent = `[${time}] ${humanized}`;
  }
}

// ── Tabs ────────────────────────────────────────────────────────────────
document.querySelectorAll('.tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.pane;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === name));
  });
});

// ── Settings ────────────────────────────────────────────────────────────
async function sendBg(type, payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, ...(payload || {}) }, (resp) => {
      if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
      else resolve(resp);
    });
  });
}

async function loadSettings() {
  const resp = await sendBg('aq.settings.get');
  if (!resp?.ok) { log('Не смог загрузить настройки:', resp?.error); return null; }
  const s = resp.settings;
  // Ключ НЕ подставляем обратно в UI — он скрыт. Placeholder даёт понять что сохранён.
  const inpKey = document.getElementById('inpKey');
  inpKey.value = '';
  inpKey.placeholder = s.openaiApiKey ? '•••• (ключ сохранён, введите для замены)' : 'sk-proj-…';
  document.getElementById('inpRouterModel').value = s.routerModel;
  document.getElementById('inpParserModel').value = s.parserModel;
  document.getElementById('inpWhisper').value = s.whisperModel;
  document.getElementById('inpLang').value = s.voiceLang;
  renderKeyStatus(s.openaiApiKey);
  if (s.openaiApiKey) {
    statusEl.textContent = '✓ Готово к работе';
    statusEl.className = '';
  } else {
    statusEl.textContent = '⚠ Ключ не задан — вкладка Настройки';
    statusEl.className = 'warn';
  }
  return s;
}

function renderKeyStatus(key) {
  if (!key) {
    keyStatusEl.textContent = 'Ключ не задан';
    keyStatusEl.className = 'key-status err';
  } else {
    keyStatusEl.textContent = '✓ Ключ сохранён';
    keyStatusEl.className = 'key-status ok';
  }
}

document.getElementById('btnSaveSettings').addEventListener('click', async () => {
  const inputKey = document.getElementById('inpKey').value.trim();
  // Если поле пустое — не перезаписываем сохранённый ключ (берём из storage).
  const resp = await sendBg('aq.settings.get');
  const existing = resp?.ok ? resp.settings : {};
  const patch = {
    openaiApiKey: inputKey || existing.openaiApiKey || '',
    routerModel: document.getElementById('inpRouterModel').value,
    parserModel: document.getElementById('inpParserModel').value,
    whisperModel: document.getElementById('inpWhisper').value,
    voiceLang: document.getElementById('inpLang').value,
  };
  await chrome.storage.local.set({ aqbobekSettings: patch });
  log('Настройки сохранены');
  renderKeyStatus(patch.openaiApiKey);
  statusEl.textContent = patch.openaiApiKey ? '✓ Ключ задан' : '⚠ Ключ не задан';
  // Сразу очищаем поле, чтобы ключ не висел в DOM.
  document.getElementById('inpKey').value = '';
  document.getElementById('inpKey').placeholder = patch.openaiApiKey ? '•••• (ключ сохранён, введите для замены)' : 'sk-proj-…';
});

document.getElementById('btnTestKey').addEventListener('click', async () => {
  const typed = document.getElementById('inpKey').value.trim();
  // Если поле пустое — берём сохранённый ключ из storage для проверки.
  const s = (await sendBg('aq.settings.get'))?.settings;
  const key = typed || s?.openaiApiKey || '';
  if (!key) {
    log('Сначала введите API-ключ.');
    keyStatusEl.textContent = '✗ ключ не задан';
    keyStatusEl.className = 'key-status err';
    return;
  }
  log('Проверяю API-ключ…');
  keyStatusEl.textContent = '… проверяю ключ';
  keyStatusEl.className = 'key-status';
  const resp = await sendBg('aq.llm.testKey', { key });
  if (resp?.ok) {
    const msg = `✓ ключ валиден, ${resp.models} моделей`;
    log(msg);
    keyStatusEl.textContent = msg;
    keyStatusEl.className = 'key-status ok';
  } else {
    const msg = `✗ ${resp?.error || 'тест провален'}`;
    log(msg);
    keyStatusEl.textContent = msg;
    keyStatusEl.className = 'key-status err';
  }
});

// ── Page actions (MAIN world calls) ─────────────────────────────────────
async function callInPage(func, args = []) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('no active tab');
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func,
    args,
  });
  return results[0]?.result;
}

// Legacy ping/clear — Debug-таб удалён, кнопки скрыты, обработчики не нужны.

// ── Schedule mini-grid ──────────────────────────────────────────────────
async function refreshScheduleMini() {
  const mini = document.getElementById('scheduleMini');
  mini.textContent = '…';
  try {
    const data = await callInPage(() => {
      if (!window.AqbobekSchedule) return { error: 'страница расписания не открыта' };
      return { slots: window.AqbobekSchedule.list() };
    });
    if (data?.error) { mini.textContent = data.error; return; }
    const pending = (data.slots || []).filter((s) => !s.done);
    if (!pending.length) { mini.textContent = 'Нет запланированных процедур'; return; }
    const next = pending.slice(0, 3);
    mini.innerHTML = next.map((s) => {
      const [day, time] = s.key.split('|');
      return `<div style="padding:4px 0; border-bottom:1px dashed var(--border)"><b>${day} ${time}</b> · ${s.title} <span style="color:var(--text-muted)">(${s.specialist})</span></div>`;
    }).join('') + (pending.length > 3 ? `<div style="padding-top:6px; color:var(--text-muted)">+${pending.length - 3} ещё</div>` : '');
  } catch (err) { mini.textContent = 'Ошибка: ' + err.message; }
}
document.getElementById('btnRefreshSchedule').addEventListener('click', refreshScheduleMini);

// ── Context (Модуль 5 ТЗ: загрузка шаблонов/файлов) ─────────────────────
import { getContext, addContextFile, removeContextFile, setContextEnabled, extractFileText } from '../core/context-store.js';

const contextStatus = document.getElementById('contextStatus');
const contextList = document.getElementById('contextList');
const chkContextEnabled = document.getElementById('chkContextEnabled');
const inpContextFile = document.getElementById('inpContextFile');

async function renderContextList() {
  const ctx = await getContext();
  chkContextEnabled.checked = ctx.enabled !== false;
  if (!ctx.files.length) {
    contextList.innerHTML = '<div style="color:var(--text-muted); font-size:11px">Файлов нет</div>';
    return;
  }
  contextList.innerHTML = '';
  ctx.files.forEach((f, idx) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border:1px solid var(--border); border-radius:6px; background:rgba(0,0,0,0.15)';
    row.innerHTML = `<div><div style="font-size:12px; font-weight:600">${f.name}</div><div style="font-size:10px; color:var(--text-muted)">${f.text.length} симв.</div></div>`;
    const rm = document.createElement('button');
    rm.textContent = '✕';
    rm.style.cssText = 'padding:4px 10px; font-size:12px';
    rm.onclick = async () => { await removeContextFile(idx); renderContextList(); };
    row.appendChild(rm);
    contextList.appendChild(row);
  });
}

inpContextFile.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  contextStatus.textContent = `… извлекаю текст из ${file.name}`;
  try {
    const text = await extractFileText(file);
    await addContextFile({ name: file.name, text });
    contextStatus.textContent = `✓ ${file.name} загружен (${text.length} симв.)`;
    inpContextFile.value = '';
    renderContextList();
  } catch (err) {
    contextStatus.textContent = '✗ ' + err.message;
    log('context error:', err.message);
  }
});

chkContextEnabled.addEventListener('change', () => setContextEnabled(chkContextEnabled.checked));
renderContextList();

// ── Proactive state machine ─────────────────────────────────────────────
import { startStateMachine } from '../core/state-machine.js';

const sugBanner = document.getElementById('suggestionBanner');
const sugText = document.getElementById('suggestionText');
const btnSugYes = document.getElementById('btnSugYes');
const btnSugNo = document.getElementById('btnSugNo');
const inboxList = document.getElementById('inboxList');
const inboxBadge = document.getElementById('inboxBadge');
const btnInboxToggle = document.getElementById('btnInboxToggle');
const inbox = []; // {key, text, action, seenAt}
let dismissedKeys = new Set();

function renderInbox() {
  inboxList.innerHTML = '';
  inbox.forEach((it, idx) => {
    const row = document.createElement('div');
    row.className = 'inbox-item';
    row.innerHTML = `
      <div style="margin-bottom:6px">${it.text}</div>
      <div class="btn-row">
        <button class="btn-primary" data-idx="${idx}" data-act="yes">Сделать</button>
        <button data-idx="${idx}" data-act="dismiss">Убрать</button>
      </div>
    `;
    row.querySelector('[data-act="yes"]').addEventListener('click', async () => {
      log('Подсказка принята:', it.text);
      inbox.splice(idx, 1); updateInbox();
      await handleSuggestionAction(it.action);
    });
    row.querySelector('[data-act="dismiss"]').addEventListener('click', () => {
      dismissedKeys.add(it.key);
      inbox.splice(idx, 1); updateInbox();
    });
    inboxList.appendChild(row);
  });
}

function updateInbox() {
  inboxBadge.textContent = inbox.length;
  btnInboxToggle.style.display = inbox.length ? '' : 'none';
  inboxList.classList.toggle('open', inbox.length > 0);
  renderInbox();
}

btnInboxToggle.addEventListener('click', () => inboxList.classList.toggle('open'));

function onSuggest(sug) {
  if (dismissedKeys.has(sug.key)) return;
  // Во время активного pipeline (заполнение/диктовка) подсказки не навязываем,
  // чтобы врач случайно не сбил процесс. Копим только в inbox.
  const suppressBanner = !!window.__aqPipelineBusy;
  // Всегда добавляем в inbox, чтобы подсказка не потерялась.
  if (!inbox.find((i) => i.key === sug.key)) {
    inbox.push({ ...sug, seenAt: Date.now() });
    updateInbox();
  }
  if (suppressBanner) return;
  // Баннер — мгновенное уведомление. При «Позже» уходит, но остаётся в inbox.
  sugText.textContent = sug.text;
  sugBanner.style.display = '';
  btnSugYes.onclick = async () => {
    sugBanner.style.display = 'none';
    const idx = inbox.findIndex((i) => i.key === sug.key);
    if (idx >= 0) inbox.splice(idx, 1);
    updateInbox();
    log('Подсказка принята:', sug.text);
    await handleSuggestionAction(sug.action);
  };
  btnSugNo.onclick = () => {
    sugBanner.style.display = 'none';
    log('Подсказка отложена — её можно найти ниже в «Подсказки ассистента»');
  };
}

async function handleSuggestionAction(action) {
  if (!action) return;
  if (action.type === 'generate_schedule') {
    // Перейти на schedule и вызвать generate
    await callInPage(() => {
      const link = document.querySelector('header.topbar nav a[href$="schedule.html"]');
      if (link) link.click();
    });
    setTimeout(async () => {
      const mod = await import('../core/pipeline.js');
      await mod.onVoiceResult({ text: 'сгенерируй расписание на 9 дней', sendBg, callInPage, log, showPreview });
    }, 500);
  } else if (action.type === 'start_dictation') {
    document.getElementById('btnVoice').click();
  } else if (action.type === 'open_schedule') {
    await callInPage(() => {
      const link = document.querySelector('header.topbar nav a[href$="schedule.html"]');
      if (link) link.click();
    });
  }
}

startStateMachine({ callInPage, onSuggest, log });

// ── Smart template suggestion (Модуль 5 ТЗ) ─────────────────────────────
import { suggestTemplate } from '../core/templates.js';
document.getElementById('btnSuggestTpl').addEventListener('click', async () => {
  log('Генерирую шаблон по диагнозу…');
  try {
    const settingsResp = await sendBg('aq.settings.get');
    if (!settingsResp?.ok) { log('Настройки недоступны'); return; }
    const settings = settingsResp.settings;
    if (!settings.openaiApiKey) { log('Задайте OpenAI API-ключ во вкладке «Настройки»'); return; }
    const patientContext = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
    log(`Пациент: ${patientContext.name || '—'}`);
    const tpl = await suggestTemplate({ patientContext, sendBg, settings, log });
    log('Шаблон готов — подтвердите ниже.');
    const confirmed = await showPreview({
      fields: Object.fromEntries(Object.entries(tpl).filter(([, v]) => v && String(v).trim())),
      meta: { docType: 'шаблон первичного приёма', intent: 'template' },
    });
    if (!confirmed) { log('Шаблон отменён'); return; }
    const res = await callInPage(async (data) => {
      if (!window.Aqbobek?.setMany) return { error: 'Aqbobek.setMany не загружен' };
      return await window.Aqbobek.setMany(data);
    }, [tpl]);
    const okCount = Object.values(res || {}).filter((r) => r?.ok).length;
    log(`Шаблон применён: ${okCount} полей`);
  } catch (err) { log('Ошибка шаблона:', err.message); }
});

// ── Preview/confirm перед записью (Модуль 5 ТЗ — безопасность) ──────────
const previewBlock = document.getElementById('previewBlock');
const previewList = document.getElementById('previewList');
const previewMeta = document.getElementById('previewMeta');
const btnApply = document.getElementById('btnApply');
const btnCancel = document.getElementById('btnCancel');

const FIELD_LABELS = {
  'vitals.temperature': 'Температура, °C',
  'vitals.pulse': 'Пульс, уд/мин',
  'vitals.bp_top': 'АД верх, мм рт.ст.',
  'vitals.bp_bottom': 'АД низ, мм рт.ст.',
  'vitals.breath': 'ЧДД, /мин',
  'vitals.saturation': 'Sat O₂, %',
  'vitals.weight': 'Вес, кг',
  'diary.text': 'Дневник',
  'reception.complaints': 'Жалобы',
  'reception.disease_anamnesis': 'Анамнез заболевания',
  'reception.life_anamnesis': 'Анамнез жизни',
  'reception.allergy_anamnesis': 'Аллерго-анамнез',
  'reception.objective_data': 'Объективные данные',
  'reception.other': 'Прочее',
  'reception.exam_info': 'Обследование',
  'medrec.content': 'Содержание записи',
};

function renderPreview(fields, meta) {
  previewMeta.textContent = `${meta.docType || 'запись'} · полей: ${Object.keys(fields).length}`;
  previewList.innerHTML = '';
  for (const [k, v] of Object.entries(fields)) {
    const row = document.createElement('div');
    row.style.cssText = 'border:1px solid var(--border); border-radius:6px; padding:8px 10px; background:rgba(0,0,0,0.15)';
    const label = document.createElement('div');
    label.style.cssText = 'font-size:10px; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:4px';
    label.textContent = FIELD_LABELS[k] || k;
    const value = document.createElement('div');
    value.style.cssText = 'font-size:12px; color:var(--text-primary); white-space:pre-wrap; word-break:break-word';
    value.textContent = String(v);
    row.appendChild(label);
    row.appendChild(value);
    previewList.appendChild(row);
  }
}

function showPreview({ fields, meta }) {
  return new Promise((resolve) => {
    renderPreview(fields, meta);
    previewBlock.style.display = '';
    previewBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const cleanup = () => {
      previewBlock.style.display = 'none';
      btnApply.onclick = null;
      btnCancel.onclick = null;
    };
    btnApply.onclick = () => { cleanup(); log('Подтверждено — заполняю форму'); resolve(true); };
    btnCancel.onclick = () => { cleanup(); log('Отменено'); window.__aqCancelFlag = true; resolve(false); };
  });
}

// ── Voice ───────────────────────────────────────────────────────────────
import { initVoice } from '../core/voice.js';
import { startDialog as startDialogCore } from '../core/dialog-voice.js';
import { selectPatientByName } from '../core/navigator.js';

async function applyAndSave({ docType, fields }) {
  setStage('applying', DOCTYPE_LABEL[docType] || docType);
  const res = await callInPage(
    async (data) => window.Aqbobek?.setMany ? await window.Aqbobek.setMany(data) : { error: 'no setMany' },
    [fields],
  );
  const okCount = Object.values(res || {}).filter((r) => r?.ok).length;
  const errCount = Object.values(res || {}).filter((r) => r && !r.ok).length;
  log(`Заполнено (${DOCTYPE_LABEL[docType] || docType}): ${okCount}${errCount ? `, ошибок: ${errCount}` : ''}`);
  if (SAVE_BUTTON_ID[docType]) {
    await new Promise((r) => setTimeout(r, 500));
    const sv = await clickSaveButton(docType);
    if (sv?.ok) log(`✓ Сохранено: ${DOCTYPE_LABEL[docType] || docType}`);
  }
  setStage(errCount ? 'error' : 'done', `${okCount} полей`);
}

const dialogBtn = document.getElementById('btnDialog');
const dialogStopBtn = document.getElementById('btnDialogStop');
const dialogStatusEl = document.getElementById('dialogStatus');

async function launchDialog(opts = {}) {
  // Перед диалогом убеждаемся что на reception-странице (чтобы setMany нашёл табы).
  const current = await callInPage(() => location.pathname.split('/').pop());
  if (!current?.includes('reception')) {
    log('Диалог заполняет первичный приём — перехожу на reception');
    const { navigateTo } = await import('../core/navigator.js');
    try { await navigateTo({ targetPage: 'reception', callInPage, log: () => {} }); } catch (_) { }
    await waitForPageReady(PAGE_READY_SELECTOR.reception, 6000);
  }
  await startDialogCore({
    patientHint: opts.patientHint || '',
    statusEl: dialogStatusEl,
    startBtn: dialogBtn,
    stopBtn: dialogStopBtn,
    log,
    sendBg,
    callInPage,
    showPreview,
    setStage,
    selectPatientByName,
    applyAndSave,
  });
}

dialogBtn?.addEventListener('click', () => launchDialog());

initVoice({
  voiceBtn: document.getElementById('btnVoice'),
  stopBtn: document.getElementById('btnStop'),
  transcriptEl,
  log,
  sendBg,
  callInPage,
  showPreview,
  fillFromContext: (opts) => fillFromContext(opts),
  saveDocuments: (opts) => saveDocuments(opts),
  startDialog: (opts) => launchDialog(opts),
});

// ── Page badge (watches active tab URL) ─────────────────────────────────
const pageBadge = document.getElementById('pageBadge');
const PAGE_LABELS = {
  'reception.html':       { label: 'Первичный приём', icon: '📝' },
  'diary.html':           { label: 'Дневник',         icon: '📖' },
  'medical-record.html':  { label: 'Медзапись',       icon: '📄' },
  'consultation.html':    { label: 'Консультация',    icon: '🩻' },
  'schedule.html':        { label: 'Расписание',      icon: '📅' },
  'index.html':           { label: 'Главная',         icon: '🏠' },
};

async function refreshPageBadge() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || '';
    const match = Object.entries(PAGE_LABELS).find(([file]) => url.includes('/' + file));
    if (match) {
      const [, info] = match;
      pageBadge.textContent = `${info.icon} ${info.label}`;
      pageBadge.className = 'page-badge';
    } else {
      pageBadge.textContent = url ? 'Не на странице Dmed' : 'Откройте страницу Dmed';
      pageBadge.className = 'page-badge off';
    }
  } catch {
    pageBadge.textContent = 'Нет доступа к вкладке';
    pageBadge.className = 'page-badge off';
  }
}
chrome.tabs.onActivated.addListener(refreshPageBadge);
chrome.tabs.onUpdated.addListener((_id, info) => { if (info.url || info.status === 'complete') refreshPageBadge(); });
refreshPageBadge();

// ── Quick-command chips ─────────────────────────────────────────────────
import { onVoiceResult } from '../core/pipeline.js';

document.querySelectorAll('#quickChips .chip').forEach((chip) => {
  chip.addEventListener('click', async () => {
    const cmd = chip.dataset.cmd;
    if (!cmd) return;
    transcriptEl.textContent = cmd;
    log(`Команда: «${cmd}»`);
    try {
      await onVoiceResult({
        mode: 'command', text: cmd, sendBg, callInPage, log, showPreview,
        fillFromContext: (opts) => fillFromContext(opts),
        saveDocuments: (opts) => saveDocuments(opts),
        startDialog: (opts) => launchDialog(opts),
      });
    } catch (err) { log('Ошибка команды:', err.message); }
  });
});

// ── Process status bar (видимый прогресс для врача) ────────────────────
const procStatus = document.getElementById('procStatus');
const procText = document.getElementById('procText');
const procSpinner = document.getElementById('procSpinner');

const STAGE_LABELS = {
  listening: '🎤 Слушаю вас…',
  transcribing: '✏ Распознаю речь (Whisper)…',
  routing: '🧠 Определяю намерение…',
  parsing: '📋 Структурирую данные…',
  navigating: '🧭 Перехожу на страницу…',
  scheduling: '📅 Строю расписание…',
  preview: '👀 Ожидаю подтверждение…',
  applying: '✍ Заполняю форму…',
  done: '✓ Готово',
  error: '✗ Ошибка',
  cancelled: '⊘ Отменено',
};

function setStage(stage, detail = '') {
  const label = STAGE_LABELS[stage] || stage;
  procText.textContent = detail ? `${label} — ${detail}` : label;
  procStatus.className = 'proc-status active';
  procSpinner.style.display = '';
  if (stage === 'done') {
    procStatus.className = 'proc-status active done';
    procSpinner.style.display = 'none';
    setTimeout(() => { if (procText.textContent.startsWith('✓')) procStatus.classList.remove('active'); }, 2500);
  } else if (stage === 'error' || stage === 'cancelled') {
    procStatus.className = 'proc-status active err';
    procSpinner.style.display = 'none';
    setTimeout(() => procStatus.classList.remove('active'), 3500);
  }
}
window.__aqSetStage = setStage;

// ── Заполнить из контекста (Module 5: инъекция файлов) ──────────────────
const DOCTYPE_LABEL = {
  reception: 'первичный приём',
  diary: 'дневник',
  consultation: 'консультацию',
  'medical-record': 'медзапись',
  schedule: 'расписание',
};
const ALL_DOCTYPES = ['reception', 'diary', 'medical-record', 'consultation', 'schedule'];
const SAVE_BUTTON_ID = {
  reception: 'btnSaveReception',
  diary: 'btnSaveDiary',
  'medical-record': 'btnSaveMedicalRecord',
  consultation: 'btnSaveConsultation',
  schedule: 'btnSaveSchedule',
};
const SAVEABLE_PAGES = ['reception', 'diary', 'medical-record', 'consultation', 'schedule'];

// ── Глобальный флаг отмены ─────────────────────────────────────────────
window.__aqCancelFlag = false;
function resetCancel() { window.__aqCancelFlag = false; }
function isCancelled() { return !!window.__aqCancelFlag; }
function triggerCancel() {
  window.__aqCancelFlag = true;
  // Если preview открыт — закрыть через клик Cancel.
  const btnCancel = document.getElementById('btnCancel');
  if (btnCancel && document.getElementById('previewBlock')?.style.display !== 'none') btnCancel.click();
}
window.__aqTriggerCancel = triggerCancel;

async function waitForPageReady(expectedSelector = null, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (isCancelled()) return false;
    try {
      const ready = await callInPage(
        (sel) => {
          if (!window.Aqbobek?.setMany) return false;
          if (sel && !document.querySelector(sel)) return false;
          return true;
        },
        [expectedSelector],
      );
      if (ready) { await new Promise((r) => setTimeout(r, 400)); return true; }
    } catch (_) { /* нет активной вкладки на мгновение — ждём */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

// Селектор, подтверждающий что нужный шаблон страницы отрисован.
const PAGE_READY_SELECTOR = {
  reception: '[data-id="-1"]',
  diary: '#ntbTemperature',
  'medical-record': '#cmbMedicalForm',
  consultation: '#ddlTriageValue, [data-role="triage"]',
  schedule: '#scheduleGrid, [data-aqbobek-schedule]',
};

function detectDocTypeFromPath(path) {
  const p = (path || '').toLowerCase();
  if (p.includes('diary')) return 'diary';
  if (p.includes('medical-record')) return 'medical-record';
  if (p.includes('consultation')) return 'consultation';
  if (p.includes('reception')) return 'reception';
  if (p.includes('schedule')) return 'schedule';
  return null;
}

async function clickSaveButton(docType) {
  const btnId = SAVE_BUTTON_ID[docType];
  if (!btnId) return { ok: false, skipped: true };
  return await callInPage(
    (btnId) => {
      const btn = document.getElementById(btnId);
      if (!btn) return { ok: false, error: 'кнопка сохранения не найдена' };
      btn.style.transition = 'box-shadow 0.4s ease';
      btn.style.boxShadow = '0 0 14px rgba(16,185,129,0.7)';
      btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
      btn.click();
      setTimeout(() => { btn.style.boxShadow = ''; }, 1200);
      return { ok: true };
    },
    [btnId],
  );
}

async function fillSinglePage({ docType, ctx, settings, autoSave = false }) {
  if (isCancelled()) return { ok: 0, err: 0, cancelled: true };
  const { parseDocument } = await import('../core/llm-parser.js');
  const patient = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
  log(`Заполняю ${DOCTYPE_LABEL[docType] || docType}, пациент: ${patient.name || '—'}`);
  setStage('parsing', `${DOCTYPE_LABEL[docType] || docType}`);
  const filesText = ctx.files.map((f) => `--- ${f.name} ---\n${f.text}`).join('\n\n');
  const fields = await parseDocument({
    documentType: docType,
    text: `Извлеки из файлов врача данные для документа «${docType}» и подставь в соответствующие поля. Пациент: ${JSON.stringify(patient)}\n\nФайлы:\n${filesText}`,
    sendBg,
    settings,
    patientContext: patient,
  });
  if (isCancelled()) return { ok: 0, err: 0, cancelled: true };
  const nonEmpty = Object.fromEntries(
    Object.entries(fields).filter(([_, v]) => v !== null && v !== undefined && String(v).trim() !== ''),
  );
  if (!Object.keys(nonEmpty).length) {
    log(`Парсер не нашёл данных для ${DOCTYPE_LABEL[docType] || docType}.`);
    return { ok: 0, err: 0, skipped: true };
  }
  log(`Извлечено ${Object.keys(nonEmpty).length} полей — подтвердите ниже.`);
  setStage('preview', DOCTYPE_LABEL[docType] || docType);
  const confirmed = await showPreview({ fields: nonEmpty, meta: { docType, intent: 'fill_from_context' } });
  if (!confirmed || isCancelled()) return { ok: 0, err: 0, cancelled: true };
  setStage('applying', DOCTYPE_LABEL[docType] || docType);
  const res = await callInPage(
    async (data) => window.Aqbobek?.setMany ? await window.Aqbobek.setMany(data) : { error: 'no setMany' },
    [nonEmpty],
  );
  const okCount = Object.values(res || {}).filter((r) => r?.ok).length;
  const errCount = Object.values(res || {}).filter((r) => r && !r.ok).length;
  log(`Заполнено (${DOCTYPE_LABEL[docType] || docType}): ${okCount}${errCount ? `, ошибок: ${errCount}` : ''}`);

  if (autoSave && SAVE_BUTTON_ID[docType]) {
    await new Promise((r) => setTimeout(r, 500));
    const saveRes = await clickSaveButton(docType);
    if (saveRes?.ok) log(`✓ Сохранено: ${DOCTYPE_LABEL[docType] || docType}`);
    else log(`⚠ Сохранение не удалось: ${saveRes?.error || 'нет кнопки'}`);
    await new Promise((r) => setTimeout(r, 700));
  }
  return { ok: okCount, err: errCount, cancelled: false };
}

async function runScheduleForMultiPage() {
  if (isCancelled()) return { ok: 0, cancelled: true };
  setStage('scheduling', 'читаю справочники');
  const data = await callInPage(() => {
    if (!window.AqbobekSchedule) return { error: 'страница расписания не открыта' };
    return {
      ok: true,
      procedures: window.MOCK_PROCEDURES || [],
      specialists: window.MOCK_SPECIALISTS || [],
      existing: window.AqbobekSchedule.list(),
    };
  });
  if (!data?.ok) { log('Расписание недоступно:', data?.error); return { ok: 0, err: 1 }; }
  const { buildSchedule, applySchedule } = await import('../core/scheduler.js');
  const slots = buildSchedule({
    procedures: data.procedures,
    specialists: data.specialists,
    existingSlots: data.existing,
  });
  log(`Составил ${slots.length} слотов расписания — подтвердите.`);
  setStage('preview', 'расписание');
  const confirmed = await showPreview({
    fields: Object.fromEntries(slots.slice(0, 10).map((s) => [`${s.dayIso} ${s.time}`, `${s.title} — ${s.specialist}`])),
    meta: { docType: 'расписание', intent: 'fill_from_context', note: slots.length > 10 ? `+${slots.length - 10} ещё` : '' },
  });
  if (!confirmed || isCancelled()) return { ok: 0, cancelled: true };
  setStage('applying', 'записываю слоты');
  await applySchedule({ slots, callInPage, log });
  log(`✓ Расписание записано: ${slots.length} слотов`);
  return { ok: slots.length, err: 0 };
}

async function fillFromContext(opts = {}) {
  const { scope = 'current', pages, patientHint } = opts;
  resetCancel();
  window.__aqPipelineBusy = true;
  // Прячем баннер подсказки, чтобы врач случайно не сбил поток.
  try { document.getElementById('suggestionBanner').style.display = 'none'; } catch (_) { }
  log('Заполнение формы из контекста…');
  setStage('parsing', 'читаю файлы');
  try {
    const ctx = await getContext();
    if (!ctx.enabled || !ctx.files.length) {
      setStage('error', 'нет файлов');
      log('Сначала загрузите PDF/шаблоны во вкладке «Контекст».');
      return;
    }
    const settingsResp = await sendBg('aq.settings.get');
    if (!settingsResp?.ok || !settingsResp.settings.openaiApiKey) {
      setStage('error', 'нет API-ключа');
      log('Задайте OpenAI API-ключ во вкладке «Настройки».');
      return;
    }

    const { navigateTo, selectPatientByName } = await import('../core/navigator.js');

    // 0. Опционально — выбрать пациента (либо по hint, либо оставить активного).
    if (patientHint) {
      setStage('navigating', `выбор пациента ${patientHint}`);
      const sel = await selectPatientByName({ hint: patientHint, callInPage, log });
      if (!sel?.ok) log(`⚠ Пациент не выбран: ${sel?.error}. Продолжаю с активным.`);
      if (isCancelled()) { setStage('cancelled'); return; }
    } else {
      const active = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
      if (active.name) log(`Активный пациент: ${active.name}`);
    }

    // Single-page (current) режим.
    if (scope !== 'all' && (!pages || !pages.length)) {
      const tabInfo = await callInPage(() => ({ page: location.pathname.split('/').pop() }));
      const docType = detectDocTypeFromPath(tabInfo.page);
      if (!docType || docType === 'schedule') {
        setStage('error', 'неподходящая страница');
        log(`Страница «${tabInfo.page}» не принимает контекст. Откройте первичный приём / дневник / медзапись / консультацию.`);
        return;
      }
      // Проверяем что DOM шаблона действительно отрисован, иначе адаптер не найдёт поля.
      const domReady = await waitForPageReady(PAGE_READY_SELECTOR[docType], 4000);
      if (!domReady) {
        setStage('error', 'страница не готова');
        log(`Страница ${DOCTYPE_LABEL[docType]} не отрисовалась полностью — перезагрузите.`);
        return;
      }
      const r = await fillSinglePage({ docType, ctx, settings: settingsResp.settings, autoSave: true });
      if (r.cancelled) { setStage('cancelled'); log('Отменено врачом'); return; }
      setStage(r.err ? 'error' : 'done', r.err ? `${r.err} ошибок` : `${r.ok} полей`);
      return;
    }

    // Multi-page режим — проходим список страниц.
    const targetPages = (pages && pages.length) ? pages : ALL_DOCTYPES;
    log(`Буду заполнять ${targetPages.length} документ(ов): ${targetPages.map((p) => DOCTYPE_LABEL[p] || p).join(' → ')}`);

    let totalOk = 0, totalErr = 0, totalSkipped = 0;
    for (const docType of targetPages) {
      if (isCancelled()) { log('Процесс остановлен врачом'); setStage('cancelled'); return; }
      const current = await callInPage(() => location.pathname.split('/').pop());
      const onTarget =
        (docType === 'reception' && current?.includes('reception')) ||
        (docType === 'diary' && current?.includes('diary')) ||
        (docType === 'medical-record' && current?.includes('medical-record')) ||
        (docType === 'consultation' && current?.includes('consultation')) ||
        (docType === 'schedule' && current?.includes('schedule'));
      if (!onTarget) {
        setStage('navigating', DOCTYPE_LABEL[docType] || docType);
        log(`→ перехожу на ${DOCTYPE_LABEL[docType] || docType}`);
        try { await navigateTo({ targetPage: docType, callInPage, log: () => {} }); }
        catch (err) { log(`Не смог открыть ${docType}: ${err.message}`); totalErr++; continue; }
      }
      const ready = await waitForPageReady(PAGE_READY_SELECTOR[docType], 8000);
      if (!ready) { log(`Страница ${docType} не отрисовалась — пропускаю`); totalErr++; continue; }
      if (isCancelled()) { log('Процесс остановлен врачом'); setStage('cancelled'); return; }

      // Расписание обрабатываем отдельно (buildSchedule+applySchedule).
      if (docType === 'schedule') {
        const sr = await runScheduleForMultiPage();
        if (sr.cancelled) { log('Отменено на расписании'); setStage('cancelled'); return; }
        totalOk += sr.ok || 0; totalErr += sr.err || 0;
        continue;
      }

      const r = await fillSinglePage({ docType, ctx, settings: settingsResp.settings, autoSave: true });
      if (r.cancelled) { log('Отменено врачом'); setStage('cancelled'); return; }
      totalOk += r.ok; totalErr += r.err; if (r.skipped) totalSkipped++;
    }
    log(`Итого: ${totalOk} элементов, пропущено: ${totalSkipped}, ошибок: ${totalErr}`);
    setStage(totalErr ? 'error' : 'done', `${totalOk} элементов`);
  } catch (err) {
    log('Ошибка заполнения:', err.message);
    setStage('error', err.message);
  } finally {
    window.__aqPipelineBusy = false;
  }
}

document.getElementById('btnFillFromContext').addEventListener('click', () => fillFromContext());
document.getElementById('btnFillFromContextHero')?.addEventListener('click', () => fillFromContext());

// ── Сохранение документов по команде ─────────────────────────────────────
async function saveDocuments(opts = {}) {
  const { scope = 'current', pages, patientHint } = opts;
  resetCancel();
  window.__aqPipelineBusy = true;
  try { document.getElementById('suggestionBanner').style.display = 'none'; } catch (_) { }
  try {
    const { navigateTo, selectPatientByName } = await import('../core/navigator.js');

    if (patientHint) {
      setStage('navigating', `выбор пациента ${patientHint}`);
      const sel = await selectPatientByName({ hint: patientHint, callInPage, log });
      if (!sel?.ok) log(`⚠ Пациент не выбран: ${sel?.error}. Продолжаю с активным.`);
      if (isCancelled()) { setStage('cancelled'); return; }
    }

    let targetPages;
    if (scope === 'all') targetPages = SAVEABLE_PAGES;
    else if (pages && pages.length) targetPages = pages;
    else {
      const current = await callInPage(() => location.pathname.split('/').pop());
      const docType = detectDocTypeFromPath(current);
      if (!docType || !SAVE_BUTTON_ID[docType]) {
        setStage('error', 'нечего сохранять');
        log('Текущая страница не содержит кнопки сохранить.');
        return;
      }
      targetPages = [docType];
    }
    log(`Сохраняю: ${targetPages.map((p) => DOCTYPE_LABEL[p] || p).join(' → ')}`);

    let okCount = 0, errCount = 0;
    for (const docType of targetPages) {
      if (isCancelled()) { log('Сохранение остановлено'); setStage('cancelled'); return; }
      const current = await callInPage(() => location.pathname.split('/').pop());
      const onTarget =
        (docType === 'reception' && current?.includes('reception')) ||
        (docType === 'diary' && current?.includes('diary')) ||
        (docType === 'medical-record' && current?.includes('medical-record')) ||
        (docType === 'consultation' && current?.includes('consultation')) ||
        (docType === 'schedule' && current?.includes('schedule'));
      if (!onTarget) {
        setStage('navigating', DOCTYPE_LABEL[docType] || docType);
        log(`→ перехожу на ${DOCTYPE_LABEL[docType] || docType}`);
        try { await navigateTo({ targetPage: docType, callInPage, log: () => {} }); }
        catch (err) { log(`Не смог открыть ${docType}: ${err.message}`); errCount++; continue; }
      }
      const ready = await waitForPageReady(`#${SAVE_BUTTON_ID[docType]}`, 6000);
      if (!ready) { log(`Кнопка сохранения ${docType} не появилась — пропускаю`); errCount++; continue; }
      setStage('applying', `сохранение ${DOCTYPE_LABEL[docType] || docType}`);
      const res = await clickSaveButton(docType);
      if (res?.ok) { log(`✓ Сохранено: ${DOCTYPE_LABEL[docType] || docType}`); okCount++; }
      else { log(`⚠ Не удалось сохранить ${docType}: ${res?.error || 'неизвестно'}`); errCount++; }
      await new Promise((r) => setTimeout(r, 600));
    }
    log(`Итого сохранено: ${okCount}${errCount ? `, ошибок: ${errCount}` : ''}`);
    setStage(errCount ? 'error' : 'done', `${okCount}/${targetPages.length}`);
  } catch (err) {
    log('Ошибка сохранения:', err.message);
    setStage('error', err.message);
  } finally {
    window.__aqPipelineBusy = false;
  }
}

// ── Boot ────────────────────────────────────────────────────────────────
loadSettings().then((s) => {
  if (s) log('Aqbobek готов к работе');
});
