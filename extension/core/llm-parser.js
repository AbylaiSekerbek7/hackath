// llm-parser.js — structured JSON parser per document type (gpt-4.1 + response_format json_schema).
// Входной текст (диктовка врача) → плоский объект, ключи которого совпадают с semantic-map.js.

const SYS_RECEPTION = `Ты — медицинский редактор. Текст врача распределяй строго по разделам первичного приёма.
НИ В КОЕМ СЛУЧАЕ не клади весь текст в одно поле. Если раздел в речи не упомянут — оставь поле пустой строкой.
Сохраняй оригинальную мед-терминологию врача без искажений.`;

const SCHEMA_RECEPTION = {
  name: 'reception_parse',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      'reception.complaints':        { type: 'string', description: 'Жалобы при поступлении' },
      'reception.disease_anamnesis': { type: 'string', description: 'Анамнез заболевания' },
      'reception.life_anamnesis':    { type: 'string', description: 'Анамнез жизни' },
      'reception.allergy_anamnesis': { type: 'string', description: 'Аллергологический анамнез' },
      'reception.objective_data':    { type: 'string', description: 'Объективные данные осмотра' },
      'reception.other':             { type: 'string', description: 'Прочее' },
      'reception.exam_info':         { type: 'string', description: 'Сведения об обследовании / план обследования' },
    },
    required: [
      'reception.complaints','reception.disease_anamnesis','reception.life_anamnesis',
      'reception.allergy_anamnesis','reception.objective_data','reception.other','reception.exam_info',
    ],
  },
};

const SYS_DIARY = `Ты — медицинский редактор. Извлеки из речи врача витальные показатели и текст дневника.
Числа приводи к числовому типу (не строке). Если показатель не упомянут — используй null.
Дневник — короткий свободный текст оценки состояния без витальных цифр (они уходят в отдельные поля).`;

const SCHEMA_DIARY = {
  name: 'diary_parse',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      'vitals.temperature':  { type: ['number', 'null'] },
      'vitals.pulse':        { type: ['number', 'null'] },
      'vitals.bp_top':       { type: ['number', 'null'] },
      'vitals.bp_bottom':    { type: ['number', 'null'] },
      'vitals.breath':       { type: ['number', 'null'] },
      'vitals.saturation':   { type: ['number', 'null'] },
      'vitals.weight':       { type: ['number', 'null'] },
      'diary.text':          { type: 'string' },
    },
    required: [
      'vitals.temperature','vitals.pulse','vitals.bp_top','vitals.bp_bottom',
      'vitals.breath','vitals.saturation','vitals.weight','diary.text',
    ],
  },
};

const SYS_CONSULT = `Ты — медицинский редактор на странице "Консультация и диагностика".
Извлеки из речи врача: триаж (1-зелёный стабильный, 2-жёлтый требует наблюдения, 3-красный экстренный, 4-чёрный терминальный),
длительность процедуры в минутах, заключение (краткий медицинский вывод). Заключение — профессиональная мед. терминология, без бытовой речи.
Если какое-то поле не упомянуто — null или пустая строка.`;

const SCHEMA_CONSULT = {
  name: 'consult_parse',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      'consult.triage':         { type: ['string', 'null'], description: '"1" зелёный, "2" жёлтый, "3" красный, "4" чёрный' },
      'consult.duration_min':   { type: ['number', 'null'] },
      'consult.medical_final':  { type: 'string', description: 'Медицинское заключение' },
    },
    required: ['consult.triage', 'consult.duration_min', 'consult.medical_final'],
  },
};

const SYS_MEDREC = `Ты — медицинский редактор. Структурируй речь врача в медицинскую запись произвольного типа.`;

const SCHEMA_MEDREC = {
  name: 'medrec_parse',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      'medrec.content': { type: 'string', description: 'Содержание записи (HTML или plain text)' },
    },
    required: ['medrec.content'],
  },
};

const SYS_DIALOG = `Ты обрабатываешь расшифровку ДИАЛОГА между ВРАЧОМ и ПАЦИЕНТОМ (или родителем ребёнка-пациента).
Правила:
1. Определи роль реплик. Врач задаёт вопросы ("что беспокоит?", "когда началось?", "аллергия есть?", "расскажите про роды"). Пациент/родитель отвечает.
2. Игнорируй реплики-болтовню: приветствия, прощания, вопросы о погоде/семье/настроении, шутки, "как дела", личные темы, просьбы повторить.
3. Из МЕДИЦИНСКИ-ЗНАЧИМЫХ реплик пациента сформируй поля первичного приёма. Сохраняй мед-терминологию врача если он переформулирует.
4. Если в диалоге не упоминается раздел — оставь его пустой строкой.
5. Текст раздела — связный клинический абзац, не стенограмма. Убирай слова-паразиты, междометия, повторы.
6. Не выдумывай. Если пациент не говорил про аллергию — в allergy_anamnesis пусто.`;

const PRESETS = {
  reception: { system: SYS_RECEPTION, schema: SCHEMA_RECEPTION },
  diary:     { system: SYS_DIARY,     schema: SCHEMA_DIARY },
  'medical-record': { system: SYS_MEDREC, schema: SCHEMA_MEDREC },
  consultation: { system: SYS_CONSULT, schema: SCHEMA_CONSULT },
  dialog:    { system: SYS_DIALOG,    schema: SCHEMA_RECEPTION },
};

import { getContextPrompt } from './context-store.js';

export async function parseDocument({ documentType, text, sendBg, settings, patientContext }) {
  const preset = PRESETS[documentType];
  if (!preset) throw new Error(`parser: неизвестный documentType "${documentType}"`);

  let systemContent = preset.system;
  if (patientContext && Object.keys(patientContext).length > 0) {
    const ctxLines = [];
    if (patientContext.name) ctxLines.push(`Пациент: ${patientContext.name}`);
    if (patientContext.birthDate) ctxLines.push(`Дата рождения: ${patientContext.birthDate}`);
    if (patientContext.age) ctxLines.push(`Возраст: ${patientContext.age}`);
    if (patientContext.sex) ctxLines.push(`Пол: ${patientContext.sex}`);
    if (patientContext.diagnosis) ctxLines.push(`Диагноз: ${patientContext.diagnosis}`);
    if (ctxLines.length) {
      systemContent += `\n\nКонтекст пациента (не диктуется врачом, используй для проверки терминологии):\n${ctxLines.join('\n')}`;
    }
  }

  try {
    const fileCtx = await getContextPrompt();
    if (fileCtx) {
      systemContent += `\n\nДополнительный контекст (шаблоны/файлы врача — перенимай стилистику и терминологию):\n${fileCtx}`;
    }
  } catch (_) { /* context-store недоступен в page — игнор */ }

  const resp = await sendBg('aq.llm.chat', {
    payload: {
      model: settings.parserModel || 'gpt-4.1',
      temperature: 0.1,
      messages: [
        { role: 'system', content: systemContent },
        { role: 'user', content: text },
      ],
      response_format: { type: 'json_schema', json_schema: preset.schema },
    },
  });
  if (!resp?.ok) throw new Error(resp?.error || 'parser failed');
  const content = resp.data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('parser: нет content в ответе');
  try { return JSON.parse(content); }
  catch (err) { throw new Error('parser: невалидный JSON: ' + err.message); }
}
