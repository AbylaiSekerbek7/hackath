// semantic-map.js — единственный файл, меняющийся при смене интерфейса Dmed.
// Маппит семантическое имя поля (используется в LLM-output JSON) → DOM-стратегия.
//
// Стратегии (см. dom-adapter.js):
//   kendo_numeric       — kendoNumericTextBox
//   kendo_combo         — kendoComboBox
//   kendo_dropdownlist  — kendoDropDownList
//   kendo_multiselect   — kendoMultiSelect
//   kendo_datetime      — kendoMaskedDateTimePicker
//   kendo_date          — kendoDatePicker
//   tinymce             — TinyMCE editor (id указан или первый доступный)
//   tab+tinymce         — клик по табу Reception panel, затем setContent в общий редактор
//   input               — нативный text/textarea (fallback)

(function () {
  const AQ = (window.Aqbobek = window.Aqbobek || {});

  AQ.FIELDS = {
    // ─── Diary (дневниковая запись) ────────────────────────────────────────
    'vitals.temperature':          { strategy: 'kendo_numeric',   id: 'ntbTemperature',           label: 'Температура',       unit: '°C' },
    'vitals.pulse':                { strategy: 'kendo_numeric',   id: 'ntbPulse',                 label: 'Пульс',             unit: 'уд/мин' },
    'vitals.bp_top':               { strategy: 'kendo_numeric',   id: 'ntbTopPressure',           label: 'Систолическое АД',  unit: 'мм рт.ст.' },
    'vitals.bp_bottom':            { strategy: 'kendo_numeric',   id: 'ntbBottomPressure',        label: 'Диастолическое АД', unit: 'мм рт.ст.' },
    'vitals.breath':               { strategy: 'kendo_numeric',   id: 'ntbBreath',                label: 'ЧДД',               unit: '/мин' },
    'vitals.saturation':           { strategy: 'kendo_numeric',   id: 'ntbSaturation',            label: 'Сатурация',         unit: '%' },
    'vitals.weight':               { strategy: 'kendo_numeric',   id: 'ntbWeight',                label: 'Вес',               unit: 'кг' },
    'vitals.resuscitation_status': { strategy: 'kendo_combo',     id: 'cmbResuscitationStatus',   label: 'Состояние реанимации' },
    'diary.reg_datetime':          { strategy: 'kendo_datetime',  id: 'dtRegDateTime',            label: 'Дата/время записи' },
    'diary.text':                  { strategy: 'tinymce',         id: 'tinyeditor_0',             label: 'Текст дневника' },

    // ─── Medical record (медицинская запись) ──────────────────────────────
    'medrec.form':                 { strategy: 'kendo_combo',     id: 'cmbMedicalForm',           label: 'Форма' },
    'medrec.type_mo':              { strategy: 'kendo_combo',     id: 'cmbMedicalRecordTypeMo',   label: 'Тип записи' },
    'medrec.reg_datetime':         { strategy: 'kendo_datetime',  id: 'dtRegDateTime',            label: 'Дата/время записи' },
    'medrec.content':              { strategy: 'tinymce',         id: 'tinyeditor_0',             label: 'Содержание' },

    // ─── Reception (первичный приём, главная медкарта) ────────────────────
    // TinyMCE id динамический (tinyeditor_<GUID>) — id не указываем, адаптер возьмёт первый редактор.
    'reception.record_type':       { strategy: 'kendo_dropdownlist', id: 'ddlMedicalRecordType',  label: 'Тип записи' },
    'reception.reg_datetime':      { strategy: 'kendo_datetime',  id: 'dtpMedRecRegDate',         label: 'Дата регистрации' },
    'reception.form':              { strategy: 'kendo_combo',     id: 'cmbMedicalForm',           label: 'Форма' },
    'reception.complaints':        { strategy: 'tab+tinymce',     tab: -1, label: 'Жалобы при поступлении' },
    'reception.disease_anamnesis': { strategy: 'tab+tinymce',     tab: -2, label: 'Анамнез заболевания' },
    'reception.life_anamnesis':    { strategy: 'tab+tinymce',     tab: -3, label: 'Анамнез жизни' },
    'reception.allergy_anamnesis': { strategy: 'tab+tinymce',     tab: -4, label: 'Аллергологический анамнез' },
    'reception.objective_data':    { strategy: 'tab+tinymce',     tab: -5, label: 'Объективные данные' },
    'reception.other':             { strategy: 'tab+tinymce',     tab: -6, label: 'Прочее' },
    'reception.exam_info':         { strategy: 'tab+tinymce',     tab: -7, label: 'Сведения об обследовании' },

    // ─── Consultation / Triage (Emergency + диагностика) ──────────────────
    'consult.triage':              { strategy: 'triage',             id: 'ddlTriage',                    label: 'Триаж (1-зелёный, 2-жёлтый, 3-красный, 4-чёрный)' },
    'consult.form':                { strategy: 'kendo_combo',        id: 'cmbMedicalForm',               label: 'Форма' },
    'consult.execute_post':        { strategy: 'kendo_combo',        id: 'cmbExecuteMedicalPost',        label: 'Исполнитель (пост)' },
    'consult.duration_min':        { strategy: 'kendo_numeric',      id: 'ntbDurationMinute',            label: 'Длительность, мин' },
    'consult.equipment':           { strategy: 'kendo_combo',        id: 'cmbMedicalEquipment',          label: 'Оборудование' },
    'consult.service':             { strategy: 'kendo_combo',        id: 'cmbPerformerService',          label: 'Услуга классификатора' },
    'consult.reason_delay':        { strategy: 'kendo_combo',        id: 'cmbReasonDelay',               label: 'Причина задержки' },
    'consult.medical_final':       { strategy: 'textarea',           id: 'tbMedicalFinal',               label: 'Заключение' },

    // ─── Assignments (назначение процедур — Phase 3 scheduler) ────────────
    'assign.type':                 { strategy: 'kendo_combo',        id: 'cmbAssignmentType',            label: 'Тип назначения' },
    'assign.status':               { strategy: 'kendo_combo',        id: 'cmbAssignmentStatus',          label: 'Статус' },
    'assign.medical_form':         { strategy: 'kendo_combo',        id: 'cmbAssignmentMedicalForm',     label: 'Форма' },
    'assign.sick':                 { strategy: 'kendo_combo',        id: 'cmbAssignmentSick',            label: 'Диагноз' },
    'assign.service':              { strategy: 'kendo_combo',        id: 'cmbService',                   label: 'Услуга классификатора' },
    'assign.service_mo':           { strategy: 'kendo_combo',        id: 'cmbServiceMo',                 label: 'Услуга из прейскуранта' },
    'assign.service_receiver_mo':  { strategy: 'kendo_combo',        id: 'cmbServiceReceiverMo',         label: 'Получатель направления' },
    'assign.service_executor_post':{ strategy: 'kendo_combo',        id: 'cmbServiceExecutorPost',       label: 'Исполнитель' },
    'assign.service_finance_src':  { strategy: 'kendo_combo',        id: 'cmbServiceFinanceSource',      label: 'Источник финансирования' },
    'assign.template_finance_src': { strategy: 'kendo_combo',        id: 'cmbTemplateFinanceSource',     label: 'Источник финансирования (шаблон)' },
    'assign.template_date':        { strategy: 'kendo_datetime',     id: 'dtTemplateAssignDate',         label: 'Дата назначения' },
    'assign.period_one_datetime':  { strategy: 'kendo_datetime',     id: 'dtpPeriodOneAssignmentDateTime', label: 'Дата-время назначения' },
    'assign.on_demand_begin':      { strategy: 'kendo_date',         id: 'dtpOnDemandBegin',             label: 'Доступно с' },
    'assign.on_demand_end':        { strategy: 'kendo_date',         id: 'dtpOnDemandEnd',               label: 'Доступно по' },
    'assign.period_run_time':      { strategy: 'kendo_combo',        id: 'cmbPeriodAssignmentRunTime',   label: 'Время выполнения' },
    'assign.period_execute_minutes':{ strategy: 'kendo_multiselect', id: 'msPeriodExecuteMinutes',       label: 'Минуты выполнения' },
    'assign.period_counter':       { strategy: 'input',              id: 'periodCounter',                label: 'Количество дней' },
    'assign.periodicity':          { strategy: 'input',              id: 'tbPeriodicity',                label: 'Периодичность' },
    'assign.conclusion':           { strategy: 'input',              id: 'tbConclusion',                 label: 'Заключение' },
    'assign.additional_info':      { strategy: 'input',              id: 'tbServiceAdditionalInfo',      label: 'Примечание' },
    'assign.insurance_company':    { strategy: 'kendo_combo',        id: 'cmbInsuranceCompany',          label: 'Страховая компания' },
    'assign.insurance_polis':      { strategy: 'input',              id: 'tbInsurancePolisNumber',       label: 'Номер полиса' },
    'assign.insurance_expire':     { strategy: 'kendo_date',         id: 'dpInsuranceExpireDate',        label: 'Срок действия полиса' },
  };

  // Helper: список всех semantic-имён, применимых к текущей странице
  // (поле применимо если DOM содержит нужный id или таб).
  AQ.getApplicableFields = function () {
    const out = [];
    for (const [name, cfg] of Object.entries(AQ.FIELDS)) {
      if (cfg.strategy === 'tab+tinymce') {
        if (document.querySelector(`[data-id="${cfg.tab}"]`)) out.push(name);
      } else if (cfg.strategy === 'tinymce' && !cfg.id) {
        if (document.querySelector('[id^="tinyeditor_"]')) out.push(name);
      } else if (cfg.id && document.getElementById(cfg.id)) {
        out.push(name);
      }
    }
    return out;
  };

  // Скрэйпинг контекста пациента (Модуль 2 ТЗ).
  // Возвращает { name, birthDate, age, sex, diagnosis, page } где возможно.
  AQ.getPatientContext = function () {
    const ctx = { page: location.pathname.split('/').pop() || '' };
    // 1. Mockup: window.MOCK_PATIENT
    if (window.MOCK_PATIENT) Object.assign(ctx, window.MOCK_PATIENT);
    // 2. Универсальный DOM-парсинг (на реальном Dmed — хедер пациента)
    const selectors = {
      name: ['.patient-header .patient-name', '[data-patient-name]', '.patient-info .name'],
      diagnosis: ['[data-diagnosis]', '.patient-header .diagnosis', '.main-diagnosis'],
      birthDate: ['[data-birth-date]', '.patient-info .birth-date'],
    };
    for (const [k, list] of Object.entries(selectors)) {
      if (ctx[k]) continue;
      for (const sel of list) {
        const el = document.querySelector(sel);
        if (el?.textContent?.trim()) { ctx[k] = el.textContent.trim(); break; }
      }
    }
    // 3. <title> как последний fallback
    if (!ctx.name && document.title) {
      const m = document.title.match(/^([А-ЯЁA-Z][А-ЯЁA-Zа-яёa-z\s.]+)(?:\s+[—–-])/);
      if (m) ctx.name = m[1].trim();
    }
    return ctx;
  };

  console.log('[Aqbobek:map] semantic-map loaded, fields:', Object.keys(AQ.FIELDS).length);
})();
