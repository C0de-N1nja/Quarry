// Quarry Companion - Content Script Bridge (runs on local Quarry tabs only)
// Marks the page so Quarry knows single-tab WhatsApp reuse is available,
// and forwards OPEN_WHATSAPP requests to the background service worker.

(function () {
  const VERSION = '2.0.0';

  function announceReady() {
    if (document.documentElement) {
      document.documentElement.dataset.quarryCompanion = VERSION;
    }
    window.postMessage({ type: 'QUARRY_COMPANION_READY', version: VERSION }, window.location.origin);
  }

  announceReady();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', announceReady, { once: true });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'QUARRY_COMPANION_PING') {
      announceReady();
      return;
    }

    if (data.type === 'QUARRY_OPEN_WHATSAPP') {
      const requestId = data.requestId;
      try {
        chrome.runtime.sendMessage(
          {
            type: 'OPEN_WHATSAPP',
            phone: data.phone || '',
            text: data.text || '',
            url: data.url || ''
          },
          (response) => {
            const lastErr = chrome.runtime.lastError;
            window.postMessage(
              {
                type: 'QUARRY_OPEN_WHATSAPP_RESULT',
                requestId,
                ok: !lastErr && Boolean(response?.ok),
                reused: Boolean(response?.reused),
                error: lastErr?.message || response?.error || null
              },
              window.location.origin
            );
          }
        );
      } catch (err) {
        window.postMessage(
          {
            type: 'QUARRY_OPEN_WHATSAPP_RESULT',
            requestId,
            ok: false,
            reused: false,
            error: err?.message || 'Extension bridge unavailable'
          },
          window.location.origin
        );
      }
    }
  });
})();
