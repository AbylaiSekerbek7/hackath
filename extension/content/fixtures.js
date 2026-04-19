// fixtures.js — демо-значения для manual-теста Phase 1.
// sampleValueFor(semanticName) → конкретное значение нужного типа.
// Для combo/dropdownlist/multiselect пытается взять первый доступный ID из dataSource.

(function () {
  const AQ = (window.Aqbobek = window.Aqbobek || {});
  const LOG = '[Aqbobek:fx]';

  // Витальные показатели — реалистичный взрослый пациент.
  const VITALS = {
    'vitals.temperature': 36.6,
    'vitals.pulse': 78,
    'vitals.bp_top': 120,
    'vitals.bp_bottom': 80,
    'vitals.breath': 16,
    'vitals.saturation': 98,
    'vitals.weight': 72,
  };

  const TEXT_BLOCKS = {
    'diary.text':
      '<p>Состояние удовлетворительное. Жалоб нет. АД и пульс в норме.</p>',
    'medrec.content':
      '<p>Пациент осмотрен. Рекомендована стандартная программа реабилитации на 9 дней.</p>',
    'reception.complaints':
      '<p>Боль в пояснице при движении, усиливается к вечеру.</p>',
    'reception.disease_anamnesis':
      '<p>Болен около 2 недель. Ухудшение после физической нагрузки.</p>',
    'reception.life_anamnesis':
      '<p>Рос и развивался соответственно возрасту. Перенесённых тяжёлых заболеваний нет.</p>',
    'reception.allergy_anamnesis':
      '<p>Аллергологический анамнез не отягощён.</p>',
    'reception.objective_data':
      '<p>Состояние удовлетворительное. Кожные покровы обычной окраски. Пальпация поясничного отдела болезненна.</p>',
    'reception.other':
      '<p>—</p>',
    'reception.exam_info':
      '<p>Направлен на ОАК, ОАМ, МРТ поясничного отдела.</p>',
    'consult.medical_final':
      'Состояние стабильное. Триаж зелёный. Рекомендована стандартная программа реабилитации.',
  };

  const NATIVE_INPUTS = {
    'assign.period_counter': '9',
    'assign.periodicity': 'ежедневно',
    'assign.conclusion': 'Без особенностей',
    'assign.additional_info': 'Демонстрационная запись Aqbobek',
    'assign.insurance_polis': '0000-0000-0000',
  };

  const CONSULT = {
    'consult.triage': '1',
    'consult.duration_min': 30,
  };

  function firstDataSourceId(id, role) {
    try {
      const el = document.getElementById(id);
      if (!el || typeof window.jQuery !== 'function') return null;
      const w = window.jQuery(el).data(role);
      if (!w || !w.dataSource) return null;
      const data = w.dataSource.data() || w.dataSource._data || [];
      if (!data.length) return null;
      const item = data[0];
      return item.ID ?? item.Id ?? item.id ?? item.Value ?? null;
    } catch (err) {
      console.warn(LOG, 'firstDataSourceId failed', id, err.message);
      return null;
    }
  }

  AQ.sampleValueFor = function (semanticName) {
    const cfg = AQ.FIELDS[semanticName];
    if (!cfg) return null;

    if (semanticName in VITALS)       return VITALS[semanticName];
    if (semanticName in TEXT_BLOCKS)  return TEXT_BLOCKS[semanticName];
    if (semanticName in NATIVE_INPUTS) return NATIVE_INPUTS[semanticName];
    if (semanticName in CONSULT)       return CONSULT[semanticName];

    switch (cfg.strategy) {
      case 'kendo_datetime':
      case 'kendo_date':
        return new Date();
      case 'kendo_combo':
        return firstDataSourceId(cfg.id, 'kendoComboBox');
      case 'kendo_dropdownlist':
        return firstDataSourceId(cfg.id, 'kendoDropDownList');
      case 'kendo_multiselect': {
        const id = firstDataSourceId(cfg.id, 'kendoMultiSelect');
        return id == null ? [] : [id];
      }
      case 'tinymce':
        return '<p>Demo content.</p>';
      case 'input':
        return 'demo';
      case 'kendo_numeric':
        return 1;
      default:
        return null;
    }
  };

  AQ.fillSample = async function () {
    const names = AQ.getApplicableFields();
    const summary = { total: names.length, ok: 0, failed: 0, details: {} };
    for (const name of names) {
      const value = AQ.sampleValueFor(name);
      if (value == null && !(name in VITALS) && !(name in TEXT_BLOCKS) && !(name in CONSULT)) {
        summary.failed++;
        summary.details[name] = { ok: false, error: 'no sample value (empty dataSource?)' };
        continue;
      }
      try {
        await AQ.setField(name, value);
        summary.ok++;
        summary.details[name] = { ok: true, value };
      } catch (err) {
        summary.failed++;
        summary.details[name] = { ok: false, error: err.message };
      }
    }
    console.log(LOG, 'fillSample summary', summary);
    return summary;
  };

  console.log(LOG, 'fixtures loaded');
})();
