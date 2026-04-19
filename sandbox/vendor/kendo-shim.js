// kendo-shim.js — минимальный API-совместимый шим Kendo UI для sandbox демо Aqbobek.
// Реализует плагины jQuery: kendoNumericTextBox, kendoComboBox, kendoDropDownList,
// kendoMultiSelect, kendoDatePicker, kendoDateTimePicker, kendoMaskedDateTimePicker.
// Каждый виджет доступен через $(el).data('kendoXxx') и отдаёт .value(), .trigger('change'),
// .dataSource.data(). Никакой визуальной тяжести — нативные HTML inputs + CSS.

(function ($) {
  if (!$) throw new Error('[kendo-shim] jQuery required');

  // ── ns ─────────────────────────────────────────────────────────────────
  const kendo = (window.kendo = window.kendo || {});

  kendo.parseDate = function (v) {
    if (v instanceof Date) return v;
    if (v == null || v === '') return null;
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  };

  kendo.toString = function (v, fmt) {
    if (v instanceof Date) {
      const pad = (n) => String(n).padStart(2, '0');
      const dd = pad(v.getDate());
      const MM = pad(v.getMonth() + 1);
      const yyyy = v.getFullYear();
      const HH = pad(v.getHours());
      const mm = pad(v.getMinutes());
      return `${dd}.${MM}.${yyyy} ${HH}:${mm}`;
    }
    return String(v);
  };

  // ── DataSource (minimal) ───────────────────────────────────────────────
  class DataSource {
    constructor(items) {
      this._data = Array.isArray(items) ? items.slice() : [];
    }
    data(v) {
      if (v !== undefined) { this._data = Array.isArray(v) ? v.slice() : []; return; }
      return this._data;
    }
    read() { return this._data; }
    get length() { return this._data.length; }
  }
  kendo.data = kendo.data || {};
  kendo.data.DataSource = DataSource;

  // ── Base widget ────────────────────────────────────────────────────────
  class BaseWidget {
    constructor(el, opts) {
      this.element = el;
      this.options = opts || {};
      this._listeners = {};
      this._value = el.value ?? null;
    }
    bind(evt, fn) { (this._listeners[evt] = this._listeners[evt] || []).push(fn); }
    trigger(evt, payload) {
      (this._listeners[evt] || []).forEach((fn) => {
        try { fn(payload || { sender: this }); } catch (e) { console.error('[kendo-shim] listener error', e); }
      });
      // также триггерим native событие на элементе (для Kendo-валидатора-шима)
      const native = evt === 'change' ? 'change' : null;
      if (native) this.element.dispatchEvent(new Event(native, { bubbles: true }));
    }
    _setInputValue(v) {
      this.element.value = v == null ? '' : v;
      this.element.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  // ── NumericTextBox ─────────────────────────────────────────────────────
  class NumericTextBox extends BaseWidget {
    constructor(el, opts) {
      super(el, opts);
      el.type = 'number';
      if (opts.step != null) el.step = opts.step;
      if (opts.min != null) el.min = opts.min;
      if (opts.max != null) el.max = opts.max;
      if (opts.format) el.dataset.format = opts.format;
      el.classList.add('k-input', 'k-numeric');
      el.addEventListener('change', () => this._value = el.value === '' ? null : Number(el.value));
    }
    value(v) {
      if (v === undefined) return this._value;
      this._value = v == null || v === '' ? null : Number(v);
      this._setInputValue(this._value == null ? '' : this._value);
    }
  }

  // ── ComboBox / DropDownList (оба однотипны для нашего adapter) ─────────
  class ListWidget extends BaseWidget {
    constructor(el, opts) {
      super(el, opts);
      // Оставляем original id на el — чтобы document.getElementById+jQuery.data работали.
      // Визуальный <select> кладём рядом с уникальным суффикс-id.
      const native = document.createElement('select');
      native.id = el.id + '_shimSelect';
      native.name = el.name || el.id;
      native.className = (el.className || '') + ' k-input k-select';
      el.type = 'hidden';
      el.parentNode.insertBefore(native, el);
      this._select = native;
      const items = Array.isArray(opts.dataSource) ? opts.dataSource : (opts.dataSource?.data || []);
      this.dataSource = new DataSource(items);
      this._textField = opts.dataTextField || 'Name';
      this._valueField = opts.dataValueField || 'ID';
      this._render();
      native.addEventListener('change', () => {
        this._value = native.value === '' ? null : native.value;
        el.value = this._value == null ? '' : this._value;
        this.trigger('change');
      });
    }
    _render() {
      const items = this.dataSource.data();
      const current = this._value;
      this._select.innerHTML = '<option value="">—</option>' +
        items.map((it) => {
          const val = it[this._valueField] ?? it.ID ?? it.id ?? '';
          const txt = it[this._textField] ?? it.Name ?? it.text ?? String(val);
          const sel = String(val) === String(current) ? ' selected' : '';
          return `<option value="${val}"${sel}>${txt}</option>`;
        }).join('');
    }
    value(v) {
      if (v === undefined) return this._value;
      this._value = v == null || v === '' ? null : v;
      this._select.value = this._value == null ? '' : this._value;
      this.element.value = this._select.value;
    }
  }
  class ComboBox extends ListWidget {}
  class DropDownList extends ListWidget {}

  // ── MultiSelect ────────────────────────────────────────────────────────
  class MultiSelect extends BaseWidget {
    constructor(el, opts) {
      super(el, opts);
      const native = document.createElement('select');
      native.multiple = true;
      native.id = el.id + '_shimSelect';
      native.className = (el.className || '') + ' k-input k-multiselect';
      el.type = 'hidden';
      el.parentNode.insertBefore(native, el);
      this._select = native;
      const items = Array.isArray(opts.dataSource) ? opts.dataSource : (opts.dataSource?.data || []);
      this.dataSource = new DataSource(items);
      this._textField = opts.dataTextField || 'Name';
      this._valueField = opts.dataValueField || 'ID';
      this._value = [];
      this._render();
      native.addEventListener('change', () => {
        this._value = Array.from(native.selectedOptions).map((o) => o.value);
        this.trigger('change');
      });
    }
    _render() {
      const items = this.dataSource.data();
      const current = new Set((this._value || []).map(String));
      this._select.innerHTML = items.map((it) => {
        const val = it[this._valueField] ?? it.ID ?? it.id ?? '';
        const txt = it[this._textField] ?? it.Name ?? it.text ?? String(val);
        const sel = current.has(String(val)) ? ' selected' : '';
        return `<option value="${val}"${sel}>${txt}</option>`;
      }).join('');
    }
    value(v) {
      if (v === undefined) return this._value;
      this._value = Array.isArray(v) ? v.map(String) : v == null ? [] : [String(v)];
      Array.from(this._select.options).forEach((o) => { o.selected = this._value.includes(o.value); });
    }
  }

  // ── DatePicker / DateTimePicker / MaskedDateTimePicker ─────────────────
  class DatePicker extends BaseWidget {
    constructor(el, opts) {
      super(el, opts);
      el.type = 'date';
      el.classList.add('k-input', 'k-datepicker');
      el.addEventListener('change', () => {
        this._value = el.value ? new Date(el.value) : null;
        this.trigger('change');
      });
    }
    value(v) {
      if (v === undefined) return this._value;
      const d = v instanceof Date ? v : v ? new Date(v) : null;
      this._value = d;
      this.element.value = d ? d.toISOString().slice(0, 10) : '';
    }
  }
  class DateTimePicker extends BaseWidget {
    constructor(el, opts) {
      super(el, opts);
      el.type = 'datetime-local';
      el.classList.add('k-input', 'k-datetimepicker');
      el.addEventListener('change', () => {
        this._value = el.value ? new Date(el.value) : null;
        this.trigger('change');
      });
    }
    value(v) {
      if (v === undefined) return this._value;
      const d = v instanceof Date ? v : v ? new Date(v) : null;
      this._value = d;
      if (!d) { this.element.value = ''; return; }
      const pad = (n) => String(n).padStart(2, '0');
      this.element.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
  }
  class MaskedDateTimePicker extends DateTimePicker {}

  // ── Регистрация в jQuery ───────────────────────────────────────────────
  const REGISTRY = [
    ['kendoNumericTextBox', NumericTextBox, 'kendoNumericTextBox'],
    ['kendoComboBox', ComboBox, 'kendoComboBox'],
    ['kendoDropDownList', DropDownList, 'kendoDropDownList'],
    ['kendoMultiSelect', MultiSelect, 'kendoMultiSelect'],
    ['kendoDatePicker', DatePicker, 'kendoDatePicker'],
    ['kendoDateTimePicker', DateTimePicker, 'kendoDateTimePicker'],
    ['kendoMaskedDateTimePicker', MaskedDateTimePicker, 'kendoMaskedDateTimePicker'],
  ];
  REGISTRY.forEach(([fn, Cls, role]) => {
    $.fn[fn] = function (opts) {
      this.each(function () {
        if (!$(this).data(role)) {
          const w = new Cls(this, opts || {});
          $(this).data(role, w);
        }
      });
      return this;
    };
  });

  kendo.ui = kendo.ui || {};
  kendo.ui.NumericTextBox = NumericTextBox;
  kendo.ui.ComboBox = ComboBox;
  kendo.ui.DropDownList = DropDownList;
  kendo.ui.MultiSelect = MultiSelect;
  kendo.ui.DatePicker = DatePicker;
  kendo.ui.DateTimePicker = DateTimePicker;
  kendo.ui.MaskedDateTimePicker = MaskedDateTimePicker;

  console.log('[kendo-shim] loaded');
})(window.jQuery);
