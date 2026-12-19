// Quarry Companion v1.2.0 - WhatsApp Web Live CRM Bar + Incoming Replies Radar
// 1. Detects the active WhatsApp chat, looks up the matching lead in Quarry, and shows a CRM card.
// 2. Scans your WhatsApp chat list for EVERY Quarry clinic that sent a message back (human OR auto-greeting).
// 3. Provides a compact "Q Replies (N)" drawer and 1-click "Fill Reply" (ban-safe: you review & press Enter).
(function () {
  if (window.__QUARRY_WA_CRM_LOADED__) return;
  window.__QUARRY_WA_CRM_LOADED__ = true;

  const BAR_ID = 'quarry-wa-crm-bar';
  const RADAR_BTN_ID = 'quarry-wa-replies-btn';
  const RADAR_DRAWER_ID = 'quarry-wa-replies-drawer';

  let lastQueryKey = '';
  let dismissedKey = '';
  let activeLead = null;
  let lookupToken = 0;

  let drawerOpen = false;
  let drawerFilter = 'all'; // 'all' | 'human' | 'auto'
  const lookupCache = new Map(); // chatTitle -> lead | null
  const detectedReplies = new Map(); // lead.id -> { lead, chatTitle, previewText, replyType, lastSeenAt }

  const STAGE_STYLES = {
    new: { label: 'New', bg: '#1e293b', fg: '#cbd5e1', border: '#334155' },
    contact_found: { label: 'Verified', bg: '#172554', fg: '#93c5fd', border: '#1d4ed8' },
    messaged: { label: 'Contacted', bg: '#422006', fg: '#fcd34d', border: '#a16207' },
    replied: { label: 'Replied', bg: '#052e16', fg: '#4ade80', border: '#15803d' },
    won: { label: 'Client', bg: '#064e3b', fg: '#34d399', border: '#059669' },
    lost: { label: 'Lost', bg: '#450a0a', fg: '#fca5a5', border: '#b91c1c' }
  };

  const AUTO_GREETING_RE = new RegExp([
    'thank\\s*you\\s*for\\s*(contacting|reaching\\s*out|choosing|messaging|your\\s*message)',
    'thanks\\s*for\\s*(contacting|reaching\\s*out|choosing|messaging)',
    'glad\\s*to\\s*be\\s*at\\s*your\\s*service',
    'unavailable\\s*right\\s*now',
    'will\\s*respond\\s*as\\s*soon\\s*as',
    'will\\s*be\\s*with\\s*you\\s*shortly',
    'please\\s*let\\s*us\\s*know\\s*how\\s*we\\s*can\\s*help',
    'clinic\\s*timings|working\\s*hours|official\\s*working',
    'automated|auto.?reply|secure\\s*service\\s*from\\s*meta',
    'welcome\\s*to\\s+.{2,40}!',
    'يرحب\\s*بكم|شكرا\\s*لتواصلك|شكراً\\s*لتواصلك|يسعدنا\\s*أن\\s*نكون\\s*في\\s*خدمتكم|سيتم\\s*التواصل\\s*معكم'
  ].join('|'), 'i');

  const SYSTEM_SNIPPET_RE = /turned off disappearing|disappearing messages|security code changed|you reacted|end-to-end encrypted/i;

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

  function buildSuggestedReply(lead, replyType) {
    const name = lead?.business_name || 'your clinic';
    const link = lead?.preview_url || '';
    if (replyType === 'auto') {
      if (link) {
        return `Hi ${name} team, thanks! Could you please forward this quick website preview we built for ${name} to whoever handles your website or marketing? ${link} - happy to walk them through it in 2 minutes.`;
      }
      return `Hi ${name} team, thanks! Could you please connect me with whoever handles your website or marketing? I put together a quick website preview for ${name} and would love to share it.`;
    }
    if (link) {
      return `Thanks for getting back to me! Here is the quick website preview I built for ${name}: ${link} - let me know what you think, happy to customize anything you want.`;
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
      // Select any existing draft in the composer before replacing cleanly
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(box);
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand('insertText', false, text);
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return { filled: true, copied: false };
    } catch {
      navigator.clipboard?.writeText(text).catch(() => {});
      return { filled: false, copied: true };
    }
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

    const header = main.querySelector('header');
    if (header) {
      const titleEl =
        header.querySelector('[data-testid="conversation-info-header-chat-title"]') ||
        header.querySelector('span[dir="auto"][title]') ||
        header.querySelector('span[dir="auto"]');
      const titleText = (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
      if (titleText && titleText.length >= 2) {
        hints.push(titleText);
      }
    }

    // Fallback: extract business name from our own outgoing Quarry 1st message
    const outBubbles = main.querySelectorAll('.message-out span.selectable-text');
    for (let i = 0; i < Math.min(outBubbles.length, 6); i++) {
      const txt = (outBubbles[i].textContent || '').trim();
      const m = txt.match(/^(?:Hello|Hi\s+there|Hey\s+there|Hi|Hey)\s+(.+?)\s+team\b/i);
      if (m && m[1] && m[1].trim().length >= 3) {
        hints.push(m[1].trim());
        break;
      }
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
    const txtEl = lastMsg.querySelector('span.selectable-text');
    const text = (txtEl?.textContent || lastMsg.textContent || '').trim();
    return {
      text,
      replyType: classifyReply(text)
    };
  }

  function removeBar() {
    const el = document.getElementById(BAR_ID);
    if (el) el.remove();
  }

  function renderBar(lead) {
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
        'max-width:460px',
        'min-width:300px',
        'background:#111827',
        'color:#f9fafb',
        'border:1px solid #1f2937',
        'border-radius:14px',
        'padding:10px 12px',
        'box-shadow:0 12px 32px rgba(0,0,0,0.45)',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'font-size:12px',
        'line-height:1.35'
      ].join(';');
      document.body.appendChild(bar);
    }

    const st = STAGE_STYLES[lead.status] || STAGE_STYLES.new;
    const stepText = lead.sequence_step > 0 ? `Msg ${lead.sequence_step}` : '';
    const subParts = [lead.campaign_name, lead.city, lead.rating ? `${lead.rating}★ (${lead.reviews_count || 0})` : '', stepText].filter(Boolean);
    const showRepliedBtn = lead.status !== 'replied' && lead.status !== 'won';
    const showClientBtn = lead.status === 'replied';
    const latestIncoming = getLatestIncomingInActiveChat();
    const replyType = latestIncoming ? latestIncoming.replyType : 'human';
    const replyBadge = latestIncoming
      ? (replyType === 'auto'
          ? `<span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#312e81;color:#c7d2fe;border:1px solid #4338ca;">Auto-Greeting</span>`
          : `<span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:#064e3b;color:#6ee7b7;border:1px solid #059669;">Human Reply</span>`)
      : '';

    bar.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <div style="width:24px;height:24px;border-radius:7px;background:#10b981;color:#052e16;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:12px;">Q</div>
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong style="color:#ffffff;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px;">${escapeHtml(lead.business_name)}</strong>
              <span style="font-size:10px;font-weight:600;padding:1px 7px;border-radius:999px;background:${st.bg};color:${st.fg};border:1px solid ${st.border};">${escapeHtml(st.label)}</span>
              ${replyBadge}
            </div>
            <div style="color:#9ca3af;font-size:11px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:360px;">${escapeHtml(subParts.join(' · ') || lead.phone || '')}</div>
          </div>
        </div>
        <button id="q-wa-close" type="button" title="Hide for this chat" style="background:transparent;border:none;color:#9ca3af;cursor:pointer;font-size:15px;line-height:1;padding:2px 4px;">×</button>
      </div>
      <div style="display:flex;align-items:center;gap:6px;margin-top:9px;flex-wrap:wrap;">
        <button id="q-wa-fill" type="button" title="Fill tailored reply into WhatsApp box (you press Enter)" style="background:#2563eb;color:#ffffff;border:none;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;">${replyType === 'auto' ? 'Fill Bot Reply' : 'Fill Reply'}</button>
        ${showRepliedBtn ? `<button id="q-wa-replied" type="button" style="background:#059669;color:#ffffff;border:none;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;">Mark Replied</button>` : ''}
        ${showClientBtn ? `<button id="q-wa-won" type="button" style="background:#10b981;color:#052e16;border:none;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;">Mark Client</button>` : ''}
        ${lead.preview_url ? `<button id="q-wa-copy" type="button" style="background:#1f2937;color:#e5e7eb;border:1px solid #374151;border-radius:8px;padding:5px 9px;font-size:11px;font-weight:600;cursor:pointer;">Copy Link</button>` : ''}
        <button id="q-wa-open" type="button" style="background:#1f2937;color:#e5e7eb;border:1px solid #374151;border-radius:8px;padding:5px 9px;font-size:11px;font-weight:500;cursor:pointer;">Quarry</button>
      </div>
    `;

    const closeBtn = bar.querySelector('#q-wa-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        dismissedKey = lastQueryKey;
        removeBar();
      });
    }

    const fillBtn = bar.querySelector('#q-wa-fill');
    if (fillBtn) {
      fillBtn.addEventListener('click', () => {
        const draft = buildSuggestedReply(lead, replyType);
        const res = fillWhatsAppComposer(draft);
        fillBtn.textContent = res.filled ? 'Filled! Press Enter' : 'Copied to Clipboard';
        setTimeout(() => {
          fillBtn.textContent = replyType === 'auto' ? 'Fill Bot Reply' : 'Fill Reply';
        }, 2000);
      });
    }

    const repliedBtn = bar.querySelector('#q-wa-replied');
    if (repliedBtn) {
      repliedBtn.addEventListener('click', () => {
        repliedBtn.textContent = 'Saving...';
        repliedBtn.disabled = true;
        chrome.runtime.sendMessage({ type: 'QUARRY_UPDATE_STAGE', leadId: lead.id, status: 'replied' }, (resp) => {
          if (resp && resp.ok) {
            renderBar({ ...lead, status: 'replied' });
          } else {
            repliedBtn.textContent = 'Retry';
            repliedBtn.disabled = false;
          }
        });
      });
    }

    const wonBtn = bar.querySelector('#q-wa-won');
    if (wonBtn) {
      wonBtn.addEventListener('click', () => {
        wonBtn.textContent = 'Saving...';
        wonBtn.disabled = true;
        chrome.runtime.sendMessage({ type: 'QUARRY_UPDATE_STAGE', leadId: lead.id, status: 'won' }, (resp) => {
          if (resp && resp.ok) {
            renderBar({ ...lead, status: 'won' });
          } else {
            wonBtn.textContent = 'Retry';
            wonBtn.disabled = false;
          }
        });
      });
    }

    const copyBtn = bar.querySelector('#q-wa-copy');
    if (copyBtn && lead.preview_url) {
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(lead.preview_url).then(() => {
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy Link'; }, 1600);
        }).catch(() => {});
      });
    }

    const openBtn = bar.querySelector('#q-wa-open');
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'OPEN_QUARRY_LEAD', leadId: lead.id });
      });
    }
  }

  function sendLookup(query) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'QUARRY_LOOKUP', query }, (resp) => {
          if (chrome.runtime.lastError || !resp || !resp.ok) return resolve([]);
          resolve(Array.isArray(resp.leads) ? resp.leads : []);
        });
      } catch {
        resolve([]);
      }
    });
  }

  function sendLookupBatch(queries) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'QUARRY_LOOKUP_BATCH', queries }, (resp) => {
          if (chrome.runtime.lastError || !resp || !resp.ok) return resolve({});
          resolve(resp.matches || {});
        });
      } catch {
        resolve({});
      }
    });
  }

  // Click a chat row in #pane-side matching chatTitle (or open via phone fallback)
  function focusWhatsAppChat(item) {
    const pane = document.querySelector('#pane-side');
    if (pane) {
      const rows = pane.querySelectorAll('[role="listitem"], [role="row"]');
      for (const row of rows) {
        const titleEl = row.querySelector('span[dir="auto"][title]') || row.querySelector('span[title]');
        const title = (titleEl?.getAttribute('title') || titleEl?.textContent || '').trim();
        if (title && title.toLowerCase() === item.chatTitle.toLowerCase()) {
          const clickTarget = row.querySelector('[role="gridcell"]') || row;
          clickTarget.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          clickTarget.click();
          drawerOpen = false;
          renderRepliesRadar();
          setTimeout(syncActiveChat, 500);
          return;
        }
      }
    }
    // Fallback if chat scrolled out of virtual DOM: open directly by phone number
    const digits = String(item.lead?.phone_e164 || item.lead?.phone || '').replace(/\D/g, '');
    if (digits.length >= 6) {
      window.location.href = `https://web.whatsapp.com/send/?phone=${digits}&type=phone_number&app_absent=0`;
    }
  }

  function renderRepliesRadar() {
    const items = Array.from(detectedReplies.values()).sort((a, b) => {
      // Human replies first, then Auto-Greetings, newest first
      if (a.replyType !== b.replyType) return a.replyType === 'human' ? -1 : 1;
      return b.lastSeenAt - a.lastSeenAt;
    });
    const humanCount = items.filter(i => i.replyType === 'human').length;
    const autoCount = items.length - humanCount;

    let btn = document.getElementById(RADAR_BTN_ID);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = RADAR_BTN_ID;
      btn.type = 'button';
      btn.style.cssText = [
        'position:fixed',
        'bottom:78px',
        'right:20px',
        'z-index:99998',
        'background:#111827',
        'color:#f9fafb',
        'border:1px solid #10b981',
        'border-radius:999px',
        'padding:7px 13px',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'font-size:12px',
        'font-weight:600',
        'cursor:pointer',
        'display:flex',
        'align-items:center',
        'gap:7px',
        'box-shadow:0 8px 24px rgba(0,0,0,0.45)'
      ].join(';');
      btn.addEventListener('click', () => {
        drawerOpen = !drawerOpen;
        if (drawerOpen) scanChatListForReplies();
        renderRepliesRadar();
      });
      document.body.appendChild(btn);
    }

    btn.innerHTML = `
      <span style="width:18px;height:18px;border-radius:5px;background:#10b981;color:#052e16;font-weight:800;display:inline-flex;align-items:center;justify-content:center;font-size:11px;">Q</span>
      <span>Replies (${items.length})</span>
      ${humanCount > 0 ? `<span style="background:#059669;color:#ffffff;border-radius:999px;padding:1px 6px;font-size:10px;">${humanCount} human</span>` : ''}
    `;

    let drawer = document.getElementById(RADAR_DRAWER_ID);
    if (!drawerOpen) {
      if (drawer) drawer.remove();
      return;
    }

    if (!drawer) {
      drawer = document.createElement('div');
      drawer.id = RADAR_DRAWER_ID;
      drawer.style.cssText = [
        'position:fixed',
        'bottom:122px',
        'right:20px',
        'z-index:99999',
        'width:380px',
        'max-height:460px',
        'background:#0f172a',
        'color:#f8fafc',
        'border:1px solid #334155',
        'border-radius:14px',
        'box-shadow:0 16px 40px rgba(0,0,0,0.55)',
        'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
        'display:flex',
        'flex-direction:column',
        'overflow:hidden'
      ].join(';');
      document.body.appendChild(drawer);
    }

    const visibleItems = items.filter(i => drawerFilter === 'all' || i.replyType === drawerFilter);

    const pillStyle = (active) => active
      ? 'background:#10b981;color:#052e16;border:none;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:700;cursor:pointer;'
      : 'background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:500;cursor:pointer;';

    drawer.innerHTML = `
      <div style="padding:10px 12px;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;gap:8px;background:#111827;">
        <div>
          <div style="font-size:13px;font-weight:700;color:#ffffff;">Incoming Quarry Replies</div>
          <div style="font-size:10px;color:#94a3b8;">Scroll your chat list to scan older chats</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button id="q-radar-rescan" type="button" style="background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:7px;padding:4px 8px;font-size:10px;font-weight:600;cursor:pointer;">Rescan</button>
          <button id="q-radar-close" type="button" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;font-size:16px;padding:0 4px;">×</button>
        </div>
      </div>
      <div style="padding:8px 12px;border-bottom:1px solid #1e293b;display:flex;align-items:center;gap:6px;">
        <button data-qfilter="all" type="button" style="${pillStyle(drawerFilter === 'all')}">All (${items.length})</button>
        <button data-qfilter="human" type="button" style="${pillStyle(drawerFilter === 'human')}">Human (${humanCount})</button>
        <button data-qfilter="auto" type="button" style="${pillStyle(drawerFilter === 'auto')}">Auto-Greeting (${autoCount})</button>
      </div>
      <div id="q-radar-list" style="overflow-y:auto;max-height:330px;padding:6px;">
        ${visibleItems.length === 0 ? `
          <div style="padding:24px 12px;text-align:center;color:#94a3b8;font-size:12px;">
            No matching incoming Quarry replies detected yet. Scroll your left WhatsApp chat list to scan more chats.
          </div>
        ` : visibleItems.map((it, idx) => `
          <div data-qitem="${idx}" style="padding:9px 10px;border-radius:10px;cursor:pointer;border:1px solid #1e293b;background:#111827;margin-bottom:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong style="font-size:12px;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(it.lead.business_name)}</strong>
              <span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;flex-shrink:0;${it.replyType === 'human' ? 'background:#064e3b;color:#6ee7b7;border:1px solid #059669;' : 'background:#312e81;color:#c7d2fe;border:1px solid #4338ca;'}">
                ${it.replyType === 'human' ? 'Human' : 'Auto-Greeting'}
              </span>
            </div>
            <div style="font-size:10px;color:#94a3b8;margin-top:2px;">${escapeHtml([it.lead.campaign_name, it.lead.city].filter(Boolean).join(' · '))}</div>
            <div style="font-size:11px;color:#cbd5e1;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">"${escapeHtml(it.previewText)}"</div>
          </div>
        `).join('')}
      </div>
    `;

    drawer.querySelector('#q-radar-close')?.addEventListener('click', () => {
      drawerOpen = false;
      renderRepliesRadar();
    });

    drawer.querySelector('#q-radar-rescan')?.addEventListener('click', () => {
      lookupCache.clear();
      scanChatListForReplies();
    });

    drawer.querySelectorAll('[data-qfilter]').forEach(el => {
      el.addEventListener('click', () => {
        drawerFilter = el.getAttribute('data-qfilter') || 'all';
        renderRepliesRadar();
      });
    });

    drawer.querySelectorAll('[data-qitem]').forEach(el => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-qitem'));
        const item = visibleItems[idx];
        if (item) focusWhatsAppChat(item);
      });
    });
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

        // Check if the latest message in this chat is outgoing (has checkmarks or clock icon)
        const hasOutgoingIcon = Boolean(
          row.querySelector('span[data-icon="status-dblcheck"], span[data-icon="status-check"], span[data-icon="status-time"], span[data-icon="msg-dblcheck"], span[data-icon="msg-check"]')
        );

        // Extract last message snippet (second line in chat row)
        const spans = Array.from(row.querySelectorAll('span[dir="ltr"], span[dir="auto"]'))
          .map(s => (s.textContent || '').trim())
          .filter(t => t && t !== chatTitle && !/^\d{1,2}:\d{2}\s*(AM|PM)?$/i.test(t) && !/^(Yesterday|Today|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(t));
        const previewText = spans[spans.length - 1] || '';

        const isSystemOrReaction = !previewText || SYSTEM_SNIPPET_RE.test(previewText) || /^You:/i.test(previewText);
        if (hasOutgoingIcon || isSystemOrReaction) {
          outgoingTitles.add(chatTitle.toLowerCase());
          continue;
        }

        candidates.push({ chatTitle, previewText });
      }

      // Remove leads whose latest message is now outgoing (you already replied to them!)
      for (const [leadId, entry] of detectedReplies.entries()) {
        if (outgoingTitles.has(entry.chatTitle.toLowerCase())) {
          detectedReplies.delete(leadId);
        }
      }

      // Batch-lookup any uncached chat titles against local Quarry
      const uncached = candidates
        .map(c => c.chatTitle)
        .filter(t => !lookupCache.has(t));

      if (uncached.length > 0) {
        const matches = await sendLookupBatch(uncached);
        for (const t of uncached) {
          lookupCache.set(t, matches[t] || null);
        }
      }

      const now = Date.now();
      for (const c of candidates) {
        const lead = lookupCache.get(c.chatTitle);
        if (!lead || !lead.id) continue;
        detectedReplies.set(lead.id, {
          lead,
          chatTitle: c.chatTitle,
          previewText: c.previewText,
          replyType: classifyReply(c.previewText),
          lastSeenAt: now
        });
      }

      renderRepliesRadar();
    } finally {
      scanningList = false;
    }
  }

  async function syncActiveChat() {
    const hints = getActiveChatHints();
    if (hints.length === 0) {
      lastQueryKey = '';
      removeBar();
      return;
    }

    const latestIncoming = getLatestIncomingInActiveChat();
    const key = `${hints.join('||')}::${latestIncoming ? latestIncoming.replyType : 'out'}`;
    if (key === lastQueryKey) return;
    lastQueryKey = key;
    if (key === dismissedKey) {
      removeBar();
      return;
    }

    const myToken = ++lookupToken;
    let matched = null;
    for (const h of hints) {
      const leads = await sendLookup(h);
      if (myToken !== lookupToken) return;
      if (leads.length > 0) {
        matched = leads[0];
        break;
      }
    }

    if (myToken !== lookupToken) return;
    if (matched) {
      renderBar(matched);
      // If active chat's latest message is incoming, ensure it's tracked in Replies Radar too
      if (latestIncoming) {
        detectedReplies.set(matched.id, {
          lead: matched,
          chatTitle: hints[0] || matched.business_name,
          previewText: latestIncoming.text.slice(0, 120),
          replyType: latestIncoming.replyType,
          lastSeenAt: Date.now()
        });
        renderRepliesRadar();
      } else if (detectedReplies.has(matched.id)) {
        detectedReplies.delete(matched.id);
        renderRepliesRadar();
      }
    } else {
      activeLead = null;
      removeBar();
    }
  }

  let debounceTimer = null;
  const scheduleSync = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      syncActiveChat();
      scanChatListForReplies();
    }, 550);
  };

  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.body, { childList: true, subtree: true });
  setInterval(() => {
    syncActiveChat();
    scanChatListForReplies();
  }, 3000);
  setTimeout(() => {
    syncActiveChat();
    scanChatListForReplies();
  }, 1500);
})();
