# Aqbobek AI Assistant — Project Context

## Про проект

Разрабатываем **Chrome Extension (Manifest V3)** — внешнего голосового AI-агента для врачей реабилитационного центра «Aqbobek». Проект на хакатон AIS Hack 3.0, трек HealthTech & RPA. Срок: 72 часа.

**Суть:** агент слушает врача, сам навигирует по медицинской системе Dmed (КМИС «Дамумед»), гранулярно заполняет формы по голосу, генерирует расписание процедур на 9 дней, отслеживает статусы выполнения.

Доступ к реальному API Dmed **отсутствует**. Работаем поверх локальной HTML-песочницы, собранной из реальных дампов страниц системы.

## Жёсткие ограничения (нельзя нарушать)

1. **Только Chrome Extension MV3** — никаких standalone web-приложений со встроенным чатом. Это критерий дисквалификации от жюри.
2. **Агент универсальный** — работает через DOM-парсинг, не через хардкод конкретных URL/API Dmed. Семантический слой поверх селекторов.
3. **Голос — основной интерфейс.** Клавиатура и мышь — только fallback. Врач не должен печатать.
4. **Гранулярное заполнение.** Никаких «стен текста» в одно поле. LLM структурирует диктовку в JSON, агент раскидывает по подкатегориям.

## Критерии оценки жюри (держать в голове всегда)

| Вес | Критерий | Что конкретно демонстрируем |
|---|---|---|
| 30% | RPA & Навигация | Голосовая команда → подсветка → клик → смена страницы без мыши |
| 30% | Гранулярность данных | Одна длинная диктовка → JSON → автоматическое раскидывание по 5-7 вкладкам |
| 20% | Логика расписания | 9 рабочих дней, слоты 30-40 мин, проверка доступности специалистов |
| 20% | Проактивность / UX | Агент сам предлагает следующий шаг, полный цикл без клавиатуры |

## Технический стек

| Слой | Технология | Причина |
|---|---|---|
| Расширение | Manifest V3, vanilla JS | Требование ТЗ + минимум overhead |
| Sidepanel UI | Preact + HTM (не React) | 3KB вместо 40KB, без build step |
| Голос (команды) | Web Speech API | Встроено в Chrome, zero latency |
| Голос (диктовка) | OpenAI Whisper (`whisper-1`) | Качество медтерминологии |
| LLM Router | OpenAI `gpt-4o-mini` | Быстрая классификация intent, tool-calling JSON |
| LLM Parser | OpenAI `gpt-4.1` | Structured JSON output через response_format: json_schema |
| DOM | Нативный + jQuery (уже на странице Dmed) | Kendo виджеты требуют jQuery API |
| Storage | `chrome.storage.local` | Расписание, шаблоны, state |
| Sandbox server | `python -m http.server 8080` | Простейший способ отдать HTML |

## Анализ целевой системы (Dmed)

Dmed построен на **Kendo UI + TinyMCE + jQuery + ASP.NET MVC**.

### Критично: Kendo-виджеты требуют API, а не `.value = X`

```javascript
// ❌ НЕ РАБОТАЕТ (Kendo не узнает об изменении)
document.getElementById('ntbTemperature').value = 36.6;

// ✅ РАБОТАЕТ
$("#ntbTemperature").data("kendoNumericTextBox").value(36.6);
$("#cmbMedicalForm").data("kendoComboBox").value(id);
$("#dtRegDateTime").data("kendoMaskedDateTimePicker").value(new Date());
```

### TinyMCE сидит в iframe

```javascript
// ✅ Правильный доступ к редактору
tinymce.get('tinyeditor_0').setContent("<p>текст</p>");
tinymce.get('tinyeditor_0').fire('change');  // обязательно триггерить
```

### Структура первичного приёма (страница Reception)

Левая панель = навигация по подкатегориям **одного** TinyMCE редактора. Каждый клик меняет контент редактора:

