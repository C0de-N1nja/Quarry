'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { openWhatsAppChat } from '@/utils/whatsappLauncher';
import { hasValidPreviewUrl } from '@/constants/sendGuards';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  Award,
  Check,
  Copy,
  ExternalLink,
  Flame,
  Loader2,
  Mail,
  MessageSquareReply,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  StickyNote,
  XCircle
} from 'lucide-react';

interface ActivityRow {
  id: number;
  lead_id: number;
  type: string;
  channel: string;
  title: string;
  details: string;
  created_at: string;
}

interface RepliesInboxScreenProps {
  onInspect: (lead: BusinessItem) => void;
  onOpenInOutreach?: (leadId: string | number, ch?: string) => void;
}

type StatusTab = 'waiting' | 'won' | 'all';
type ChannelFilter = 'all' | 'whatsapp' | 'email' | 'social';

function formatShortDate(raw?: string | null): string {
  if (!raw) return '';
  const d = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 10);
  const diffDays = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return '1d ago';
  if (diffDays < 30) return `${diffDays}d ago`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getLeadChannel(b: BusinessItem): 'whatsapp' | 'email' | 'instagram' | 'facebook' | 'linkedin' {
  const ch = String(b.last_contact_channel || '').toLowerCase();
  if (ch === 'whatsapp' || ch === 'email' || ch === 'instagram' || ch === 'facebook' || ch === 'linkedin') {
    return ch;
  }
  return b.phone ? 'whatsapp' : 'email';
}

function channelLabel(ch: string): string {
  if (ch === 'whatsapp') return 'WhatsApp';
  if (ch === 'email') return 'Email';
  if (ch === 'instagram') return 'Instagram';
  if (ch === 'facebook') return 'Facebook';
  if (ch === 'linkedin') return 'LinkedIn';
  return 'Message';
}

function cleanName(raw?: string | null): string {
  const s = String(raw || '').trim();
  return s ? s.split(/\s+[|-]\s+/)[0].trim() : 'there';
}

