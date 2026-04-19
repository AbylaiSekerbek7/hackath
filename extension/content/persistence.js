// persistence.js — авто-сохранение заполненных полей между переходами по страницам.
// Ключ хранения: aqPersist:<patientId>:<pageFile>. Сохраняет значения всех applicable
// полей в localStorage по debounced-инвалидации input/change. Восстанавливает на load.
//
// Ограничение MVP: для tab+tinymce (reception) восстановление клика по табам визуально
// заметно — принимаем как демо-эффект, что агент "возвращает врача туда где был".

(function () {
  const AQ = (window.Aqbobek = window.Aqbobek || {});
  const LOG = '[Aqbobek:persist]';

  const DEBOUNCE_MS = 600;
  const MAX_BYTES = 200_000; // защита от переполнения localStorage

  function storageKey() {
    const patient = AQ.getPatientContext?.() || {};
    const page = location.pathname.split('/').pop() || 'unknown';
    const id = patient.id || 'anon';
    return `aqPersist:${id}:${page}`;
  }

  async function snapshot() {
    if (!AQ.getApplicableFields || !AQ.getMany) return null;
    const names = AQ.getApplicableFields();
    if (!names.length) return null;
    const values = await AQ.getMany(names);
    // Фильтруем ошибки и пустые значения — нечего хранить пустоту.
    const clean = {};
    for (const [k, v] of Object.entries(values)) {
      if (v == null) continue;
      if (typeof v === 'object' && v.__error) continue;
      if (typeof v === 'string' && !v.trim()) continue;
      if (typeof v === 'string' && (v === '<p></p>' || v === '<p><br></p>')) continue;
      clean[k] = v instanceof Date ? { __date: v.toISOString() } : v;
    }
    return clean;
  }

  function revive(values) {
    const out = {};
    for (const [k, v] of Object.entries(values)) {
      if (v && typeof v === 'object' && v.__date) out[k] = new Date(v.__date);
      else out[k] = v;
    }
    return out;
  }

  async function save() {
    try {
      const snap = await snapshot();
      if (!snap || !Object.keys(snap).length) return;
      const json = JSON.stringify(snap);
      if (json.length > MAX_BYTES) { console.warn(LOG, 'snapshot too large, skip'); return; }
      localStorage.setItem(storageKey(), json);
    } catch (err) { console.warn(LOG, 'save failed', err.message); }
  }

  async function restore() {
    try {
      const raw = localStorage.getItem(storageKey());
      if (!raw) return { restored: 0 };
      const values = revive(JSON.parse(raw));
      if (!AQ.setMany) return { restored: 0 };
      const result = await AQ.setMany(values);
      const ok = Object.values(result).filter((r) => r?.ok).length;
      console.log(LOG, `restored ${ok}/${Object.keys(values).length} fields`);
      return { restored: ok };
    } catch (err) { console.warn(LOG, 'restore failed', err.message); return { restored: 0, error: err.message }; }
  }

  function clear() {
    try { localStorage.removeItem(storageKey()); } catch (_) { }
  }

  let debounceTimer = null;
  function scheduleSave() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(save, DEBOUNCE_MS);
  }

  function wireAutoSave() {
    // Слушаем все input/change — Kendo виджеты бубблят 'change' на нативных input.
    document.addEventListener('input', scheduleSave, true);
    document.addEventListener('change', scheduleSave, true);
    // TinyMCE-шим: у нас хук fire('change') → dispatch event 'tinymcechange' на textarea.
    document.addEventListener('tinymcechange', scheduleSave, true);
    // Переход на другую страницу — принудительно сохраняем.
    window.addEventListener('beforeunload', () => { try { save(); } catch (_) { } });
  }

  async function init() {
    // Ждём пока виджеты смонтируются (Kendo, TinyMCE). Простая эвристика: 2 RAF + 400ms.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 400));
    await restore();
    wireAutoSave();
  }

  AQ.persistence = { save, restore, clear, storageKey };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    init();
  } else {
    window.addEventListener('DOMContentLoaded', init);
  }

  console.log(LOG, 'persistence loaded');
})();
