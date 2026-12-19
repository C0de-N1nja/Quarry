// Quarry Companion - Manifest V3 Background Service Worker
// 1. Reuses your already-open WhatsApp Web tab when launching outreach from Quarry.
// 2. Powers the live Quarry CRM bar inside WhatsApp Web (lead lookup, stage update, open in Quarry).

const QUARRY_API_BASES = ['http://localhost:5000', 'http://127.0.0.1:5000'];

function isAllowedQuarrySender(sender) {
  const url = sender?.tab?.url || sender?.url || '';
  return (
    url.startsWith('http://localhost:3000/') ||
    url.startsWith('http://127.0.0.1:3000/') ||
    url.startsWith('http://localhost:5000/') ||
    url.startsWith('http://127.0.0.1:5000/')
  );
}

function isAllowedWhatsAppSender(sender) {
  const url = sender?.tab?.url || sender?.url || '';
  return url.startsWith('https://web.whatsapp.com/');
}

function buildTargetUrl(msg) {
  const digits = String(msg?.phone || '').replace(/\D/g, '');
  if (digits.length >= 6 && digits.length <= 16) {
    const text = String(msg?.text || '');
    return `https://web.whatsapp.com/send/?phone=${digits}&text=${encodeURIComponent(text)}&type=phone_number&app_absent=0`;
  }
  const fallback = String(msg?.url || '');
  if (
    fallback.startsWith('https://web.whatsapp.com/') ||
    fallback.startsWith('https://wa.me/')
  ) {
    return fallback;
  }
  return null;
}

async function openInExistingWhatsAppTab(targetUrl, senderWindowId) {
  const tabs = await chrome.tabs.query({
    url: ['https://web.whatsapp.com/*', 'https://api.whatsapp.com/*']
  });

  const existing =
    tabs.find(t => t.windowId === senderWindowId && (t.url || '').startsWith('https://web.whatsapp.com/')) ||
    tabs.find(t => (t.url || '').startsWith('https://web.whatsapp.com/')) ||
    tabs.find(t => t.windowId === senderWindowId) ||
    tabs[0];

  if (existing && typeof existing.id === 'number') {
    await chrome.tabs.update(existing.id, { url: targetUrl, active: true });
    if (typeof existing.windowId === 'number') {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    return { ok: true, reused: true, tabId: existing.id };
  }

  const created = await chrome.tabs.create({
    url: targetUrl,
    active: true,
    windowId: senderWindowId
  });
  return { ok: true, reused: false, tabId: created.id };
}

async function openLeadInQuarryTab(leadId, senderWindowId) {
  const targetUrl = `http://localhost:3000/?view=prospects&lead=${encodeURIComponent(String(leadId))}`;
  const tabs = await chrome.tabs.query({
    url: ['http://localhost:3000/*', 'http://127.0.0.1:3000/*']
  });
  const existing =
    tabs.find(t => t.windowId === senderWindowId) ||
    tabs[0];

  if (existing && typeof existing.id === 'number') {
    await chrome.tabs.update(existing.id, { url: targetUrl, active: true });
    if (typeof existing.windowId === 'number') {
      await chrome.windows.update(existing.windowId, { focused: true });
    }
    return { ok: true, reused: true };
  }

  await chrome.tabs.create({ url: targetUrl, active: true, windowId: senderWindowId });
  return { ok: true, reused: false };
}

async function fetchQuarryApi(path, options = {}) {
  let lastErr = null;
  for (const base of QUARRY_API_BASES) {
    try {
      const res = await fetch(`${base}${path}`, options);
      const data = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, data };
      lastErr = data?.error || `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err?.message || 'Network error';
    }
  }
  return { ok: false, offline: true, error: lastErr || 'Quarry server offline' };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'OPEN_WHATSAPP') {
    if (!isAllowedQuarrySender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized origin' });
      return false;
    }
    const targetUrl = buildTargetUrl(msg);
    if (!targetUrl) {
      sendResponse({ ok: false, error: 'Invalid WhatsApp phone number or URL' });
      return false;
    }
    openInExistingWhatsAppTab(targetUrl, sender?.tab?.windowId)
      .then(result => sendResponse(result))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Failed to switch WhatsApp tab' }));
    return true;
  }

  if (msg.type === 'QUARRY_LOOKUP') {
    if (!isAllowedWhatsAppSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized origin' });
      return false;
    }
    const q = String(msg.query || '').trim();
    if (!q) {
      sendResponse({ ok: true, leads: [] });
      return false;
    }
    fetchQuarryApi(`/api/leads/lookup?q=${encodeURIComponent(q)}&limit=3`)
      .then(res => {
        if (!res.ok) return sendResponse(res);
        sendResponse({ ok: true, leads: Array.isArray(res.data?.leads) ? res.data.leads : [] });
      })
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Lookup failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_LOOKUP_BATCH') {
    if (!isAllowedWhatsAppSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized origin' });
      return false;
    }
    const queries = Array.isArray(msg.queries) ? msg.queries : [];
    if (queries.length === 0) {
      sendResponse({ ok: true, matches: {} });
      return false;
    }
    fetchQuarryApi('/api/leads/lookup-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries })
    })
      .then(res => {
        if (!res.ok) return sendResponse(res);
        sendResponse({ ok: true, matches: res.data?.matches || {} });
      })
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Batch lookup failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_UPDATE_STAGE') {
    if (!isAllowedWhatsAppSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized origin' });
      return false;
    }
    const leadId = Number(msg.leadId);
    const status = String(msg.status || '').trim();
    if (!leadId || !status) {
      sendResponse({ ok: false, error: 'Invalid leadId or status' });
      return false;
    }
    fetchQuarryApi(`/api/leads/${leadId}/stage`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    })
      .then(res => sendResponse(res.ok ? { ok: true, lead: res.data?.lead } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Stage update failed' }));
    return true;
  }

  if (msg.type === 'OPEN_QUARRY_LEAD') {
    if (!isAllowedWhatsAppSender(sender)) {
      sendResponse({ ok: false, error: 'Unauthorized origin' });
      return false;
    }
    const leadId = Number(msg.leadId);
    if (!leadId) {
      sendResponse({ ok: false, error: 'Invalid leadId' });
      return false;
    }
    openLeadInQuarryTab(leadId, sender?.tab?.windowId)
      .then(result => sendResponse(result))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Failed to open Quarry' }));
    return true;
  }

  return false;
});
