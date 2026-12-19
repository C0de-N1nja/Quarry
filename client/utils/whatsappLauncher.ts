// Smart WhatsApp Web launcher for Quarry.
// Uses the Quarry Companion browser extension when installed to reuse an
// already-open web.whatsapp.com tab. Falls back directly to web.whatsapp.com/send
// when the extension is not installed.

export function buildWhatsAppWebUrl(phone: string, text: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  const encoded = encodeURIComponent(text || '');
  if (!digits) {
    return `https://web.whatsapp.com/send/?text=${encoded}&app_absent=0`;
  }
  return `https://web.whatsapp.com/send/?phone=${digits}&text=${encoded}&type=phone_number&app_absent=0`;
}

export function isQuarryCompanionInstalled(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.documentElement?.dataset?.quarryCompanion);
}

export function openWhatsAppChat(
  phone: string,
  text: string,
  fallbackUrl?: string
): Promise<{ usedExtension: boolean; reused: boolean }> {
  const digits = (phone || '').replace(/\D/g, '');
  const targetUrl = digits ? buildWhatsAppWebUrl(digits, text) : (fallbackUrl || buildWhatsAppWebUrl('', text));

  // If extension is not installed, open synchronously inside the user gesture
  // so browser popup blockers never interfere.
  if (typeof window === 'undefined' || !isQuarryCompanionInstalled()) {
    if (typeof window !== 'undefined') {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
    return Promise.resolve({ usedExtension: false, reused: false });
  }

  return new Promise((resolve) => {
    const requestId = `wa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
    };

    const fallbackOpen = () => {
      if (settled) return;
      settled = true;
      cleanup();
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
      resolve({ usedExtension: false, reused: false });
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== 'QUARRY_OPEN_WHATSAPP_RESULT' || data.requestId !== requestId) return;
      if (settled) return;
      settled = true;
      cleanup();
      if (data.ok) {
        resolve({ usedExtension: true, reused: Boolean(data.reused) });
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
        resolve({ usedExtension: false, reused: false });
      }
    };

    const timer = window.setTimeout(fallbackOpen, 700);
    window.addEventListener('message', onMessage);

    window.postMessage(
      {
        type: 'QUARRY_OPEN_WHATSAPP',
        requestId,
        phone: digits,
        text,
        url: targetUrl
      },
      window.location.origin
    );
  });
}
