'use client';

import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';

export function SettingsScreen() {
  const { notionApiKey, setNotionApiKey, previewBaseUrl, setPreviewBaseUrl } = useQuarry();
  const [keyDraft, setKeyDraft] = useState(notionApiKey);
  const [urlDraft, setUrlDraft] = useState(previewBaseUrl);
  const [smtpStatus, setSmtpStatus] = useState<{ configured?: boolean; host?: string; from?: string } | null>(null);

  useEffect(() => {
    setKeyDraft(notionApiKey);
    setUrlDraft(previewBaseUrl);
  }, [notionApiKey, previewBaseUrl]);

  useEffect(() => {
    fetch('/api/templates/email-status')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setSmtpStatus(d))
      .catch(() => {});
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setNotionApiKey(keyDraft);
    setPreviewBaseUrl(urlDraft);
    toast.success('Settings saved');
  };

  return (
    <form onSubmit={handleSave} className="max-w-3xl space-y-4">
      <div className="q-card rounded-[10px] p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Notion &amp; Dynamic Preview Links</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--q-muted)' }}>
            Sync leads to Notion and serve unique 14-day expiring previews via Vercel.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-3 items-center pt-3" style={{ borderTop: '1px solid var(--q-border)' }}>
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>Notion API Key (Optional Override)</div>
            <div className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Uses server/.env by default when left blank</div>
          </div>
          <input
            type="password"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="ntn_..."
            className="q-input h-9 px-3 rounded-[7px] text-xs font-mono outline-none"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_280px] gap-3 items-center pt-3" style={{ borderTop: '1px solid var(--q-border)' }}>
          <div>
            <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>Preview Base URL</div>
            <div className="text-[11px]" style={{ color: 'var(--q-muted)' }}>Your Vercel deployment serving dynamic templates</div>
          </div>
          <input
            type="text"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder="https://quarry-previews.vercel.app"
            className="q-input h-9 px-3 rounded-[7px] text-xs font-mono outline-none"
          />
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" className="q-cta h-8 px-4 rounded-[7px] text-xs font-semibold">
            Save Changes
          </button>
        </div>
      </div>

      <div className="q-card rounded-[10px] p-5 space-y-3">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Bulk Email (SMTP / Nodemailer)</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--q-muted)' }}>
            Configure <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code>, and <code>SMTP_FROM</code> in <code>server/.env</code>.
          </p>
        </div>

        <div className="flex items-center justify-between pt-3" style={{ borderTop: '1px solid var(--q-border)' }}>
          <span className="text-xs font-medium" style={{ color: 'var(--q-body)' }}>Connection Status</span>
          <span
            className="text-xs font-mono px-2.5 py-0.5 rounded-full"
            style={{
              backgroundColor: smtpStatus?.configured ? 'var(--q-ok-soft)' : 'var(--q-warn-soft)',
              color: smtpStatus?.configured ? 'var(--q-ok)' : 'var(--q-warn)',
              border: `1px solid ${smtpStatus?.configured ? 'var(--q-ok-border)' : 'var(--q-warn-border)'}`
            }}
          >
            {smtpStatus?.configured ? `Connected (${smtpStatus.host})` : 'Not configured (Dry-run mode)'}
          </span>
        </div>
      </div>
    </form>
  );
}