export function RepliesInboxScreen({ onInspect, onOpenInOutreach }: RepliesInboxScreenProps) {
  const { leads, campaigns, updateLeadStage, snoozeFollowUp, bulkSyncPreviews, fetchQuarryLeads, realtimeRevision } = useQuarry();

  const [statusTab, setStatusTab] = useState<StatusTab>('waiting');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | number | null>(null);

  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [syncingImap, setSyncingImap] = useState(false);

  const handleSyncEmailReplies = async () => {
    setSyncingImap(true);
    try {
      const res = await fetch('/api/settings/imap/sync', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || 'Could not sync email replies');
      }
      await fetchQuarryLeads();
      if (selected?.id) {
        await refreshActivities(selected.id);
      }
      toast.success(`Synced inbox: ${data.matched || 0} new ${data.matched === 1 ? 'reply' : 'replies'} (${data.checked || 0} checked)`);
    } catch (err: any) {
      toast.error(err?.message || 'Configure IMAP in Settings -> Sending Email first');
    } finally {
      setSyncingImap(false);
    }
  };

  const [composerTab, setComposerTab] = useState<'reply' | 'note'>('reply');
  const [replyChannel, setReplyChannel] = useState<'whatsapp' | 'email' | 'instagram' | 'facebook' | 'linkedin'>('whatsapp');
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [noteText, setNoteText] = useState('');
  const [reminderDays, setReminderDays] = useState<0 | 2 | 5>(2);
  const [busy, setBusy] = useState(false);

  const campaignMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of campaigns) m.set(Number(c.id), c.name);
    return m;
  }, [campaigns]);

  const counts = useMemo(() => {
    let waiting = 0;
    let won = 0;
    for (const l of leads) {
      if (l.status === 'replied' || l.status === 'negotiating') waiting++;
      else if (l.status === 'won' || l.status === 'closed') won++;
    }
    return { waiting, won, all: waiting + won };
  }, [leads]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads
      .filter(l => {
        const isWaiting = l.status === 'replied' || l.status === 'negotiating';
        const isWon = l.status === 'won' || l.status === 'closed';
        if (statusTab === 'waiting' && !isWaiting) return false;
        if (statusTab === 'won' && !isWon) return false;
        if (statusTab === 'all' && !isWaiting && !isWon) return false;

        if (campaignFilter !== 'all' && String(l.campaign_id ?? '') !== campaignFilter) return false;
        if (channelFilter !== 'all') {
          const ch = getLeadChannel(l);
          if (channelFilter === 'social') {
            if (ch !== 'instagram' && ch !== 'facebook' && ch !== 'linkedin') return false;
          } else if (ch !== channelFilter) {
            return false;
          }
        }
        if (q) {
          const hay = `${l.business_name || ''} ${l.city || ''} ${l.phone || ''} ${l.email || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const at = Date.parse(String(a.contacted_at || a.last_opened_at || '').replace(' ', 'T')) || 0;
        const bt = Date.parse(String(b.contacted_at || b.last_opened_at || '').replace(' ', 'T')) || 0;
        return bt - at;
      });
  }, [leads, statusTab, campaignFilter, channelFilter, search]);

  const selected = useMemo(
    () => filtered.find(l => String(l.id) === String(selectedId)) || filtered[0] || null,
    [filtered, selectedId]
  );

  useEffect(() => {
    if (!selected) {
      setActivities([]);
      return;
    }
    setReplyChannel(getLeadChannel(selected));
    setReplySubject(`Re: Quick idea for ${cleanName(selected.business_name)}`);
    let cancelled = false;
    setLoadingActivities(true);
    // shortcut: reply text loads when selecting a thread, add summary endpoint if inbox grows past 50 active replies
    fetch(`/api/leads/${encodeURIComponent(String(selected.id))}/activities`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled) setActivities(Array.isArray(d?.activities) ? d.activities : []);
      })
      .catch(() => {
        if (!cancelled) setActivities([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingActivities(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected?.id, realtimeRevision]);

  const refreshActivities = async (id: string | number) => {
    try {
      const r = await fetch(`/api/leads/${encodeURIComponent(String(id))}/activities`, { cache: 'no-store' });
      const d = r.ok ? await r.json() : null;
      if (Array.isArray(d?.activities)) setActivities(d.activities);
    } catch {}
  };

  const applySnippet = async (kind: 'preview' | 'call' | 'pricing') => {
    if (!selected) return;
    const name = cleanName(selected.business_name);
    if (kind === 'preview') {
      let link = selected.preview_url || '';
      if (!hasValidPreviewUrl(selected)) {
        const tid = toast.loading(`Auto-generating unique preview link for ${selected.business_name}...`);
        const res = await bulkSyncPreviews([selected], selected.category || undefined);
        const freshUrl = res.updatedLeads?.[0]?.preview_url || '';
        if (res.error || !freshUrl || !hasValidPreviewUrl({ preview_url: freshUrl })) {
          toast.error(res.error || 'Could not generate preview link (check Notion API key in Settings)', { id: tid });
          return;
        }
        link = freshUrl;
        toast.success('Unique preview link generated and inserted', { id: tid });
      }
      setReplyBody(`Great hearing back from you! Here is the working website preview I put together for ${name}:\n${link}\n\nLet me know what you think or if you want anything tweaked.`);
    } else if (kind === 'call') {
      setReplyBody(`Sounds good! Happy to walk you through ${name}'s preview in a quick 10-minute call. Would tomorrow morning or afternoon work better for you?`);
    } else {
      setReplyBody(`For ${name}, I can customize the preview, connect your domain, and launch it within 3-5 days. Want me to share the two simple package options?`);
    }
  };

  const handleMarkWon = async () => {
    if (!selected) return;
    const raw = window.prompt(
      `Deal value in USD for ${selected.business_name} (optional):`,
      selected.deal_value ? String(selected.deal_value) : ''
    );
    if (raw === null) return;
    const parsed = Number(raw.replace(/[^0-9.]/g, ''));
    await updateLeadStage(selected.id, 'won', Number.isFinite(parsed) && parsed > 0 ? parsed : undefined);
  };

  const handleDemoteFalseReply = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const ok = await updateLeadStage(selected.id, 'messaged');
      if (ok) {
        await snoozeFollowUp(selected.id, 3, 'Demoted false auto-reply back to sequence');
        await fetch(`/api/leads/${encodeURIComponent(String(selected.id))}/activities`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'system',
            channel: 'system',
            title: 'Demoted false auto-reply',
            details: 'Returned to follow-up sequence (+3d)'
          })
        });
        toast.info(`${selected.business_name} returned to Follow-Ups (+3d)`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenReplyChannel = async () => {
    if (!selected) return;
    if (replyChannel === 'whatsapp') {
      if (!selected.phone) {
        await navigator.clipboard.writeText(replyBody).catch(() => {});
        toast.info('No phone on file (reply copied)');
        return;
      }
      await openWhatsAppChat(selected.phone, replyBody);
      toast.success('Opened WhatsApp chat');
      return;
    }
    const sp = (selected.social_profiles && typeof selected.social_profiles === 'object' ? selected.social_profiles : {}) as Record<string, any>;
    const rawUrl =
      replyChannel === 'instagram' ? (selected.instagram_url || sp.instagram)
      : replyChannel === 'facebook' ? (selected.facebook_url || sp.facebook)
      : replyChannel === 'linkedin' ? sp.linkedin
      : null;
    await navigator.clipboard.writeText(replyBody).catch(() => {});
    if (rawUrl && typeof rawUrl === 'string') {
      window.open(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`, '_blank');
      toast.success(`Reply copied! Paste in ${channelLabel(replyChannel)} DM`);
    } else {
      toast.info(`Reply copied (no ${channelLabel(replyChannel)} URL saved)`);
    }
  };

  const handleLogReplySent = async () => {
    if (!selected || !replyBody.trim()) {
      toast.error('Write or pick a reply first');
      return;
    }
    setBusy(true);
    try {
      await fetch(`/api/leads/${encodeURIComponent(String(selected.id))}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'outreach',
          channel: replyChannel,
          title: `Reply sent via ${channelLabel(replyChannel)}`,
          details: replyBody.trim().slice(0, 400)
        })
      });
      if (reminderDays > 0) {
        await snoozeFollowUp(selected.id, reminderDays, `Check back after ${channelLabel(replyChannel)} reply`);
      }
      setReplyBody('');
      await refreshActivities(selected.id);
      toast.success(reminderDays > 0 ? `Reply logged (reminder in +${reminderDays}d)` : 'Reply logged');
    } catch {
      toast.error('Could not log reply');
    } finally {
      setBusy(false);
    }
  };

  const handleSendEmailReply = async () => {
    if (!selected || !selected.email) {
      toast.error('No email address on file for this lead');
      return;
    }
    if (!replyBody.trim()) {
      toast.error('Write your email reply first');
      return;
    }
    setBusy(true);
    const tid = toast.loading(`Sending reply to ${selected.email}...`);
    try {
      const res = await fetch('/api/templates/send-bulk-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leads: [selected],
          subject: replySubject.trim() || `Re: Quick idea for ${cleanName(selected.business_name)}`,
          body: replyBody.trim(),
          delayMs: 0,
          dryRun: false,
          skipAlreadyEmailed: false,
          allowMissingPreview: true,
          overrideCooldown: true,
          allowRepliedReply: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || Number(data.sentCount || 0) === 0 || Number(data.failedCount || 0) > 0) {
        const reason = data?.results?.[0]?.reason || data?.results?.[0]?.error || data?.error || 'Could not send email reply';
        throw new Error(reason);
      }
      await fetch(`/api/leads/${encodeURIComponent(String(selected.id))}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'outreach',
          channel: 'email',
          title: `Email reply sent: ${replySubject.trim()}`,
          details: replyBody.trim().slice(0, 400)
        })
      });
      if (reminderDays > 0) {
        await snoozeFollowUp(selected.id, reminderDays, 'Check back after email reply');
      }
      setReplyBody('');
      await refreshActivities(selected.id);
      toast.success(`Email reply sent to ${selected.email}`, { id: tid });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send email reply', { id: tid });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNote = async () => {
    if (!selected || !noteText.trim()) return;
    setBusy(true);
    try {
      await fetch(`/api/leads/${encodeURIComponent(String(selected.id))}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'note',
          channel: 'system',
          title: 'Deal note',
          details: noteText.trim()
        })
      });
      setNoteText('');
      await refreshActivities(selected.id);
      toast.success('Note saved');
    } catch {
      toast.error('Could not save note');
    } finally {
      setBusy(false);
    }
  };

  const campaignOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const l of leads) {
      if (l.status === 'replied' || l.status === 'negotiating' || l.status === 'won' || l.status === 'closed') {
        if (l.campaign_id != null) ids.add(String(l.campaign_id));
      }
    }
    return Array.from(ids).map(id => ({ id, name: campaignMap.get(Number(id)) || `Campaign #${id}` }));
  }, [leads, campaignMap]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Replies Inbox
          </h1>
          <p className="text-xs text-[var(--q-muted)]">
            Warm conversations across all campaigns. Reply fast, close deals, or demote false auto-replies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="xs"
            disabled={syncingImap}
            onClick={handleSyncEmailReplies}
            title="Pull real email replies from your connected IMAP inbox"
          >
            <RefreshCw className={cn('w-3 h-3', syncingImap && 'animate-spin')} />
            <span>{syncingImap ? 'Syncing...' : 'Sync email replies'}</span>
          </Button>
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
          {([
            { id: 'waiting', label: `Waiting`, count: counts.waiting },
            { id: 'won', label: `Won`, count: counts.won },
            { id: 'all', label: `All`, count: counts.all }
          ] as const).map(tab => {
            const active = statusTab === tab.id;
            return (
              <Button
                key={tab.id}
                variant={active ? 'secondary' : 'ghost'}
                size="xs"
                onClick={() => setStatusTab(tab.id)}
                className={cn(
                  'h-7 px-2.5 rounded-md text-[11px] tabular-nums',
                  active ? 'shadow-xs text-[var(--q-ink)] font-semibold' : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                )}
              >
                <span>{tab.label}</span>
                <span className="ml-1 text-[10px] text-[var(--q-muted)] tabular-nums">{tab.count}</span>
              </Button>
            );
          })}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
          <Input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search replied leads..."
            className="h-8 pl-8 pr-2.5"
          />
        </div>
        <Select
          value={campaignFilter}
          onChange={e => setCampaignFilter(e.target.value)}
          minMenuWidth={190}
        >
          <option value="all">All Campaigns</option>
          {campaignOptions.map(c => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
          {(['all', 'whatsapp', 'email', 'social'] as const).map(ch => {
            const active = channelFilter === ch;
            return (
              <Button
                key={ch}
                variant={active ? 'secondary' : 'ghost'}
                size="xs"
                onClick={() => setChannelFilter(ch)}
                className={cn(
                  'h-7 px-2.5 rounded-md text-[11px]',
                  ch !== 'whatsapp' && 'capitalize',
                  active ? 'shadow-xs text-[var(--q-ink)] font-semibold' : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                )}
              >
                {ch === 'whatsapp' ? 'WhatsApp' : ch}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Unified 2-Pane Inbox Shell (Front / Intercom style) */}
      <Card className="overflow-hidden grid grid-cols-1 lg:grid-cols-[310px_1fr] min-h-[580px]">
        {/* Left: Conversations */}
        <div className="lg:border-r border-b lg:border-b-0 border-[var(--q-border)] flex flex-col max-h-[640px]">
          <div className="px-3.5 py-2.5 flex items-center justify-between bg-[var(--q-surface)] border-b border-[var(--q-border)]">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
              Conversations
            </span>
            <span className="text-[11px] tabular-nums text-[var(--q-muted)]">
              {filtered.length}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--q-border)]">
            {filtered.length > 0 ? filtered.map(lead => {
              const active = selected && String(selected.id) === String(lead.id);
              const ch = getLeadChannel(lead);
              const campName = lead.campaign_id != null ? campaignMap.get(Number(lead.campaign_id)) : null;
              const initials = String(lead.business_name || '?')
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map(w => w[0]?.toUpperCase() || '')
                .join('') || '?';
              const dotColor = ch === 'whatsapp'
                ? 'bg-[var(--q-ok)]'
                : ch === 'email'
                  ? 'bg-[var(--q-info)]'
                  : 'bg-[var(--q-warn)]';
              return (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => setSelectedId(lead.id)}
                  className={cn(
                    'w-full text-left px-3.5 py-3 transition-colors border-l-2 cursor-pointer flex items-start gap-2.5',
                    active
                      ? 'bg-[var(--q-surface)] border-l-[var(--q-ink)]'
                      : 'bg-transparent border-l-transparent hover:bg-[var(--q-surface)]/55'
                  )}
                >
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-semibold shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold truncate text-[var(--q-ink)]">
                        {lead.business_name}
                      </span>
                      <span className="text-[10px] shrink-0 text-[var(--q-muted)] tabular-nums">
                        {formatShortDate(lead.contacted_at || lead.last_opened_at)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--q-muted)]">
                      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotColor)} />
                      <span>{channelLabel(ch)}</span>
                      {campName && (
                        <span className="truncate max-w-[110px]">· {campName}</span>
                      )}
                      {(Number(lead.preview_opens) || 0) > 0 && (
                        <span className="inline-flex items-center gap-0.5 font-semibold text-orange-500 tabular-nums">
                          <Flame className="w-2.5 h-2.5" />
                          {lead.preview_opens}x
                        </span>
                      )}
                      {Number(lead.deal_value) > 0 && (lead.status === 'won' || Number(lead.deal_value) !== 1000) && (
                        <span className="font-semibold tabular-nums ml-auto text-[var(--q-ok)]">
                          ${Number(lead.deal_value).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            }) : (
              <div className="p-8 text-center space-y-1.5">
                <MessageSquareReply className="w-6 h-6 mx-auto opacity-40 text-[var(--q-muted)]" />
                <div className="text-xs font-medium text-[var(--q-ink)]">No replies in this filter</div>
                <div className="text-[11px] text-[var(--q-muted)]">
                  Check the Follow-Ups tab to keep conversations moving.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Active Thread & Deal Actions */}
        <div className="flex flex-col min-w-0">
          {selected ? (
            <>
              <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--q-border)]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                    {String(selected.business_name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?'}
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => onInspect(selected)}
                      className="text-sm font-semibold hover:underline text-left block truncate max-w-full text-[var(--q-ink)] cursor-pointer tracking-tight"
                    >
                      {selected.business_name}
                    </button>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--q-muted)] tabular-nums">
                      <span>{selected.city || 'Local'}</span>
                      <span>· {selected.rating}★</span>
                      {selected.phone && (
                        <button
                          type="button"
                          onClick={() => { navigator.clipboard.writeText(selected.phone || ''); toast.success('Phone copied'); }}
                          className="hover:underline inline-flex items-center gap-1 text-[var(--q-body)] cursor-pointer"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          {selected.phone}
                        </button>
                      )}
                      {selected.email && (
                        <button
                          type="button"
                          onClick={() => { navigator.clipboard.writeText(selected.email || ''); toast.success('Email copied'); }}
                          className="hover:underline inline-flex items-center gap-1 text-[var(--q-body)] cursor-pointer"
                        >
                          <Copy className="w-2.5 h-2.5" />
                          {selected.email}
                        </button>
                      )}
                      {selected.preview_url && (
                        <a
                          href={selected.preview_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium hover:underline text-[var(--q-ok)]"
                        >
                          <ExternalLink className="w-3 h-3" />
                          Preview {(Number(selected.preview_opens) || 0) > 0 ? `(opened ${selected.preview_opens}x)` : ''}
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="xs" disabled={busy} onClick={handleMarkWon}>
                    <Award className="w-3.5 h-3.5" />
                    <span>Won ($)</span>
                  </Button>
                  <Button variant="destructive" size="xs" disabled={busy} onClick={() => updateLeadStage(selected.id, 'lost')}>
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Lost</span>
                  </Button>
                  {(selected.status === 'replied' || selected.status === 'negotiating') && (
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={busy}
                      onClick={handleDemoteFalseReply}
                      title="If this was an auto-reply (e.g. Meta AI notice or out-of-office), send it back to Follow-Ups (+3d)"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>False Auto-Reply</span>
                    </Button>
                  )}
                  {onOpenInOutreach && (
                    <Button variant="outline" size="xs" onClick={() => onOpenInOutreach(selected.id, getLeadChannel(selected))}>
                      Full Composer
                    </Button>
                  )}
                </div>
              </div>

              {/* Linear / Attio Vertical Activity Timeline */}
              <div className="flex-1 px-6 py-5 max-h-[300px] overflow-y-auto bg-[var(--q-card)]">
                {loadingActivities ? (
                  <div className="flex items-center gap-2 py-6 text-xs text-[var(--q-muted)]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading timeline...</span>
                  </div>
                ) : activities.length > 0 ? (
                  <div className="relative pl-7 space-y-5 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-[var(--q-border)]">
                    {activities.map(a => {
                      const isReply = a.type === 'reply';
                      const isNote = a.type === 'note';
                      const isStage = /stage|status|won|lost/i.test(String(a.title || '')) || a.type === 'stage';
                      return (
                        <div key={a.id} className="relative">
                          <span
                            className={cn(
                              'absolute -left-7 top-0.5 w-[22px] h-[22px] rounded-full flex items-center justify-center border bg-[var(--q-card)]',
                              isReply
                                ? 'border-[var(--q-ok-border)] bg-[var(--q-ok-soft)] text-[var(--q-ok)]'
                                : isNote
                                  ? 'border-[var(--q-warn-border)] bg-[var(--q-warn-soft)] text-[var(--q-warn)]'
                                  : 'border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-muted)]'
                            )}
                          >
                            {isReply ? (
                              <MessageSquareReply className="w-3 h-3" />
                            ) : isNote ? (
                              <StickyNote className="w-3 h-3" />
                            ) : isStage ? (
                              <Award className="w-3 h-3" />
                            ) : (
                              <Send className="w-2.5 h-2.5" />
                            )}
                          </span>

                          <div className="flex items-baseline justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className={cn('font-semibold', isReply ? 'text-[var(--q-ink)]' : 'text-[var(--q-body)]')}>
                                {a.title}
                              </span>
                              {isReply && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-ink)]">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                                  Reply
                                </span>
                              )}
                              {isNote && (
                                <Badge variant="warning" className="text-[9px] px-1.5 py-0">Note</Badge>
                              )}
                            </div>
                            <span className="text-[10.5px] shrink-0 text-[var(--q-muted)] tabular-nums">
                              {formatShortDate(a.created_at)}
                            </span>
                          </div>

                          {a.details && (
                            <div
                              className={cn(
                                'mt-1 text-xs leading-relaxed whitespace-pre-wrap',
                                isReply
                                  ? 'text-[var(--q-ink)] border-l-2 border-[var(--q-ok)] pl-3 py-0.5'
                                  : isNote
                                    ? 'text-[var(--q-ink)] border-l-2 border-[var(--q-warn)] pl-3 py-0.5'
                                    : 'text-[var(--q-muted)]'
                              )}
                            >
                              {a.details}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-xs py-6 text-center text-[var(--q-muted)]">
                    No activity yet. Send a reply or add a note below.
                  </div>
                )}
              </div>

              {/* Reply / Note Composer Dock */}
              <div className="px-5 py-3.5 space-y-2.5 border-t border-[var(--q-border)] bg-[var(--q-card)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)]">
                    <Button
                      variant={composerTab === 'reply' ? 'default' : 'ghost'}
                      size="xs"
                      onClick={() => setComposerTab('reply')}
                      className="font-semibold"
                    >
                      <Send className="w-3 h-3" />
                      <span>Reply</span>
                    </Button>
                    <Button
                      variant={composerTab === 'note' ? 'default' : 'ghost'}
                      size="xs"
                      onClick={() => setComposerTab('note')}
                      className="font-semibold"
                    >
                      <StickyNote className="w-3 h-3" />
                      <span>Internal Note</span>
                    </Button>
                  </div>

                  {composerTab === 'reply' && (
                    <div className="flex flex-wrap items-center gap-1">
                      {([
                        { id: 'preview', label: 'Send Link' },
                        { id: 'call', label: 'Book Call' },
                        { id: 'pricing', label: 'Share Pricing' }
                      ] as const).map(sn => (
                        <Button
                          key={sn.id}
                          variant="outline"
                          size="xs"
                          onClick={() => applySnippet(sn.id)}
                          className="h-6 px-2 text-[10px]"
                        >
                          {sn.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>

                {composerTab === 'reply' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={replyChannel}
                        onChange={e => setReplyChannel(e.target.value as any)}
                        minMenuWidth={150}
                      >
                        <option value="whatsapp">WhatsApp</option>
                        <option value="email">Email (SMTP)</option>
                        <option value="instagram">Instagram</option>
                        <option value="facebook">Facebook</option>
                        <option value="linkedin">LinkedIn</option>
                      </Select>
                      {replyChannel === 'email' && (
                        <Input
                          type="text"
                          value={replySubject}
                          onChange={e => setReplySubject(e.target.value)}
                          placeholder="Email subject..."
                          className="h-8 flex-1 min-w-[180px]"
                        />
                      )}
                    </div>

                    <Textarea
                      value={replyBody}
                      onChange={e => setReplyBody(e.target.value)}
                      rows={4}
                      placeholder={`Write your ${channelLabel(replyChannel)} reply...`}
                      className="rounded-xl p-3 leading-relaxed resize-y"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 text-[11px] text-[var(--q-muted)]">
                        <span>Follow-up reminder:</span>
                        {([0, 2, 5] as const).map(d => (
                          <Button
                            key={d}
                            variant={reminderDays === d ? 'default' : 'outline'}
                            size="xs"
                            onClick={() => setReminderDays(d)}
                            className="h-6 px-2 text-[10px] tabular-nums"
                          >
                            {d === 0 ? 'None' : `+${d}d`}
                          </Button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        {replyChannel === 'email' ? (
                          <Button size="sm" disabled={busy || !selected.email} onClick={handleSendEmailReply} className="font-semibold">
                            <Mail className="w-3.5 h-3.5" />
                            <span>Send Email Reply</span>
                          </Button>
                        ) : (
                          <>
                            <Button variant="secondary" size="sm" onClick={handleOpenReplyChannel}>
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open {channelLabel(replyChannel)}</span>
                            </Button>
                            <Button size="sm" disabled={busy} onClick={handleLogReplySent} className="font-semibold">
                              <Check className="w-3.5 h-3.5" />
                              <span>Log Reply Sent</span>
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Textarea
                      value={noteText}
                      onChange={e => setNoteText(e.target.value)}
                      rows={3}
                      placeholder="Log call outcome, objection, pricing discussed..."
                      className="rounded-xl p-3 leading-relaxed resize-y"
                    />
                    <div className="flex justify-end">
                      <Button size="sm" disabled={busy || !noteText.trim()} onClick={handleSaveNote} className="font-semibold">
                        Save Note
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-20 text-center text-xs text-[var(--q-muted)]">
              Select a conversation from the left to read the reply and respond.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
