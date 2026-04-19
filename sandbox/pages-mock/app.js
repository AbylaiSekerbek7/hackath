// app.js — общая runtime-логика для mock-страниц Aqbobek sandbox.
// - toast() — показ уведомлений
// - markActiveNav() — подсветка текущей страницы в верхнем меню
// - bootstrap() — инициализация TinyMCE-шима для всех textarea.tiny-target
// - wireSaveButton(opts) — подключает валидацию + toast к кнопке Сохранить
// - MOCK_PATIENT — фиктивный пациент для всех страниц
// - mockDataSources — готовые dataSource для combo/dropdown

window.MOCK_PATIENTS = [
  {
    id: 3017496,
    name: 'ДӘУРЕНҚЫЗЫ ТОМИРИС',
    birthDate: '08.01.2014',
    age: 11,
    sex: 'ж',
    diagnosis: 'ДЦП, спастическая диплегия',
    avatar: 'Т',
  },
  {
    id: 3018722,
    name: 'АБДИРАХМАНОВ АРЛАН',
    birthDate: '15.06.2016',
    age: 9,
    sex: 'м',
    diagnosis: 'Расстройство аутистического спектра (F84.0)',
    avatar: 'А',
  },
  {
    id: 3019845,
    name: 'СЕЙТЖАНОВА АЙЛИН',
    birthDate: '22.03.2018',
    age: 7,
    sex: 'ж',
    diagnosis: 'Задержка психоречевого развития (ЗПРР)',
    avatar: 'С',
  },
  {
    id: 3020113,
    name: 'ЖҰМАБЕК ДАНИЯЛ',
    birthDate: '09.11.2013',
    age: 12,
    sex: 'м',
    diagnosis: 'Последствия ЧМТ, правосторонний гемипарез',
    avatar: 'Ж',
  },
  {
    id: 3021004,
    name: 'НҰРЛАНҚЫЗЫ АРУЖАН',
    birthDate: '04.09.2017',
    age: 8,
    sex: 'ж',
    diagnosis: 'Синдром Дауна (Q90), задержка моторного развития',
    avatar: 'Н',
  },
];

const ACTIVE_KEY = 'aqbobekActivePatientId';
function getActivePatient() {
  const id = parseInt(sessionStorage.getItem(ACTIVE_KEY) || '', 10);
  return window.MOCK_PATIENTS.find((p) => p.id === id) || window.MOCK_PATIENTS[0];
}
function setActivePatient(id) {
  sessionStorage.setItem(ACTIVE_KEY, String(id));
  window.MOCK_PATIENT = getActivePatient();
}
window.getActivePatient = getActivePatient;
window.setActivePatient = setActivePatient;
window.MOCK_PATIENT = getActivePatient();

// Обновить DOM-карточку пациента на текущей странице
window.renderPatientCard = function () {
  const p = getActivePatient();
  document.querySelectorAll('.patient-card').forEach((card) => {
    const av = card.querySelector('.avatar');
    const nm = card.querySelector('.name');
    const sb = card.querySelector('.sub');
    if (av) av.textContent = p.avatar || p.name?.[0] || '?';
    if (nm) nm.textContent = p.name;
    if (sb) sb.textContent = `${p.birthDate} • ${p.age} лет • ${p.sex} • ${p.diagnosis}`;
  });
};

window.MOCK_SPECIALISTS = [
  { ID: 1, Name: 'Ахметова А.Н.',  Post: 'ЛФК-инструктор' },
  { ID: 2, Name: 'Сериков Б.Т.',    Post: 'Массажист' },
  { ID: 3, Name: 'Нурлан К.М.',     Post: 'Психолог' },
  { ID: 4, Name: 'Бектасова Г.С.',  Post: 'Физиотерапевт' },
  { ID: 5, Name: 'Омаров Д.А.',     Post: 'Логопед' },
];

window.MOCK_PROCEDURES = [
  { ID: 101, Name: 'ЛФК индивидуальный', Duration: 30, SpecialistID: 1 },
  { ID: 102, Name: 'Массаж общий',         Duration: 40, SpecialistID: 2 },
  { ID: 103, Name: 'Сеанс психолога',      Duration: 30, SpecialistID: 3 },
  { ID: 104, Name: 'Физиопроцедура',        Duration: 30, SpecialistID: 4 },
  { ID: 105, Name: 'Занятие с логопедом',   Duration: 30, SpecialistID: 5 },
];

window.mockDataSources = {
  medicalForm: [
    { ID: 1, Name: '003/у Стационарная карта' },
    { ID: 2, Name: '025/у Амбулаторная карта' },
    { ID: 3, Name: '066/у Статистическая карта' },
  ],
  medicalRecordType: [
    { ID: 1, Name: 'Осмотр врача приёмного покоя' },
    { ID: 2, Name: 'Ежедневный осмотр' },
    { ID: 3, Name: 'Этапный эпикриз' },
    { ID: 4, Name: 'Выписной эпикриз' },
  ],
  resuscitationStatus: [
    { ID: 141, Name: 'Стабильное' },
    { ID: 142, Name: 'Удовлетворительное' },
    { ID: 143, Name: 'Средней тяжести' },
    { ID: 144, Name: 'Тяжёлое' },
  ],
};

// ── Toast ────────────────────────────────────────────────────────────────
window.toast = function (message, type = 'success', ms = 2400) {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; }, ms - 300);
  setTimeout(() => el.remove(), ms);
};

// ── Nav ──────────────────────────────────────────────────────────────────
function markActiveNav() {
  const here = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('header.topbar nav a').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && href.endsWith(here)) a.classList.add('active');
  });
}

// ── Save button wiring ───────────────────────────────────────────────────
window.wireSaveButton = function ({ button, collect, label = 'Запись' }) {
  if (!button) return;
  button.addEventListener('click', () => {
    let data;
    try { data = collect(); } catch (err) {
      toast(`Ошибка: ${err.message}`, 'error');
      return;
    }
    const empties = Object.entries(data).filter(([, v]) => v == null || v === '' || (Array.isArray(v) && !v.length));
    if (empties.length) {
      toast(`${label} сохранена (есть пустые поля: ${empties.length})`, 'info');
    } else {
      toast(`${label} сохранена ✓`, 'success');
    }
    console.log('[mock-save]', label, data);
  });
};

// ── Bootstrap ────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  markActiveNav();
  window.renderPatientCard?.();
  if (window.tinymce?.init) {
    window.tinymce.init({ selector: '.tiny-target' }).catch((e) => console.error(e));
  }
});