| `data-id` | Поле | onclick |
|---|---|---|
| -1 | Жалобы при поступлении | `Reception.onFieldDataChange(this, -1)` |
| -2 | Анамнез заболевания | `Reception.onFieldDataChange(this, -2)` |
| -3 | Анамнез жизни | `Reception.onFieldDataChange(this, -3)` |
| -4 | Аллергологический анамнез | `Reception.onFieldDataChange(this, -4)` |
| -5 | Объективные данные | `Reception.onFieldDataChange(this, -5)` |
| -6 | Прочее | `Reception.onFieldDataChange(this, -6)` |
| -7 | Сведения об обследовании | `Reception.onFieldDataChange(this, -7)` |

Workflow заполнения: клик по табу → setContent → fire change → клик следующий таб → повтор.

### Дневниковая запись

Реальные отдельные inputs (все `kendoNumericTextBox` кроме указанного):
- `ntbTemperature`, `ntbPulse`, `ntbTopPressure`, `ntbBottomPressure`, `ntbBreath`, `ntbSaturation`, `ntbWeight`
- `cmbResuscitationStatus` — `kendoComboBox` (состояние)
- `dtRegDateTime` — `kendoMaskedDateTimePicker`
- `tinyeditor_0` — свободный текст дневника

### Медицинская запись

- `cmbMedicalForm` — `kendoComboBox` (тип формы)
- `cmbMedicalRecordTypeMo` — `kendoComboBox` (тип записи)
- `tinyeditor_0` — содержание

## Архитектура

### Структура проекта

```
aqbobek-agent/
├── CLAUDE.md                    ← этот файл
├── manifest.json
├── extension/
│   ├── background.js            ← service worker, LLM fetch calls
│   ├── content/
│   │   ├── content.js           ← инжектится в страницу Dmed
│   │   ├── dom-adapter.js       ← абстракция над Kendo/TinyMCE
│   │   ├── semantic-map.js      ← маппинг semantic_name → selector+strategy
│   │   └── navigator.js         ← voice-навигация по вкладкам
│   ├── sidepanel/
│   │   ├── sidepanel.html
│   │   ├── sidepanel.js         ← UI: микрофон, транскрипт, подсказки
│   │   └── schedule-grid.js     ← сетка расписания
│   ├── core/
│   │   ├── voice.js             ← Web Speech API + Whisper
│   │   ├── llm-router.js        ← intent classification
│   │   ├── llm-parser.js        ← structured JSON extraction
│   │   ├── scheduler.js         ← алгоритм генерации расписания
│   │   └── state-machine.js     ← proactive suggestions
│   └── assets/
├── sandbox/
│   ├── server.py                ← простой HTTP-сервер
│   └── pages/
│       ├── reception.html       ← первичный приём (главная медкарта)
│       ├── medical-record.html  ← медицинская запись
│       └── diary.html           ← дневниковая запись
├── prompts/
│   ├── router.md                ← system prompt для Haiku
│   └── parser.md                ← system prompt для Sonnet + JSON schema
├── config/
│   └── .env.example             ← OPENAI_API_KEY (единственный провайдер)
└── README.md
```

### Key Design Patterns

**Pattern 1: Semantic DOM Map (ядро универсальности)**

`semantic-map.js` — единственный файл, который меняется при смене интерфейса системы:

```javascript
export const FIELDS = {
  'vitals.temperature': { strategy: 'kendo_numeric', id: 'ntbTemperature' },
  'vitals.pulse':       { strategy: 'kendo_numeric', id: 'ntbPulse' },
  'vitals.bp_top':      { strategy: 'kendo_numeric', id: 'ntbTopPressure' },
  'vitals.bp_bottom':   { strategy: 'kendo_numeric', id: 'ntbBottomPressure' },
  'diary.text':         { strategy: 'tinymce', id: 'tinyeditor_0' },
  'reception.complaints':        { strategy: 'tab+tinymce', tab: -1, editor: 'tinyeditor_0' },
  'reception.disease_anamnesis': { strategy: 'tab+tinymce', tab: -2, editor: 'tinyeditor_0' },
  // ...
};
```

