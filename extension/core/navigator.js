// navigator.js — голосовая навигация: страницы + секции Reception.
// Экспортирует navigateTo, navigateToSection, detectCurrentPage, listAvailableTargets.
// Работает через callInPage (MAIN world) из sidepanel/pipeline.

// ── Page aliases (voice-friendly) ──────────────────────────────────────
// Ключ — нормализованная фраза из голоса, значение — page key.
const PAGE_ALIASES = {
  // reception
  'reception': 'reception',
  'приём': 'reception',
  'прием': 'reception',
  'осмотр': 'reception',
  'первичный осмотр': 'reception',
  'первичный приём': 'reception',
  'первичный прием': 'reception',
  'медкарта': 'reception',
  'карта пациента': 'reception',
  // diary
  'diary': 'diary',
  'дневник': 'diary',
  'дневниковая запись': 'diary',
  'дневниковая': 'diary',
  // medical-record
  'medical-record': 'medical-record',
  'медзапись': 'medical-record',
  'медицинская запись': 'medical-record',
  'запись': 'medical-record',
  // consultation
  'consultation': 'consultation',
  'консультация': 'consultation',
  'консультация и диагностика': 'consultation',
  'диагностика': 'consultation',
  'триаж': 'consultation',
  'emergency': 'consultation',
  // schedule
  'schedule': 'schedule',
  'расписание': 'schedule',
  'график': 'schedule',
  'процедуры': 'schedule',
  // index / главная
  'index': 'index',
  'главная': 'index',
  'домой': 'index',
};

// ── Section aliases (Reception подкатегории) ───────────────────────────
// data-id → label; aliases → data-id.
const SECTION_MAP = {
  '-1': 'Жалобы при поступлении',
  '-2': 'Анамнез заболевания',
  '-3': 'Анамнез жизни',
  '-4': 'Аллергологический анамнез',
  '-5': 'Объективные данные',
  '-6': 'Прочее',
  '-7': 'Сведения об обследовании',
};

const SECTION_ALIASES = {
  'жалобы': '-1',
  'жалобы при поступлении': '-1',
  'complaints': '-1',
  'анамнез заболевания': '-2',
  'анамнез болезни': '-2',
  'disease anamnesis': '-2',
  'анамнез жизни': '-3',
  'жизненный анамнез': '-3',
  'life anamnesis': '-3',
  'аллергия': '-4',
  'аллергологический анамнез': '-4',
  'аллергический анамнез': '-4',
  'allergy': '-4',
  'объективные данные': '-5',
  'объективные': '-5',
  'осмотр данные': '-5',
  'objective': '-5',
  'прочее': '-6',
  'other': '-6',
  'обследование': '-7',
  'сведения об обследовании': '-7',
  'exam': '-7',
};

const PAGE_URLS = {
  reception: 'reception.html',
  diary: 'diary.html',
  'medical-record': 'medical-record.html',
  consultation: 'consultation.html',
  schedule: 'schedule.html',
  index: 'index.html',
};

// ── Утилиты ────────────────────────────────────────────────────────────
function normalize(text) {
  return (text || '').toLowerCase().trim().replace(/[?!.,]/g, '').replace(/\s+/g, ' ');
}

export function resolvePageAlias(input) {
  const key = normalize(input);
  if (!key) return null;
  if (PAGE_ALIASES[key]) return PAGE_ALIASES[key];

  // Предпочитаем наиболее длинный (специфичный) алиас, чтобы «первичный приём»
  // не матчился просто «приём» с одинаковым приоритетом.
  const candidates = Object.entries(PAGE_ALIASES)
    .filter(([alias]) => key.includes(alias) || alias.includes(key))
    .sort((a, b) => b[0].length - a[0].length);
  return candidates[0]?.[1] || null;
}

export function resolveSectionAlias(input) {
  const key = normalize(input);
  if (!key) return null;
  if (SECTION_ALIASES[key]) return SECTION_ALIASES[key];
  const candidates = Object.entries(SECTION_ALIASES)
    .filter(([alias]) => key.includes(alias) || alias.includes(key))
    .sort((a, b) => b[0].length - a[0].length);
  return candidates[0]?.[1] || null;
}

// Эвристика для быстрой навигации без LLM. Возвращает { page? | section? } либо null.
// Триггерится только на короткие команды с глаголом действия или чистые алиасы —
// иначе длинная диктовка может случайно попасть как "навигация".
const ACTION_VERB = /^(пожалуйста\s+)?(открой|открыть|перейди|перейти|иди|покажи|показать|выбери|включи|запусти|открой-ка)\b/i;

