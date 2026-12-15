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
  ArrowRight,
  Star,
  RotateCcw,
  FileEdit
} from 'lucide-react';

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email (SMTP)' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' }
] as const;

type ChannelId = typeof CHANNELS[number]['id'];

interface OutreachScreenProps {
  onEditTemplates?: () => void;
}

export function OutreachScreen({ onEditTemplates }: OutreachScreenProps) {
  const {
    searchResult,
    leads,
    activeCampaignId,
    bulkSelectedIds,
    bulkSyncPreviews,
    logOutreachEvent
  } = useQuarry();

  const allLeads = useMemo(() => {
    if (bulkSelectedIds.size > 0) {
      const merged = [...(searchResult?.businesses || []), ...leads];
      const seen = new Set<string>();
      return merged.filter(b => {
        const key = String(b.id);
        if (!bulkSelectedIds.has(b.id) || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (searchResult?.businesses && searchResult.businesses.length > 0) {
      return searchResult.businesses;
    }
    if (activeCampaignId) {
      return leads.filter(l => Number(l.campaign_id) === Number(activeCampaignId));
    }
    return leads;
  }, [searchResult, leads, activeCampaignId, bulkSelectedIds]);

  const baseQueueLeads = allLeads;

  const hasChannelContact = (b: any, ch: ChannelId) => {
    const sp = (b?.social_profiles && typeof b.social_profiles === 'object' ? b.social_profiles : {}) as Record<string, any>;
    if (ch === 'whatsapp') return Boolean(b?.phone);
    if (ch === 'email') return Boolean(b?.email);
    if (ch === 'instagram') return Boolean(b?.instagram_url || sp.instagram);
    if (ch === 'facebook') return Boolean(b?.facebook_url || sp.facebook);
    if (ch === 'linkedin') return Boolean(sp.linkedin);
    return true;
  };

  const [channel, setChannel] = useState<ChannelId>('whatsapp');
  const [queueFilter, setQueueFilter] = useState<'all' | 'ready' | 'starred' | 'not_sent' | 'needs_sync'>('all');

  const queueLeads = useMemo(() => {
    return baseQueueLeads.filter(b => {
      if (queueFilter === 'ready' && !hasChannelContact(b, channel)) return false;
      if (queueFilter === 'starred' && !b.is_interested) return false;
      if (queueFilter === 'not_sent' && (b.status === 'messaged' || b.status === 'replied' || b.status === 'won')) return false;
      if (queueFilter === 'needs_sync' && Boolean(b.preview_url)) return false;
      return true;
    });
  }, [baseQueueLeads, queueFilter, channel]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [renderedMap, setRenderedMap] = useState<Record<string, any>>({});
  const [draftSubject, setDraftSubject] = useState('');
  const [draftText, setDraftText] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSendingBulk, setIsSendingBulk] = useState(false);
  const [smtpReady, setSmtpReady] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (activeIndex >= queueLeads.length && queueLeads.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, queueLeads.length]);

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

  const getInitialDraft = (lead: any) => {
    if (!lead) return { subject: '', body: '' };
    const hit = renderedMap[String(lead.id)];
    const subject = hit?.subject || `Quick website preview for ${lead.business_name}`;
    const link = lead.preview_url || '[Click Sync Previews to generate unique link]';
    const body = hit?.body || `Hi ${lead.business_name} team,\n\nI noticed your listing has ${lead.rating}★ across ${lead.reviews_count} Google reviews, and I built a custom website preview for your business:\n${link}\n\nWould you like me to connect it to your domain this week?`;
    return { subject, body };
  };

  useEffect(() => {
    const { subject, body } = getInitialDraft(activeLead);
    setDraftSubject(subject);
    setDraftText(body);
  }, [activeLead, renderedMap]);

  const handleResetDraft = () => {
    if (!activeLead) return;
    const { subject, body } = getInitialDraft(activeLead);
    setDraftSubject(subject);
    setDraftText(body);
    toast.success('Draft restored to template');
  };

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

  const handleSyncActiveLead = async () => {
    if (!activeLead) return;
    setIsSyncing(true);
    const tid = toast.loading(`Generating preview link for ${activeLead.business_name}...`);
    const res = await bulkSyncPreviews([activeLead], activeLead.category || undefined);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error, { id: tid });
    } else {
      toast.success(`Preview link ready for ${activeLead.business_name}`, { id: tid });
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

  const getSocialUrlForChannel = (lead: any, ch: ChannelId): string | null => {
    if (!lead) return null;
    const sp = (lead.social_profiles && typeof lead.social_profiles === 'object' ? lead.social_profiles : {}) as Record<string, any>;
    const raw =
      ch === 'instagram' ? (lead.instagram_url || sp.instagram)
      : ch === 'facebook' ? (lead.facebook_url || sp.facebook)
      : ch === 'linkedin' ? sp.linkedin
      : null;
    if (!raw || typeof raw !== 'string') return null;
    return raw.startsWith('http') ? raw : `https://${raw}`;
  };

  const handleOpenChannel = async () => {
    if (!activeLead) return;
    const hit = renderedMap[String(activeLead.id)];

    if (channel === 'whatsapp') {
      if (activeLead.phone) {
        const digits = activeLead.phone.replace(/\D/g, '');
        window.open(`https://wa.me/${digits}?text=${encodeURIComponent(draftText)}`, '_blank');
        return;
      }
      if (hit?.launchUrl) {
        window.open(hit.launchUrl, '_blank');
        return;
      }
      handleCopy();
      return;
    }

    if (channel === 'email') {
      if (activeLead.email) {
        const subj = encodeURIComponent(draftSubject || `Website preview for ${activeLead.business_name}`);
        window.open(`mailto:${activeLead.email}?subject=${subj}&body=${encodeURIComponent(draftText)}`, '_blank');
        return;
      }
      handleCopy();
      return;
    }

    // Instagram / Facebook / LinkedIn do not support URL-prefilled DMs; copy first so Ctrl+V pastes immediately
    const socialUrl = getSocialUrlForChannel(activeLead, channel) || hit?.launchUrl || null;
    try {
      await navigator.clipboard.writeText(draftText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
    if (socialUrl) {
      toast.success(`Message copied! Press Ctrl+V in ${channel} DM`);
      window.open(socialUrl, '_blank');
    } else {
      toast.info(`No ${channel} profile URL found yet (message copied)`);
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

  const activeWhyReasons = useMemo(() => {
    if (!activeLead) return [];
    const reasons: string[] = [`${activeLead.rating}★ across ${activeLead.reviews_count} Google reviews`];
    if (activeHasNoWeb) {
      reasons.push('No official website linked on Google Maps');
    } else {
      if (activeLead.sig_ad_leaking === 'problem') reasons.push('Running ads with leaking conversion');
      if (activeLead.sig_no_ssl === 'problem') reasons.push('No HTTPS / SSL');
      if (activeLead.sig_not_mobile === 'problem') reasons.push('Not mobile friendly');
      if (activeLead.sig_outdated === 'problem') reasons.push('Outdated website');
      if (activeLead.sig_no_booking === 'problem') reasons.push('No online booking');
      if (activeLead.sig_no_form === 'problem') reasons.push('No contact form');
      if (activeLead.sig_diy_builder === 'problem') reasons.push('Built on DIY builder');
      if (reasons.length === 1) {
        reasons.push(
          activeLead.audit_problems_count
            ? `${activeLead.audit_problems_count} website growth gaps detected`
            : 'Website missing instant booking / conversion triggers'
        );
      }
    }
    return reasons;
  }, [activeLead, activeHasNoWeb]);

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
            className="px-3 py-2.5 space-y-2"
            style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)' }}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
              <span>Queue ({queueLeads.length})</span>
              {queueLeads.length !== baseQueueLeads.length && (
                <span className="font-mono text-[10px]">of {baseQueueLeads.length}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'all', label: 'All' },
                { id: 'ready', label: 'Ready' },
                { id: 'starred', label: '★' },
                { id: 'not_sent', label: 'Unsent' },
                { id: 'needs_sync', label: 'Unsynced' }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { setQueueFilter(f.id as any); setActiveIndex(0); }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors ${
                    queueFilter === f.id ? 'q-cta' : 'q-btn'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--q-border)' }}>
            {queueLeads.length > 0 ? queueLeads.map((b, i) => {
              const isActive = i === activeIndex;
              const hasContact = hasChannelContact(b, channel);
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
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                      {b.business_name}
                    </span>
                    {b.is_interested && <Star className="w-3 h-3 shrink-0 fill-current" style={{ color: '#f59e0b' }} />}
                  </div>
                  <div className="text-[11px] mt-0.5 flex items-center justify-between gap-1.5" style={{ color: 'var(--q-muted)' }}>
                    <span>{b.preview_url ? 'Link ready' : 'Needs sync'}</span>
                    {b.status === 'messaged' ? (
                      <span style={{ color: 'var(--q-ok)' }}>Sent</span>
                    ) : !hasContact ? (
                      <span style={{ color: 'var(--q-warn)' }}>No {channel}</span>
                    ) : null}
                  </div>
                </div>
              );
            }) : (
              <div className="p-6 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                No leads match this filter.
              </div>
            )}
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
                    {channel === 'email'
                      ? (activeLead.email || 'No email found yet')
                      : channel === 'whatsapp'
                        ? (activeLead.phone || 'No phone found yet')
                        : (getSocialUrlForChannel(activeLead, channel) || `No ${channel} profile URL found yet`)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onEditTemplates && (
                    <button
                      type="button"
                      onClick={onEditTemplates}
                      className="q-btn h-7 px-2.5 rounded-[7px] text-[11px] font-medium flex items-center gap-1"
                      title="Edit default message templates in Preview pages"
                    >
                      <FileEdit className="w-3 h-3" />
                      <span>Edit template</span>
                    </button>
                  )}
                  <span
                    className="text-[11px] font-medium px-2.5 py-0.5 rounded-full capitalize"
                    style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                  >
                    {channel}
                  </span>
                </div>
              </div>

              {/* WarmyBiz-style "Why them:" Rationale Strip */}
              <div
                className="px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-1.5"
                style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
              >
                <span className="font-semibold" style={{ color: 'var(--q-ink)' }}>Why them:</span>
                <span style={{ color: 'var(--q-body)' }}>
                  {activeWhyReasons.join(' · ')}
                </span>
              </div>

              {channel === 'email' && (
                <div>
                  <label className="block text-[10px] font-medium mb-1 uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                    Subject
                  </label>
                  <input
                    type="text"
                    value={draftSubject}
                    onChange={(e) => setDraftSubject(e.target.value)}
                    placeholder={`Quick website preview for ${activeLead.business_name}`}
                    className="q-input w-full h-8 px-3 rounded-[8px] text-xs font-medium outline-none"
                  />
                </div>
              )}

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={channel === 'email' ? 8 : 9}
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
                    onClick={handleResetDraft}
                    title="Restore default template message"
                    className="q-btn h-8 px-2.5 rounded-[8px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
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
                    <span>
                      {channel === 'whatsapp' || channel === 'email'
                        ? `Open ${CHANNELS.find(c => c.id === channel)?.label.split(' ')[0]}`
                        : `Copy & Open ${CHANNELS.find(c => c.id === channel)?.label.split(' ')[0]}`}
                    </span>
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
              <div
                className="p-5 space-y-3"
                style={{
                  background: 'linear-gradient(180deg, #18181b 0%, #27272a 100%)',
                  color: '#ffffff',
                }}
              >
                <div className="text-[10px] font-mono uppercase tracking-widest" style={{ color: '#34d399' }}>
                  {activeLead.category} Template Preview
                </div>
                <div className="text-base font-bold leading-snug" style={{ color: '#ffffff' }}>
                  {activeLead.business_name}
                </div>
                <div className="text-xs" style={{ color: '#d4d4d8' }}>
                  {activeLead.rating}★ Rated · {activeLead.reviews_count} Google Reviews · {activeLead.city || 'Local'}
                </div>
                <div
                  className="p-2.5 rounded-lg text-xs font-mono"
                  style={{ backgroundColor: 'rgba(255, 255, 255, 0.12)', color: '#f4f4f5' }}
                >
                  {activeLead.phone || 'Phone imported from Google Maps'}
                </div>
                <div
                  className="inline-block px-3 py-1.5 rounded-md text-xs font-semibold"
                  style={{ backgroundColor: '#34d399', color: '#09090b' }}
                >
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
                    disabled={isSyncing}
                    onClick={handleSyncActiveLead}
                    className="q-cta w-full h-8 rounded-[7px] text-xs font-semibold disabled:opacity-50"
                  >
                    {isSyncing ? 'Generating...' : 'Generate Unique Link'}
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
