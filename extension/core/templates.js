// templates.js — умные пресеты по диагнозу (Модуль 5 ТЗ).
// Использует загруженные врачом файлы (шаблоны старых историй) + диагноз пациента
// для генерации JSON-шаблона первичного приёма в стилистике врача.

import { getContextPrompt } from './context-store.js';

const SCHEMA = {
  name: 'template_suggestion',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      'reception.complaints':        { type: 'string' },
      'reception.disease_anamnesis': { type: 'string' },
      'reception.life_anamnesis':    { type: 'string' },
      'reception.allergy_anamnesis': { type: 'string' },
      'reception.objective_data':    { type: 'string' },
      'reception.other':             { type: 'string' },
      'reception.exam_info':         { type: 'string' },
    },
    required: [
      'reception.complaints', 'reception.disease_anamnesis', 'reception.life_anamnesis',
      'reception.allergy_anamnesis', 'reception.objective_data', 'reception.other', 'reception.exam_info',
    ],
  },
};

const FIELD_GUIDE = `СТРОГО раскладывай содержимое по полям согласно правилам ниже. НЕ сдвигай разделы. НЕ копируй порядок из чужого PDF — используй наши поля:

• reception.complaints — ТОЛЬКО жалобы пациента/родителей (боль, ограничение движения, задержка развития, речь, судороги и т.д.). Сюда НЕ идут обследования и анамнез.
• reception.disease_anamnesis — история НАСТОЯЩЕГО заболевания: когда началось, как развивалось, предыдущее лечение, курсы реабилитации.
• reception.life_anamnesis — жизнь ДО болезни: беременность/роды матери, развитие по возрасту, прививки, перенесённые болезни, травмы, наследственность.
• reception.allergy_anamnesis — аллергии на лекарства, пищу, бытовые. Если нет — "Аллергологический анамнез не отягощён".
• reception.objective_data — объективный статус: общее состояние, сознание, кожа, мышечный тонус, ROM, контрактуры, походка, речь, когнитив, органы и системы. Плюс шкалы: Морзе (0-125), ВАШ (0-10), Хампти-Дампти (7-23), реабилитационный потенциал (низкий/средний/высокий), ШРМ (0-6).
• reception.other — прочее: социальный анамнез, бытовые условия, противопоказания, особые отметки.
• reception.exam_info — проведённые/назначенные обследования: ОАК, ОАМ, биохимия, ЭКГ, МРТ/КТ/ЭЭГ, консультации специалистов с ИХ ролью (а не диагнозом).

ПРИОРИТЕТ ЧИСЕЛ И ФАКТОВ (КРИТИЧНО):
1) Если в загруженных файлах врача есть КОНКРЕТНЫЕ числа (шкалы, антропометрия, ЧСС/АД/Sat, вес, рост, даты) — используй ИХ. Это реальные данные пациента.
2) Если в файлах есть плейсхолдеры "____" или пустые поля — НЕ копируй плейсхолдер. Заменяй реалистичным draft под диагноз и помечай суффиксом " (ориентировочно)".
3) Если чисел в файлах нет вообще — подставь реалистичные под диагноз с суффиксом " (ориентировочно)".

Реалистичные defaults для ребёнка с ДЦП (только если нет реальных): Морзе 45-70, ВАШ 0-2, Хампти-Дампти 12-16, потенциал средний, ШРМ 2-3, Ашворт 2-3 в нижних конечностях.

Маркер "(ориентировочно)" — обязательно после каждого выдуманного числа. Реальные числа из файлов — БЕЗ маркера.

Формат значений — plain text с переносами \\n. НЕ HTML.`;

export async function suggestTemplate({ patientContext, sendBg, settings, log }) {
  let system = `Ты — медицинский редактор реабилитационного центра. Генерируешь черновик первичного приёма для врача-невролога/реабилитолога.
Используй профессиональную медицинскую терминологию. Опирайся на загруженные шаблоны врача (если есть) — перенимай стилистику, но НЕ порядок разделов.

${FIELD_GUIDE}`;

  const lines = [];
  if (patientContext?.name) lines.push(`Пациент: ${patientContext.name}`);
  if (patientContext?.age) lines.push(`Возраст: ${patientContext.age}`);
  if (patientContext?.sex) lines.push(`Пол: ${patientContext.sex}`);
  if (patientContext?.diagnosis) lines.push(`Диагноз: ${patientContext.diagnosis}`);
  if (lines.length) {
    system += `\n\nПациент:\n${lines.join('\n')}`;
  } else {
    system += `\n\nПациент: данные не прочитаны со страницы. Ориентируйся на типичного пациента центра «Aqbobek» — ребёнок 6-14 лет с ДЦП (спастическая диплегия/гемипарез), задержка речевого и моторного развития.`;
  }

  try {
    const files = await getContextPrompt();
    if (files) {
      system += `\n\nЗагруженные шаблоны врача (СТРУКТУРУ полей бери из инструкции выше, а не из этих файлов — оттуда только стилистика и типичные формулировки):\n${files}`;
      log?.(`⊢ файл-контекст: ${files.length} симв.`);
    } else {
      log?.('⊢ файл-контекст: пусто (нет файлов или выключен)');
    }
  } catch (err) { log?.('⊢ файл-контекст error:', err.message); }

  const resp = await sendBg('aq.llm.chat', {
    payload: {
      model: settings.parserModel || 'gpt-4.1',
      temperature: 0.3,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: 'Сгенерируй черновик первичного приёма под этого пациента. Подставь конкретные числа в шкалы.' },
      ],
      response_format: { type: 'json_schema', json_schema: SCHEMA },
    },
  });
  if (!resp?.ok) throw new Error(resp?.error || 'template failed');
  const content = resp.data?.choices?.[0]?.message?.content;
  if (!content) throw new Error('template: пустой ответ');
  return JSON.parse(content);
}
