// Quarry Companion v2.0.0 - Real-Time WhatsApp Web Mini-CRM + 3-Tab Focus Radar
// 1. Two-way real-time sync with Quarry (localhost:5000 / :3000): passive auto-logging of sends & human replies.
// 2. Expandable Mini-CRM bar inside WhatsApp Web: stage picker, quick notes, follow-up snooze, preview generator, timeline, template picker.
// 3. Permanent WhatsApp alias binding ("+ Link chat") so Arabic or renamed clinics always match in 1ms.
// 4. 3-Tab Focus Radar at bottom-right: Replies (Human / Auto-Greeting), Due Today, and Hot Opens.
// 5. 100% Ban-Safe: passive observation and draft filling only (never auto-clicks Send).
(function () {
  if (window.__QUARRY_WA_CRM_LOADED__) return;
  window.__QUARRY_WA_CRM_LOADED__ = true;

  const BAR_ID = 'quarry-wa-crm-bar';
  const LINK_PILL_ID = 'quarry-wa-link-pill';
  const RADAR_BTN_ID = 'quarry-wa-replies-btn';
  const RADAR_DRAWER_ID = 'quarry-wa-replies-drawer';
  const PREFS_KEY = 'quarry_companion_prefs_v2';

  let prefs = {
    autoSyncSends: true,
    autoMarkReplied: true,
    videoUrl: ''
  };

  try {
    chrome.storage?.local?.get(PREFS_KEY, (data) => {
      if (data && data[PREFS_KEY]) {
        prefs = { ...prefs, ...data[PREFS_KEY] };
      }
    });
  } catch (_) {}

  function savePrefs(patch) {
    prefs = { ...prefs, ...patch };
    try {
      chrome.storage?.local?.set({ [PREFS_KEY]: prefs });
    } catch (_) {}
  }

  let lastQueryKey = '';
  let dismissedKey = '';
  let activeLead = null;
  let activeChatTitle = '';
  let activeActivities = [];
  let crmExpanded = false;
  let replyMenuOpen = false;
  let linkSearchOpen = false;
  let syncFlashText = '';
  let syncFlashTimer = null;
  let lookupToken = 0;

  // Passive send-detector state for the currently open matched chat
  let trackedLeadId = null;
  let trackedOutBaseline = 0;
  let trackedLastOutText = '';
  let trackedChatReadyAt = 0;
  const syncedHumanReplyKeys = new Set();

  // Focus Radar state (bottom-right)
  let drawerOpen = false;
  let drawerTab = 'replies'; // 'replies' | 'due' | 'opens'
  let repliesSubFilter = 'all'; // 'all' | 'human' | 'auto'
  let lastDrawerSignature = '';
  const lookupCache = new Map(); // chatTitle -> lead | null
  const detectedReplies = new Map(); // lead.id -> { lead, chatTitle, previewText, replyType, lastSeenAt }
  let serverQueue = { dueToday: [], hotOpens: [], recentReplied: [] };

  const STAGE_STYLES = {
    new: { label: 'New', bg: '#1e293b', fg: '#cbd5e1', border: '#334155' },
    contact_found: { label: 'Verified', bg: '#172554', fg: '#93c5fd', border: '#1d4ed8' },
    messaged: { label: 'Contacted', bg: '#422006', fg: '#fcd34d', border: '#a16207' },
    replied: { label: 'Replied', bg: '#052e16', fg: '#4ade80', border: '#15803d' },
    won: { label: 'Client', bg: '#064e3b', fg: '#34d399', border: '#059669' },
    lost: { label: 'Lost', bg: '#450a0a', fg: '#fca5a5', border: '#b91c1c' }
  };

  const PRESERVE_UPPER = new Set([
    'LLC', 'FZCO', 'FZE', 'LTD', 'INC', 'UAE', 'UK', 'USA', 'US', 'JLT', 'DIFC', 'DMCC', 'VIP', 'HQ', '3D', 'MD', 'DDS', 'DMD'
  ]);

  const AUTO_GREETING_RE = new RegExp([
    'thank\\s*you\\s*for\\s*(contacting|reaching\\s*out|choosing|messaging|your\\s*message)',
    'thanks\\s*for\\s*(contacting|reaching\\s*out|choosing|messaging)',
    'glad\\s*to\\s*be\\s*at\\s*your\\s*service',
    'unavailable\\s*right\\s*now',
    'will\\s*respond\\s*as\\s*soon\\s*as',
    'will\\s*be\\s*with\\s*you\\s*shortly',
    'please\\s*let\\s*us\\s*know\\s*how\\s*we\\s*can\\s*help',
    'how\\s*may\\s*we\\s*assist\\s*you|how\\s*can\\s*we\\s*assist\\s*you',
    'clinic\\s*timings|working\\s*hours|official\\s*working|currently\\s*closed',
    'automated|auto.?reply|secure\\s*service\\s*from\\s*meta',
    'welcome\\s*to\\s+.{2,45}!',
    'terima\\s*kasih\\s*(telah|sudah)\\s*menghubungi|ada\\s*yang\\s*bisa\\s*(?:kami\\s*)?di\\s*bantu|ada\\s*yang\\s*bisa\\s*kami\\s*bantu|jam\\s*operasional|sedang\\s*offline',
    'يرحب\\s*بكم|شكرا\\s*لتواصلك|شكراً\\s*لتواصلك|نشكر\\s*تواصلكم|يسعدنا\\s*أن\\s*نكون\\s*في\\s*خدمتكم|سيتم\\s*التواصل\\s*معكم|سيتم\\s*الرد\\s*عليكم'
  ].join('|'), 'i');

  const SYSTEM_SNIPPET_RE = /turned off disappearing|disappearing messages|security code changed|you reacted|end-to-end encrypted|secure service from meta|ai from meta|you deleted this message|this message was deleted/i;
  const OUR_OUTGOING_PITCH_RE = /^(?:Hey|Hi|Hello|Hi\s+there|Hey\s+there)\s+.{2,80}\s+team\b|quick\s+(?:note|heads\s+up):|came\s+across\s+your|mocked\s+up\s+an?\s+(?:improved|simpler|quick)|built\s+a\s+(?:working|live|simple|quick|clean)\s+(?:website\s+)?(?:preview|sample)|put\s+together\s+a\s+(?:quick|simple|cleaner|fresh)\s+(?:preview|sample|website)|made\s+a\s+(?:simple|quick)\s+(?:sample|preview)|your\s+Google\s+profile\s+in\s+.+\s+has\s+strong\s+reviews|I\s+saw\s+you\s+have\s+[\d.]+★?\s+in\s+.+\s+with\s+no\s+website\s+linked|I\s+was\s+checking\s+.+\s+listings\s+and\s+saw|okay\s+if\s+i\s+(?:drop|send|share)\s+the\s+link|mind\s+if\s+i\s+(?:send|share|drop)|site-preview\.vercel\.app|could\s+you\s+please\s+forward\s+this|thanks\s+for\s+getting\s+back\s+to\s+me/i;

  function cleanBusinessName(rawName) {
    let s = String(rawName || '').trim();
    if (!s) return 'your clinic';
    const splitters = [/\s*\|\|\s*/, /\s*\|\s*/, /\s+[-\u2013\u2014]\s+/, /\s+-[A-Z0-9]/, /\s*:\s+/, /\s+@\s+/, /\s*\(/];
    for (const re of splitters) {
      const m = s.match(re);
      if (m && m.index !== undefined && m.index >= 4) {
        s = s.slice(0, m.index).trim();
      }
    }
    s = s.replace(/[\s|,\-\u2013\u2014:\/]+$/, '').trim();
    const letters = s.replace(/[^A-Za-z]/g, '');
    const upperCount = (s.match(/[A-Z]/g) || []).length;
    if (letters.length >= 4 && upperCount / letters.length >= 0.85) {
      s = s
        .split(/\s+/)
        .map((word, idx) => {
          const bare = word.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
          if (PRESERVE_UPPER.has(bare)) return word.toUpperCase();
          const lower = word.toLowerCase();
          if (idx > 0 && ['and', 'of', 'the', 'for', 'in', 'at', 'by', 'to'].includes(lower)) return lower;
          return lower.replace(/^([^A-Za-z]*)([a-z])/, (_, pre, ch) => pre + ch.toUpperCase());
        })
        .join(' ');
    }
    return s || 'your clinic';
  }

  function classifyReply(text) {
    const clean = String(text || '').trim();
    if (!clean) return 'human';
    return AUTO_GREETING_RE.test(clean) ? 'auto' : 'human';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
      if (Number.isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    } catch {
      return dateStr;
    }
  }

  function addDaysIso(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function flashSyncStatus(text) {
    syncFlashText = text;
    if (syncFlashTimer) clearTimeout(syncFlashTimer);
    if (activeLead) renderBar(activeLead);
    syncFlashTimer = setTimeout(() => {
      syncFlashText = '';
      if (activeLead) renderBar(activeLead);
    }, 2800);
  }

  function buildDraft(lead, mode = 'smart', replyType = 'human') {
    const name = cleanBusinessName(lead?.business_name);
    const link = lead?.preview_url || '';
    const resolvedMode = mode === 'smart' ? (replyType === 'auto' ? 'bot' : 'preview') : mode;

    if (resolvedMode === 'bot') {
      if (link) {
        return `Hi ${name} team! Could you please forward this quick website preview I built for ${name} to whoever handles your website or marketing? ${link} - happy to customize it with your photos and 1-tap booking if your manager likes the look.`;
      }
      return `Hi ${name} team! Could you please connect me with whoever handles your website or marketing? I put together a quick website preview for ${name} and would love to share it.`;
    }
    if (resolvedMode === 'followup2') {
      if (link) {
        return `Hi ${name} team, just following up in case my earlier message got buried. Here is the working website preview I built for ${name}: ${link} - happy to tweak anything or connect it to your domain. Worth a quick look?`;
      }
      return `Hi ${name} team, just following up on my note from earlier. I already put together a mobile-ready website preview for ${name}. Okay if I send the link over?`;
    }
    if (resolvedMode === 'followup3') {
      if (link) {
        return `Hi ${name} team, last quick note so I do not bother you. The custom preview for ${name} is still live here if you ever want to take a look: ${link} - wishing your team a great week!`;
      }
      return `Hi ${name} team, last quick follow-up on the website preview I mocked up for ${name}. Let me know anytime if you would like to take a look!`;
    }
    if (resolvedMode === 'video') {
      const vid = prefs.videoUrl || '[PASTE YOUR VIDEO LINK]';
      return `Hi ${name} team! Here is a quick 1-minute video walkthrough showing how the interactive Before & After sliders, patient reviews, and 1-tap booking work on this design: ${vid}${link ? ` (and your live preview is here: ${link})` : ''}. Want me to put your clinic's branding and domain on this?`;
    }
    // Default 'preview' (after human reply)
    if (link) {
      return `Thanks for getting back to me! Here is the quick website preview I built for ${name}: ${link} - let me know what you think, happy to customize your photos, services, and domain.`;
    }
    return `Thanks for getting back to me! I put together a modern website preview for ${name} so local patients searching on Google can book directly. Would you like to take a quick look?`;
  }

  function fillWhatsAppComposer(text) {
    const box =
      document.querySelector('#main footer div[contenteditable="true"][role="textbox"]') ||
      document.querySelector('#main footer div[contenteditable="true"]');
    if (!box) {
      navigator.clipboard?.writeText(text).catch(() => {});
      return { filled: false, copied: true };
    }
    try {
      box.focus();
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(box);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand('insertText', false, text);
      return { filled: true, copied: false };
    } catch {
      navigator.clipboard?.writeText(text).catch(() => {});
      return { filled: false, copied: true };
    }
  }

  function runtimeSend(payload) {
    return new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.id) return resolve({ ok: false, error: 'Extension reloaded' });
        chrome.runtime.sendMessage(payload, (resp) => {
          if (chrome.runtime.lastError) {
            return resolve({ ok: false, error: chrome.runtime.lastError.message });
          }
          resolve(resp || { ok: false, error: 'Empty response' });
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Runtime error' });
      }
    });
  }

  function getHeaderTitle() {
    const main = document.querySelector('#main');
    if (!main) return '';
    const header = main.querySelector('header');
    if (!header) return '';
    const titleEl =
      header.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
      header.querySelector('span[dir="auto"][title]') ||
      header.querySelector('span[dir="auto"]');
    return (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
  }

  function getActiveChatHints() {
    const hints = [];
    try {
      const urlPhone = new URLSearchParams(window.location.search).get('phone');
      if (urlPhone && urlPhone.replace(/\D/g, '').length >= 6) {
        hints.push(urlPhone.replace(/\D/g, ''));
      }
    } catch {}

    const main = document.querySelector('#main');
    if (!main) return hints;

    const titleText = getHeaderTitle();
    if (titleText && titleText.length >= 2) {
      hints.push(titleText);
      const cleanTitle = titleText.split(/\s*(?:\|\||\|+|[-\u2013\u2014]|\(|@)\s*/)[0]?.trim();
      if (cleanTitle && cleanTitle.length >= 3 && cleanTitle !== titleText) {
        hints.push(cleanTitle);
      }
      const firstTwo = (cleanTitle || titleText).split(/\s+/).slice(0, 2).join(' ').trim();
      if (firstTwo.length >= 4 && firstTwo !== titleText && firstTwo !== cleanTitle) {
        hints.push(firstTwo);
      }
    }

    // 1. Exact phone number from WhatsApp message data-id
    const idNodes = main.querySelectorAll('[data-id*="@c.us"]');
    for (let i = 0; i < Math.min(idNodes.length, 8); i++) {
      const did = idNodes[i].getAttribute('data-id') || '';
      const pm = did.match(/(?:true|false)_(\d{7,16})@c\.us/i);
      if (pm && pm[1]) {
        hints.push(pm[1]);
        break;
      }
    }

    // 2. Quarry businessId or business name from visible chat text (allows dots like Dr. / L.L.C)
    const chatText = main.innerText || '';
    const bid = chatText.match(/businessId=(QRY-[A-Z0-9-]+)/i);
    if (bid && bid[1]) {
      hints.push(bid[1]);
    }
    const greetingMatch = chatText.match(/(?:Hello|Hi\s+there|Hey\s+there|Hi|Hey)\s+([^\n,!?]{3,90}?)\s+team\b/i);
    if (greetingMatch && greetingMatch[1]) {
      const full = greetingMatch[1].trim();
      hints.push(full);
      const shortName = full.split(/\s*(?:\|\||\|+|[-\u2013\u2014]|\(|@)\s*/)[0]?.trim();
      if (shortName && shortName.length >= 3 && shortName !== full) {
        hints.push(shortName);
      }
      const firstTwo = (shortName || full).split(/\s+/).slice(0, 2).join(' ').trim();
      if (firstTwo.length >= 4 && firstTwo !== full && firstTwo !== shortName) {
        hints.push(firstTwo);
      }
    }
    const previewForMatch = chatText.match(/preview\s+(?:for|tailored\s+to)\s+([^\n,!?]{3,75}?)(?:\s+(?:here|with|so|in)|[.!?]\s|$)/i);
    if (previewForMatch && previewForMatch[1]) {
      hints.push(previewForMatch[1].trim().replace(/\.+$/, ''));
    }

    return Array.from(new Set(hints));
  }

  function getLatestIncomingInActiveChat() {
    const main = document.querySelector('#main');
    if (!main) return null;
    const allMsgs = main.querySelectorAll('.message-in, .message-out');
    if (allMsgs.length === 0) return null;
    const lastMsg = allMsgs[allMsgs.length - 1];
    if (!lastMsg.classList.contains('message-in')) return null;
    const dataId = lastMsg.getAttribute('data-id') || lastMsg.closest('[data-id]')?.getAttribute('data-id') || '';
    if (/^true_/i.test(dataId)) return null;
    const txtEl = lastMsg.querySelector('span.selectable-text');
    const text = (txtEl?.textContent || lastMsg.textContent || '').trim();
    if (!text || SYSTEM_SNIPPET_RE.test(text) || OUR_OUTGOING_PITCH_RE.test(text)) return null;
    return { text, replyType: classifyReply(text) };
  }

  function getOutgoingBubblesInfo() {
    const main = document.querySelector('#main');
    if (!main) return { count: 0, lastText: '' };
    const outs = main.querySelectorAll('.message-out');
    if (outs.length === 0) return { count: 0, lastText: '' };
    const last = outs[outs.length - 1];
    const txtEl = last.querySelector('span.selectable-text');
    const lastText = (txtEl?.textContent || last.textContent || '').trim();
    return { count: outs.length, lastText };
  }

  function removeBar() {
    const el = document.getElementById(BAR_ID);
    if (el) el.remove();
  }

  function removeLinkPill() {
    const el = document.getElementById(LINK_PILL_ID);
    if (el) el.remove();
  }

  function renderUnmatchedLinkPill(chatTitle) {
    removeBar();
    if (!chatTitle || chatTitle.length < 2) {
      removeLinkPill();
      return;
    }

    let pill = document.getElementById(LINK_PILL_ID);
    if (!pill) {
      pill = document.createElement('div');
      pill.id = LINK_PILL_ID;
      pill.style.cssText = [
        'position:fixed',
        'top:68px',
        'right:20px',
        'z-index:99998',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif'
      ].join(';');
      document.body.appendChild(pill);
    }

    if (!linkSearchOpen) {
      pill.innerHTML = `
        <button id="q-open-link-search" type="button" title="Link this WhatsApp chat permanently to a Quarry lead" style="background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:999px;padding:6px 11px;font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;box-shadow:0 8px 20px rgba(0,0,0,0.35);">
          <span style="width:16px;height:16px;border-radius:4px;background:#10b981;color:#052e16;font-weight:800;font-size:10px;display:inline-flex;align-items:center;justify-content:center;">Q</span>
          <span>+ Link chat</span>
        </button>
      `;
      pill.querySelector('#q-open-link-search')?.addEventListener('click', () => {
        linkSearchOpen = true;
        renderUnmatchedLinkPill(chatTitle);
      });
      return;
    }

    pill.innerHTML = `
      <div style="width:310px;background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:12px;padding:10px;box-shadow:0 16px 36px rgba(0,0,0,0.5);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
          <strong style="font-size:12px;">Link "${escapeHtml(chatTitle.slice(0, 26))}" to Quarry</strong>
          <button id="q-close-link-search" type="button" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:15px;">×</button>
        </div>
        <input id="q-link-input" type="text" placeholder="Type clinic name or phone..." style="width:100%;box-sizing:border-box;background:#1e293b;color:#ffffff;border:1px solid #334155;border-radius:8px;padding:6px 8px;font-size:12px;outline:none;" />
        <div id="q-link-results" style="margin-top:6px;max-height:190px;overflow-y:auto;"></div>
      </div>
    `;

    pill.querySelector('#q-close-link-search')?.addEventListener('click', () => {
      linkSearchOpen = false;
      renderUnmatchedLinkPill(chatTitle);
    });

    const input = pill.querySelector('#q-link-input');
    const resultsBox = pill.querySelector('#q-link-results');
    if (input && resultsBox) {
      input.focus();
      let t = null;
      input.addEventListener('input', () => {
        if (t) clearTimeout(t);
        const val = input.value.trim();
        if (val.length < 2) {
          resultsBox.innerHTML = '';
          return;
        }
        t = setTimeout(async () => {
          const res = await runtimeSend({ type: 'QUARRY_LOOKUP', query: val, limit: 6 });
          const leads = Array.isArray(res.leads) ? res.leads : [];
          if (leads.length === 0) {
            resultsBox.innerHTML = '<div style="font-size:11px;color:#94a3b8;padding:6px;">No matching Quarry leads</div>';
            return;
          }
          resultsBox.innerHTML = leads.map((l, idx) => `
            <button data-bind-idx="${idx}" type="button" style="width:100%;text-align:left;background:#1e293b;color:#f8fafc;border:1px solid #334155;border-radius:8px;padding:6px 8px;margin-bottom:4px;cursor:pointer;">
              <div style="font-size:12px;font-weight:600;">${escapeHtml(l.business_name)}</div>
              <div style="font-size:10px;color:#94a3b8;">${escapeHtml([l.campaign_name, l.city, l.phone].filter(Boolean).join(' · '))}</div>
            </button>
          `).join('');
          resultsBox.querySelectorAll('[data-bind-idx]').forEach(btn => {
            btn.addEventListener('click', async () => {
              const lead = leads[Number(btn.getAttribute('data-bind-idx'))];
              if (!lead) return;
              btn.textContent = 'Linking...';
              const bindRes = await runtimeSend({ type: 'QUARRY_BIND_ALIAS', leadId: lead.id, alias: chatTitle });
              linkSearchOpen = false;
              removeLinkPill();
              const boundLead = bindRes.lead || { ...lead, whatsapp_alias: chatTitle };
              lookupCache.set(chatTitle, boundLead);
              activateMatchedLead(boundLead, chatTitle);
              flashSyncStatus('✓ Linked permanently');
            });
          });
        }, 250);
      });
    }
  }

  async function loadActiveActivities(leadId) {
    const res = await runtimeSend({ type: 'QUARRY_GET_ACTIVITIES', leadId });
    if (res.ok && activeLead && Number(activeLead.id) === Number(leadId)) {
      activeActivities = Array.isArray(res.activities) ? res.activities.slice(0, 4) : [];
      if (crmExpanded) renderBar(activeLead);
    }
  }

  function renderBar(lead) {
    removeLinkPill();
    activeLead = lead;
    let bar = document.getElementById(BAR_ID);
    if (!bar) {
      bar = document.createElement('div');
      bar.id = BAR_ID;
      bar.style.cssText = [
        'position:fixed',
        'top:68px',
        'right:20px',
        'z-index:99999',
        'width:405px',
        'max-width:calc(100vw - 40px)',
        'background:#0f172a',
        'color:#f8fafc',
        'border:1px solid #334155',
        'border-radius:14px',
        'padding:10px 12px',
        'box-shadow:0 16px 38px rgba(0,0,0,0.52)',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'font-size:12px',
        'line-height:1.35'
      ].join(';');
      document.body.appendChild(bar);
    }

    const cleanName = cleanBusinessName(lead.business_name);
    const stepText = lead.sequence_step > 0 ? `Msg ${lead.sequence_step}` : 'New';
    const dueText = lead.follow_up_at ? `Due ${formatShortDate(lead.follow_up_at)}` : '';
    const openText = Number(lead.preview_opens) > 0 ? `Opened ${lead.preview_opens}x` : '';
    const subParts = [lead.campaign_name, lead.city, lead.rating ? `${lead.rating}★` : '', stepText, dueText, openText].filter(Boolean);
    const latestIncoming = getLatestIncomingInActiveChat();
    const replyType = latestIncoming ? latestIncoming.replyType : 'human';
    const currentStage = lead.status || 'new';
    const st = STAGE_STYLES[currentStage] || STAGE_STYLES.new;

    const replyBadge = latestIncoming
      ? (replyType === 'auto'
          ? '<span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#312e81;color:#c7d2fe;border:1px solid #4338ca;">Bot</span>'
          : '<span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#064e3b;color:#6ee7b7;border:1px solid #059669;">Human</span>')
      : '';

    const stageOptions = [
      { value: 'new', label: 'New' },
      { value: 'messaged', label: 'Contacted' },
      { value: 'replied', label: 'Replied' },
      { value: 'won', label: 'Client' },
      { value: 'lost', label: 'Lost' }
    ].map(o => `<option value="${o.value}" ${currentStage === o.value ? 'selected' : ''}>${o.label}</option>`).join('');

    bar.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1;">
          <div style="width:24px;height:24px;border-radius:7px;background:#10b981;color:#052e16;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:12px;">Q</div>
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <strong title="${escapeHtml(lead.business_name)}" style="color:#ffffff;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:175px;">${escapeHtml(cleanName)}</strong>
              <select id="q-wa-stage" aria-label="Lead stage" style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:${st.bg};color:${st.fg};border:1px solid ${st.border};outline:none;cursor:pointer;">
                ${stageOptions}
              </select>
              ${replyBadge}
            </div>
            <div style="color:#94a3b8;font-size:10.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(subParts.join(' · ') || lead.phone || '')}</div>
          </div>
        </div>
        <button id="q-wa-close" type="button" title="Hide for this chat" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:15px;line-height:1;padding:2px 4px;">×</button>
      </div>

      ${syncFlashText ? `
        <div style="margin-top:6px;padding:4px 8px;border-radius:7px;background:#052e16;border:1px solid #15803d;color:#6ee7b7;font-size:11px;font-weight:600;">
          ${escapeHtml(syncFlashText)}
        </div>
      ` : ''}

      <div style="display:flex;align-items:center;gap:5px;margin-top:8px;flex-wrap:wrap;position:relative;">
        <div style="display:inline-flex;border-radius:8px;overflow:hidden;">
          <button id="q-wa-fill" type="button" title="Fill smart reply into WhatsApp box (you press Enter)" style="background:#2563eb;color:#ffffff;border:none;padding:5px 9px;font-size:11px;font-weight:600;cursor:pointer;">${replyType === 'auto' ? 'Fill Bot Reply' : 'Fill Reply'}</button>
          <button id="q-wa-fill-menu-btn" type="button" title="Choose reply template" style="background:#1d4ed8;color:#dbeafe;border:none;border-left:1px solid #3b82f6;padding:5px 6px;font-size:10px;cursor:pointer;">▾</button>
        </div>

        ${lead.preview_url ? `
          <button id="q-wa-copy" type="button" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:8px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;">Copy Link</button>
        ` : `
          <button id="q-wa-gen-preview" type="button" style="background:#059669;color:#ffffff;border:none;border-radius:8px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;">Generate Preview</button>
        `}

        <button id="q-wa-crm-toggle" type="button" style="background:${crmExpanded ? '#334155' : '#1e293b'};color:#f8fafc;border:1px solid #475569;border-radius:8px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;">CRM ${crmExpanded ? '▴' : '▾'}</button>
        <button id="q-wa-open" type="button" style="background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:5px 8px;font-size:11px;font-weight:500;cursor:pointer;">Quarry</button>

        ${replyMenuOpen ? `
          <div id="q-wa-reply-menu" style="position:absolute;top:31px;left:0;z-index:100001;width:210px;background:#0f172a;border:1px solid #475569;border-radius:10px;padding:4px;box-shadow:0 12px 28px rgba(0,0,0,0.6);">
            <button data-rmode="preview" type="button" style="width:100%;text-align:left;background:transparent;color:#f8fafc;border:none;border-radius:6px;padding:6px 8px;font-size:11px;cursor:pointer;">Send Preview Link (Human)</button>
            <button data-rmode="bot" type="button" style="width:100%;text-align:left;background:transparent;color:#f8fafc;border:none;border-radius:6px;padding:6px 8px;font-size:11px;cursor:pointer;">Forward to Manager (Bot)</button>
            <button data-rmode="followup2" type="button" style="width:100%;text-align:left;background:transparent;color:#f8fafc;border:none;border-radius:6px;padding:6px 8px;font-size:11px;cursor:pointer;">2nd Follow-Up</button>
            <button data-rmode="followup3" type="button" style="width:100%;text-align:left;background:transparent;color:#f8fafc;border:none;border-radius:6px;padding:6px 8px;font-size:11px;cursor:pointer;">3rd Final Follow-Up</button>
            <button data-rmode="video" type="button" style="width:100%;text-align:left;background:transparent;color:#6ee7b7;border:none;border-radius:6px;padding:6px 8px;font-size:11px;cursor:pointer;">Video Walkthrough Pitch</button>
          </div>
        ` : ''}
      </div>

      ${crmExpanded ? `
        <div style="margin-top:10px;padding-top:9px;border-top:1px solid #1e293b;display:flex;flex-direction:column;gap:8px;">
          <div>
            <div style="font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">Quick Note (saves live to Quarry)</div>
            <div style="display:flex;gap:5px;">
              <input id="q-wa-note-input" type="text" value="${escapeHtml(lead.notes || '')}" placeholder="e.g. Quoted $450, waiting on manager..." style="flex:1;background:#1e293b;color:#ffffff;border:1px solid #334155;border-radius:7px;padding:5px 8px;font-size:11px;outline:none;" />
              <button id="q-wa-note-save" type="button" style="background:#10b981;color:#052e16;border:none;border-radius:7px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;">Save</button>
            </div>
          </div>

          <div>
            <div style="font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">Follow-Up Snooze</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button data-snooze="1" type="button" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:4px 8px;font-size:10.5px;cursor:pointer;">Tomorrow</button>
              <button data-snooze="3" type="button" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:4px 8px;font-size:10.5px;cursor:pointer;">+3 Days</button>
              <button data-snooze="7" type="button" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:4px 8px;font-size:10.5px;cursor:pointer;">+7 Days</button>
              <button data-snooze="clear" type="button" style="background:#1e293b;color:#fca5a5;border:1px solid #334155;border-radius:6px;padding:4px 8px;font-size:10.5px;cursor:pointer;">Clear</button>
            </div>
          </div>

          ${activeActivities.length > 0 ? `
            <div>
              <div style="font-size:10px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">Recent Quarry Activity</div>
              <div style="display:flex;flex-direction:column;gap:4px;max-height:110px;overflow-y:auto;">
                ${activeActivities.map(a => `
                  <div style="background:#1e293b;border-radius:6px;padding:5px 7px;font-size:10.5px;">
                    <div style="color:#f8fafc;font-weight:600;">${escapeHtml(a.title)}</div>
                    ${a.details ? `<div style="color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(a.details)}</div>` : ''}
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:4px;border-top:1px solid #1e293b;font-size:10.5px;color:#cbd5e1;">
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;">
              <input id="q-pref-autosend" type="checkbox" ${prefs.autoSyncSends ? 'checked' : ''} />
              <span>Auto-sync sends</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;">
              <input id="q-pref-autoreply" type="checkbox" ${prefs.autoMarkReplied ? 'checked' : ''} />
              <span>Auto-mark replies</span>
            </label>
          </div>
        </div>
      ` : ''}
    `;

    // Wire events
    bar.querySelector('#q-wa-close')?.addEventListener('click', () => {
      dismissedKey = lastQueryKey;
      removeBar();
    });

    bar.querySelector('#q-wa-stage')?.addEventListener('change', async (e) => {
      const nextStatus = e.target.value;
      const res = await runtimeSend({ type: 'QUARRY_UPDATE_STAGE', leadId: lead.id, status: nextStatus });
      if (res.ok || res.queued) {
        activeLead = res.lead || { ...lead, status: nextStatus };
        flashSyncStatus(res.queued ? 'Queued (Quarry offline)' : `✓ Stage set to ${STAGE_STYLES[nextStatus]?.label || nextStatus}`);
        refreshServerQueue();
      }
    });

    bar.querySelector('#q-wa-fill')?.addEventListener('click', () => {
      replyMenuOpen = false;
      const draft = buildDraft(lead, 'smart', replyType);
      const res = fillWhatsAppComposer(draft);
      flashSyncStatus(res.filled ? 'Filled draft! Review & press Enter' : 'Copied to clipboard');
    });

    bar.querySelector('#q-wa-fill-menu-btn')?.addEventListener('click', () => {
      replyMenuOpen = !replyMenuOpen;
      renderBar(activeLead);
    });

    bar.querySelectorAll('[data-rmode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-rmode');
        replyMenuOpen = false;
        const draft = buildDraft(lead, mode, replyType);
        const res = fillWhatsAppComposer(draft);
        flashSyncStatus(res.filled ? 'Filled draft! Review & press Enter' : 'Copied to clipboard');
      });
    });

    bar.querySelector('#q-wa-copy')?.addEventListener('click', () => {
      if (!lead.preview_url) return;
      navigator.clipboard.writeText(lead.preview_url).then(() => {
        flashSyncStatus('✓ Preview link copied');
      }).catch(() => {});
    });

    bar.querySelector('#q-wa-gen-preview')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Generating...';
      const res = await runtimeSend({ type: 'QUARRY_GENERATE_PREVIEW', lead });
      if (res.ok && res.previewUrl) {
        activeLead = res.lead || { ...lead, preview_url: res.previewUrl };
        if (activeChatTitle) lookupCache.set(activeChatTitle, activeLead);
        flashSyncStatus('✓ Preview link ready & synced to Quarry');
      } else {
        btn.disabled = false;
        btn.textContent = 'Generate Preview';
        flashSyncStatus(res.error || 'Could not generate preview');
      }
    });

    bar.querySelector('#q-wa-crm-toggle')?.addEventListener('click', () => {
      crmExpanded = !crmExpanded;
      replyMenuOpen = false;
      renderBar(activeLead);
      if (crmExpanded) loadActiveActivities(lead.id);
    });

    bar.querySelector('#q-wa-open')?.addEventListener('click', () => {
      runtimeSend({ type: 'OPEN_QUARRY_LEAD', leadId: lead.id });
    });

    if (crmExpanded) {
      const noteInput = bar.querySelector('#q-wa-note-input');
      const saveNote = async () => {
        const val = (noteInput?.value || '').trim();
        if (!val) return;
        const res = await runtimeSend({ type: 'QUARRY_ADD_NOTE', leadId: lead.id, note: val });
        if (res.ok || res.queued) {
          activeLead = res.lead || { ...lead, notes: val };
          if (Array.isArray(res.activities)) activeActivities = res.activities.slice(0, 4);
          flashSyncStatus(res.queued ? 'Note queued offline' : '✓ Note saved to Quarry');
        }
      };
      bar.querySelector('#q-wa-note-save')?.addEventListener('click', saveNote);
      noteInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          saveNote();
        }
      });

      bar.querySelectorAll('[data-snooze]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const val = btn.getAttribute('data-snooze');
          const isClear = val === 'clear';
          const followUpDate = isClear ? null : addDaysIso(Number(val));
          const res = await runtimeSend({
            type: 'QUARRY_SCHEDULE_FOLLOWUP',
            leadId: lead.id,
            clear: isClear,
            followUpDate
          });
          if (res.ok || res.queued) {
            activeLead = res.lead || { ...lead, follow_up_at: followUpDate };
            flashSyncStatus(isClear ? '✓ Follow-up cleared' : `✓ Follow-up set for ${formatShortDate(followUpDate)}`);
            refreshServerQueue();
          }
        });
      });

      bar.querySelector('#q-pref-autosend')?.addEventListener('change', (e) => {
        savePrefs({ autoSyncSends: Boolean(e.target.checked) });
      });
      bar.querySelector('#q-pref-autoreply')?.addEventListener('change', (e) => {
        savePrefs({ autoMarkReplied: Boolean(e.target.checked) });
      });
    }
  }

  function activateMatchedLead(lead, chatTitle) {
    const isNewLead = String(trackedLeadId) !== String(lead.id);
    activeLead = lead;
    activeChatTitle = chatTitle || lead.business_name || '';

    if (isNewLead) {
      trackedLeadId = lead.id;
      const outInfo = getOutgoingBubblesInfo();
      trackedOutBaseline = outInfo.count;
      trackedLastOutText = outInfo.lastText;
      trackedChatReadyAt = Date.now() + 900;
      activeActivities = [];
      replyMenuOpen = false;
      // Silently bind chat alias once if header differs from Quarry name
      if (chatTitle && chatTitle.length >= 2 && !lead.whatsapp_alias && chatTitle.toLowerCase() !== String(lead.business_name || '').toLowerCase()) {
        runtimeSend({ type: 'QUARRY_BIND_ALIAS', leadId: lead.id, alias: chatTitle });
      }
    }

    renderBar(lead);
    if (crmExpanded && isNewLead) {
      loadActiveActivities(lead.id);
    }
  }

  // Passive Outgoing Send Detector (100% ban-safe: reacts only AFTER you press Enter!)
  async function checkForNewOutgoingSend() {
    if (!prefs.autoSyncSends || !activeLead || !activeLead.id) return;
    if (Date.now() < trackedChatReadyAt) return;
    if (String(trackedLeadId) !== String(activeLead.id)) return;

    const info = getOutgoingBubblesInfo();
    if (info.count > trackedOutBaseline || (info.lastText && info.lastText !== trackedLastOutText && info.count >= trackedOutBaseline && trackedOutBaseline > 0)) {
      const sentText = info.lastText;
      trackedOutBaseline = info.count;
      trackedLastOutText = sentText;
      if (!sentText) return;

      const res = await runtimeSend({
        type: 'QUARRY_SYNC_EVENT',
        leadId: activeLead.id,
        direction: 'outgoing',
        text: sentText,
        followUpDays: 3,
        chatAlias: activeChatTitle
      });

      if (res.ok && res.lead && !res.deduplicated) {
        activeLead = res.lead;
        if (Array.isArray(res.activities)) activeActivities = res.activities.slice(0, 4);
        detectedReplies.delete(activeLead.id);
        renderFocusRadar();
        refreshServerQueue();
        flashSyncStatus(`✓ Synced Msg ${res.lead.sequence_step || 1} to Quarry (Due ${formatShortDate(res.lead.follow_up_at)})`);
      }
    }
  }

  function focusWhatsAppChat(lead, chatTitleHint = '') {
    const pane = document.querySelector('#pane-side');
    const targets = [chatTitleHint, lead?.whatsapp_alias, lead?.business_name].filter(Boolean).map(s => s.toLowerCase());
    if (pane && targets.length > 0) {
      const rows = pane.querySelectorAll('[role="listitem"], [role="row"]');
      for (const row of rows) {
        const titleEl = row.querySelector('span[dir="auto"][title]') || row.querySelector('span[title]');
        const title = (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
        if (title && targets.includes(title.toLowerCase())) {
          const clickTarget = row.querySelector('[role="gridcell"]') || row;
          clickTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          clickTarget.click();
          drawerOpen = false;
          renderFocusRadar();
          setTimeout(syncActiveChat, 500);
          return;
        }
      }
    }
    // Fallback: open directly via WhatsApp Web phone link in the same tab
    const digits = String(lead?.phone_e164 || lead?.whatsapp || lead?.phone || '').replace(/\D/g, '');
    if (digits.length >= 6) {
      drawerOpen = false;
      window.location.href = `https://web.whatsapp.com/send/?phone=${digits}&type=phone_number&app_absent=0`;
    }
  }

  async function refreshServerQueue() {
    const res = await runtimeSend({ type: 'QUARRY_GET_QUEUE' });
    if (res.ok) {
      serverQueue = {
        dueToday: Array.isArray(res.dueToday) ? res.dueToday : [],
        hotOpens: Array.isArray(res.hotOpens) ? res.hotOpens : [],
        recentReplied: Array.isArray(res.recentReplied) ? res.recentReplied : []
      };
      renderFocusRadar();
    }
  }

  function renderFocusRadar() {
    const replyItems = Array.from(detectedReplies.values()).sort((a, b) => {
      if (a.replyType !== b.replyType) return a.replyType === 'human' ? -1 : 1;
      return b.lastSeenAt - a.lastSeenAt;
    });
    const humanCount = replyItems.filter(i => i.replyType === 'human').length;
    const autoCount = replyItems.length - humanCount;
    const dueCount = serverQueue.dueToday.length;
    const opensCount = serverQueue.hotOpens.length;

    let btn = document.getElementById(RADAR_BTN_ID);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = RADAR_BTN_ID;
      btn.type = 'button';
      btn.style.cssText = [
        'position:fixed',
        'bottom:72px',
        'right:20px',
        'z-index:99998',
        'display:flex',
        'align-items:center',
        'gap:7px',
        'padding:7px 12px',
        'border-radius:999px',
        'background:#0f172a',
        'color:#f8fafc',
        'border:1px solid #334155',
        'box-shadow:0 10px 24px rgba(0,0,0,0.45)',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'font-size:12px',
        'font-weight:600',
        'cursor:pointer'
      ].join(';');
      btn.addEventListener('click', () => {
        drawerOpen = !drawerOpen;
        lastDrawerSignature = '';
        if (drawerOpen) {
          scanChatListForReplies();
          refreshServerQueue();
        }
        renderFocusRadar();
      });
      document.body.appendChild(btn);
    }

    const badges = [];
    if (humanCount > 0) badges.push(`<span style="background:#059669;color:#ffffff;font-size:10px;padding:1px 6px;border-radius:999px;">${humanCount} reply</span>`);
    if (dueCount > 0) badges.push(`<span style="background:#d97706;color:#ffffff;font-size:10px;padding:1px 6px;border-radius:999px;">${dueCount} due</span>`);
    if (opensCount > 0) badges.push(`<span style="background:#2563eb;color:#ffffff;font-size:10px;padding:1px 6px;border-radius:999px;">${opensCount} hot</span>`);

    btn.style.borderColor = humanCount > 0 ? '#10b981' : (dueCount > 0 ? '#f59e0b' : '#334155');
    btn.innerHTML = `
      <span style="width:18px;height:18px;border-radius:5px;background:#10b981;color:#052e16;font-weight:800;font-size:11px;display:inline-flex;align-items:center;justify-content:center;">Q</span>
      <span>Focus</span>
      ${badges.join('')}
    `;

    let drawer = document.getElementById(RADAR_DRAWER_ID);
    if (!drawerOpen) {
      if (drawer) drawer.remove();
      lastDrawerSignature = '';
      return;
    }

    if (!drawer) {
      drawer = document.createElement('div');
      drawer.id = RADAR_DRAWER_ID;
      drawer.style.cssText = [
        'position:fixed',
        'bottom:114px',
        'right:20px',
        'z-index:99999',
        'width:365px',
        'max-height:460px',
        'display:flex',
        'flex-direction:column',
        'background:#0f172a',
        'color:#f8fafc',
        'border:1px solid #334155',
        'border-radius:14px',
        'box-shadow:0 18px 44px rgba(0,0,0,0.58)',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'overflow:hidden'
      ].join(';');
      document.body.appendChild(drawer);
    }

    const visibleReplies = replyItems.filter(i => repliesSubFilter === 'all' || i.replyType === repliesSubFilter);
    const sig = `${drawerTab}|${repliesSubFilter}|r:${visibleReplies.map(x => `${x.lead.id}:${x.replyType}:${x.previewText}`).join(',')}|d:${serverQueue.dueToday.map(x => x.id).join(',')}|o:${serverQueue.hotOpens.map(x => `${x.id}:${x.preview_opens}`).join(',')}`;
    if (sig === lastDrawerSignature && drawer.querySelector('#q-radar-list')) {
      return;
    }
    const prevScrollTop = drawer.querySelector('#q-radar-list')?.scrollTop || 0;
    lastDrawerSignature = sig;

    const tabStyle = (active) => active
      ? 'flex:1;background:#10b981;color:#052e16;border:none;border-radius:7px;padding:5px 6px;font-size:11px;font-weight:700;cursor:pointer;'
      : 'flex:1;background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:7px;padding:5px 6px;font-size:11px;font-weight:500;cursor:pointer;';

    const subPillStyle = (active) => active
      ? 'background:#334155;color:#ffffff;border:none;border-radius:999px;padding:2px 8px;font-size:10px;font-weight:700;cursor:pointer;'
      : 'background:transparent;color:#94a3b8;border:1px solid #334155;border-radius:999px;padding:2px 8px;font-size:10px;cursor:pointer;';

    let listHtml = '';
    if (drawerTab === 'replies') {
      listHtml = visibleReplies.length === 0
        ? '<div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:12px;">No incoming replies right now. Scroll your left WhatsApp chat list to scan older chats.</div>'
        : visibleReplies.map((it, idx) => `
          <div data-qreply="${idx}" style="padding:9px 10px;border-radius:10px;cursor:pointer;border:1px solid #1e293b;background:#111827;margin-bottom:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong style="font-size:12px;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cleanBusinessName(it.lead.business_name))}</strong>
              <span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;flex-shrink:0;${it.replyType === 'human' ? 'background:#064e3b;color:#6ee7b7;border:1px solid #059669;' : 'background:#312e81;color:#c7d2fe;border:1px solid #4338ca;'}">
                ${it.replyType === 'human' ? 'Human' : 'Bot'}
              </span>
            </div>
            <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${escapeHtml([it.lead.campaign_name, it.lead.city].filter(Boolean).join(' · '))}</div>
            <div style="font-size:11px;color:#cbd5e1;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">"${escapeHtml(it.previewText)}"</div>
          </div>
        `).join('');
    } else if (drawerTab === 'due') {
      listHtml = serverQueue.dueToday.length === 0
        ? '<div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:12px;">All caught up! Zero follow-ups due today.</div>'
        : serverQueue.dueToday.map((l, idx) => `
          <div data-qdue="${idx}" style="padding:9px 10px;border-radius:10px;cursor:pointer;border:1px solid #1e293b;background:#111827;margin-bottom:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong style="font-size:12px;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cleanBusinessName(l.business_name))}</strong>
              <span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#422006;color:#fcd34d;border:1px solid #a16207;flex-shrink:0;">Msg ${l.sequence_step || 1} · ${formatShortDate(l.follow_up_at)}</span>
            </div>
            <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${escapeHtml([l.campaign_name, l.city, l.phone].filter(Boolean).join(' · '))}</div>
          </div>
        `).join('');
    } else {
      listHtml = serverQueue.hotOpens.length === 0
        ? '<div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:12px;">No preview opens recorded yet.</div>'
        : serverQueue.hotOpens.map((l, idx) => `
          <div data-qopen="${idx}" style="padding:9px 10px;border-radius:10px;cursor:pointer;border:1px solid #1e293b;background:#111827;margin-bottom:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong style="font-size:12px;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(cleanBusinessName(l.business_name))}</strong>
              <span style="font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;background:#1e3a8a;color:#93c5fd;border:1px solid #2563eb;flex-shrink:0;">Opened ${l.preview_opens}x</span>
            </div>
            <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${escapeHtml([l.campaign_name, l.city, l.status].filter(Boolean).join(' · '))}</div>
          </div>
        `).join('');
    }

    drawer.innerHTML = `
      <div style="padding:10px 12px;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;gap:8px;background:#111827;">
        <div>
          <div style="font-size:13px;font-weight:700;color:#ffffff;">Quarry Focus Radar</div>
          <div style="font-size:10px;color:#94a3b8;">Click any clinic to jump straight to their chat</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button id="q-radar-rescan" type="button" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:7px;padding:4px 8px;font-size:10px;font-weight:600;cursor:pointer;">Sync</button>
          <button id="q-radar-close" type="button" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:16px;padding:0 4px;">×</button>
        </div>
      </div>
      <div style="padding:8px 10px;border-bottom:1px solid #1e293b;display:flex;gap:5px;">
        <button data-qtab="replies" type="button" style="${tabStyle(drawerTab === 'replies')}">Replies (${replyItems.length})</button>
        <button data-qtab="due" type="button" style="${tabStyle(drawerTab === 'due')}">Due (${dueCount})</button>
        <button data-qtab="opens" type="button" style="${tabStyle(drawerTab === 'opens')}">Hot (${opensCount})</button>
      </div>
      ${drawerTab === 'replies' ? `
        <div style="padding:6px 10px;border-bottom:1px solid #1e293b;display:flex;gap:5px;">
          <button data-qsub="all" type="button" style="${subPillStyle(repliesSubFilter === 'all')}">All (${replyItems.length})</button>
          <button data-qsub="human" type="button" style="${subPillStyle(repliesSubFilter === 'human')}">Human (${humanCount})</button>
          <button data-qsub="auto" type="button" style="${subPillStyle(repliesSubFilter === 'auto')}">Bot (${autoCount})</button>
        </div>
      ` : ''}
      <div id="q-radar-list" style="overflow-y:auto;max-height:320px;padding:7px;">
        ${listHtml}
      </div>
    `;

    drawer.querySelector('#q-radar-close')?.addEventListener('click', () => {
      drawerOpen = false;
      renderFocusRadar();
    });
    drawer.querySelector('#q-radar-rescan')?.addEventListener('click', () => {
      lookupCache.clear();
      lastDrawerSignature = '';
      scanChatListForReplies();
      refreshServerQueue();
    });
    drawer.querySelectorAll('[data-qtab]').forEach(el => {
      el.addEventListener('click', () => {
        drawerTab = el.getAttribute('data-qtab') || 'replies';
        lastDrawerSignature = '';
        renderFocusRadar();
      });
    });
    drawer.querySelectorAll('[data-qsub]').forEach(el => {
      el.addEventListener('click', () => {
        repliesSubFilter = el.getAttribute('data-qsub') || 'all';
        lastDrawerSignature = '';
        renderFocusRadar();
      });
    });
    drawer.querySelectorAll('[data-qreply]').forEach(el => {
      el.addEventListener('click', () => {
        const it = visibleReplies[Number(el.getAttribute('data-qreply'))];
        if (it) focusWhatsAppChat(it.lead, it.chatTitle);
      });
    });
    drawer.querySelectorAll('[data-qdue]').forEach(el => {
      el.addEventListener('click', () => {
        const l = serverQueue.dueToday[Number(el.getAttribute('data-qdue'))];
        if (l) focusWhatsAppChat(l, l.whatsapp_alias || l.business_name);
      });
    });
    drawer.querySelectorAll('[data-qopen]').forEach(el => {
      el.addEventListener('click', () => {
        const l = serverQueue.hotOpens[Number(el.getAttribute('data-qopen'))];
        if (l) focusWhatsAppChat(l, l.whatsapp_alias || l.business_name);
      });
    });

    const nextList = drawer.querySelector('#q-radar-list');
    if (nextList && prevScrollTop > 0) {
      nextList.scrollTop = prevScrollTop;
    }
  }

  let scanningList = false;
  async function scanChatListForReplies() {
    if (scanningList) return;
    const pane = document.querySelector('#pane-side');
    if (!pane) return;
    scanningList = true;

    try {
      const rows = pane.querySelectorAll('[role="listitem"], [role="row"]');
      const candidates = [];
      const outgoingTitles = new Set();

      for (const row of rows) {
        const titleEl = row.querySelector('span[dir="auto"][title]') || row.querySelector('span[title]');
        const chatTitle = (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
        if (!chatTitle || chatTitle.length < 2) continue;

        const hasOutgoingIcon = Boolean(
          row.querySelector('[data-icon*="dblcheck"], [data-icon*="check"], [data-icon="status-time"], [data-icon="msg-time"], svg[aria-label*="Read"], svg[aria-label*="Delivered"], svg[aria-label*="Sent"]')
        );

        const spans = Array.from(row.querySelectorAll('span[dir="ltr"], span[dir="auto"]'))
          .map(s => (s.textContent || '').trim())
          .filter(t => t && t !== chatTitle && !/^\d{1,2}:\d{2}\s*(AM|PM)?$/i.test(t) && !/^(Yesterday|Today|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(t));
        const previewText = spans[spans.length - 1] || '';

        const isSystemOrOutgoing = !previewText || SYSTEM_SNIPPET_RE.test(previewText) || /^You:/i.test(previewText) || OUR_OUTGOING_PITCH_RE.test(previewText);
        if (hasOutgoingIcon || isSystemOrOutgoing) {
          outgoingTitles.add(chatTitle.toLowerCase());
          continue;
        }
        candidates.push({ chatTitle, previewText });
      }

      for (const [leadId, entry] of detectedReplies.entries()) {
        if (outgoingTitles.has(entry.chatTitle.toLowerCase())) {
          detectedReplies.delete(leadId);
        }
      }

      const uncached = candidates.map(c => c.chatTitle).filter(t => !lookupCache.has(t));
      if (uncached.length > 0) {
        const res = await runtimeSend({ type: 'QUARRY_LOOKUP_BATCH', queries: uncached });
        if (res.ok && res.matches) {
          for (const t of uncached) {
            lookupCache.set(t, res.matches[t] || null);
          }
        }
      }

      const now = Date.now();
      for (const c of candidates) {
        const lead = lookupCache.get(c.chatTitle);
        if (!lead || !lead.id) continue;
        const replyType = classifyReply(c.previewText);
        detectedReplies.set(lead.id, {
          lead,
          chatTitle: c.chatTitle,
          previewText: c.previewText,
          replyType,
          lastSeenAt: now
        });

        // Auto-mark real human replies in Quarry once per unique reply snippet
        if (replyType === 'human' && prefs.autoMarkReplied && lead.status !== 'replied' && lead.status !== 'won') {
          const rKey = `${lead.id}:${c.previewText.slice(0, 40)}`;
          if (!syncedHumanReplyKeys.has(rKey)) {
            syncedHumanReplyKeys.add(rKey);
            runtimeSend({
              type: 'QUARRY_SYNC_EVENT',
              leadId: lead.id,
              direction: 'incoming',
              replyType: 'human',
              text: c.previewText,
              autoMarkReplied: true,
              chatAlias: c.chatTitle
            }).then(syncRes => {
              if (syncRes.ok && syncRes.lead) {
                lookupCache.set(c.chatTitle, syncRes.lead);
                if (activeLead && Number(activeLead.id) === Number(lead.id)) {
                  activeLead = syncRes.lead;
                  renderBar(activeLead);
                }
              }
            });
          }
        }
      }

      renderFocusRadar();
    } finally {
      scanningList = false;
    }
  }

  async function syncActiveChat() {
    const headerTitle = getHeaderTitle();
    const hints = getActiveChatHints();
    if (hints.length === 0) {
      lastQueryKey = '';
      activeLead = null;
      trackedLeadId = null;
      removeBar();
      removeLinkPill();
      return;
    }

    const latestIncoming = getLatestIncomingInActiveChat();
    const key = `${hints.join('||')}::${latestIncoming ? latestIncoming.replyType : 'out'}`;
    if (key === lastQueryKey) {
      checkForNewOutgoingSend();
      return;
    }
    lastQueryKey = key;
    if (key === dismissedKey) {
      removeBar();
      return;
    }

    const myToken = ++lookupToken;
    let matched = null;
    let hadTransportError = false;
    for (const h of hints) {
      const res = await runtimeSend({ type: 'QUARRY_LOOKUP', query: h, limit: 3 });
      if (myToken !== lookupToken) return;
      if (!res.ok) {
        hadTransportError = true;
        continue;
      }
      if (Array.isArray(res.leads) && res.leads.length > 0) {
        matched = res.leads[0];
        break;
      }
    }

    if (myToken !== lookupToken) return;
    if (matched) {
      activateMatchedLead(matched, headerTitle);
      if (latestIncoming) {
        detectedReplies.set(matched.id, {
          lead: matched,
          chatTitle: headerTitle || matched.business_name,
          previewText: latestIncoming.text.slice(0, 120),
          replyType: latestIncoming.replyType,
          lastSeenAt: Date.now()
        });
        renderFocusRadar();

        if (latestIncoming.replyType === 'human' && prefs.autoMarkReplied && matched.status !== 'replied' && matched.status !== 'won') {
          const rKey = `${matched.id}:${latestIncoming.text.slice(0, 40)}`;
          if (!syncedHumanReplyKeys.has(rKey)) {
            syncedHumanReplyKeys.add(rKey);
            const syncRes = await runtimeSend({
              type: 'QUARRY_SYNC_EVENT',
              leadId: matched.id,
              direction: 'incoming',
              replyType: 'human',
              text: latestIncoming.text.slice(0, 180),
              autoMarkReplied: true,
              chatAlias: headerTitle
            });
            if (syncRes.ok && syncRes.lead) {
              activeLead = syncRes.lead;
              flashSyncStatus('✓ Human reply auto-synced to Replied');
            }
          }
        }
      } else if (detectedReplies.has(matched.id)) {
        detectedReplies.delete(matched.id);
        renderFocusRadar();
      }
    } else {
      activeLead = null;
      trackedLeadId = null;
      if (hadTransportError) {
        lastQueryKey = '';
        setTimeout(() => { syncActiveChat(); }, 1000);
      } else {
        renderUnmatchedLinkPill(headerTitle);
      }
    }
  }

  let debounceTimer = null;
  const scheduleSync = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      syncActiveChat();
      checkForNewOutgoingSend();
      scanChatListForReplies();
    }, 450);
  };

  const observer = new MutationObserver(() => {
    scheduleSync();
  });

  function start() {
    observer.observe(document.body, { childList: true, subtree: true });
    syncActiveChat();
    scanChatListForReplies();
    refreshServerQueue();
    setInterval(() => {
      syncActiveChat();
      checkForNewOutgoingSend();
      scanChatListForReplies();
    }, 3500);
    setInterval(refreshServerQueue, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
