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
      <div className="py-12 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
        Loading templates and channel messages...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Niche Website Templates */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
              Niche Preview Templates
            </h2>
            <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
              Each niche matches leads by keyword and points their preview link to the live template URL below.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddNiche(v => !v)}
            className="h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5"
            style={{
              backgroundColor: 'var(--q-surface)',
              color: 'var(--q-ink)',
              border: '1px solid var(--q-border)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddNiche ? 'Cancel' : 'Add Niche'}</span>
          </button>
        </div>

        {showAddNiche && (
          <form onSubmit={handleAddNiche} className="q-card rounded-[10px] p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                  Niche Key (folder name)
                </label>
                <input
                  type="text"
                  value={newNiche}
                  onChange={e => setNewNiche(e.target.value)}
                  placeholder="e.g. roofing"
                  className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--q-bg)',
                    color: 'var(--q-ink)',
                    border: '1px solid var(--q-border)',
                  }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                  Display Label
                </label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={e => setNewLabel(e.target.value)}
                  placeholder="e.g. Roofing & Gutters"
                  className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--q-bg)',
                    color: 'var(--q-ink)',
                    border: '1px solid var(--q-border)',
                  }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                  Match Keywords (comma-separated)
                </label>
                <input
                  type="text"
                  value={newKeywords}
                  onChange={e => setNewKeywords(e.target.value)}
                  placeholder="roof, roofer, gutter"
                  className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--q-bg)',
                    color: 'var(--q-ink)',
                    border: '1px solid var(--q-border)',
                  }}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                  Live Vercel URL
                </label>
                <input
                  type="url"
                  value={newLiveUrl}
                  onChange={e => setNewLiveUrl(e.target.value)}
                  placeholder="https://your-template.vercel.app"
                  className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--q-bg)',
                    color: 'var(--q-ink)',
                    border: '1px solid var(--q-border)',
                  }}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={addingNiche}
                className="q-cta h-8 px-3.5 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{addingNiche ? 'Saving...' : 'Save Niche Template'}</span>
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {nicheTemplates.length > 0 ? (
            nicheTemplates.map(tpl => {
              const draftUrl = urlDrafts[tpl.niche] ?? tpl.liveUrl ?? '';
              const urlChanged = draftUrl.trim() !== (tpl.liveUrl || '').trim();
              return (
                <div key={tpl.niche} className="q-card rounded-[10px] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      {tpl.existsLocally ? (
                        <span
                          className="text-[11px] font-medium px-2.5 py-0.5 rounded-full inline-flex items-center gap-1"
                          style={{
                            backgroundColor: 'var(--q-ok-soft)',
                            color: 'var(--q-ok)',
                            border: '1px solid var(--q-ok-border)',
                          }}
                        >
                          <Check className="w-3 h-3" />
                          Local Folder Ready
                        </span>
                      ) : (
                        <span
                          className="text-[11px] font-medium px-2.5 py-0.5 rounded-full inline-flex items-center gap-1"
                          style={{
                            backgroundColor: 'var(--q-surface)',
                            color: 'var(--q-muted)',
                            border: '1px solid var(--q-border)',
                          }}
                        >
                          <AlertCircle className="w-3 h-3" />
                          No Local Folder
                        </span>
                      )}
                      <span className="text-[11px] font-mono flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                        <FolderLock className="w-3 h-3" /> gitignored
                      </span>
                    </div>

                    <div>
                      <h3 className="text-[15px] font-semibold" style={{ color: 'var(--q-ink)' }}>
                        {tpl.label || tpl.niche}
                      </h3>
                      <p className="text-[11px] font-mono mt-0.5 truncate" style={{ color: 'var(--q-muted)' }}>
                        /{tpl.localPath}
                      </p>
                    </div>

                    {Array.isArray(tpl.keywords) && tpl.keywords.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {tpl.keywords.slice(0, 6).map(kw => (
                          <span
                            key={kw}
                            className="text-[10px] px-2 py-0.5 rounded-md font-mono"
                            style={{
                              backgroundColor: 'var(--q-bg)',
                              color: 'var(--q-muted)',
                              border: '1px solid var(--q-border)',
                            }}
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>
                        Live Preview URL
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="url"
                          value={draftUrl}
                          onChange={e => setUrlDrafts(prev => ({ ...prev, [tpl.niche]: e.target.value }))}
                          placeholder="https://your-template.vercel.app"
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-[7px] text-xs font-mono outline-none"
                          style={{
                            backgroundColor: 'var(--q-bg)',
                            color: 'var(--q-ink)',
                            border: '1px solid var(--q-border)',
                          }}
                        />
                        {draftUrl && (
                          <a
                            href={draftUrl}
                            target="_blank"
                            rel="noreferrer"
                            title="Open live URL"
                            className="h-8 w-8 rounded-[7px] flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: 'var(--q-bg)',
                              color: 'var(--q-muted)',
                              border: '1px solid var(--q-border)',
                            }}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-2" style={{ borderTop: '1px solid var(--q-border)' }}>
                    <button
                      type="button"
                      disabled={!urlChanged || savingNiche === tpl.niche}
                      onClick={() => handleSaveNicheUrl(tpl)}
                      className="h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--q-surface)',
                        color: 'var(--q-ink)',
                        border: '1px solid var(--q-border)',
                      }}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingNiche === tpl.niche ? 'Saving...' : 'Save URL'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={onUseTemplate}
                      className="q-cta h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 shrink-0"
                    >
                      <span>Use in Outreach</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="q-card rounded-[10px] p-8 col-span-full text-center space-y-2">
              <LayoutTemplate className="w-6 h-6 mx-auto" style={{ color: 'var(--q-muted)' }} />
              <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                No local templates found
              </div>
              <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                Place any website template folder inside <code>/templates/&lt;niche&gt;/</code> or click Add Niche above.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Multi-Channel Outreach Message Templates */}
      <div className="q-card rounded-[10px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4" style={{ color: 'var(--q-ink)' }} />
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                Outreach Message Templates
              </h2>
              <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                Customize the default message used in Bulk Outreach for each channel.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CHANNELS.map(ch => {
              const active = ch.id === activeChannel;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChannel(ch.id)}
                  className="h-7 px-3 rounded-[7px] text-xs font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--q-ink)' : 'var(--q-bg)',
                    color: active ? 'var(--q-bg)' : 'var(--q-muted)',
                    border: '1px solid var(--q-border)',
                  }}
                >
                  {ch.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px]" style={{ color: 'var(--q-muted)' }}>
            Insert variable:
          </span>
          {TEMPLATE_VARS.map(v => (
            <button
              key={v}
              type="button"
              onClick={() => setBodyDraft(prev => (prev ? `${prev} ${v}` : v))}
              className="text-[11px] font-mono px-2 py-0.5 rounded-md hover:opacity-80"
              style={{
                backgroundColor: 'var(--q-bg)',
                color: 'var(--q-ink)',
                border: '1px solid var(--q-border)',
              }}
            >
              {v}
            </button>
          ))}
        </div>

        {activeChannel === 'email' && (
          <div>
            <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
              Email Subject
            </label>
            <input
              type="text"
              value={subjectDraft}
              onChange={e => setSubjectDraft(e.target.value)}
              placeholder="Custom website preview for {{BUSINESS_NAME}}"
              className="w-full h-9 px-3 rounded-[7px] text-xs outline-none"
              style={{
                backgroundColor: 'var(--q-bg)',
                color: 'var(--q-ink)',
                border: '1px solid var(--q-border)',
              }}
            />
          </div>
        )}

        <div>
          <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
            Message Body ({CHANNELS.find(c => c.id === activeChannel)?.label})
          </label>
          <textarea
            rows={6}
            value={bodyDraft}
            onChange={e => setBodyDraft(e.target.value)}
            className="w-full p-3 rounded-[7px] text-xs leading-relaxed outline-none resize-y"
            style={{
              backgroundColor: 'var(--q-bg)',
              color: 'var(--q-ink)',
              border: '1px solid var(--q-border)',
            }}
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px]" style={{ color: 'var(--q-muted)' }}>
            Saved to local SQLite and applied immediately in Outreach.
          </span>
          <button
            type="button"
            disabled={savingChannel}
            onClick={handleSaveChannelMessage}
            className="q-cta h-8 px-4 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingChannel ? 'Saving...' : 'Save Message Template'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
