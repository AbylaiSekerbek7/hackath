// state-machine.js — проактивные подсказки (Модуль 1 ТЗ: "ИИ ведёт врача").
// Опрашивает активную вкладку раз в N сек, применяет правила,
// при срабатывании — вызывает onSuggest(text, action).
//
// Правила (MVP):
//   R1: reception — все 7 табов заполнены → "Сгенерировать расписание?"
//   R2: diary — страница открыта + нет активности 3 мин → "Начать диктовку дневника?"
//   R3: schedule — есть слоты в прошлом без отметки → "Есть незакрытая процедура"

const POLL_MS = 20_000;
const IDLE_MS = 3 * 60_000;

export function startStateMachine({ callInPage, onSuggest, log }) {
  let lastActivityTs = Date.now();
  let lastSuggestionKey = ''; // чтобы не дублировать одну и ту же подсказку

  async function tick() {
    try {
      // Проверяем активный таб — state-machine работает только на наших страницах
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = tab?.url || '';
      if (!url.startsWith('http://localhost:8080/') && !url.includes('.dmed.kz/')) return;

      const snap = await callInPage(async () => {
        const out = { href: location.href, page: location.pathname.split('/').pop() || '' };
        if (window.Aqbobek?.getMany && window.Aqbobek?.getApplicableFields) {
          const applicable = window.Aqbobek.getApplicableFields();
          out.applicable = applicable;
          out.values = await window.Aqbobek.getMany(applicable);
        }
        if (window.AqbobekSchedule) {
          out.schedule = window.AqbobekSchedule.list();
        }
        return out;
      });
      if (!snap) return;
      const sug = evaluate(snap, Date.now() - lastActivityTs);
      if (sug && sug.key !== lastSuggestionKey) {
        lastSuggestionKey = sug.key;
        onSuggest(sug);
      } else if (!sug) {
        lastSuggestionKey = '';
      }
    } catch (err) {
      // Молчаливо игнорим — обычно это просто неподдерживаемый таб
      if (!err.message?.includes('Cannot access')) log?.('state-machine tick error:', err.message);
    }
  }

  function evaluate(snap, idleMs) {
    const page = snap.page || '';

    // R1: reception — все 7 тематических полей заполнены
    if (page.includes('reception') && snap.values) {
      const keys = [
        'reception.complaints', 'reception.disease_anamnesis', 'reception.life_anamnesis',
        'reception.allergy_anamnesis', 'reception.objective_data', 'reception.other', 'reception.exam_info',
      ];
      const filled = keys.filter((k) => {
        const v = snap.values[k];
        return v && String(v).trim().length > 5;
      }).length;
      if (filled >= 6) {
        return {
          key: 'r1_schedule',
          text: `Первичный приём почти готов (${filled}/7). Сгенерировать расписание процедур?`,
          action: { type: 'generate_schedule' },
        };
      }
    }

    // R2: diary page idle
    if (page.includes('diary') && idleMs > IDLE_MS) {
      const hasContent = snap.values && Object.values(snap.values).some((v) => v && String(v).trim().length > 3);
      if (!hasContent) {
        return {
          key: 'r2_diary_idle',
          text: 'Дневник пустой. Начать голосовую диктовку?',
          action: { type: 'start_dictation' },
        };
      }
    }

    // R3: schedule — прошедшие слоты без done
    if (snap.schedule) {
      const now = new Date();
      const overdue = snap.schedule.filter((s) => {
        if (s.done) return false;
        const [dayIso, time] = s.key.split('|');
        const [h, m] = time.split(':').map(Number);
        const dt = new Date(dayIso);
        dt.setHours(h, m);
        return dt < now;
      });
      if (overdue.length > 0) {
        return {
          key: `r3_overdue_${overdue.length}`,
          text: `Есть ${overdue.length} незакрытых процедур. Открыть расписание?`,
          action: { type: 'open_schedule' },
        };
      }
    }

    return null;
  }

  const iv = setInterval(tick, POLL_MS);
  tick(); // сразу первый прогон

  return {
    stop: () => clearInterval(iv),
    resetActivity: () => { lastActivityTs = Date.now(); },
  };
}