**Pattern 2: DOM Adapter (слой над Kendo)**

```javascript
// dom-adapter.js
export async function setField(semanticName, value) {
  const config = FIELDS[semanticName];
  switch(config.strategy) {
    case 'kendo_numeric': return setKendoNumeric(config.id, value);
    case 'kendo_combo':   return setKendoCombo(config.id, value);
    case 'kendo_datetime': return setKendoDateTime(config.id, value);
    case 'tinymce':       return setTinyMCE(config.id, value);
    case 'tab+tinymce':   return setTabAndTinyMCE(config.tab, config.editor, value);
  }
}
```

**Pattern 3: Router + Parser (двухэтапный LLM)**

Экономит деньги и латентность. Router (`gpt-4o-mini`, ~300ms) определяет intent, Parser (`gpt-4.1`) дергается только для сложного парсинга с structured JSON Schema.

Intent types, которые Router выдаёт:
- `navigate` — «открой дневник», «перейди к осмотру»
- `dictate_primary_exam` — диктовка первичного осмотра
- `dictate_diary_entry` — диктовка дневниковой записи
- `generate_schedule` — генерация расписания
- `mark_procedure_complete` — отметка о выполнении
- `unknown` — переспросить

**Pattern 4: Proactive State Machine**

State tracker слушает DOM-события + таймеры:
- Все поля первичного осмотра заполнены → suggest "Сформировать расписание?"
- Открыт дневник, 3+ мин бездействия → suggest "Начать диктовку?"
- Прошёл слот по расписанию без отметки → alert "Не закрыт статус ЛФК"

## Coding Conventions

- **Язык кода:** TypeScript не нужен (overhead сборки). Чистый ES modules JavaScript.
- **Асинхронность:** только async/await, никаких `.then()`.
- **Ошибки:** все `fetch` и Kendo-операции в try/catch с логом в console + toast в sidepanel.
- **Имена:** camelCase для функций, UPPER_SNAKE для констант, kebab-case для файлов.
- **Комментарии:** русский для доменной логики (медицинская терминология), английский для технических.
- **Размер файлов:** max 300 строк. Если больше — разбить.
- **Без сторонних UI-библиотек** в sidepanel кроме Preact+HTM. Никаких Material UI, Tailwind CSS, Chakra и прочего.
- **Логирование:** префикс `[Aqbobek]` во всех console логах, чтобы фильтровать в DevTools.

## Анти-паттерны (не делать)

1. ❌ Прямое `element.value = X` на Kendo-полях — только через виджет API.
2. ❌ `setTimeout` для ожидания Kendo рендера — использовать `MutationObserver` или Kendo события.
3. ❌ Инлайн-скрипты в HTML — запрещены в MV3 CSP.
4. ❌ `eval`, `new Function` — запрещены MV3 CSP.
5. ❌ LLM-вызовы из content script — только из background (CORS + защита ключей).
6. ❌ Хранение API-ключей в manifest или коде — только `chrome.storage.local`, ввод через UI настроек.
7. ❌ Монолитные LLM-промпты на «сделай всё» — всегда Router → Parser со schema.
8. ❌ Собственная полная HTML-система вместо работы поверх чужой — жюри дисквалифицирует.
9. ❌ Регулярки для парсинга медицинских терминов — только LLM со structured output.
10. ❌ Synchronous блокировки UI во время LLM-запроса — всё через loading states.

## Phase 1 — Foundation (первые 12 часов)

Цель: доказать, что расширение может читать и заполнять Kendo-формы. Если эта фаза не работает — весь проект под угрозой.

### Task 1: Sandbox server + манифест

- Создать `sandbox/server.py` — HTTP-сервер на порту 8080, отдаёт файлы из `sandbox/pages/`.
- Создать `manifest.json` с permissions: `activeTab`, `scripting`, `storage`, `sidePanel`, host_permissions на `http://localhost:8080/*`.
- Service worker + content script + side panel — пустые заглушки, но зарегистрированы.
- Проверить: расширение загружается в Chrome, инжектится в страницы песочницы, side panel открывается.

