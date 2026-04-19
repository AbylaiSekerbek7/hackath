// dialog-voice.js — режим диалога врач↔пациент.
// MediaRecorder пишет весь разговор → Whisper с авто-детектом языка →
// парсер с prompt'ом "отдели мед-ответы от болтовни" → reception.* полей.

import { parseDocument } from './llm-parser.js';

let mediaRec = null;
let chunks = [];
let stream = null;
let startedAt = 0;
let tickTimer = null;

function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

async function blobToBase64(blob) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function startDialog({
  patientHint,
  statusEl,
  startBtn,
  stopBtn,
  log,
  sendBg,
  callInPage,
  showPreview,
  setStage,
  selectPatientByName,
  applyAndSave,
}) {
  if (mediaRec && mediaRec.state === 'recording') {
    log('Диалог уже идёт');
    return;
  }
  if (patientHint) {
    setStage('navigating', `выбор пациента ${patientHint}`);
    const sel = await selectPatientByName({ hint: patientHint, callInPage, log });
    if (!sel?.ok) log(`⚠ Пациент не выбран: ${sel?.error}`);
  } else {
    const active = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
    if (active.name) log(`Диалог для пациента: ${active.name}`);
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    log('Нет доступа к микрофону:', err.message);
    setStage('error', 'нет микрофона');
    statusEl.textContent = '✗ Нет доступа к микрофону: ' + err.message;
    return;
  }

  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : (MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4');
  mediaRec = new MediaRecorder(stream, { mimeType: mime });
  chunks = [];
  mediaRec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

  startedAt = Date.now();
  startBtn.style.display = 'none';
  stopBtn.style.display = '';
  statusEl.style.color = '#ef4444';
  statusEl.textContent = '🔴 Идёт запись диалога · 0:00 — говорите естественно. Задавайте вопросы пациенту, он отвечает.';
  setStage('listening', 'диалог');
  log('🎙 Запись диалога начата');

  tickTimer = setInterval(() => {
    if (!mediaRec || mediaRec.state !== 'recording') return;
    const ms = Date.now() - startedAt;
    statusEl.textContent = `🔴 Идёт запись диалога · ${formatDuration(ms)} — говорите естественно.`;
  }, 1000);

  mediaRec.onstop = async () => {
    clearInterval(tickTimer); tickTimer = null;
    stopBtn.style.display = 'none';
    startBtn.style.display = '';
    statusEl.style.color = 'var(--text-muted)';
    try { stream?.getTracks().forEach((t) => t.stop()); } catch (_) { }
    stream = null;

    const blob = new Blob(chunks, { type: mime });
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    if (!blob.size || seconds < 3) {
      statusEl.textContent = '✗ Запись слишком короткая';
      setStage('error', 'короткая запись');
      return;
    }
    log(`🎙 Запись завершена: ${seconds}с, ${(blob.size / 1024).toFixed(0)}KB`);
    statusEl.textContent = `⏳ Расшифровываю диалог (${seconds}с) через Whisper…`;
    setStage('transcribing', `${seconds}с`);

    let transcript;
    try {
      const b64 = await blobToBase64(blob);
      const resp = await sendBg('aq.llm.whisper', {
        payload: {
          audioBase64: b64,
          mimeType: mime,
          filename: `dialog-${Date.now()}.webm`,
          // language не передаём — Whisper авто-детектирует (поддерживает микс ru+kk).
        },
      });
      if (!resp?.ok) throw new Error(resp?.error || 'whisper failed');
      transcript = resp.data?.text || '';
    } catch (err) {
      log('Whisper ошибка:', err.message);
      statusEl.textContent = '✗ ' + err.message;
      setStage('error', err.message);
      return;
    }
    if (!transcript.trim()) {
      statusEl.textContent = '✗ Whisper вернул пустой текст';
      setStage('error', 'пустой транскрипт');
      return;
    }
    log('📝 Транскрипт диалога:', transcript.slice(0, 240) + (transcript.length > 240 ? '…' : ''));
    statusEl.textContent = `✓ Расшифровано ${transcript.length} символов. Фильтрую медицинское…`;

    // Парсер в режиме dialog — отделит мед-ответы от болтовни.
    setStage('parsing', 'фильтрую мед-содержание');
    const settingsResp = await sendBg('aq.settings.get');
    if (!settingsResp?.ok || !settingsResp.settings.openaiApiKey) {
      statusEl.textContent = '✗ API-ключ не задан';
      setStage('error', 'нет API-ключа');
      return;
    }
    const patient = await callInPage(() => window.Aqbobek?.getPatientContext?.() || {});
    let fields;
    try {
      fields = await parseDocument({
        documentType: 'dialog',
        text: transcript,
        sendBg,
        settings: settingsResp.settings,
        patientContext: patient,
      });
    } catch (err) {
      log('Парсер диалога упал:', err.message);
      statusEl.textContent = '✗ ' + err.message;
      setStage('error', err.message);
      return;
    }

    const nonEmpty = Object.fromEntries(
      Object.entries(fields).filter(([_, v]) => v && String(v).trim() !== ''),
    );
    if (!Object.keys(nonEmpty).length) {
      statusEl.textContent = '⚠ В диалоге не было мед-релевантных реплик. Попробуйте задавать прямые вопросы.';
      setStage('error', 'нет мед-содержания');
      return;
    }
    statusEl.textContent = `Извлечено ${Object.keys(nonEmpty).length} полей из диалога — подтвердите.`;
    log(`Извлечено из диалога: ${Object.keys(nonEmpty).length} поле(ей)`);
    setStage('preview', 'диалог');
    const ok = await showPreview({ fields: nonEmpty, meta: { docType: 'первичный приём (из диалога)', intent: 'dialog_capture' } });
    if (!ok) { statusEl.textContent = '— отменено'; setStage('cancelled'); return; }
    await applyAndSave({ docType: 'reception', fields: nonEmpty });
    statusEl.textContent = '✓ Первичный приём заполнен и сохранён на основе диалога.';
  };

  stopBtn.onclick = () => {
    if (mediaRec && mediaRec.state === 'recording') mediaRec.stop();
  };

  mediaRec.start(1000);
}

export function stopDialogIfRunning() {
  if (mediaRec && mediaRec.state === 'recording') {
    try { mediaRec.stop(); } catch (_) { }
  }
}
