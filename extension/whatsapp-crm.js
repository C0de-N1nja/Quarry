// Quarry Companion - WhatsApp Web Live CRM Bar
// Automatically detects the active WhatsApp chat, looks up the matching lead in your
// local Quarry database, and shows a compact floating CRM card with 1-click actions.
(function () {
  if (window.__QUARRY_WA_CRM_LOADED__) return;
  window.__QUARRY_WA_CRM_LOADED__ = true;

  const BAR_ID = 'quarry-wa-crm-bar';
  let lastQueryKey = '';
  let dismissedKey = '';
  let activeLead = null;
  let lookupToken = 0;

  const STAGE_STYLES = {
    new: { label: 'New', bg: '#1e293b', fg: '#cbd5e1', border: '#334155' },
    contact_found: { label: 'Verified', bg: '#172554', fg: '#93c5fd', border: '#1d4ed8' },
    messaged: { label: 'Contacted', bg: '#422006', fg: '#fcd34d', border: '#a16207' },
    replied: { label: 'Replied', bg: '#052e16', fg: '#4ade80', border: '#15803d' },
    won: { label: 'Client', bg: '#064e3b', fg: '#34d399', border: '#059669' },
    lost: { label: 'Lost', bg: '#450a0a', fg: '#fca5a5', border: '#b91c1c' }
  };

  function getActiveChatHints() {
    const hints = [];

    // 1. URL phone param (when freshly opened via Quarry)
    try {
      const urlPhone = new URLSearchParams(window.location.search).get('phone');
      if (urlPhone && urlPhone.replace(/\D/g, '').length >= 6) {
        hints.push(urlPhone.replace(/\D/g, ''));
      }
    } catch {}

    const main = document.querySelector('#main');
    if (!main) return hints;

    // 2. Active chat header title (usually phone number like "+971 50 483 2029" or saved contact name)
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

    // 3. Fallback: extract business name from our own outgoing Quarry 1st message ("Hi there <Clinic> team, ...")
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

  function removeBar() {
    const el = document.getElementById(BAR_ID);
    if (el) el.remove();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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
        'max-width:440px',
        'min-width:290px',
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

    bar.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <div style="width:24px;height:24px;border-radius:7px;background:#10b981;color:#052e16;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:12px;">Q</div>
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong style="color:#ffffff;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:240px;">${escapeHtml(lead.business_name)}</strong>
              <span style="font-size:10px;font-weight:600;padding:1px 7px;border-radius:999px;background:${st.bg};color:${st.fg};border:1px solid ${st.border};">${escapeHtml(st.label)}</span>
            </div>
            <div style="color:#9ca3af;font-size:11px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px;">${escapeHtml(subParts.join(' · ') || lead.phone || '')}</div>
          </div>
        </div>
        <button id="q-wa-close" type="button" title="Hide for this chat" style="background:transparent;border:none;color:#9ca3af;cursor:pointer;font-size:15px;line-height:1;padding:2px 4px;">×</button>
      </div>
      <div style="display:flex;align-items:center;gap:6px;margin-top:9px;flex-wrap:wrap;">
        ${showRepliedBtn ? `<button id="q-wa-replied" type="button" style="background:#059669;color:#ffffff;border:none;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;">Mark Replied</button>` : ''}
        ${showClientBtn ? `<button id="q-wa-won" type="button" style="background:#10b981;color:#052e16;border:none;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;">Mark Client</button>` : ''}
        ${lead.preview_url ? `<button id="q-wa-copy" type="button" style="background:#1f2937;color:#e5e7eb;border:1px solid #374151;border-radius:8px;padding:5px 9px;font-size:11px;font-weight:600;cursor:pointer;">Copy Preview Link</button>` : ''}
        <button id="q-wa-open" type="button" style="background:#1f2937;color:#e5e7eb;border:1px solid #374151;border-radius:8px;padding:5px 9px;font-size:11px;font-weight:500;cursor:pointer;">Open in Quarry</button>
      </div>
    `;

    const closeBtn = bar.querySelector('#q-wa-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        dismissedKey = lastQueryKey;
        removeBar();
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
          setTimeout(() => { copyBtn.textContent = 'Copy Preview Link'; }, 1600);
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

  async function syncActiveChat() {
    const hints = getActiveChatHints();
    if (hints.length === 0) {
      lastQueryKey = '';
      removeBar();
      return;
    }

    const key = hints.join('||');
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
    } else {
      activeLead = null;
      removeBar();
    }
  }

  // Lightweight observer + fallback poll when switching WhatsApp chats
  let debounceTimer = null;
  const scheduleSync = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(syncActiveChat, 450);
  };

  const observer = new MutationObserver(scheduleSync);
  observer.observe(document.body, { childList: true, subtree: true });
  setInterval(syncActiveChat, 2000);
  setTimeout(syncActiveChat, 1200);
})();
