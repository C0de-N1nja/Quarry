// Quarry Companion v2.0.0 - Manifest V3 Background Service Worker
// Two-way real-time bridge between WhatsApp Web and local Quarry (localhost:5000 / :3000)
// Includes an automatic offline retry queue so no CRM update is ever lost if the server restarts.

const QUARRY_API_BASES = ['http://localhost:5000', 'http://127.0.0.1:5000'];
const OFFLINE_QUEUE_KEY = 'quarry_offline_queue_v2';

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

async function fetchQuarryApi(path, options = {}, { skipFlush = false } = {}) {
  let lastErr = null;
  const mergedHeaders = {
    'x-quarry-source': 'whatsapp_extension',
    ...(options.headers || {})
  };

  for (const base of QUARRY_API_BASES) {
    try {
      const res = await fetch(`${base}${path}`, { ...options, headers: mergedHeaders });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (!skipFlush) flushOfflineQueue().catch(() => {});
        return { ok: true, data };
      }
      lastErr = data?.error || `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err?.message || 'Network error';
    }
  }
  return { ok: false, offline: true, error: lastErr || 'Quarry server offline' };
}

async function enqueueOfflineWrite(path, method, body) {
  try {
    const stored = await chrome.storage.local.get(OFFLINE_QUEUE_KEY);
    const list = Array.isArray(stored[OFFLINE_QUEUE_KEY]) ? stored[OFFLINE_QUEUE_KEY] : [];
    list.push({ path, method, body, ts: Date.now() });
    await chrome.storage.local.set({ [OFFLINE_QUEUE_KEY]: list.slice(-40) });
  } catch (_) {}
}

let flushingQueue = false;
async function flushOfflineQueue() {
  if (flushingQueue) return;
  flushingQueue = true;
  try {
    const stored = await chrome.storage.local.get(OFFLINE_QUEUE_KEY);
    const list = Array.isArray(stored[OFFLINE_QUEUE_KEY]) ? stored[OFFLINE_QUEUE_KEY] : [];
    if (list.length === 0) return;

    const remaining = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const res = await fetchQuarryApi(
        item.path,
        {
          method: item.method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.body || {})
        },
        { skipFlush: true }
      );
      if (!res.ok) {
        remaining.push(...list.slice(i));
        break;
      }
    }
    await chrome.storage.local.set({ [OFFLINE_QUEUE_KEY]: remaining });
  } catch (_) {
  } finally {
    flushingQueue = false;
  }
}

async function mutateWithQueue(path, method, body) {
  const res = await fetchQuarryApi(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  if (!res.ok && res.offline) {
    await enqueueOfflineWrite(path, method, body);
    return { ok: false, queued: true, offline: true, error: res.error };
  }
  return res;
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

  // All remaining endpoints are exclusively for WhatsApp Web tabs
  if (!isAllowedWhatsAppSender(sender)) {
    sendResponse({ ok: false, error: 'Unauthorized origin' });
    return false;
  }

  if (msg.type === 'QUARRY_LOOKUP') {
    const q = String(msg.query || '').trim();
    if (!q) {
      sendResponse({ ok: true, leads: [] });
      return false;
    }
    const limit = Math.max(1, Math.min(10, Number(msg.limit) || 3));
    fetchQuarryApi(`/api/leads/lookup?q=${encodeURIComponent(q)}&limit=${limit}`)
      .then(res => sendResponse(res.ok ? { ok: true, leads: Array.isArray(res.data?.leads) ? res.data.leads : [] } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Lookup failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_LOOKUP_BATCH') {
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
      .then(res => sendResponse(res.ok ? { ok: true, matches: res.data?.matches || {} } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Batch lookup failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_GET_QUEUE') {
    fetchQuarryApi('/api/leads/whatsapp-queue')
      .then(res => sendResponse(res.ok ? {
        ok: true,
        dueToday: res.data?.dueToday || [],
        hotOpens: res.data?.hotOpens || [],
        recentReplied: res.data?.recentReplied || []
      } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Queue fetch failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_GET_ACTIVITIES') {
    const leadId = Number(msg.leadId);
    if (!leadId) {
      sendResponse({ ok: false, error: 'Invalid leadId' });
      return false;
    }
    fetchQuarryApi(`/api/leads/${leadId}/activities`)
      .then(res => sendResponse(res.ok ? { ok: true, activities: res.data?.activities || [] } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Activities fetch failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_UPDATE_STAGE') {
    const leadId = Number(msg.leadId);
    const status = String(msg.status || '').trim();
    if (!leadId || !status) {
      sendResponse({ ok: false, error: 'Invalid leadId or status' });
      return false;
    }
    mutateWithQueue(`/api/leads/${leadId}/stage`, 'PATCH', { status })
      .then(res => sendResponse(res.ok ? { ok: true, lead: res.data?.lead } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Stage update failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_SYNC_EVENT') {
    const leadId = Number(msg.leadId);
    if (!leadId) {
      sendResponse({ ok: false, error: 'Invalid leadId' });
      return false;
    }
    const payload = {
      direction: msg.direction || 'outgoing',
      text: msg.text || '',
      replyType: msg.replyType || 'human',
      followUpDays: msg.followUpDays || 3,
      autoMarkReplied: msg.autoMarkReplied !== false,
      chatAlias: msg.chatAlias || ''
    };
    mutateWithQueue(`/api/leads/${leadId}/whatsapp-sync`, 'POST', payload)
      .then(res => sendResponse(res.ok ? { ok: true, ...res.data } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Sync event failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_ADD_NOTE') {
    const leadId = Number(msg.leadId);
    const note = String(msg.note || '').trim();
    if (!leadId || !note) {
      sendResponse({ ok: false, error: 'leadId and note are required' });
      return false;
    }
    Promise.all([
      mutateWithQueue(`/api/leads/${leadId}/activities`, 'POST', {
        type: 'note',
        channel: 'whatsapp',
        title: 'WhatsApp note',
        details: note
      }),
      mutateWithQueue(`/api/leads/${leadId}`, 'PUT', { notes: note })
    ])
      .then(([actRes, leadRes]) => {
        if (actRes.ok || leadRes.ok) {
          sendResponse({
            ok: true,
            activities: actRes.data?.activities || [],
            lead: leadRes.data?.lead || actRes.data?.lead || null
          });
        } else {
          sendResponse(actRes);
        }
      })
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Note save failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_SCHEDULE_FOLLOWUP') {
    const leadId = Number(msg.leadId);
    if (!leadId) {
      sendResponse({ ok: false, error: 'Invalid leadId' });
      return false;
    }
    const isClear = Boolean(msg.clear);
    const path = isClear ? `/api/leads/${leadId}/clear-followup` : `/api/leads/${leadId}/schedule-followup`;
    const body = isClear ? {} : { followUpDate: msg.followUpDate, note: msg.note || 'Scheduled from WhatsApp' };
    mutateWithQueue(path, 'POST', body)
      .then(res => sendResponse(res.ok ? { ok: true, lead: res.data?.lead } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Follow-up update failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_BIND_ALIAS') {
    const leadId = Number(msg.leadId);
    const alias = String(msg.alias || '').trim();
    if (!leadId || !alias) {
      sendResponse({ ok: false, error: 'leadId and alias are required' });
      return false;
    }
    mutateWithQueue(`/api/leads/${leadId}/whatsapp-alias`, 'POST', { alias })
      .then(res => sendResponse(res.ok ? { ok: true, lead: res.data?.lead } : res))
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Alias bind failed' }));
    return true;
  }

  if (msg.type === 'QUARRY_GENERATE_PREVIEW') {
    const lead = msg.lead;
    if (!lead || !lead.id) {
      sendResponse({ ok: false, error: 'Valid lead object required' });
      return false;
    }
    fetchQuarryApi('/api/templates/bulk-sync-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads: [lead] })
    })
      .then(async (res) => {
        if (!res.ok) return sendResponse(res);
        const first = Array.isArray(res.data?.results) ? res.data.results[0] : null;
        const freshRes = await fetchQuarryApi(`/api/leads/${lead.id}`);
        sendResponse({
          ok: true,
          previewUrl: first?.previewUrl || freshRes.data?.lead?.preview_url || null,
          synced: Boolean(first?.synced),
          lead: freshRes.data?.lead || lead
        });
      })
      .catch(err => sendResponse({ ok: false, error: err?.message || 'Preview generation failed' }));
    return true;
  }

  if (msg.type === 'OPEN_QUARRY_LEAD') {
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
