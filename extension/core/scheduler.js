// scheduler.js — жадный планировщик процедур на 9 рабочих дней (Модуль 3 ТЗ).
// Учёт:
//  - слоты по 30 минут, рабочие часы 9:00-18:00, будни
//  - один специалист не может быть в 2х слотах одновременно (глобальный busy-set)
//  - prescription: сколько раз в курс нужна каждая процедура
//  - preferredTimes: предпочтительные часы (опционально)

const SLOT_MINUTES = 30;
const WORKING_START_HOUR = 9;
const WORKING_END_HOUR = 18;
const DAYS = 9;

export const DEFAULT_PRESCRIPTION = [
  { procedureId: 101, count: 9,  label: 'ЛФК индивидуальный' },       // ежедневно
  { procedureId: 102, count: 5,  label: 'Массаж общий' },
  { procedureId: 103, count: 3,  label: 'Сеанс психолога' },
  { procedureId: 104, count: 5,  label: 'Физиопроцедура' },
  { procedureId: 105, count: 3,  label: 'Занятие с логопедом' },
];

function workdays(n, startDate = new Date()) {
  const out = [];
  const d = new Date(startDate);
  d.setHours(0, 0, 0, 0);
  while (out.length < n) {
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) out.push(new Date(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function slotTimes() {
  const out = [];
  for (let h = WORKING_START_HOUR; h < WORKING_END_HOUR; h++) {
    out.push(`${String(h).padStart(2, '0')}:00`);
    out.push(`${String(h).padStart(2, '0')}:30`);
  }
  return out;
}

// procedures: [{ID, Name, Duration, SpecialistID}]
// specialists: [{ID, Name, Post}]
// prescription: [{procedureId, count}]
// existingSlots: [{key: "YYYY-MM-DD|HH:MM", specialistId}] — для учёта занятости
export function buildSchedule({ procedures, specialists, prescription = DEFAULT_PRESCRIPTION, existingSlots = [] }) {
  const days = workdays(DAYS);
  const times = slotTimes();

  // specialist busy map: "YYYY-MM-DD|HH:MM|specId" → true
  const specBusy = new Set();
  // patient busy map: "YYYY-MM-DD|HH:MM" → true (пациент не может быть на 2х процедурах)
  const patientBusy = new Set();

  existingSlots.forEach((s) => {
    if (s.specialistId) specBusy.add(`${s.key}|${s.specialistId}`);
    patientBusy.add(s.key);
  });

  const assigned = []; // {key, dayIso, time, procedureId, specialistId, title, specialist}

  for (const item of prescription) {
    const proc = procedures.find((p) => p.ID === item.procedureId);
    if (!proc) continue;
    const spec = specialists.find((s) => s.ID === proc.SpecialistID);
    if (!spec) continue;
    let placed = 0;
    outer:
    for (const d of days) {
      const dayIso = d.toISOString().slice(0, 10);
      // одно назначение этой процедуры в день максимум
      let todayDone = false;
      for (const t of times) {
        if (todayDone) break;
        const key = `${dayIso}|${t}`;
        if (patientBusy.has(key)) continue;
        if (specBusy.has(`${key}|${spec.ID}`)) continue;
        assigned.push({ key, dayIso, time: t, procedureId: proc.ID, specialistId: spec.ID, title: proc.Name, specialist: spec.Name });
        patientBusy.add(key);
        specBusy.add(`${key}|${spec.ID}`);
        placed++;
        todayDone = true;
        if (placed >= item.count) break outer;
      }
    }
  }

  return assigned;
}

// Применить расписание на странице через window.AqbobekSchedule
export async function applySchedule({ slots, callInPage, log }) {
  const res = await callInPage(
    (slots) => {
      const s = window.AqbobekSchedule;
      if (!s) return { error: 'страница расписания не открыта' };
      s.clear();
      // Прямой доступ к внутренней мапе через add — но наш AqbobekSchedule.add вызывает prompt.
      // Используем hidden API: пишем напрямую в stateMap если есть _setSlot, иначе через side-effect.
      // Для mockup: переопределим через специальный helper на странице.
      if (typeof s.bulkSet === 'function') return s.bulkSet(slots);
      // Fallback: добавляем поочерёдно (если bulkSet не определён)
      return { error: 'AqbobekSchedule.bulkSet не реализован на странице' };
    },
    [slots],
  );
  log?.('⊢ applySchedule:', res);
  return res;
}