export function tryFastNav(text) {
  const raw = normalize(text);
  if (!raw) return null;
  const wordCount = raw.split(' ').length;
  // Длинная фраза = точно диктовка, не команда.
  if (wordCount > 6) return null;

  const hasVerb = ACTION_VERB.test(raw);
  // Короткая фраза без глагола — допускаем только если вся фраза = точный алиас.
  if (!hasVerb) {
    if (PAGE_ALIASES[raw]) return { page: PAGE_ALIASES[raw] };
    if (SECTION_ALIASES[raw]) return { section: SECTION_ALIASES[raw] };
    return null;
  }

  const cmd = raw
    .replace(/^(пожалуйста|прошу|давай|нужно)\s+/i, '')
    .replace(/^(открой|открой-ка|открыть|перейди|перейти|иди|покажи|показать|выбери|включи|запусти)\b(\s+(в|к|на|по|во))?\s*/i, '')
    .trim();

  const section = resolveSectionAlias(cmd);
  if (section && /(жалоб|анамнез|аллерг|объективн|обследован|прочее)/i.test(raw)) {
    return { section };
  }
  const page = resolvePageAlias(cmd);
  if (page) return { page };
  return null;
}

// ── Навигация по страницам ─────────────────────────────────────────────
export async function navigateTo({ targetPage, callInPage, log }) {
  // Резолв алиасов: если передали «дневник», превратим в 'diary'
  const resolved = resolvePageAlias(targetPage) || targetPage;
  const targetFile = PAGE_URLS[resolved];
  if (!targetFile) throw new Error(`navigator: неизвестная страница "${targetPage}"`);
  log(`→ навигация: ${resolved} (${targetFile})`);

  const result = await callInPage(
    (targetFile, resolvedPage) => {
      // Подсветить элемент
      function highlight(el) {
        if (!el) return;
        el.style.transition = 'outline-color 0.6s ease, box-shadow 0.6s ease';
        el.style.outline = '3px solid #2563eb';
        el.style.boxShadow = '0 0 12px rgba(37,99,235,0.4)';
        setTimeout(() => {
          el.style.outline = '';
          el.style.boxShadow = '';
        }, 800);
      }

      // Определить текущую страницу
      const href = location.href.toLowerCase();
      const isAlreadyOnPage =
        (resolvedPage === 'reception' && (href.includes('reception') || href.includes('томирис'))) ||
        (resolvedPage === 'diary' && (href.includes('diary') || href.includes('дневник'))) ||
        (resolvedPage === 'medical-record' && (href.includes('medical-record') || href.includes('медицинская'))) ||
        (resolvedPage === 'schedule' && href.includes('schedule'));

      if (isAlreadyOnPage) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        const h = document.getElementById('header') || document.querySelector('.header');
        highlight(h);
        return { method: 'already', page: resolvedPage };
      }

      // Попробовать найти ссылку в хедере/навигации
      const selectors = [
        `a[href*="${targetFile}"]`,
        `nav a[href*="${targetFile}"]`,
        `.header a[href*="${targetFile}"]`,
        `#header a[href*="${targetFile}"]`,
      ];
      for (const sel of selectors) {
        const link = document.querySelector(sel);
        if (link) {
          highlight(link);
          setTimeout(() => link.click(), 200);
          return { method: 'click', href: link.href };
        }
      }

      // Fallback: URL redirect (sandbox)
      const url = new URL(location.href);
      const parts = url.pathname.split('/');
      parts[parts.length - 1] = targetFile;
      url.pathname = parts.join('/');
      location.assign(url.toString());
      return { method: 'assign', href: url.toString() };
    },
    [targetFile, resolved],
  );

  log(`✓ navigate result:`, result);
  return result;
}

// ── Навигация по секциям Reception ─────────────────────────────────────
export async function navigateToSection({ targetSection, callInPage, log }) {
  const dataId = resolveSectionAlias(targetSection) || targetSection;
  const label = SECTION_MAP[dataId];
  if (!label && !dataId) throw new Error(`navigator: неизвестная секция "${targetSection}"`);
  log(`→ секция: ${label || targetSection} (data-id=${dataId})`);

  const result = await callInPage(
    (dataId, label) => {
      const tab = document.querySelector(`[data-id="${dataId}"]`);
      if (!tab) return { ok: false, error: `секция data-id=${dataId} не найдена на странице` };

      // Подсветка + клик
      tab.style.transition = 'outline-color 0.6s ease, background-color 0.6s ease';
      tab.style.outline = '3px solid #2563eb';
      tab.style.backgroundColor = 'rgba(37,99,235,0.1)';
      tab.scrollIntoView({ behavior: 'smooth', block: 'center' });
      tab.click();

      setTimeout(() => {
        tab.style.outline = '';
        tab.style.backgroundColor = '';
      }, 800);

      return { ok: true, section: dataId, label: label || tab.textContent?.trim() };
    },
    [dataId, label],
  );

  log(`✓ section result:`, result);
  return result;
}

