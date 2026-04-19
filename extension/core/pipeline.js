// pipeline.js — оркестратор: текст → router → action.
// Экспортирует onVoiceResult, вызываемый из voice.js после транскрипции/Web Speech.

import { classifyIntent } from './llm-router.js';
import { parseDocument } from './llm-parser.js';
import { navigateTo, navigateToSection, selectPatientByName, tryFastNav } from './navigator.js';
import { buildSchedule, applySchedule } from './scheduler.js';

const INTENT_TO_DOCTYPE = {
  dictate_primary_exam: 'reception',
  dictate_diary_entry: 'diary',
  dictate_medical_record: 'medical-record',
  dictate_consultation: 'consultation',
};

function stage(name, detail) {
  try { window.__aqSetStage?.(name, detail); } catch (_) { /* sidepanel only */ }
}

export async function onVoiceResult({ mode, text, sendBg, callInPage, log, showPreview, fillFromContext, saveDocuments, startDialog }) {
  if (!text || !text.trim()) { log('Пустой запрос — не понял что сказано'); stage('error', 'пустой текст'); return; }

  // 0. Fast-path: короткая команда навигации — без обращения к LLM (скорость + детерминизм).
  const fast = tryFastNav(text);
  if (fast) {
    stage('navigating', fast.page || fast.section);
    try {
      if (fast.section) await navigateToSection({ targetSection: fast.section, callInPage, log });
      else await navigateTo({ targetPage: fast.page, callInPage, log });
      stage('done', fast.page || fast.section);
    } catch (err) { log('Ошибка навигации:', err.message); stage('error', err.message); }
    return;
  }

  const settingsResp = await sendBg('aq.settings.get');
  if (!settingsResp?.ok) { log('Настройки недоступны'); stage('error', 'нет настроек'); return; }
  const settings = settingsResp.settings;
  if (!settings.openaiApiKey) {
    log('Сначала задайте OpenAI API-ключ во вкладке «Настройки»');
    stage('error', 'API-ключ не задан');
    return;
  }

  const preview = showPreview || (async () => true);

  // 1. Router → intent
  stage('routing', 'что сделать?');
  let intent;
  try { intent = await classifyIntent({ text, sendBg, settings }); }
  catch (err) { log('Не смог определить намерение:', err.message); stage('error', err.message); return; }
  log('Намерение:', intent.intent, intent.target_page ? `→ ${intent.target_page}` : '', intent.target_section ? `(раздел ${intent.target_section})` : '');

  switch (intent.intent) {
    case 'navigate':
      if (!intent.target_page) { log('Не понял, какую страницу открыть'); stage('error', 'нет target_page'); return; }
      // Если упомянут пациент — сначала выбираем его, потом переходим.
      if (intent.patient_name_hint) {
        stage('navigating', `выбор пациента ${intent.patient_name_hint}`);
        const sel = await selectPatientByName({ hint: intent.patient_name_hint, callInPage, log });
        if (!sel?.ok) { stage('error', sel?.error || 'пациент не выбран'); /* всё равно попробуем перейти */ }
        await new Promise((r) => setTimeout(r, 400));
      }
      stage('navigating', intent.target_page);
      try { await navigateTo({ targetPage: intent.target_page, callInPage, log }); stage('done', intent.target_page); }
      catch (err) { log('Ошибка перехода:', err.message); stage('error', err.message); }
      return;

    case 'select_patient': {
      const hint = intent.patient_name_hint || intent.target_section || '';
      stage('navigating', 'выбор пациента');
      const sel = await selectPatientByName({ hint, callInPage, log });
      if (sel?.ok) stage('done', sel.name);
      else stage('error', sel?.error || 'пациент не выбран');
      return;
    }

    case 'navigate_section':
      if (!intent.target_section) { log('Не понял, какой раздел открыть'); stage('error', 'нет target_section'); return; }
      stage('navigating', intent.target_section);
      try { await navigateToSection({ targetSection: intent.target_section, callInPage, log }); stage('done', intent.target_section); }
      catch (err) { log('Ошибка раздела:', err.message); stage('error', err.message); }
      return;

    case 'dictate_primary_exam':
    case 'dictate_diary_entry':
    case 'dictate_medical_record':
    case 'dictate_consultation': {
      const docType = INTENT_TO_DOCTYPE[intent.intent];
      stage('parsing', docType);
      log(`Структурирую диктовку (${docType})…`);
      const patientContext = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
      let fields;
      try { fields = await parseDocument({ documentType: docType, text, sendBg, settings, patientContext }); }
      catch (err) { log('Парсер упал:', err.message); stage('error', err.message); return; }
      await applyWithPreview({ fields, meta: { intent: intent.intent, docType, patient: patientContext.name }, preview, callInPage, log });
      return;
    }

    case 'fill_vitals': {
      stage('parsing', 'витальные');
      log('Извлекаю витальные показатели…');
      const patientContext = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
      let fields;
      try { fields = await parseDocument({ documentType: 'diary', text, sendBg, settings, patientContext }); }
      catch (err) { log('Парсер упал:', err.message); stage('error', err.message); return; }
      const vitalsOnly = Object.fromEntries(Object.entries(fields).filter(([k]) => k.startsWith('vitals.')));
      await applyWithPreview({ fields: vitalsOnly, meta: { intent: intent.intent, docType: 'vitals', patient: patientContext.name }, preview, callInPage, log });
      return;
    }

    case 'mark_procedure_complete': {
      const hint = (intent.procedure_hint || '').toLowerCase();
      const note = intent.note || '';
      stage('applying', 'отметка процедуры');
      const res = await callInPage(
        (hint, note) => {
          const schedule = window.AqbobekSchedule;
          if (!schedule) return { error: 'страница расписания не открыта' };
          const slots = schedule.list();
          const match = slots.find((s) => !s.done && (hint === '' || (s.title || '').toLowerCase().includes(hint)));
          if (!match) return { error: 'не найдена открытая процедура' };
          schedule.markDone(match.key);
          return { ok: true, key: match.key, title: match.title };
        },
        [hint, note],
      );
      if (res?.ok) { log(`Процедура отмечена: ${res.title}`); stage('done'); }
      else { log('Не нашёл процедуру:', res?.error); stage('error', res?.error); }
      return;
    }

    case 'fill_from_context': {
      if (!fillFromContext) { log('Заполнение из контекста недоступно в этом режиме'); stage('error', 'no handler'); return; }
      const scope = intent.context_scope || 'current';
      const pages = Array.isArray(intent.context_pages) ? intent.context_pages : undefined;
      const patientHint = intent.patient_name_hint || '';
      stage('parsing', scope === 'all' ? 'все документы' : 'текущий документ');
      try { await fillFromContext({ scope, pages, patientHint }); }
      catch (err) { log('Ошибка заполнения из контекста:', err.message); stage('error', err.message); }
      return;
    }

    case 'save_document': {
      if (!saveDocuments) { log('Сохранение недоступно в этом режиме'); stage('error', 'no handler'); return; }
      const scope = intent.save_scope || 'current';
      const pages = Array.isArray(intent.context_pages) ? intent.context_pages : undefined;
      const patientHint = intent.patient_name_hint || '';
      stage('applying', scope === 'all' ? 'все документы' : 'сохранение');
      try { await saveDocuments({ scope, pages, patientHint }); }
      catch (err) { log('Ошибка сохранения:', err.message); stage('error', err.message); }
      return;
    }

    case 'dialog_capture': {
      if (!startDialog) { log('Режим диалога недоступен'); stage('error', 'no handler'); return; }
      const patientHint = intent.patient_name_hint || '';
      try { await startDialog({ patientHint }); }
      catch (err) { log('Ошибка диалога:', err.message); stage('error', err.message); }
      return;
    }

    case 'generate_schedule': {
      stage('scheduling', 'читаю справочники');
      log('Строю расписание на 9 дней…');
      const data = await callInPage(() => {
        if (!window.AqbobekSchedule) return { error: 'страница расписания не открыта' };
        return {
          ok: true,
          procedures: window.MOCK_PROCEDURES || [],
          specialists: window.MOCK_SPECIALISTS || [],
          existing: window.AqbobekSchedule.list(),
        };
      });
      if (!data?.ok) { log('Откройте вкладку «Расписание» и повторите'); stage('error', data?.error); return; }
      const slots = buildSchedule({
        procedures: data.procedures,
        specialists: data.specialists,
        existingSlots: data.existing,
      });
      log(`Составил ${slots.length} слотов — проверьте и подтвердите.`);
      stage('preview');
      const confirmed = await preview({
        fields: Object.fromEntries(slots.slice(0, 10).map((s) => [`${s.dayIso} ${s.time}`, `${s.title} — ${s.specialist}`])),
        meta: { docType: 'расписание', intent: intent.intent, note: slots.length > 10 ? `+${slots.length - 10} ещё` : '' },
      });
      if (!confirmed) { log('Отменено врачом'); stage('cancelled'); return; }
      stage('applying', 'записываю слоты');
      await applySchedule({ slots, callInPage, log });
      stage('done', `${slots.length} слотов`);
      return;
    }

    case 'unknown':
    default:
      log('Не понял запрос — попробуйте переформулировать.');
      stage('error', 'не распознано');
      return;
  }
}

