// voice.js — голосовой захват. Единый toggle: Говорите ↔ Стоп.
// Стоп = финализировать SpeechRecognition (rec.stop(), НЕ rec.abort()), чтобы
// распознанный текст дошёл до pipeline. Только двойное нажатие прерывает обработку.

import { onVoiceResult } from './pipeline.js';

export function initVoice({ voiceBtn, stopBtn, transcriptEl, log, sendBg, callInPage, showPreview, fillFromContext, saveDocuments, startDialog }) {
  let isListening = false;
  let isProcessing = false;
  const previewFn = showPreview || (async () => true);

  function setIdle() {
    isListening = false;
    isProcessing = false;
    voiceBtn.classList.remove('recording');
    voiceBtn.textContent = '🎤 Говорите';
    voiceBtn.disabled = false;
    stopBtn.style.display = 'none';
  }

  function setListening() {
    isListening = true;
    voiceBtn.classList.add('recording');
    voiceBtn.textContent = '🔴 Слушаю…';
    voiceBtn.disabled = true;
    stopBtn.style.display = '';
    stopBtn.textContent = '■ Стоп';
    transcriptEl.textContent = 'Говорите сейчас… Нажмите «Стоп» когда закончите (или сделайте паузу).';
  }

  function setProcessing(text) {
    isProcessing = true;
    voiceBtn.classList.remove('recording');
    voiceBtn.textContent = '⏳ Обрабатываю…';
    voiceBtn.disabled = true;
    stopBtn.style.display = '';
    stopBtn.textContent = '✕ Отменить';
    if (text) transcriptEl.textContent = text;
  }

  function setSage(stage, detail = '') {
    try { window.__aqSetStage?.(stage, detail); } catch (_) { }
  }

  // ── Стоп ──────────────────────────────────────────────────────────────
  stopBtn.addEventListener('click', () => {
    if (isListening) {
      // Финализируем распознавание — НЕ abort, чтобы последний результат дошёл до pipeline.
      callInPage(() => {
        if (window._aqSpeechRec) {
          try { window._aqSpeechRec.stop(); } catch (_) { }
        }
      }).catch(() => { });
      transcriptEl.textContent = '⏳ Завершаю запись…';
      log('Остановил запись');
    } else if (isProcessing) {
      // Второе нажатие во время обработки — отмена pipeline (глобальный флаг + закрытие preview).
      try { window.__aqTriggerCancel?.(); } catch (_) { }
      setIdle();
      transcriptEl.textContent = '— отменено';
      log('Отменено врачом');
      setSage('cancelled');
    }
  });

  // ── Говорите ──────────────────────────────────────────────────────────
  voiceBtn.addEventListener('click', async () => {
    if (isListening || isProcessing) return;
    setListening();
    setSage('listening');

    const settings = (await sendBg('aq.settings.get')).settings;
    const lang = settings.voiceLang || 'ru-RU';

    try {
      const res = await callInPage(
        async (lang) => {
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) return { error: 'Web Speech API не поддерживается в браузере' };

          if (window._aqSpeechRec) {
            try { window._aqSpeechRec.abort(); } catch (_) { }
          }

          return new Promise((resolve) => {
            const rec = new SR();
            rec.lang = lang;
            rec.interimResults = true;
            rec.continuous = true;
            rec.maxAlternatives = 1;
            window._aqSpeechRec = rec;

            let finalText = '';
            rec.onresult = (e) => {
              for (let i = e.resultIndex; i < e.results.length; i++) {
                const r = e.results[i];
                if (r.isFinal) finalText += r[0].transcript + ' ';
              }
              // interim обновления пока не передаём — resolve только на конце.
            };
            rec.onerror = (e) => {
              window._aqSpeechRec = null;
              if (e.error === 'aborted') resolve({ aborted: true });
              else if (e.error === 'no-speech') resolve({ retry: true, error: 'Не слышу речь' });
              else resolve({ error: `Ошибка микрофона: ${e.error}` });
            };
            rec.onend = () => {
              window._aqSpeechRec = null;
              if (finalText.trim()) resolve({ ok: true, text: finalText.trim() });
              else resolve({ retry: true, error: 'Не распознано ничего' });
            };
            try { rec.start(); } catch (err) { resolve({ error: err.message }); }
          });
        },
        [lang],
      );

      if (res?.aborted) { setIdle(); transcriptEl.textContent = '— прервано'; setSage('cancelled'); return; }
      if (res?.retry) {
        setIdle();
        transcriptEl.textContent = `✗ ${res.error || 'не распознано'} — попробуйте ещё раз`;
        setSage('error', 'тишина');
        return;
      }
      if (res?.error) {
        setIdle();
        log(res.error);
        transcriptEl.textContent = '✗ ' + res.error;
        setSage('error', res.error);
        return;
      }

      if (res?.ok) {
        setProcessing('✓ Услышал: "' + res.text + '"');
        log('🎤 услышано:', res.text);
        await onVoiceResult({ mode: 'auto', text: res.text, sendBg, callInPage, log, showPreview: previewFn, fillFromContext, saveDocuments, startDialog });
        setIdle();
      } else {
        setIdle();
      }
    } catch (err) {
      log('Ошибка голоса:', err.message);
      transcriptEl.textContent = '✗ ' + err.message;
      setSage('error', err.message);
      setIdle();
    }
  });
}