// ── Выбор пациента по имени ─────────────────────────────────────────────
export async function selectPatientByName({ hint, callInPage, log }) {
  if (!hint || !hint.trim()) {
    log('Имя пациента не указано');
    return { ok: false, error: 'empty hint' };
  }
  log(`→ ищу пациента по фразе: «${hint}»`);
  const result = await callInPage(
    (hint) => {
      // Нормализация: ё→е, казахские буквы → русские эквиваленты (Web Speech ru-RU часто теряет их).
      const KZ_MAP = { 'ә': 'а', 'ғ': 'г', 'қ': 'к', 'ң': 'н', 'ө': 'о', 'ұ': 'у', 'ү': 'у', 'һ': 'х', 'і': 'и', 'ё': 'е' };
      const norm = (s) => (s || '').toLowerCase()
        .replace(/[әғқңөұүһіё]/g, (c) => KZ_MAP[c] || c)
        .replace(/[^a-zа-я\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const hintN = norm(hint);
      const words = hintN.split(/\s+/).filter((w) => w.length >= 3);
      if (!window.MOCK_PATIENTS || typeof window.setActivePatient !== 'function') {
        return { ok: false, error: 'список пациентов недоступен — откройте «Главная»' };
      }
      // 1) точное вхождение всей фразы; 2) любое слово ≥3 символов
      const candidates = window.MOCK_PATIENTS
        .map((p) => {
          const n = norm(p.name);
          let score = 0;
          if (n.includes(hintN)) score += 10;
          for (const w of words) if (n.includes(w)) score += 3;
          return { p, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);
      if (!candidates.length) {
        return { ok: false, error: `пациент «${hint}» не найден среди ${window.MOCK_PATIENTS.length}` };
      }
      const chosen = candidates[0].p;
      window.setActivePatient(chosen.id);
      window.renderPatientCard?.();

      // Подсветка строки в списке пациентов (если на index.html)
      const rows = document.querySelectorAll('#patientList > div');
      rows.forEach((r) => {
        if (r.textContent.includes(chosen.name)) {
          r.style.transition = 'outline 0.6s ease, box-shadow 0.6s ease';
          r.style.outline = '3px solid #2563eb';
          r.style.boxShadow = '0 0 14px rgba(37,99,235,0.45)';
          r.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => { r.style.outline = ''; r.style.boxShadow = ''; }, 1200);
        }
      });
      // Обновить список в renderPatientList (если объявлен)
      try { window.renderPatientList?.(); } catch (_) { }

      return { ok: true, id: chosen.id, name: chosen.name };
    },
    [hint],
  );
  if (result?.ok) log(`✓ пациент выбран: ${result.name}`);
  else log(`✗ ${result?.error || 'не удалось выбрать пациента'}`);
  return result;
}

// ── Определение текущей страницы ───────────────────────────────────────
export function detectCurrentPageFromUrl(href) {
  const url = (href || '').toLowerCase();
  if (url.includes('diary') || url.includes('дневник')) return 'diary';
  if (url.includes('medical-record') || url.includes('медицинская')) return 'medical-record';
  if (url.includes('reception') || url.includes('томирис') || url.includes('стационар.html')) return 'reception';
  if (url.includes('consultation') || url.includes('консультация')) return 'consultation';
  if (url.includes('schedule')) return 'schedule';
  return 'unknown';
}

// ── Список доступных целей для подсказок ───────────────────────────────
export function listAvailableTargets() {
  const pages = Object.keys(PAGE_URLS).map((key) => ({
    type: 'page',
    key,
    aliases: Object.entries(PAGE_ALIASES)
      .filter(([, v]) => v === key)
      .map(([k]) => k),
  }));
  const sections = Object.entries(SECTION_MAP).map(([dataId, label]) => ({
    type: 'section',
    dataId,
    label,
    aliases: Object.entries(SECTION_ALIASES)
      .filter(([, v]) => v === dataId)
      .map(([k]) => k),
  }));
  return { pages, sections };
}
