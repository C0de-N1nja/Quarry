'use client';

import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '../context/QuarryContext';
import {
  X,
  CloudUpload,
  Send,
  Copy,
  Check,
  ExternalLink,
  Save,
  Layers,
  MessageSquare,
  Mail,
  Globe,
  ChevronRight,
  SkipForward
} from 'lucide-react';
import { BusinessItem } from '../types/quarry';

interface NicheTemplate {
  niche: string;
  label: string;
  localPath: string;
  liveUrl: string;
  existsLocally?: boolean;
}

interface ChannelTemplate {
  channel: string;
  subject: string;
  body: string;
}

interface RenderedQueueItem {
  leadId: string | number;
  businessName: string;
  channel: string;
  previewUrl: string;
  subject: string;
  body: string;
  actionUrl: string;
  hasDirectTarget: boolean;
}

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' }
] as const;

export function BulkOutreachModal() {
  const {
    isBulkOutreachModalOpen,
    setIsBulkOutreachModalOpen,
    bulkSelectedIds,
    clearBulkSelection,
    searchResult,
    leads,
    bulkSyncPreviews,
    logOutreachEvent
  } = useQuarry();

  const [activeTab, setActiveTab] = useState<'sync' | 'queue'>('sync');
  const [nicheTemplates, setNicheTemplates] = useState<NicheTemplate[]>([]);
  const [selectedNiche, setSelectedNiche] = useState<string>('auto');
  const [editingLiveUrl, setEditingLiveUrl] = useState<string>('');
  const [urlSavedNotice, setUrlSavedNotice] = useState<string | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);

  // Channel templates & queue state
  const [channel, setChannel] = useState<'whatsapp' | 'email' | 'instagram' | 'facebook' | 'linkedin'>('whatsapp');
  const [channelTemplates, setChannelTemplates] = useState<Record<string, ChannelTemplate>>({});
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [templateSaved, setTemplateSaved] = useState(false);

  const [queue, setQueue] = useState<RenderedQueueItem[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [sentIds, setSentIds] = useState<Set<string | number>>(new Set());
  const [isCopied, setIsCopied] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [isAutoSendingEmail, setIsAutoSendingEmail] = useState(false);

  // Gather selected businesses from active scan or leads CRM
  const allCandidates: BusinessItem[] = [
    ...(searchResult?.businesses || []),
    ...leads.filter(l => !(searchResult?.businesses || []).some(b => b.id === l.id))
  ];
  const selectedBusinesses = allCandidates.filter(b => bulkSelectedIds.has(b.id));

  // Load niche & channel templates from Quarry API
  useEffect(() => {
    if (!isBulkOutreachModalOpen) return;
    fetch('/api/templates')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && data.success) {
          setNicheTemplates(data.nicheTemplates || []);
          setChannelTemplates(data.channelTemplates || {});
          const activeTpl = (data.channelTemplates || {})[channel];
          if (activeTpl) {
            setDraftSubject(activeTpl.subject || '');
            setDraftBody(activeTpl.body || '');
          }
        }
      })
      .catch(() => {});

    fetch('/api/templates/email-status')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && data.success) setSmtpConfigured(Boolean(data.configured));
      })
      .catch(() => {});
  }, [isBulkOutreachModalOpen]);

  // Sync draft subject/body when channel switches
  useEffect(() => {
    const tpl = channelTemplates[channel];
    if (tpl) {
      setDraftSubject(tpl.subject || '');
      setDraftBody(tpl.body || '');
    }
  }, [channel, channelTemplates]);

  // Sync liveUrl input when niche selection changes
  useEffect(() => {
    const found = nicheTemplates.find(t => t.niche === selectedNiche);
    setEditingLiveUrl(found ? found.liveUrl : '');
  }, [selectedNiche, nicheTemplates]);

  // Render personalized queue whenever leads, channel, or template draft changes
  useEffect(() => {
    if (!isBulkOutreachModalOpen || selectedBusinesses.length === 0) return;
    fetch('/api/templates/render-bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        leads: selectedBusinesses,
        channel,
        subject: draftSubject,
        body: draftBody
      })
    })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data && data.success && Array.isArray(data.queue)) {
          setQueue(data.queue);
          if (queueIndex >= data.queue.length) setQueueIndex(0);
        }
      })
      .catch(() => {});
  }, [isBulkOutreachModalOpen, channel, draftSubject, draftBody, selectedBusinesses.length, syncSummary]);

  if (!isBulkOutreachModalOpen) return null;

  const handleSaveNicheUrl = async () => {
    if (selectedNiche === 'auto' || !editingLiveUrl.trim()) return;
    const res = await fetch('/api/templates/niche', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ niche: selectedNiche, liveUrl: editingLiveUrl.trim() })
    });
    const data = await res.json();
    if (data.success && data.nicheTemplates) {
      setNicheTemplates(data.nicheTemplates);
      setUrlSavedNotice('Saved Vercel URL for ' + selectedNiche);
      setTimeout(() => setUrlSavedNotice(null), 2500);
    }
  };

  const handleBulkSync = async () => {
    if (selectedBusinesses.length === 0) return;
    setIsSyncing(true);
    setSyncSummary(null);
    const res = await bulkSyncPreviews(
      selectedBusinesses,
      selectedNiche === 'auto' ? undefined : selectedNiche
    );
    setIsSyncing(false);
    if (res.error) {
      setSyncSummary(`Error: ${res.error}`);
      toast.error(`Bulk sync failed: ${res.error}`);
    } else {
      const msg = `Generated ${res.generatedCount}/${res.total} unique preview links (${res.syncedCount} synced to Notion).`;
      setSyncSummary(msg);
      toast.success(msg);
    }
  };

  const handleAutoSendBulkEmail = async () => {
    if (selectedBusinesses.length === 0) return;
    setIsAutoSendingEmail(true);
    try {
      const res = await fetch('/api/templates/send-bulk-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leads: selectedBusinesses,
          subject: draftSubject,
          body: draftBody,
          delayMs: 1500
        })
      });
      const data = await res.json();
      if (!data.configured) {
        toast.warning('SMTP not configured yet. Add SMTP_HOST, SMTP_USER, and SMTP_PASS to .env to auto-send emails.');
      } else if (data.sentCount > 0) {
        toast.success(`Auto-sent ${data.sentCount} personalized emails (${data.skippedCount} skipped, ${data.failedCount} failed).`);
        const newlySent = new Set(sentIds);
        for (const r of (data.results || [])) {
          if (r.status === 'sent') newlySent.add(r.leadId);
        }
        setSentIds(newlySent);
      } else {
        toast.info(`No emails sent (${data.skippedCount} leads had no email address).`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to run bulk email sender');
    } finally {
      setIsAutoSendingEmail(false);
    }
  };

  const handleSaveChannelTemplate = async () => {
    const res = await fetch(`/api/templates/message/${channel}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: draftSubject, body: draftBody })
    });
    const data = await res.json();
    if (data.success && data.template) {
      setChannelTemplates(prev => ({ ...prev, [channel]: data.template }));
      setTemplateSaved(true);
      setTimeout(() => setTemplateSaved(false), 2000);
    }
  };

  const currentItem = queue[queueIndex] || null;

  const handleCopyCurrent = () => {
    if (!currentItem) return;
    const full = currentItem.channel === 'email'
      ? `Subject: ${currentItem.subject}\n\n${currentItem.body}`
      : currentItem.body;
    navigator.clipboard.writeText(full);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 1800);
  };

  const handleSendAndNext = () => {
    if (!currentItem) return;
    const full = currentItem.channel === 'email'
      ? `Subject: ${currentItem.subject}\n\n${currentItem.body}`
      : currentItem.body;
    try { navigator.clipboard.writeText(full); } catch {}
    if (currentItem.actionUrl) {
      window.open(currentItem.actionUrl, '_blank');
    }
    logOutreachEvent(currentItem.leadId, {
      channel: currentItem.channel === 'email' ? 'email' : 'whatsapp',
      notes: `Bulk ${currentItem.channel.toUpperCase()} outreach sent with preview link: ${currentItem.previewUrl}`
    });
    setSentIds(prev => {
      const next = new Set(prev);
      next.add(currentItem.leadId);
      return next;
    });
    if (queueIndex < queue.length - 1) {
      setQueueIndex(queueIndex + 1);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-[#0c0c0c] border border-[#1c1c1c] rounded-3xl p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#171717]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white tracking-tight uppercase">
                Bulk Preview &amp; Multi-Channel Outreach ({selectedBusinesses.length} Selected)
              </h3>
              <p className="text-[11px] text-[#7e7e7e]">
                Generate unique niche links per lead and dispatch one-by-one across channels
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsBulkOutreachModalOpen(false)}
            className="p-1.5 rounded-lg text-[#7e7e7e] hover:text-white hover:bg-[#171717]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Tabs */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('sync')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
              activeTab === 'sync'
                ? 'bg-violet-500/20 border-violet-500/40 text-violet-300'
                : 'bg-[#050505] border-[#171717] text-[#8a8a8a] hover:text-white'
            }`}
          >
            1. Niche Template &amp; Bulk Preview Links
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
              activeTab === 'queue'
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                : 'bg-[#050505] border-[#171717] text-[#8a8a8a] hover:text-white'
            }`}
          >
            2. Channel Templates &amp; Bulk Queue ({sentIds.size}/{selectedBusinesses.length} Sent)
          </button>
        </div>

        {/* Tab 1: Niche Template Selector + Bulk Sync */}
        {activeTab === 'sync' && (
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            <div className="p-4 rounded-2xl bg-[#050505] border border-[#171717] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-mono uppercase text-[#8a8a8a] font-semibold">
                  Select Niche Website Template (from local gitignored /templates):
                </label>
                <select
                  value={selectedNiche}
                  onChange={(e) => setSelectedNiche(e.target.value)}
                  className="bg-[#0c0c0c] border border-[#1c1c1c] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                >
                  <option value="auto">Auto-Match by Lead Category</option>
                  {nicheTemplates.map(t => (
                    <option key={t.niche} value={t.niche}>
                      {t.label} ({t.existsLocally ? 'Local Ready' : 'Remote'})
                    </option>
                  ))}
                </select>
              </div>

              {selectedNiche !== 'auto' && (
                <div className="flex items-center gap-2 pt-1">
                  <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <input
                    type="text"
                    value={editingLiveUrl}
                    onChange={(e) => setEditingLiveUrl(e.target.value)}
                    placeholder="https://your-dentist-template.vercel.app"
                    className="flex-1 bg-[#0c0c0c] border border-[#1c1c1c] rounded-xl px-3 py-1.5 text-xs text-white font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveNicheUrl}
                    className="px-3 py-1.5 rounded-xl bg-[#171717] hover:bg-[#242424] text-xs font-semibold text-white flex items-center gap-1"
                  >
                    <Save className="w-3 h-3" /> Save URL
                  </button>
                </div>
              )}
              {urlSavedNotice && <p className="text-[11px] font-mono text-emerald-400">{urlSavedNotice}</p>}

              <button
                type="button"
                disabled={isSyncing || selectedBusinesses.length === 0}
                onClick={handleBulkSync}
                className="w-full py-2.5 rounded-xl bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <CloudUpload className="w-4 h-4" />
                <span>
                  {isSyncing
                    ? `Syncing ${selectedBusinesses.length} Leads to Notion & Generating Links...`
                    : `Sync ${selectedBusinesses.length} Leads to Notion & Generate Unique Links`}
                </span>
              </button>

              {syncSummary && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono text-emerald-300 flex items-center justify-between">
                  <span>{syncSummary}</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('queue')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black font-bold text-[11px] flex items-center gap-1"
                  >
                    <span>Go to Outreach Queue</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Selected Leads Preview Link Table */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-[#7e7e7e]">
                Selected Leads ({selectedBusinesses.length})
              </div>
              <div className="divide-y divide-[#141414] bg-[#050505] border border-[#171717] rounded-2xl overflow-hidden max-h-56 overflow-y-auto">
                {selectedBusinesses.map(b => (
                  <div key={b.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-bold text-white block truncate">{b.business_name}</span>
                      <span className="text-[10px] text-[#7e7e7e]">{b.category}{b.city ? ` · ${b.city}` : ''}</span>
                    </div>
                    <div className="text-right shrink-0">
                      {b.preview_url ? (
                        <a
                          href={b.preview_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] font-mono text-emerald-400 hover:underline flex items-center gap-1"
                        >
                          <span>{b.business_id || 'Preview Ready'}</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : (
                        <span className="text-[10px] font-mono text-[#7e7e7e]">Not generated yet</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Multi-Channel Templates & Step-by-Step Bulk Queue */}
        {activeTab === 'queue' && (
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {/* Channel Picker */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {CHANNELS.map(ch => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => { setChannel(ch.id); setQueueIndex(0); }}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                      channel === ch.id
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#050505] border-[#171717] text-[#8a8a8a] hover:text-white'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleSaveChannelTemplate}
                className="px-3 py-1 rounded-xl bg-[#171717] hover:bg-[#242424] text-xs font-semibold text-white flex items-center gap-1.5"
              >
                {templateSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Save className="w-3.5 h-3.5 text-[#8a8a8a]" />}
                <span>{templateSaved ? 'Template Saved' : `Save ${channel} Template`}</span>
              </button>
            </div>

            {/* Editable Channel Template */}
            <div className="p-3.5 rounded-2xl bg-[#050505] border border-[#171717] space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono text-[#7e7e7e]">
                <span>TEMPLATE FOR {channel.toUpperCase()}</span>
                <span>Variables: {'{{BUSINESS_NAME}} {{CITY}} {{RATING}} {{REVIEWS}} {{PREVIEW_URL}}'}</span>
              </div>
              {channel === 'email' && (
                <input
                  type="text"
                  value={draftSubject}
                  onChange={(e) => setDraftSubject(e.target.value)}
                  placeholder="Email subject..."
                  className="w-full bg-[#0c0c0c] border border-[#1c1c1c] rounded-xl px-3 py-1.5 text-xs text-white outline-none"
                />
              )}
              <textarea
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                rows={4}
                className="w-full bg-[#0c0c0c] border border-[#1c1c1c] rounded-xl p-2.5 text-xs text-[#cfcfcf] font-mono outline-none resize-none"
              />
            </div>

            {/* Live Queue Stepper */}
            {currentItem ? (
              <div className="p-4 rounded-2xl bg-[#050505] border border-emerald-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-mono uppercase text-emerald-400 font-bold">
                      Lead {queueIndex + 1} of {queue.length}
                    </span>
                    <h4 className="text-sm font-bold text-white">{currentItem.businessName}</h4>
                  </div>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    sentIds.has(currentItem.leadId)
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-[#141414] border-[#242424] text-[#8a8a8a]'
                  }`}>
                    {sentIds.has(currentItem.leadId) ? 'Sent' : 'Ready'}
                  </span>
                </div>

                {currentItem.channel === 'email' && (
                  <div className="text-xs text-sky-300 font-semibold">
                    Subject: {currentItem.subject}
                  </div>
                )}
                <pre className="whitespace-pre-wrap text-xs text-[#cfcfcf] bg-[#0c0c0c] border border-[#171717] rounded-xl p-3 font-mono leading-relaxed max-h-40 overflow-y-auto">
                  {currentItem.body}
                </pre>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyCurrent}
                      className="px-3 py-1.5 rounded-xl bg-[#141414] hover:bg-[#1c1c1c] text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-[#8a8a8a]" />}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueueIndex((queueIndex + 1) % queue.length)}
                      className="px-3 py-1.5 rounded-xl bg-[#141414] hover:bg-[#1c1c1c] text-xs font-semibold text-[#8a8a8a] hover:text-white flex items-center gap-1"
                    >
                      <SkipForward className="w-3.5 h-3.5" /> Skip
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {channel === 'email' && (
                      <button
                        type="button"
                        disabled={isAutoSendingEmail}
                        onClick={handleAutoSendBulkEmail}
                        className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-bold flex items-center gap-1.5 shadow-md disabled:opacity-50"
                        title={smtpConfigured ? 'Send personalized emails to all selected leads via SMTP' : 'Configure SMTP in .env to enable auto-send'}
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>{isAutoSendingEmail ? 'Sending via SMTP...' : `Auto-Send All (${selectedBusinesses.length})`}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSendAndNext}
                      className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1.5 shadow-md"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Open in {channel.toUpperCase()} &amp; Mark Sent</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-[#7e7e7e] bg-[#050505] rounded-2xl border border-[#171717]">
                Select leads from the sidebar to build your outreach queue.
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-[#171717] text-xs">
          <button
            type="button"
            onClick={() => { clearBulkSelection(); setIsBulkOutreachModalOpen(false); }}
            className="text-[#7e7e7e] hover:text-rose-400 font-semibold"
          >
            Clear Selection
          </button>
          <button
            type="button"
            onClick={() => setIsBulkOutreachModalOpen(false)}
            className="px-4 py-1.5 rounded-xl bg-[#171717] hover:bg-[#242424] text-white font-semibold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
