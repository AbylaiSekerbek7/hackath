// dom-adapter.js — слой абстракции над Kendo/TinyMCE виджетами Dmed.
// Зависит от window.Aqbobek.FIELDS (semantic-map.js), jQuery+Kendo+TinyMCE на странице.
//
// Публичный API: window.Aqbobek.setField, getField, setMany, getMany.
// Все методы async — ретраят виджет, если он ещё не инициализирован.

(function () {
  const AQ = (window.Aqbobek = window.Aqbobek || {});
  const LOG = '[Aqbobek:dom]';

  const WAIT_TIMEOUT_MS = 5000;
  const WAIT_POLL_MS = 100;

  // ── Утилиты ──────────────────────────────────────────────────────────────
  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

  async function waitFor(predicate, { timeout = WAIT_TIMEOUT_MS, poll = WAIT_POLL_MS } = {}) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const v = predicate();
      if (v) return v;
      await sleep(poll);
    }
    return null;
  }

  function getJQ() {
    if (typeof window.jQuery !== 'function') throw new Error('jQuery not loaded on page');
    return window.jQuery;
  }

  async function getKendoWidget(id, role, timeout = WAIT_TIMEOUT_MS) {
    const $ = getJQ();
    const widget = await waitFor(() => {
      const el = document.getElementById(id);
      if (!el) return null;
      return $(el).data(role) || null;
    }, { timeout });
    if (!widget) throw new Error(`kendo widget not found: #${id} role=${role}`);
    return widget;
  }

  function resolveTinymceEditor(preferredId) {
    if (!window.tinymce) return null;
    if (preferredId) {
      const ed = window.tinymce.get(preferredId);
      if (ed) return ed;
    }
    const list = window.tinymce.editors || [];
    return list.length ? list[0] : null;
  }

  async function getTinymceEditor(preferredId, timeout = WAIT_TIMEOUT_MS) {
    const ed = await waitFor(() => resolveTinymceEditor(preferredId), { timeout });
    if (!ed) throw new Error(`tinymce editor not ready (id hint: ${preferredId ?? 'any'})`);
    return ed;
  }

  // ── Strategies: setters ──────────────────────────────────────────────────
  async function setKendoNumeric(id, value) {
    const w = await getKendoWidget(id, 'kendoNumericTextBox');
    w.value(value == null ? null : Number(value));
    w.trigger('change');
  }

  async function setKendoCombo(id, value) {
    const w = await getKendoWidget(id, 'kendoComboBox');
    w.value(value);
    w.trigger('change');
  }

  async function setKendoDropDownList(id, value) {
    const w = await getKendoWidget(id, 'kendoDropDownList');
    w.value(value);
    w.trigger('change');
  }

  async function setKendoMultiSelect(id, value) {
    const w = await getKendoWidget(id, 'kendoMultiSelect');
    const arr = Array.isArray(value) ? value : value == null ? [] : [value];
    w.value(arr);
    w.trigger('change');
  }

  async function setKendoDateTime(id, value) {
    // Real Dmed: MaskedDateTimePicker. Mock shim / Kendo Core fallback: DateTimePicker.
    const w = await getKendoWidgetAny(id, ['kendoMaskedDateTimePicker', 'kendoDateTimePicker']);
    w.value(value instanceof Date ? value : value ? new Date(value) : null);
    w.trigger('change');
  }

  async function getKendoWidgetAny(id, roles) {
    const $ = getJQ();
    const { widget, role } = await waitFor(() => {
      const el = document.getElementById(id);
      if (!el) return null;
      for (const role of roles) {
        const w = $(el).data(role);
        if (w) return { widget: w, role };
      }
      return null;
    }, { timeout: WAIT_TIMEOUT_MS }) || {};
    if (!widget) throw new Error(`kendo widget not found: #${id} roles=${roles.join(',')}`);
    return widget;
  }

  async function setKendoDate(id, value) {
    const w = await getKendoWidget(id, 'kendoDatePicker');
    w.value(value instanceof Date ? value : value ? new Date(value) : null);
    w.trigger('change');
  }

  async function setTinymce(preferredId, value) {
    const ed = await getTinymceEditor(preferredId);
    ed.setContent(value == null ? '' : String(value));
    ed.fire('change');
  }

  async function setTabAndTinymce(tabDataId, value) {
    const tab = await waitFor(() => document.querySelector(`[data-id="${tabDataId}"]`));
    if (!tab) throw new Error(`reception tab not found: data-id=${tabDataId}`);
    tab.click();
    // После клика Reception.onFieldDataChange перезаполняет редактор из фонового html —
    // ждём стабилизации редактора (его id не меняется, но контент — да).
    await sleep(120);
    const ed = await getTinymceEditor(null);
    ed.setContent(value == null ? '' : String(value));
    ed.fire('change');
  }

  async function setTriage(id, value) {
    const el = await waitFor(() => document.getElementById(id));
    if (!el) throw new Error(`triage container not found: #${id}`);
    const v = String(value);
    const chip = el.querySelector(`.triage-chip[data-value="${v}"]`);
    if (chip) chip.click();
    const hidden = document.getElementById('ddlTriageValue');
    if (hidden) hidden.value = v;
  }

  function getTriage(id) {
    const hidden = document.getElementById('ddlTriageValue');
    return hidden ? hidden.value : null;
  }

  async function setTextarea(id, value) {
    const el = await waitFor(() => document.getElementById(id));
    if (!el) throw new Error(`textarea not found: #${id}`);
    el.value = value == null ? '' : String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function setNativeInput(id, value) {
    const el = await waitFor(() => document.getElementById(id));
    if (!el) throw new Error(`input not found: #${id}`);
    el.value = value == null ? '' : String(value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ── Strategies: getters ──────────────────────────────────────────────────
  async function getKendoWidgetValue(id, role) {
    const w = await getKendoWidget(id, role);
    return w.value();
  }

  async function getTinymceValue(preferredId) {
    const ed = await getTinymceEditor(preferredId);
    return ed.getContent();
  }

  async function getNativeInput(id) {
    const el = document.getElementById(id);
    return el ? el.value : null;
  }

  // ── Public API ───────────────────────────────────────────────────────────
  AQ.setField = async function (semanticName, value) {
    const cfg = AQ.FIELDS[semanticName];
    if (!cfg) throw new Error(`unknown semantic field: ${semanticName}`);
    try {
      switch (cfg.strategy) {
        case 'kendo_numeric':      return await setKendoNumeric(cfg.id, value);
        case 'kendo_combo':        return await setKendoCombo(cfg.id, value);
        case 'kendo_dropdownlist': return await setKendoDropDownList(cfg.id, value);
        case 'kendo_multiselect':  return await setKendoMultiSelect(cfg.id, value);
        case 'kendo_datetime':     return await setKendoDateTime(cfg.id, value);
        case 'kendo_date':         return await setKendoDate(cfg.id, value);
        case 'tinymce':            return await setTinymce(cfg.id, value);
        case 'tab+tinymce':        return await setTabAndTinymce(cfg.tab, value);
        case 'input':              return await setNativeInput(cfg.id, value);
        case 'textarea':           return await setTextarea(cfg.id, value);
        case 'triage':             return await setTriage(cfg.id, value);
        default: throw new Error(`unknown strategy: ${cfg.strategy}`);
      }
    } catch (err) {
      console.error(LOG, 'setField failed', semanticName, err.message);
      throw err;
    }
  };

  AQ.getField = async function (semanticName) {
    const cfg = AQ.FIELDS[semanticName];
    if (!cfg) throw new Error(`unknown semantic field: ${semanticName}`);
    try {
      switch (cfg.strategy) {
        case 'kendo_numeric':      return await getKendoWidgetValue(cfg.id, 'kendoNumericTextBox');
        case 'kendo_combo':        return await getKendoWidgetValue(cfg.id, 'kendoComboBox');
        case 'kendo_dropdownlist': return await getKendoWidgetValue(cfg.id, 'kendoDropDownList');
        case 'kendo_multiselect':  return await getKendoWidgetValue(cfg.id, 'kendoMultiSelect');
        case 'kendo_datetime': {
          const w = await getKendoWidgetAny(cfg.id, ['kendoMaskedDateTimePicker', 'kendoDateTimePicker']);
          return w.value();
        }
        case 'kendo_date':         return await getKendoWidgetValue(cfg.id, 'kendoDatePicker');
        case 'tinymce':            return await getTinymceValue(cfg.id);
        case 'tab+tinymce': {
          // Non-destructive: читаем из Reception store без клика по табам.
          // Кликать опасно — state-machine дёргает getMany каждые 20с → пролистывание формы.
          if (window.Reception?.getFieldData) {
            return window.Reception.getFieldData(cfg.tab) || '';
          }
          // Fallback если public API недоступен.
          const tab = document.querySelector(`[data-id="${cfg.tab}"]`);
          if (tab) tab.click();
          await sleep(120);
          return await getTinymceValue(null);
        }
        case 'input':              return await getNativeInput(cfg.id);
        case 'textarea':           return await getNativeInput(cfg.id);
        case 'triage':             return getTriage(cfg.id);
        default: throw new Error(`unknown strategy: ${cfg.strategy}`);
      }
    } catch (err) {
      console.error(LOG, 'getField failed', semanticName, err.message);
      throw err;
    }
  };

  AQ.setMany = async function (obj) {
    const results = {};
    for (const [name, value] of Object.entries(obj)) {
      try {
        await AQ.setField(name, value);
        results[name] = { ok: true };
      } catch (err) {
        results[name] = { ok: false, error: err.message };
      }
    }
    return results;
  };

  AQ.getMany = async function (names) {
    const out = {};
    for (const name of names) {
      try { out[name] = await AQ.getField(name); }
      catch (err) { out[name] = { __error: err.message }; }
    }
    return out;
  };

  console.log(LOG, 'dom-adapter loaded');
})();
