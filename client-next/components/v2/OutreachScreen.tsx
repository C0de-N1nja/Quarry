'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import {
  CloudUpload,
  Copy,
  Check,
  ExternalLink,
  Send,
  Mail,
  Loader2,
  ArrowRight
} from 'lucide-react';

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email (SMTP)' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' }
] as const;

type ChannelId = typeof CHANNELS[number]['id'];

export function OutreachScreen() {
  const {
    searchResult,
    leads,
    bulkSelectedIds,
    bulkSyncPreviews,
    logOutreachEvent
  } = useQuarry();

  const allLeads = searchResult?.businesses || leads;
  const queueLeads = useMemo(() => {
    if (bulkSelectedIds.size > 0) {
      return allLeads.filter(b => bulkSelectedIds.has(b.id));
    }
    return allLeads.slice(0, 10);
  }, [allLeads, bulkSelectedIds]);

  const [channel, setChannel] = useState<ChannelId>('whatsapp');
  const [activeIndex, setActiveIndex] = useState(0);
  const [renderedMap, setRenderedMap] = useState<Record<string, any>>({});
  const [draftText, setDraftText] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSendingBulk, setIsSendingBulk] = useState(false);
  const [smtpReady, setSmtpReady] = useState(false);
  const [copied, setCopied] = useState(false);

  const activeLead = queueLeads[activeIndex] || queueLeads[0] || null;

  useEffect(() => {
    fetch('/api/templates/email-status')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setSmtpReady(Boolean(d?.configured)))
      .catch(() => {});
  }, []);

  // Render messages for queue leads whenever channel or queue changes
  useEffect(() => {
    if (queueLeads.length === 0) return;
    fetch('/api/templates/render-messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads: queueLeads, channel })
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.items && Array.isArray(data.items)) {
          const map: Record<string, any> = {};
          for (const it of data.items) map[String(it.id)] = it;
          setRenderedMap(map);
        }
      })
      .catch(() => {});
  }, [queueLeads, channel]);

  useEffect(() => {
    if (!activeLead) {
      setDraftText('');
      return;
    }
    const hit = renderedMap[String(activeLead.id)];
    if (hit?.body) {
      setDraftText(hit.body);
    } else {
      const link = activeLead.preview_url || '[Click Sync Previews to generate unique link]';
      setDraftText(
        `Hi ${activeLead.business_name} team,\n\nI noticed your listing has ${activeLead.rating}★ across ${activeLead.reviews_count} Google reviews, and I built a custom website preview for your business:\n${link}\n\nWould you like me to connect it to your domain this week?`
      );
    }
  }, [activeLead, renderedMap]);

  const handleSyncAll = async () => {
    if (queueLeads.length === 0) return;
    setIsSyncing(true);
    const tid = toast.loading(`Syncing ${queueLeads.length} preview links to Notion...`);
    const res = await bulkSyncPreviews(queueLeads);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error, { id: tid });
    } else {
      toast.success(`Generated ${res.generatedCount} unique preview links (${res.syncedCount} synced to Notion)`, { id: tid });
    }
  };

  const handleAutoSendEmails = async () => {
    if (queueLeads.length === 0) return;
    setIsSendingBulk(true);
    const tid = toast.loading(`Sending personalized emails to ${queueLeads.length} leads via SMTP...`);
    try {
      const res = await fetch('/api/templates/send-bulk-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leads: queueLeads, dryRun: !smtpReady })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Bulk email failed');
      toast.success(
        smtpReady
          ? `Sent ${data.sentCount} emails (${data.skippedCount} skipped)`
          : `Dry-run complete: ${data.sentCount} emails ready (add SMTP in server/.env to send live)`,
        { id: tid }
      );
    } catch (err: any) {
      toast.error(err?.message || 'Bulk email send failed', { id: tid });
    } finally {
      setIsSendingBulk(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(draftText);
    setCopied(true);
    toast.success('Message copied');
    setTimeout(() => setCopied(false), 1600);
  };

  const handleOpenChannel = () => {
    if (!activeLead) return;
    const hit = renderedMap[String(activeLead.id)];
    if (hit?.launchUrl) {
      window.open(hit.launchUrl, '_blank');
    } else if (channel === 'whatsapp' && activeLead.phone) {
      const digits = activeLead.phone.replace(/\D/g, '');
      window.open(`https://wa.me/${digits}?text=${encodeURIComponent(draftText)}`, '_blank');
    } else if (channel === 'email' && activeLead.email) {
      window.open(`mailto:${activeLead.email}?body=${encodeURIComponent(draftText)}`, '_blank');
    } else {
      handleCopy();
    }
  };

  const handleSendAndNext = () => {
    if (!activeLead) return;
    logOutreachEvent(activeLead.id, {
      channel: channel === 'email' ? 'email' : 'whatsapp',
      notes: `Sent via ${channel}`
    });
    toast.success(`Marked ${activeLead.business_name} as Contacted`);
    if (activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    }
  };

  const handleSkip = () => {
    if (activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    } else if (queueLeads.length > 0) {
      setActiveIndex(0);
    }
  };

  // WarmyBiz-style keyboard shortcuts: [A] Approve & Next, [S] Skip, [C] Copy (only when not typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a') { e.preventDefault(); handleSendAndNext(); }
      else if (k === 's') { e.preventDefault(); handleSkip(); }
      else if (k === 'c') { e.preventDefault(); handleCopy(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeHasNoWeb = activeLead
    ? (activeLead.has_no_website === true || activeLead.has_no_website === 1 || !activeLead.website)
    : false;

  return (
    <div className="space-y-4">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            Outreach
          </h1>
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            Review every personalized message and preview link before sending. Nothing sends until you approve it.
          </p>
        </div>
      </div>
      {/* Channel Tabs + Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {CHANNELS.map(ch => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setChannel(ch.id)}
              className={`h-8 px-3 rounded-[7px] text-xs font-medium transition-colors ${
                channel === ch.id ? 'q-cta' : 'q-btn'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isSyncing || queueLeads.length === 0}
            onClick={handleSyncAll}
            className="q-btn h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
            <span>Sync Previews ({queueLeads.length})</span>
          </button>

          {channel === 'email' && (
            <button
              type="button"
              disabled={isSendingBulk || queueLeads.length === 0}
              onClick={handleAutoSendEmails}
              className="q-cta h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSendingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              <span>{smtpReady ? 'Auto-Send All (SMTP)' : 'Preview Bulk Email'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Layout B: 3-Column Studio (Queue | Composer | Live Preview Card) */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr_320px] gap-4 items-start">
        {/* Col 1: Queue */}
        <div className="q-card rounded-[10px] overflow-hidden flex flex-col max-h-[540px]">
          <div
            className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider"
            style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
          >
            Queue ({queueLeads.length})
          </div>
          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--q-border)' }}>
            {queueLeads.map((b, i) => {
              const isActive = i === activeIndex;
              return (
                <div
                  key={b.id}
                  onClick={() => setActiveIndex(i)}
                  className="px-3.5 py-2.5 cursor-pointer"
                  style={{
                    backgroundColor: isActive ? 'var(--q-accent-soft)' : 'transparent',
                    borderLeft: isActive ? '2px solid var(--q-accent)' : '2px solid transparent',
                    borderBottom: '1px solid var(--q-border)'
                  }}
                >
                  <div className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                    {b.business_name}
                  </div>
                  <div className="text-[11px] mt-0.5 flex items-center justify-between" style={{ color: 'var(--q-muted)' }}>
                    <span>{b.preview_url ? 'Link ready' : 'Needs sync'}</span>
                    {b.status === 'messaged' && <span style={{ color: 'var(--q-ok)' }}>Sent</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Col 2: Message Composer */}
        <div className="q-card rounded-[10px] p-4 space-y-3">
          {activeLead ? (
            <>
              <div className="flex items-center justify-between gap-2 pb-2.5" style={{ borderBottom: '1px solid var(--q-border)' }}>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                    {activeLead.business_name}
                  </div>
                  <div className="text-[11px] font-mono truncate" style={{ color: 'var(--q-muted)' }}>
                    {activeLead.email || activeLead.phone || 'No direct contact yet'}
                  </div>
                </div>
                <span
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-full shrink-0 capitalize"
                  style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                >
                  {channel}
                </span>
              </div>

              {/* WarmyBiz-style "Why them:" Rationale Strip */}
              <div
                className="px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-1.5"
                style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--q-ink)' }}>Why them:</span>
                <span style={{ color: 'var(--q-body)' }}>
                  {activeLead.rating}★ across {activeLead.reviews_count} Google reviews · {activeHasNoWeb ? 'No official website linked on Google Maps' : 'Website missing instant WhatsApp booking'}
                </span>
              </div>

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={9}
                className="q-input w-full p-3 rounded-[8px] text-[13px] leading-relaxed outline-none resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                    <kbd className="text-[10px] font-mono px-1 rounded" style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}>C</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={handleSkip}
                    className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <span>Skip</span>
                    <kbd className="text-[10px] font-mono px-1 rounded" style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}>S</kbd>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenChannel}
                    className="q-btn h-8 px-3 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open {CHANNELS.find(c => c.id === channel)?.label.split(' ')[0]}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendAndNext}
                    className="q-cta h-8 px-3.5 rounded-[8px] text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Approve &amp; next</span>
                    <kbd className="text-[10px] font-mono px-1 rounded bg-white/15">A</kbd>
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-16 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
              Select leads on 1. Discover to prepare personalized outreach.
            </div>
          )}
        </div>

        {/* Col 3: Live Website Preview Card */}
        <div className="q-card rounded-[10px] overflow-hidden">
          <div
            className="px-3 py-2 text-[11px] font-mono flex items-center justify-between gap-2"
            style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
          >
            <span className="truncate">
              {activeLead?.preview_url ? activeLead.preview_url.replace(/^https?:\/\//, '') : 'preview.not-synced-yet'}
            </span>
            {activeLead?.preview_url && (
              <a
                href={activeLead.preview_url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 hover:underline"
                style={{ color: 'var(--q-accent)' }}
              >
                Open
              </a>
            )}
          </div>

          {activeLead ? (
            <>
              <div className="p-5 bg-gradient-to-b from-zinc-900 to-zinc-800 text-white space-y-3">
                <div className="text-[10px] font-mono uppercase tracking-widest text-emerald-400">
                  {activeLead.category} Template Preview
                </div>
                <div className="text-base font-bold leading-snug">
                  {activeLead.business_name}
                </div>
                <div className="text-xs text-zinc-300">
                  {activeLead.rating}★ Rated · {activeLead.reviews_count} Google Reviews · {activeLead.city || 'Local'}
                </div>
                <div className="p-2.5 rounded-lg bg-white/10 text-xs font-mono">
                  {activeLead.phone || 'Phone imported from Google Maps'}
                </div>
                <div className="inline-block px-3 py-1.5 rounded-md bg-emerald-400 text-zinc-950 text-xs font-semibold">
                  Book Appointment
                </div>
              </div>
              <div className="p-3.5 text-[11px] space-y-2" style={{ color: 'var(--q-muted)' }}>
                <p>
                  This business receives its own unique 14-day preview link populated live from Notion.
                </p>
                {activeLead.preview_url ? (
                  <a
                    href={activeLead.preview_url}
                    target="_blank"
                    rel="noreferrer"
                    className="q-btn w-full h-8 rounded-[7px] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Live Preview</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={handleSyncAll}
                    className="q-cta w-full h-8 rounded-[7px] text-xs font-semibold"
                  >
                    Generate Unique Link
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
              Preview appears here once a lead is selected.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
