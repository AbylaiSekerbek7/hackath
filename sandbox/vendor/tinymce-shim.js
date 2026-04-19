// tinymce-shim.js — lightweight API-compatible замена TinyMCE для Aqbobek sandbox.
// Превращает <textarea class="tiny-target"> в contenteditable div и регистрирует
// window.tinymce.{get, editors, activeEditor} с методами setContent/getContent/fire.

(function () {
  const LOG = '[tinymce-shim]';
  const editors = [];
  const byId = {};

  class Editor {
    constructor(host) {
      this.id = host.dataset.editorId || host.id || `tinyeditor_${editors.length}`;
      this._listeners = {};
      this._el = document.createElement('div');
      this._el.className = 'tiny-editor';
      this._el.contentEditable = 'true';
      this._el.style.minHeight = '140px';
      this._el.style.border = '1px solid #ccc';
      this._el.style.padding = '8px';
      this._el.style.background = '#fff';
      this._el.style.borderRadius = '4px';
      this._el.style.fontFamily = 'system-ui, sans-serif';
      this._el.innerHTML = host.value ? host.value : (host.textContent || '');

      // Скрываем source textarea/div, вставляем редактор рядом
      host.style.display = 'none';
      host.parentNode.insertBefore(this._el, host.nextSibling);
      this._host = host;

      this._el.addEventListener('input', () => {
        host.value = this._el.innerHTML;
        this.fire('change');
      });

      editors.push(this);
      byId[this.id] = this;
    }
    setContent(html) {
      this._el.innerHTML = html == null ? '' : String(html);
      this._host.value = this._el.innerHTML;
      this.fire('change');
    }
    getContent() { return this._el.innerHTML; }
    on(evt, fn) { (this._listeners[evt] = this._listeners[evt] || []).push(fn); }
    fire(evt) {
      (this._listeners[evt] || []).forEach((fn) => { try { fn({ target: this }); } catch (e) {} });
      // Дублируем в DOM, чтобы persistence-слой (content script) видел правки.
      if (evt === 'change') {
        try {
          this._host.dispatchEvent(new CustomEvent('tinymcechange', { bubbles: true }));
        } catch (_) { }
      }
    }
    remove() {
      this._el.remove();
      this._host.style.display = '';
      const i = editors.indexOf(this);
      if (i >= 0) editors.splice(i, 1);
      delete byId[this.id];
    }
  }

  const tinymce = {
    editors,
    get activeEditor() { return editors[0] || null; },
    get(id) { return byId[id] || null; },
    init(cfg) {
      const selector = cfg?.selector || '.tiny-target';
      document.querySelectorAll(selector).forEach((el) => {
        if (!byId[el.dataset.editorId || el.id]) new Editor(el);
      });
      return Promise.resolve(editors);
    },
    createFor(host) { return new Editor(host); },
  };

  window.tinymce = tinymce;
  console.log(LOG, 'loaded');
})();
