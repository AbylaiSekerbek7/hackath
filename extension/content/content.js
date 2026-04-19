// Content script bridge (ISOLATED world).
// Aqbobek объекты живут в MAIN world (см. manifest). Bridge отвечает только за
// chrome.runtime messaging и проксирование команд в MAIN через window.postMessage.
//
// Phase 1: минимальный ping — sidepanel дёргает MAIN world напрямую через
// chrome.scripting.executeScript({ world: 'MAIN' }). Phase 2 (voice → bg → cs)
// расширит postMessage-протокол.

(function () {
  const LOG = '[Aqbobek:cs]';
  console.log(LOG, 'bridge injected into', location.href);

  chrome.runtime.sendMessage({ type: 'ping', href: location.href }, (resp) => {
    if (chrome.runtime.lastError) {
      console.warn(LOG, 'bg not reachable', chrome.runtime.lastError.message);
      return;
    }
    console.log(LOG, 'bg pong', resp);
  });
})();
