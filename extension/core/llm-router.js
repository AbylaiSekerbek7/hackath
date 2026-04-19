// llm-router.js — классификация намерения врача через gpt-4o-mini + tool calling.
// Вход: текст команды/диктовки. Выход: { intent, slots }.

const SYSTEM = `Ты — AI-роутер для медицинского ассистента Aqbobek, работающего поверх системы Dmed в реабилитационном центре.
Твоя задача — определить НАМЕРЕНИЕ (intent) врача и извлечь ключевые слоты. ВСЕГДА вызывай функцию classify_intent.

Страницы системы:
• reception — "Первичный приём", "первичный осмотр", "медкарта", "карта пациента" (главная медкарта, 7 подкатегорий).
• diary — "Дневник", "Дневниковая запись" (витальные показатели).
• medical-record — "Медзапись", "Медицинская запись" (отдельный документ).
• consultation — "Консультация", "Консультация и диагностика" (триаж + заключение).
• schedule — "Расписание", "График процедур".
• index — "Главная".

ВАЖНО: "первичный приём" / "первичный осмотр" — это ВСЕГДА target_page="reception", НЕ consultation. Слово "приём" в контексте Aqbobek = reception (медкарта), а "консультация" = consultation (триаж).

ПРИОРИТЕТ ГЛАГОЛОВ (НЕ перепутай):
• "открой / перейди / покажи / выбери / иди" → navigate или navigate_section или select_patient. НИКОГДА НЕ fill_from_context.
• "заполни / подставь / возьми из / внеси из" → fill_from_context (ТОЛЬКО при явном глаголе заполнения).
• Слово "все / всё" САМО ПО СЕБЕ не означает fill_from_context. Только в паре с "заполни".
• Фраза типа "открой первичный приём все" — это navigate (target_page=reception), "все" — речевой шум.

ПАЦИЕНТ:
• Если врач упоминает имя пациента ("для пациента Арлан", "открой Арлана", "пациент Абдирахманов", "выбери Томирис") — ВСЕГДА заполняй patient_name_hint именем/фамилией (только имя собственное, без слов «пациент», «для»).
• Если фраза ТОЛЬКО про выбор пациента без страницы ("выбери пациента Арлан", "открой пациента Томирис") → intent=select_patient.
• Если фраза про пациента + страницу ("открой первичный приём для пациента Арлан") → intent=navigate, target_page=reception, patient_name_hint="Арлан". Навигация + выбор пациента работают вместе.

Различай:
• navigate — переход на страницу. Может идти вместе с patient_name_hint.
• navigate_section — переключение РАЗДЕЛА внутри первичного приёма ("перейди к жалобам", "открой анамнез жизни", "аллергия", "объективные данные").
• select_patient — только выбор пациента, страница не упомянута.
• dictate_* — длинный текст врача с мед-терминологией для заполнения документа.
• generate_schedule — построить расписание процедур.
• mark_procedure_complete — отметить процедуру ("ЛФК сделали", "массаж выполнен").
• fill_vitals — числовые витальные показатели в одной фразе.
• fill_from_context — ТОЛЬКО при явном глаголе "заполни/подставь из контекста/файла/шаблона". Если врач перечисляет страницы или говорит "все документы/все поля" ВМЕСТЕ с глаголом заполнения — context_scope="all", иначе "current".
• save_document — врач просит сохранить документ. Триггеры: "сохрани", "сохранить", "запиши", "зафиксируй". "Сохрани первичный приём" → save_scope="current" с context_pages=["reception"]. "Сохрани все" / "сохрани все документы" → save_scope="all". "Сохрани дневник для пациента Арлан" → save_scope="current", context_pages=["diary"], patient_name_hint="Арлан".
• dialog_capture — врач просит начать запись ДИАЛОГА с пациентом. Триггеры: "запиши диалог", "начни диалог", "слушай разговор", "записать разговор с пациентом", "режим интервью". Опционально patient_name_hint.
• unknown — непонятно.`;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'classify_intent',
      description: 'Классифицирует намерение врача и извлекает слоты.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          intent: {
            type: 'string',
            enum: [
              'navigate',
              'navigate_section',
              'select_patient',
              'dictate_primary_exam',
              'dictate_diary_entry',
              'dictate_medical_record',
              'dictate_consultation',
              'generate_schedule',
              'mark_procedure_complete',
              'fill_vitals',
              'fill_from_context',
              'save_document',
              'dialog_capture',
              'unknown',
            ],
            description: 'Тип намерения. dictate_consultation — диктовка триажа/заключения/назначения услуги на странице Консультация. fill_from_context — подставить данные из загруженных файлов/контекста.',
          },
          target_page: {
            type: 'string',
            enum: ['reception', 'diary', 'medical-record', 'consultation', 'schedule', 'index', ''],
            description: 'Для navigate: какую страницу открыть. Пусто если не navigate.',
          },
          target_section: {
            type: 'string',
            description: 'Для navigate_section: название раздела (жалобы, анамнез заболевания, анамнез жизни, аллергия, объективные данные, прочее, обследование). Пусто если не navigate_section.',
          },
          procedure_hint: {
            type: 'string',
            description: 'Для mark_procedure_complete: название процедуры (например "ЛФК", "массаж").',
          },
          note: {
            type: 'string',
            description: 'Для mark_procedure_complete: короткий результат процедуры (если есть).',
          },
          context_scope: {
            type: 'string',
            enum: ['current', 'all', ''],
            description: 'Для fill_from_context: "all" если врач хочет заполнить несколько страниц/все поля, "current" — только текущую. Пусто если не fill_from_context.',
          },
          context_pages: {
            type: 'array',
            items: { type: 'string', enum: ['reception', 'diary', 'medical-record', 'consultation', 'schedule'] },
            description: 'Для fill_from_context / save_document: явный список страниц, если врач их перечислил. Пусто если не указано.',
          },
          save_scope: {
            type: 'string',
            enum: ['current', 'all', ''],
            description: 'Для save_document: "all" = сохранить все документы подряд, "current" = конкретные (из context_pages) или текущая страница.',
          },
          patient_name_hint: {
            type: 'string',
            description: 'Имя или фамилия пациента, если врач его упомянул. Только имя собственное без слов «пациент», «для», «открой». Работает с navigate и select_patient.',
          },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
        },
        required: ['intent', 'confidence'],
      },
    },
  },
];

export async function classifyIntent({ text, sendBg, settings }) {
  const resp = await sendBg('aq.llm.chat', {
    payload: {
      model: settings.routerModel || 'gpt-4o-mini',
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: text },
      ],
      tools: TOOLS,
      tool_choice: { type: 'function', function: { name: 'classify_intent' } },
    },
  });
  if (!resp?.ok) throw new Error(resp?.error || 'router failed');
  const tc = resp.data?.choices?.[0]?.message?.tool_calls?.[0];
  if (!tc) throw new Error('router: нет tool_call в ответе');
  try { return JSON.parse(tc.function.arguments); }
  catch (err) { throw new Error('router: невалидный JSON в tool call: ' + err.message); }
}