### Task 2: Dom Adapter + Semantic Map

- Реализовать `dom-adapter.js` со всеми 5 стратегиями (kendo_numeric, kendo_combo, kendo_datetime, tinymce, tab+tinymce).
- Наполнить `semantic-map.js` полями из всех 3 HTML-страниц (не менее 20 полей).
- Реализовать getter'ы (`getField`) + setter'ы (`setField`).
- Обработать edge-case: TinyMCE не инициализирован на момент вызова (ретрай через MutationObserver).

### Task 3: Manual test button

- В side panel добавить кнопку «Fill sample data».
- При клике — вызывает `setField` для всех полей текущей страницы тестовыми данными.
- **Acceptance criterion:** все Kendo-поля и TinyMCE заполнились правильно, при нажатии «Сохранить» в форме Dmed валидация проходит.

**После Phase 1** — сверка с человеком, потом Phase 2.

## Phase 2 — Voice + LLM (часы 12-36)

- `voice.js`: Web Speech API для команд + запись через MediaRecorder для диктовки.
- `background.js`: прокси для OpenAI API (один ключ, защита в `chrome.storage.local`).
- `llm-router.js`: `gpt-4o-mini` с tool-calling для классификации intent.
- `llm-parser.js`: `gpt-4.1` с `response_format: { type: 'json_schema' }` для каждого типа документа.
- Интеграция: голос → router → если диктовка, то Whisper → Parser → domAdapter.setField() по всем ключам JSON.

## Phase 3 — Scheduling + Proactivity (часы 36-60)

- `scheduler.js`: жадный алгоритм на 9 дней, 30-мин слоты, constraint на занятость специалистов.
- `schedule-grid.js`: визуальная сетка в sidepanel.
- `state-machine.js`: триггеры для проактивных подсказок.
- Тайм-менеджмент статусов: background-таймер → уведомления перед слотами.

## Phase 4 — Polish & Demo (часы 60-72)

- 3-4 заскриптованных сценария для жюри (каждый <90 сек).
- Записать видео-демо как fallback на случай, если live-демо сбойнёт.
- README.md с инструкцией запуска за 5 минут.
- Питч-дек: проблема → решение → техническая новизна → демо.

## Справочные файлы

- `./sandbox/pages/reception.html` — файл `ДӘУРЕНҚЫЗЫ_ТОМИРИС_-_Dmed_Стационар.html` — первичный приём, главная медкарта пациента. Содержит левую навигацию по подкатегориям (тот самый критичный TinyMCE + табы).
- `./sandbox/pages/medical-record.html` — файл `Медицинская_запись_-_Dmed_Стационар7.html` — отдельная медицинская запись с выбором типа документа.
- `./sandbox/pages/diary.html` — файл `Дневниковая_запись_-_Dmed_Стационар7.html` — ежедневный дневник с витальными показателями.

Перед началом кодинга **обязательно прочитай все три HTML-файла** через `view` и составь inventory всех input/textarea/select и их Kendo `data-role`. Это основа для `semantic-map.js`.

## Вопросы, которые нужно задать перед кодингом

Если что-то в ТЗ или конвенциях неясно — **спрашивай до кодинга**, а не переделывай потом. Особенно:
- Структура schedule объекта (какие поля у процедуры, как хранить занятость специалистов).
- Формат intent JSON от Router.
- Обработка edge-case: что если TinyMCE ещё не инициализирован на момент setContent?
- Какие именно процедуры у центра «Aqbobek» (ЛФК, массаж, психолог, что ещё?).

## Стиль общения

Отвечай кратко, без воды. Diff'ы показывай. После каждой завершённой task — короткое summary (3-5 строк): что сделано, что тестировал, что следующее. Если что-то blocker — стоп и спрашивай, не изобретай.