async function applyWithPreview({ fields, meta, preview, callInPage, log }) {
  const nonEmpty = Object.fromEntries(
    Object.entries(fields).filter(([_, v]) => v !== null && v !== undefined && String(v).trim() !== ''),
  );
  if (Object.keys(nonEmpty).length === 0) {
    log('Парсер не нашёл полей для заполнения. Попробуйте продиктовать подробнее.');
    stage('error', 'пустой результат');
    return;
  }

  stage('preview', `${Object.keys(nonEmpty).length} полей`);
  const confirmed = await preview({ fields: nonEmpty, meta });
  if (!confirmed) { log('Отменено врачом'); stage('cancelled'); return; }

  stage('applying', `${Object.keys(nonEmpty).length} полей`);
  const result = await callInPage(
    async (data) => {
      if (!window.Aqbobek?.setMany) return { error: 'Aqbobek.setMany не загружен' };
      return await window.Aqbobek.setMany(data);
    },
    [nonEmpty],
  );
  const okCount = Object.values(result || {}).filter((r) => r?.ok).length;
  const errCount = Object.values(result || {}).filter((r) => r && !r.ok).length;
  log(`Заполнено: ${okCount}${errCount ? `, ошибок: ${errCount}` : ''}`);
  stage(errCount ? 'error' : 'done', errCount ? `${errCount} ошибок` : `${okCount} полей`);
}
