'use client';

import React, { useEffect, useState } from 'react';
import {
  LayoutTemplate,
  ArrowRight,
  FolderLock,
  ExternalLink,
  Save,
  Plus,
  MessageSquare,
  Check,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface NicheTemplate {
  niche: string;
  label: string;
  keywords: string[];
  localPath: string;
  liveUrl: string;
  authMode?: string;
  existsLocally?: boolean;
}

interface ChannelTemplate {
  channel: string;
  subject: string;
  body: string;
  updated_at?: string;
}

interface TemplatesScreenProps {
  onUseTemplate: () => void;
}

const CHANNELS: Array<{ id: string; label: string }> = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' },
];

const TEMPLATE_VARS = [
  '{{BUSINESS_NAME}}',
  '{{CITY}}',
  '{{CATEGORY}}',
  '{{RATING}}',
  '{{REVIEWS}}',
  '{{PREVIEW_URL}}',
];

export function TemplatesScreen({ onUseTemplate }: TemplatesScreenProps) {
  const [nicheTemplates, setNicheTemplates] = useState<NicheTemplate[]>([]);
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [savingNiche, setSavingNiche] = useState<string | null>(null);

  const [channelTemplates, setChannelTemplates] = useState<Record<string, ChannelTemplate>>({});
  const [activeChannel, setActiveChannel] = useState<string>('whatsapp');
  const [subjectDraft, setSubjectDraft] = useState<string>('');
  const [bodyDraft, setBodyDraft] = useState<string>('');
  const [savingChannel, setSavingChannel] = useState(false);

  const [showAddNiche, setShowAddNiche] = useState(false);
  const [newNiche, setNewNiche] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newKeywords, setNewKeywords] = useState('');
  const [newLiveUrl, setNewLiveUrl] = useState('');
  const [addingNiche, setAddingNiche] = useState(false);

  const [loading, setLoading] = useState(true);

  const syncFromPayload = (data: any) => {
    const niches: NicheTemplate[] = Array.isArray(data?.nicheTemplates) ? data.nicheTemplates : [];
    setNicheTemplates(niches);
    const drafts: Record<string, string> = {};
    for (const tpl of niches) {
      drafts[tpl.niche] = tpl.liveUrl || '';
    }
    setUrlDrafts(drafts);

    const channels = data?.channelTemplates && typeof data.channelTemplates === 'object' ? data.channelTemplates : {};
    setChannelTemplates(channels);
    const current = channels[activeChannel];
    if (current) {
      setSubjectDraft(current.subject || '');
      setBodyDraft(current.body || '');
    }
  };

  useEffect(() => {
    fetch('/api/templates')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.success) {
          syncFromPayload(data);
        }
      })
      .catch(() => {
        toast.error('Failed to load templates');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const current = channelTemplates[activeChannel];
    setSubjectDraft(current?.subject || '');
    setBodyDraft(current?.body || '');
  }, [activeChannel, channelTemplates]);

  const handleSaveNicheUrl = async (tpl: NicheTemplate) => {
    const liveUrl = (urlDrafts[tpl.niche] || '').trim();
    if (!liveUrl) {
      toast.error('Live URL cannot be empty');
      return;
    }
    setSavingNiche(tpl.niche);
    try {
      const res = await fetch('/api/templates/niche', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche: tpl.niche,
          label: tpl.label,
          keywords: tpl.keywords,
          localPath: tpl.localPath,
          liveUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not update niche URL');
      }
      if (Array.isArray(data.nicheTemplates)) {
        setNicheTemplates(data.nicheTemplates);
      }
      toast.success(`Saved live URL for ${tpl.label}`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save niche URL');
    } finally {
      setSavingNiche(null);
    }
  };

  const handleAddNiche = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNiche = newNiche.trim().toLowerCase();
    if (!cleanNiche) {
      toast.error('Niche key is required');
      return;
    }
    setAddingNiche(true);
    try {
      const keywords = newKeywords
        .split(',')
        .map(k => k.trim().toLowerCase())
        .filter(Boolean);
      const res = await fetch('/api/templates/niche', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          niche: cleanNiche,
          label: newLabel.trim() || cleanNiche,
          keywords: keywords.length > 0 ? keywords : [cleanNiche],
          localPath: `templates/${cleanNiche}`,
          liveUrl: newLiveUrl.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not add niche template');
      }
      if (Array.isArray(data.nicheTemplates)) {
        setNicheTemplates(data.nicheTemplates);
        const drafts: Record<string, string> = {};
        for (const t of data.nicheTemplates) drafts[t.niche] = t.liveUrl || '';
        setUrlDrafts(drafts);
      }
      setNewNiche('');
      setNewLabel('');
      setNewKeywords('');
      setNewLiveUrl('');
      setShowAddNiche(false);
      toast.success(`Added niche template "${cleanNiche}"`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add niche');
    } finally {
      setAddingNiche(false);
    }
  };

  const handleSaveChannelMessage = async () => {
    if (!bodyDraft.trim()) {
      toast.error('Message body cannot be empty');
      return;
    }
    setSavingChannel(true);
    try {
      const res = await fetch(`/api/templates/message/${activeChannel}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: subjectDraft,
          body: bodyDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not save channel template');
      }
      setChannelTemplates(prev => ({
        ...prev,
        [activeChannel]: data.template,
      }));
      toast.success(`Saved ${activeChannel} message template`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save message template');
    } finally {
      setSavingChannel(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-xs text-[var(--q-muted)]">
        Loading templates and channel messages...
      </div>
    );
  }

  const renderSamplePreview = (text: string) =>
    (text || '')
      .replaceAll('{{BUSINESS_NAME}}', 'Bright Smile Dental')
      .replaceAll('{{CITY}}', 'Dubai')
      .replaceAll('{{CATEGORY}}', 'Dentist')
      .replaceAll('{{RATING}}', '4.8')
      .replaceAll('{{REVIEWS}}', '124')
      .replaceAll('{{PREVIEW_URL}}', nicheTemplates[0]?.liveUrl || 'https://your-preview-site.vercel.app');

  const getNicheInitials = (label: string) => {
    const parts = (label || '').trim().split(/[\s/&]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (label || 'NP').slice(0, 2).toUpperCase();
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
              Preview pages
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
              {nicheTemplates.length} {nicheTemplates.length === 1 ? 'niche' : 'niches'}
            </span>
          </div>
          <p className="text-xs mt-0.5 text-[var(--q-muted)]">
            Map lead niches to live preview URLs and customize default outreach messages per channel.
          </p>
        </div>
        <Button size="sm" variant={showAddNiche ? 'outline' : 'default'} onClick={() => setShowAddNiche(v => !v)} className="font-semibold">
          <Plus className="w-3.5 h-3.5" />
          <span>{showAddNiche ? 'Cancel' : 'Add Niche'}</span>
        </Button>
      </div>

      {/* Add Niche Form */}
      {showAddNiche && (
        <Card className="p-4">
          <form onSubmit={handleAddNiche} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Niche Key (folder name)
                </label>
                <Input
                  type="text"
                  value={newNiche}
                  onChange={e => setNewNiche(e.target.value)}
                  placeholder="e.g. roofing"
                  className="h-8"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Display Label
                </label>
                <Input
                  type="text"
                  value={newLabel}
                  onChange={e => setNewLabel(e.target.value)}
                  placeholder="e.g. Roofing & Gutters"
                  className="h-8"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Match Keywords (comma-separated)
                </label>
                <Input
                  type="text"
                  value={newKeywords}
                  onChange={e => setNewKeywords(e.target.value)}
                  placeholder="roof, roofer, gutter"
                  className="h-8"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Live Vercel URL
                </label>
                <Input
                  type="url"
                  value={newLiveUrl}
                  onChange={e => setNewLiveUrl(e.target.value)}
                  placeholder="https://your-template.vercel.app"
                  className="h-8"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={addingNiche} className="font-semibold">
                <Plus className="w-3.5 h-3.5" />
                <span>{addingNiche ? 'Saving...' : 'Save Niche Template'}</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Niche Website Templates */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {nicheTemplates.length > 0 ? (
          nicheTemplates.map(tpl => {
            const draftUrl = urlDrafts[tpl.niche] ?? tpl.liveUrl ?? '';
            const urlChanged = draftUrl.trim() !== (tpl.liveUrl || '').trim();
            return (
              <Card key={tpl.niche} className="overflow-hidden flex flex-col justify-between">
                <div className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg shrink-0 flex items-center justify-center text-xs font-semibold bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                        {getNicheInitials(tpl.label || tpl.niche)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--q-ink)] truncate">
                          {tpl.label || tpl.niche}
                        </h3>
                        <p className="text-[11px] font-mono truncate text-[var(--q-muted)]">
                          /{tpl.localPath}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10.5px] font-medium shrink-0 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]">
                      <span className={cn('w-1.5 h-1.5 rounded-full', tpl.existsLocally ? 'bg-[var(--q-ok)]' : 'bg-[var(--q-border-strong)]')} />
                      {tpl.existsLocally ? 'Ready' : 'Remote'}
                    </span>
                  </div>

                  {Array.isArray(tpl.keywords) && tpl.keywords.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tpl.keywords.slice(0, 6).map(kw => (
                        <span
                          key={kw}
                          className="text-[10.5px] font-mono px-2 py-0.5 rounded-md bg-[var(--q-surface)] text-[var(--q-muted)]"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-medium text-[var(--q-muted)]">
                        Live Preview URL
                      </label>
                      <span className="text-[10px] font-mono inline-flex items-center gap-1 text-[var(--q-muted)]">
                        <FolderLock className="w-2.5 h-2.5" /> gitignored
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="url"
                        value={draftUrl}
                        onChange={e => setUrlDrafts(prev => ({ ...prev, [tpl.niche]: e.target.value }))}
                        placeholder="https://your-template.vercel.app"
                        className="flex-1 min-w-0 h-8 font-mono text-xs"
                      />
                      {draftUrl && (
                        <a
                          href={draftUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open live URL"
                          className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--q-card)] text-[var(--q-muted)] border border-[var(--q-border)] hover:bg-[var(--q-surface)] hover:text-[var(--q-ink)] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-5 py-3 flex items-center justify-between gap-2 border-t border-[var(--q-border)] bg-[var(--q-canvas)]/60">
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={!urlChanged || savingNiche === tpl.niche}
                    onClick={() => handleSaveNicheUrl(tpl)}
                    className="h-8 px-3"
                  >
                    <Save className="w-3 h-3" />
                    <span>{savingNiche === tpl.niche ? 'Saving...' : 'Save URL'}</span>
                  </Button>

                  <Button size="xs" onClick={onUseTemplate} className="h-8 px-3 font-semibold shrink-0">
                    <span>Use in Outreach</span>
                    <ArrowRight className="w-3 h-3" />
                  </Button>
                </div>
              </Card>
            );
          })
        ) : (
          <Card className="p-10 col-span-full text-center space-y-2">
            <LayoutTemplate className="w-6 h-6 mx-auto text-[var(--q-muted)]" />
            <div className="text-sm font-semibold text-[var(--q-ink)]">
              No local templates found
            </div>
            <p className="text-xs text-[var(--q-muted)]">
              Place any website template folder inside <code>/templates/&lt;niche&gt;/</code> or click Add Niche above.
            </p>
          </Card>
        )}
      </div>

      {/* Unified 2-Pane Outreach Message Templates */}
      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--q-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-[var(--q-surface)] border border-[var(--q-border)] flex items-center justify-center shrink-0">
              <MessageSquare className="w-3.5 h-3.5 text-[var(--q-ink)]" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--q-ink)]">
                Outreach Message Templates
              </h2>
              <p className="text-[11px] text-[var(--q-muted)]">
                Default message used across Bulk Outreach for each channel.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5 flex-wrap">
            {CHANNELS.map(ch => {
              const active = ch.id === activeChannel;
              return (
                <Button
                  key={ch.id}
                  variant={active ? 'secondary' : 'ghost'}
                  size="xs"
                  onClick={() => setActiveChannel(ch.id)}
                  className={cn(
                    'rounded-md px-2.5 font-medium',
                    active
                      ? 'bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-xs'
                      : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                  )}
                >
                  {ch.label}
                </Button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] divide-y lg:divide-y-0 lg:divide-x divide-[var(--q-border)]">
          {/* Editor Pane */}
          <div className="p-5 space-y-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--q-muted)] mr-0.5">
                Variables:
              </span>
              {TEMPLATE_VARS.map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setBodyDraft(prev => (prev ? `${prev} ${v}` : v))}
                  className="text-[10.5px] font-mono px-2 py-0.5 rounded-md bg-[var(--q-surface)] text-[var(--q-ink)] border border-[var(--q-border)] hover:border-[var(--q-border-strong)] transition-colors cursor-pointer"
                >
                  {v}
                </button>
              ))}
            </div>

            {activeChannel === 'email' && (
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Email Subject
                </label>
                <Input
                  type="text"
                  value={subjectDraft}
                  onChange={e => setSubjectDraft(e.target.value)}
                  placeholder="Custom website preview for {{BUSINESS_NAME}}"
                  className="h-8"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                Message Body ({CHANNELS.find(c => c.id === activeChannel)?.label})
              </label>
              <Textarea
                rows={6}
                value={bodyDraft}
                onChange={e => setBodyDraft(e.target.value)}
                className="p-3 leading-relaxed resize-y text-[12.5px]"
              />
            </div>
          </div>

          {/* Live Preview Pane */}
          <div className="p-5 bg-[var(--q-canvas)]/50 space-y-3 flex flex-col">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                Live Preview
              </span>
              <span className="text-[10.5px] text-[var(--q-muted)]">
                Sample: Bright Smile Dental
              </span>
            </div>
            <div className="flex-1 rounded-xl border border-[var(--q-border)] bg-[var(--q-card)] p-4 space-y-2 text-[12.5px] leading-relaxed text-[var(--q-ink)] whitespace-pre-wrap break-words">
              {activeChannel === 'email' && subjectDraft.trim() && (
                <div className="pb-2 mb-2 border-b border-[var(--q-border)] text-xs">
                  <span className="text-[var(--q-muted)] font-medium">Subject: </span>
                  <span className="font-semibold">{renderSamplePreview(subjectDraft)}</span>
                </div>
              )}
              {bodyDraft.trim() ? (
                renderSamplePreview(bodyDraft)
              ) : (
                <span className="text-[var(--q-muted)]">Start typing on the left to preview your message.</span>
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[var(--q-border)] bg-[var(--q-canvas)]/60 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--q-muted)]">
            Saved to local SQLite and applied immediately in Outreach.
          </span>
          <Button size="sm" disabled={savingChannel} onClick={handleSaveChannelMessage} className="font-semibold">
            <Save className="w-3.5 h-3.5" />
            <span>{savingChannel ? 'Saving...' : 'Save Message Template'}</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
