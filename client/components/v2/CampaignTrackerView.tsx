'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { addDaysIsoDate, getStageBadge, FollowUpBucket } from '@/constants/crmStatus';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Send,
  Share2,
  X
} from 'lucide-react';

interface ChannelSentEntry {
  count: number;
  lastAt: string | null;
}

interface TrackedLead {
  id: number;
  business_name: string;
  city: string;
  category: string;
  phone: string;
  email: string;
  website: string;
  has_no_website: boolean;
  rating: number | null;
  reviews_count: number | null;
  status: string;
  stage: 'new' | 'messaged' | 'replied' | 'won' | 'lost';
  sequence_step: number;
  preview_url: string;
  preview_opens: number;
  last_opened_at: string | null;
  instagram_url: string;
  facebook_url: string;
  linkedin_url: string;
  tags: string;
  opted_out: boolean;
  contacted_at: string | null;
  last_contact_channel: string | null;
  follow_up_at: string | null;
  follow_up_note: string;
  channelsSent: Record<string, ChannelSentEntry>;
  totalTouches: number;
  lastContactedAt: string | null;
  lastActivity: {
    id: number;
    type: string;
    channel: string;
    title: string;
    details: string;
    created_at: string;
  } | null;
  replyCount: number;
  bounceCount: number;
  followUp: {
    date: string;
    daysRemaining: number;
    bucket: Exclude<FollowUpBucket, 'none'>;
  } | null;
  hasUniquePreview: boolean;
  sentWithoutPreview: boolean;
  isBounced: boolean;
  isDnc: boolean;
  isReplied: boolean;
  isWon: boolean;
  isLost: boolean;
  isOpened: boolean;
  isUntouched: boolean;
  isContacted: boolean;
}

interface TimelineEntry {
  id: number;
  lead_id: number;
  business_name: string;
  city: string;
  type: string;
  channel: string;
  title: string;
  details: string;
  created_at: string;
  current_lead_status: string;
  isOutreach: boolean;
  isReply: boolean;
  isBounce: boolean;
}

interface TimelineDay {
  date: string;
  totalEvents: number;
  outreachCount: number;
  replyCount: number;
  bounceCount: number;
  byChannel: Record<string, number>;
  entries: TimelineEntry[];
}

interface TrackingSummary {
  totalLeads: number;
  untouchedCount: number;
  contactedCount: number;
  repliedCount: number;
  wonCount: number;
  lostCount: number;
  bouncedCount: number;
  openedLeadsCount: number;
  totalOpens: number;
  sentWithoutPreviewCount: number;
  missingPreviewTotal: number;
  byChannel: {
    email: { leads: number; messages: number };
    whatsapp: { leads: number; messages: number };
    instagram: { leads: number; messages: number };
    facebook: { leads: number; messages: number };
    linkedin: { leads: number; messages: number };
    phone: { leads: number; messages: number };
    social: { leads: number; messages: number };
  };
  followUpBuckets: {
    overdue: number;
    today: number;
    d1: number;
    d2: number;
    d3: number;
    d4plus: number;
    none: number;
  };
}

interface TrackingPayload {
  campaign: {
    id: number;
    name: string;
    niche: string;
    location: string;
    channel: string;
    goal_count: number;
  };
  today: string;
  summary: TrackingSummary;
  leads: TrackedLead[];
  timelineDays: TimelineDay[];
}

type ViewFilter =
  | 'all'
  | 'due_now'
  | 'upcoming'
  | 'email'
  | 'whatsapp'
  | 'social'
  | 'replied'
  | 'opened'
  | 'bounced'
  | 'no_link_sent'
  | 'untouched';

type SocialSubFilter = 'all' | 'instagram' | 'facebook' | 'linkedin';
type SortMode = 'followup' | 'recent' | 'opens' | 'name';
type TimelineFilter = 'all' | 'email' | 'whatsapp' | 'social' | 'replies' | 'bounces';

interface CampaignTrackerViewProps {
  campaignId: number;
  onBack: () => void;
  onInspectLead?: (leadId: number) => void;
  onOpenLeadInOutreach?: (leadId: number, channel?: string) => void;
  onOpenDueInOutreach?: (campaignId: number) => void;
  managementBar?: React.ReactNode;
}

const CHANNEL_META: Record<string, { label: string; short: string; bg: string; color: string; border: string }> = {
  email: {
    label: 'Email',
    short: 'Email',
    bg: 'rgba(59, 130, 246, 0.12)',
    color: '#2563eb',
    border: 'rgba(59, 130, 246, 0.3)'
  },
  whatsapp: {
    label: 'WhatsApp',
    short: 'WA',
    bg: 'rgba(16, 185, 129, 0.12)',
    color: '#059669',
    border: 'rgba(16, 185, 129, 0.3)'
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    bg: 'rgba(236, 72, 153, 0.12)',
    color: '#db2777',
    border: 'rgba(236, 72, 153, 0.3)'
  },
  facebook: {
    label: 'Facebook',
    short: 'FB',
    bg: 'rgba(79, 70, 229, 0.12)',
    color: '#4f46e5',
    border: 'rgba(79, 70, 229, 0.3)'
  },
  linkedin: {
    label: 'LinkedIn',
    short: 'LI',
    bg: 'rgba(14, 116, 144, 0.12)',
    color: '#0e7490',
    border: 'rgba(14, 116, 144, 0.3)'
  },
  phone: {
    label: 'Phone',
    short: 'Call',
    bg: 'rgba(100, 116, 139, 0.12)',
    color: '#475569',
    border: 'rgba(100, 116, 139, 0.3)'
  },
  system: {
    label: 'System',
    short: 'Sys',
    bg: 'rgba(245, 158, 11, 0.12)',
    color: '#b45309',
    border: 'rgba(245, 158, 11, 0.3)'
  }
};

function parseSqliteDate(raw?: string | null): Date | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const normalized = s.includes('T') ? s : s.replace(' ', 'T') + (s.length <= 19 ? 'Z' : '');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatShortDate(isoDate?: string | null): string {
  if (!isoDate) return '';
  const part = String(isoDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(part)) return '';
  const ms = Date.parse(`${part}T00:00:00Z`);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatTimestampShort(raw?: string | null): string {
  const d = parseSqliteDate(raw);
  if (!d) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatTimeOnly(raw?: string | null): string {
  const d = parseSqliteDate(raw);
  if (!d) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDayHeading(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return `Today - ${formatShortDate(dateStr)}`;
  const dMs = Date.parse(`${dateStr}T00:00:00Z`);
  const tMs = Date.parse(`${todayStr}T00:00:00Z`);
  if (Number.isFinite(dMs) && Number.isFinite(tMs)) {
    const diff = Math.round((tMs - dMs) / 86_400_000);
    if (diff === 1) return `Yesterday - ${formatShortDate(dateStr)}`;
    return new Date(dMs).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    });
  }
  return dateStr;
}

function formatDaysRemainingLabel(daysRemaining: number): string {
  if (daysRemaining < 0) return `Overdue ${Math.abs(daysRemaining)}d`;
  if (daysRemaining === 0) return 'Due today';
  return daysRemaining === 1 ? '1 day left' : `${daysRemaining} days left`;
}

function getFollowUpStyle(bucket: Exclude<FollowUpBucket, 'none'>): React.CSSProperties {
  if (bucket === 'overdue') {
    return { backgroundColor: 'rgba(239, 68, 68, 0.12)', color: '#dc2626', border: '1px solid rgba(239, 68, 68, 0.35)' };
  }
  if (bucket === 'today') {
    return { backgroundColor: 'rgba(245, 158, 11, 0.14)', color: '#b45309', border: '1px solid rgba(245, 158, 11, 0.4)' };
  }
  if (bucket === 'd1') {
    return { backgroundColor: 'rgba(59, 130, 246, 0.12)', color: '#2563eb', border: '1px solid rgba(59, 130, 246, 0.3)' };
  }
  return { backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' };
}

function getDefaultFollowUpChannel(lead: TrackedLead): string {
  if (lead.last_contact_channel && ['email', 'whatsapp', 'instagram', 'facebook', 'linkedin'].includes(lead.last_contact_channel)) {
    return lead.last_contact_channel;
  }
  if (lead.email) return 'email';
  if (lead.phone) return 'whatsapp';
  if (lead.instagram_url) return 'instagram';
  if (lead.facebook_url) return 'facebook';
  if (lead.linkedin_url) return 'linkedin';
  return 'whatsapp';
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function CampaignTrackerView({
  campaignId,
  onBack,
  onInspectLead,
  onOpenLeadInOutreach,
  onOpenDueInOutreach,
  managementBar
}: CampaignTrackerViewProps) {
  const { realtimeRevision, bulkSyncPreviews, previewSyncState, refreshCampaigns } = useQuarry();

  const [data, setData] = useState<TrackingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [subTab, setSubTab] = useState<'leads' | 'timeline'>('leads');

  const [viewFilter, setViewFilter] = useState<ViewFilter>('all');
  const [socialSub, setSocialSub] = useState<SocialSubFilter>('all');
  const [bucketFilter, setBucketFilter] = useState<FollowUpBucket | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('followup');
  const [showAllRows, setShowAllRows] = useState(false);

  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('all');
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>({});

  const [rescheduleLeadId, setRescheduleLeadId] = useState<number | null>(null);
  const [customDate, setCustomDate] = useState('');
  const [busyLeadId, setBusyLeadId] = useState<number | null>(null);
  const [syncingMissing, setSyncingMissing] = useState(false);
  const rescheduleMenuRef = useRef<HTMLDivElement | null>(null);

  const loadTracking = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/tracking`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not load campaign tracking');
      }
      setData({
        campaign: json.campaign,
        today: json.today,
        summary: json.summary,
        leads: Array.isArray(json.leads) ? json.leads : [],
        timelineDays: Array.isArray(json.timelineDays) ? json.timelineDays : []
      });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load campaign tracking');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [campaignId]);

  useEffect(() => {
    loadTracking(false);
  }, [loadTracking]);

  useEffect(() => {
    if (!realtimeRevision) return;
    loadTracking(true);
  }, [realtimeRevision, loadTracking]);

  useEffect(() => {
    if (rescheduleLeadId === null) return;
    const onOutside = (e: MouseEvent) => {
      if (rescheduleMenuRef.current && !rescheduleMenuRef.current.contains(e.target as Node)) {
        setRescheduleLeadId(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [rescheduleLeadId]);

  const handleSchedule = async (lead: TrackedLead, followUpDate: string) => {
    setBusyLeadId(lead.id);
    setRescheduleLeadId(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}/schedule-followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUpDate })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not reschedule follow-up');
      toast.success(`Follow-up for ${lead.business_name} set to ${formatShortDate(followUpDate)}`);
      await loadTracking(true);
      refreshCampaigns();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to schedule follow-up');
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleClearFollowUp = async (lead: TrackedLead) => {
    setBusyLeadId(lead.id);
    setRescheduleLeadId(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}/clear-followup`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not clear follow-up');
      toast.success(`Cleared follow-up for ${lead.business_name}`);
      await loadTracking(true);
      refreshCampaigns();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to clear follow-up');
    } finally {
      setBusyLeadId(null);
    }
  };

  const handleGenerateMissing = async () => {
    if (!data) return;
    const missing = data.leads.filter(l => l.sentWithoutPreview && !l.hasUniquePreview);
    if (missing.length === 0) return;
    setSyncingMissing(true);
    try {
      const res = await bulkSyncPreviews(missing as any);
      if (res.error) toast.error(res.error);
      else if (res.generatedCount > 0 && res.syncedCount === 0) {
        toast.error('0 links synced to Notion. Check your Notion API key in Settings.');
      } else {
        toast.success(`Generated ${res.syncedCount} / ${res.generatedCount} unique preview links`);
      }
      await loadTracking(true);
      refreshCampaigns();
    } finally {
      setSyncingMissing(false);
    }
  };

  const filterCounts = useMemo(() => {
    const list = data?.leads || [];
    return {
      all: list.length,
      due_now: list.filter(l => l.followUp && (l.followUp.bucket === 'overdue' || l.followUp.bucket === 'today')).length,
      upcoming: list.filter(l => l.followUp && l.followUp.daysRemaining > 0).length,
      email: list.filter(l => Boolean(l.channelsSent.email)).length,
      whatsapp: list.filter(l => Boolean(l.channelsSent.whatsapp)).length,
      social: list.filter(l => Boolean(l.channelsSent.instagram || l.channelsSent.facebook || l.channelsSent.linkedin)).length,
      replied: list.filter(l => l.isReplied).length,
      opened: list.filter(l => l.isOpened).length,
      bounced: list.filter(l => l.isBounced).length,
      no_link_sent: list.filter(l => l.sentWithoutPreview).length,
      untouched: list.filter(l => l.isUntouched).length
    };
  }, [data]);

  const filteredLeads = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();

    const rows = data.leads.filter(l => {
      if (bucketFilter) {
        if (bucketFilter === 'none') {
          if (l.followUp) return false;
        } else if (l.followUp?.bucket !== bucketFilter) {
          return false;
        }
      }

      if (viewFilter === 'due_now' && !(l.followUp && (l.followUp.bucket === 'overdue' || l.followUp.bucket === 'today'))) return false;
      if (viewFilter === 'upcoming' && !(l.followUp && l.followUp.daysRemaining > 0)) return false;
      if (viewFilter === 'email' && !l.channelsSent.email) return false;
      if (viewFilter === 'whatsapp' && !l.channelsSent.whatsapp) return false;
      if (viewFilter === 'social') {
        const hasIg = Boolean(l.channelsSent.instagram);
        const hasFb = Boolean(l.channelsSent.facebook);
        const hasLi = Boolean(l.channelsSent.linkedin);
        if (socialSub === 'instagram' && !hasIg) return false;
        if (socialSub === 'facebook' && !hasFb) return false;
        if (socialSub === 'linkedin' && !hasLi) return false;
        if (socialSub === 'all' && !(hasIg || hasFb || hasLi)) return false;
      }
      if (viewFilter === 'replied' && !l.isReplied) return false;
      if (viewFilter === 'opened' && !l.isOpened) return false;
      if (viewFilter === 'bounced' && !l.isBounced) return false;
      if (viewFilter === 'no_link_sent' && !l.sentWithoutPreview) return false;
      if (viewFilter === 'untouched' && !l.isUntouched) return false;

      if (q) {
        const hay = `${l.business_name} ${l.city} ${l.email} ${l.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const getUrgencyRank = (l: TrackedLead) => {
      if (l.followUp?.bucket === 'overdue') return 0;
      if (l.followUp?.bucket === 'today') return 1;
      if (l.followUp && l.followUp.daysRemaining > 0) return 2;
      if (l.isReplied) return 3;
      if (l.isOpened) return 4;
      if (l.isWon) return 5;
      if (l.isContacted && !l.isBounced && !l.isLost) return 6;
      if (l.isUntouched) return 7;
      return 8;
    };

    rows.sort((a, b) => {
      if (sortMode === 'name') {
        return a.business_name.localeCompare(b.business_name);
      }
      if (sortMode === 'opens') {
        if (b.preview_opens !== a.preview_opens) return b.preview_opens - a.preview_opens;
        return a.business_name.localeCompare(b.business_name);
      }
      if (sortMode === 'recent') {
        const ta = parseSqliteDate(a.lastContactedAt)?.getTime() || 0;
        const tb = parseSqliteDate(b.lastContactedAt)?.getTime() || 0;
        if (tb !== ta) return tb - ta;
        return a.business_name.localeCompare(b.business_name);
      }
      // Default: follow-up soonest (Overdue -> Today -> 1d/2d/3d -> Replied -> Opened -> Not sent yet)
      const ra = getUrgencyRank(a);
      const rb = getUrgencyRank(b);
      if (ra !== rb) return ra - rb;
      if (a.followUp && b.followUp && a.followUp.daysRemaining !== b.followUp.daysRemaining) {
        return a.followUp.daysRemaining - b.followUp.daysRemaining;
      }
      const ta = parseSqliteDate(a.lastContactedAt)?.getTime() || 0;
      const tb = parseSqliteDate(b.lastContactedAt)?.getTime() || 0;
      if (tb !== ta) return tb - ta;
      return a.business_name.localeCompare(b.business_name);
    });

    return rows;
  }, [data, bucketFilter, viewFilter, socialSub, searchQuery, sortMode]);

  const visibleLeads = showAllRows ? filteredLeads : filteredLeads.slice(0, 50);

  const filteredTimelineDays = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.timelineDays
      .map(day => {
        const entries = day.entries.filter(e => {
          if (timelineFilter === 'email' && e.channel !== 'email') return false;
          if (timelineFilter === 'whatsapp' && e.channel !== 'whatsapp') return false;
          if (timelineFilter === 'social' && !['instagram', 'facebook', 'linkedin'].includes(e.channel)) return false;
          if (timelineFilter === 'replies' && !e.isReply) return false;
          if (timelineFilter === 'bounces' && !e.isBounce) return false;
          if (q) {
            const hay = `${e.business_name} ${e.city} ${e.title} ${e.details}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        return { ...day, entries };
      })
      .filter(day => day.entries.length > 0);
  }, [data, timelineFilter, searchQuery]);

  const handleExportCsv = () => {
    if (!data || filteredLeads.length === 0) {
      toast.info('Nothing to export for the current filter.');
      return;
    }
    const headers = [
      'Business Name',
      'City',
      'Email',
      'Phone',
      'Stage',
      'Channels Sent',
      'Total Touches',
      'Follow-Up Date',
      'Days Remaining',
      'Preview Opens',
      'Has Unique Link',
      'Bounced',
      'Last Contacted',
      'Last Activity'
    ];
    const lines = [headers.join(',')];
    for (const l of filteredLeads) {
      const chSummary = Object.entries(l.channelsSent)
        .map(([k, v]) => `${k}:${v.count}x`)
        .join(' | ');
      lines.push([
        csvEscape(l.business_name),
        csvEscape(l.city),
        csvEscape(l.email),
        csvEscape(l.phone),
        csvEscape(l.stage),
        csvEscape(chSummary || 'None'),
        l.totalTouches,
        csvEscape(l.followUp?.date || ''),
        l.followUp ? l.followUp.daysRemaining : '',
        l.preview_opens,
        l.hasUniquePreview ? 'Yes' : 'No',
        l.isBounced ? 'Yes' : 'No',
        csvEscape(l.lastContactedAt || ''),
        csvEscape(l.lastActivity?.title || '')
      ].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = data.campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    a.download = `quarry-${safeName || campaignId}-tracking.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${filteredLeads.length} leads to CSV`);
  };

  if (loading && !data) {
    return (
      <Card className="p-12 flex flex-col items-center justify-center gap-3 text-xs text-[var(--q-muted)]">
        <Loader2 className="w-5 h-5 animate-spin text-[var(--q-ok)]" />
        <span>Loading campaign history and follow-ups...</span>
      </Card>
    );
  }

  if (!data) {
    return (
      <Card className="p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-[var(--q-ink)]">Could not load campaign tracking.</p>
        <Button variant="secondary" size="sm" onClick={onBack}>
          Back to Campaigns
        </Button>
      </Card>
    );
  }

  const { campaign, summary, today } = data;
  const dueNowCount = summary.followUpBuckets.overdue + summary.followUpBuckets.today;
  const campInitials = campaign.name.trim().split(/\s+/).filter(Boolean).length >= 2
    ? (campaign.name.trim().split(/\s+/)[0][0] + campaign.name.trim().split(/\s+/)[1][0]).toUpperCase()
    : campaign.name.slice(0, 2).toUpperCase() || 'CM';
  const getBizInitials = (name: string) => {
    const p = (name || '').trim().split(/\s+/).filter(Boolean);
    if (p.length >= 2) return (p[0][0] + p[1][0]).toUpperCase();
    return (name || 'BZ').slice(0, 2).toUpperCase();
  };
  const bucketCards: Array<{ key: FollowUpBucket; label: string; count: number; dotClass?: string }> = [
    { key: 'overdue', label: 'Overdue', count: summary.followUpBuckets.overdue, dotClass: 'bg-rose-500' },
    { key: 'today', label: 'Today', count: summary.followUpBuckets.today, dotClass: 'bg-amber-500' },
    { key: 'd1', label: '1 day left', count: summary.followUpBuckets.d1 },
    { key: 'd2', label: '2 days left', count: summary.followUpBuckets.d2 },
    { key: 'd3', label: '3 days left', count: summary.followUpBuckets.d3 },
    { key: 'd4plus', label: '4+ days', count: summary.followUpBuckets.d4plus },
    { key: 'none', label: 'No date', count: summary.followUpBuckets.none }
  ];

  const selectCardFilter = (next: ViewFilter) => {
    setSubTab('leads');
    setBucketFilter(null);
    setViewFilter(prev => (prev === next && next !== 'all' ? 'all' : next));
    setShowAllRows(false);
  };

  return (
    <div className="space-y-4">
      {/* 1. Unified Command Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl shrink-0 flex items-center justify-center text-sm font-semibold bg-[var(--q-ink)] text-[var(--q-card)]">
            {campInitials}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--q-muted)] hover:text-[var(--q-ink)] transition-colors cursor-pointer mr-1"
                title="Back to Campaigns"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Campaigns</span>
                <span className="text-[var(--q-border-strong)]">/</span>
              </button>
              <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)] truncate">
                {campaign.name}
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                {summary.totalLeads.toLocaleString()} leads
              </span>
            </div>
            <p className="text-xs mt-0.5 text-[var(--q-muted)] truncate">
              {campaign.niche || 'Any niche'} · {campaign.location || 'Any region'} · Track sends, opens, replies, and next follow-ups.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => loadTracking(true)} disabled={refreshing}>
            <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </Button>
          {onOpenDueInOutreach && (
            <Button size="sm" onClick={() => onOpenDueInOutreach(campaignId)} className="font-semibold">
              <Send className="w-3.5 h-3.5" />
              <span>Follow Up Due ({dueNowCount})</span>
            </Button>
          )}
        </div>
      </div>

      {/* 2. Sleek Pipeline Toolbar */}
      {managementBar}

      {/* 3. Unified 6-Column KPI & Channel Strip */}
      <Card className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 overflow-hidden divide-x divide-y lg:divide-y-0 divide-[var(--q-border)]">
        {[
          {
            id: 'all' as ViewFilter,
            label: 'Total Leads',
            dot: '',
            val: summary.totalLeads.toLocaleString(),
            sub: `${summary.untouchedCount.toLocaleString()} not sent yet`,
            active: viewFilter === 'all' && !bucketFilter,
          },
          {
            id: 'email' as ViewFilter,
            label: 'Email',
            dot: 'bg-blue-500',
            val: summary.byChannel.email.leads.toLocaleString(),
            sub: `${summary.byChannel.email.messages} msgs · ${summary.bouncedCount} bounced`,
            active: viewFilter === 'email',
          },
          {
            id: 'whatsapp' as ViewFilter,
            label: 'WhatsApp',
            dot: 'bg-[var(--q-ok)]',
            val: summary.byChannel.whatsapp.leads.toLocaleString(),
            sub: `${summary.byChannel.whatsapp.messages} msgs sent`,
            active: viewFilter === 'whatsapp',
          },
          {
            id: 'social' as ViewFilter,
            label: 'Social',
            dot: 'bg-[var(--q-border-strong)]',
            val: summary.byChannel.social.leads.toLocaleString(),
            sub: `IG ${summary.byChannel.instagram.leads} · FB ${summary.byChannel.facebook.leads} · LI ${summary.byChannel.linkedin.leads}`,
            active: viewFilter === 'social',
          },
          {
            id: 'due_now' as ViewFilter,
            label: 'Due Now',
            dot: dueNowCount > 0 ? 'bg-amber-500' : 'bg-[var(--q-border)]',
            val: dueNowCount.toLocaleString(),
            sub: `${summary.followUpBuckets.overdue} overdue · ${summary.followUpBuckets.today} today`,
            active: viewFilter === 'due_now',
          },
        ].map(k => (
          <button
            key={k.id}
            type="button"
            onClick={() => selectCardFilter(k.id)}
            className={cn(
              'relative p-3.5 text-left transition-colors cursor-pointer hover:bg-[var(--q-surface)]/60',
              k.active && 'bg-[var(--q-surface)]/70'
            )}
          >
            <div className="text-[11px] font-medium flex items-center justify-between gap-1 text-[var(--q-muted)]">
              <span>{k.label}</span>
              {k.dot && <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', k.dot)} />}
            </div>
            <div className="text-[22px] leading-tight font-semibold tracking-tight tabular-nums mt-1.5 text-[var(--q-ink)]">
              {k.val}
            </div>
            <div className="text-[11px] truncate mt-0.5 text-[var(--q-muted)]">{k.sub}</div>
            {k.active && <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-[var(--q-ink)]" />}
          </button>
        ))}

        <button
          type="button"
          onClick={() => selectCardFilter('replied')}
          className={cn(
            'relative p-3.5 text-left transition-colors cursor-pointer hover:bg-[var(--q-surface)]/60',
            viewFilter === 'replied' && 'bg-[var(--q-surface)]/70'
          )}
        >
          <div className="text-[11px] font-medium flex items-center justify-between gap-1 text-[var(--q-muted)]">
            <span>Replied / Won</span>
            <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[var(--q-ok)]" />
          </div>
          <div className="text-[22px] leading-tight font-semibold tracking-tight tabular-nums mt-1.5 text-[var(--q-ink)]">
            {summary.repliedCount} <span className="text-sm font-medium text-[var(--q-muted)]">/ {summary.wonCount}</span>
          </div>
          <div className="text-[11px] truncate mt-0.5 text-[var(--q-muted)]">
            {summary.openedLeadsCount} opened ({summary.totalOpens}x)
          </div>
          {viewFilter === 'replied' && <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-[var(--q-ink)]" />}
        </button>
      </Card>

      {/* Warning Banner when any leads were sent without a unique preview link */}
      {summary.sentWithoutPreviewCount > 0 && (
        <div className="rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-amber-500/8 border border-amber-500/30">
          <div className="flex items-start gap-2.5 text-xs min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-semibold text-[var(--q-ink)]">
                {summary.sentWithoutPreviewCount} contacted lead{summary.sentWithoutPreviewCount === 1 ? '' : 's'} have NO unique preview link yet
              </div>
              <p className="text-[11px] text-[var(--q-muted)]">
                Generate their unique links now so you can send a personalized Follow-Up #2 and recover them.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="xs" onClick={() => selectCardFilter('no_link_sent')}>
              View {summary.sentWithoutPreviewCount} leads
            </Button>
            <Button size="xs" disabled={syncingMissing} onClick={handleGenerateMissing} className="font-semibold">
              {syncingMissing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link2 className="w-3 h-3" />}
              <span>
                {syncingMissing && previewSyncState?.active
                  ? `Generating ${previewSyncState.completed}/${previewSyncState.total}`
                  : `Generate ${summary.sentWithoutPreviewCount} Missing Links`}
              </span>
            </Button>
          </div>
        </div>
      )}

      {/* 4. Flat 7-Segment Follow-Up Schedule */}
      <Card className="p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold inline-flex items-center gap-1.5 text-[var(--q-ink)]">
            <CalendarDays className="w-3.5 h-3.5 text-[var(--q-muted)]" />
            <span>Follow-Up Schedule</span>
            <span className="font-normal text-[var(--q-muted)]">· click a day to filter</span>
          </span>
          {bucketFilter ? (
            <button
              type="button"
              onClick={() => setBucketFilter(null)}
              className="text-[11px] font-medium inline-flex items-center gap-1 hover:underline text-[var(--q-muted)] cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Clear day filter</span>
            </button>
          ) : (
            <span className="text-[11px] text-[var(--q-muted)]">Showing all buckets</span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 rounded-xl border border-[var(--q-border)] overflow-hidden divide-x divide-y lg:divide-y-0 divide-[var(--q-border)]">
          {bucketCards.map(b => {
            const active = bucketFilter === b.key;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => {
                  setSubTab('leads');
                  setBucketFilter(prev => (prev === b.key ? null : b.key));
                  setShowAllRows(false);
                }}
                className={cn(
                  'px-3 py-2 text-left transition-colors cursor-pointer bg-[var(--q-card)] hover:bg-[var(--q-surface)]/60',
                  active && 'bg-[var(--q-surface)] shadow-[inset_0_-2px_0_var(--q-ink)]'
                )}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)] inline-flex items-center gap-1.5">
                  {b.dotClass && <span className={cn('w-1.5 h-1.5 rounded-full', b.dotClass)} />}
                  <span>{b.label}</span>
                </div>
                <div className={cn('text-base font-semibold tabular-nums mt-0.5', b.count === 0 && !active ? 'text-[var(--q-muted)]/60' : 'text-[var(--q-ink)]')}>
                  {b.count.toLocaleString()}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* 5. Unified Leads & Activity Card */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)]">
          <Button
            variant={subTab === 'leads' ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setSubTab('leads')}
            className={cn(
              'rounded-md font-medium px-2.5',
              subTab === 'leads' && 'bg-[var(--q-card)] shadow-xs text-[var(--q-ink)] border border-[var(--q-border)]'
            )}
          >
            Leads &amp; Follow-Ups <span className="ml-1 font-mono tabular-nums text-[var(--q-muted)]">{summary.totalLeads}</span>
          </Button>
          <Button
            variant={subTab === 'timeline' ? 'secondary' : 'ghost'}
            size="xs"
            onClick={() => setSubTab('timeline')}
            className={cn(
              'rounded-md font-medium px-2.5',
              subTab === 'timeline' && 'bg-[var(--q-card)] shadow-xs text-[var(--q-ink)] border border-[var(--q-border)]'
            )}
          >
            Activity Timeline <span className="ml-1 font-mono tabular-nums text-[var(--q-muted)]">{data.timelineDays.reduce((s, d) => s + d.totalEvents, 0)}</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setShowAllRows(false); }}
              placeholder="Search business, city, email..."
              className="h-8 pl-8 pr-3 w-56"
            />
          </div>
          {subTab === 'leads' && (
            <Select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              aria-label="Sort leads"
              align="end"
              minMenuWidth={210}
            >
              <option value="followup">Sort: Follow-up soonest</option>
              <option value="recent">Sort: Most recently contacted</option>
              <option value="opens">Sort: Most opened</option>
              <option value="name">Sort: Business name A-Z</option>
            </Select>
          )}
        </div>
      </div>

      {/* Sub-Tab 1: Leads & Follow-Ups Table */}
      {subTab === 'leads' ? (
        <Card className="overflow-hidden">
          <div className="px-4 py-2 flex flex-wrap items-center gap-1 bg-[var(--q-canvas)] border-b border-[var(--q-border)]">
            {([
              { id: 'all', label: `All (${filterCounts.all})` },
              { id: 'due_now', label: `Due Now (${filterCounts.due_now})` },
              { id: 'upcoming', label: `Upcoming (${filterCounts.upcoming})` },
              { id: 'email', label: `Email (${filterCounts.email})` },
              { id: 'whatsapp', label: `WhatsApp (${filterCounts.whatsapp})` },
              { id: 'social', label: `Social (${filterCounts.social})` },
              { id: 'replied', label: `Replied (${filterCounts.replied})` },
              { id: 'opened', label: `Opened (${filterCounts.opened})` },
              ...(filterCounts.bounced > 0 ? [{ id: 'bounced', label: `Bounced (${filterCounts.bounced})` }] : []),
              ...(filterCounts.no_link_sent > 0 ? [{ id: 'no_link_sent', label: `No Link Sent (${filterCounts.no_link_sent})` }] : []),
              { id: 'untouched', label: `Not Sent (${filterCounts.untouched})` }
            ] as Array<{ id: ViewFilter; label: string }>).map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => { setViewFilter(p.id); setShowAllRows(false); }}
                className={cn(
                  'h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer border',
                  viewFilter === p.id
                    ? 'bg-[var(--q-card)] text-[var(--q-ink)] border-[var(--q-border)] shadow-xs'
                    : 'bg-transparent text-[var(--q-muted)] border-transparent hover:bg-[var(--q-surface)] hover:text-[var(--q-ink)]'
                )}
              >
                {p.label}
              </button>
            ))}

            {viewFilter === 'social' && (
              <Select
                value={socialSub}
                onChange={(e) => setSocialSub(e.target.value as SocialSubFilter)}
                aria-label="Filter social platform"
                minMenuWidth={150}
                className="h-6 px-2 rounded-md text-[11px] ml-1"
              >
                <option value="all">All Social</option>
                <option value="instagram">Instagram ({summary.byChannel.instagram.leads})</option>
                <option value="facebook">Facebook ({summary.byChannel.facebook.leads})</option>
                <option value="linkedin">LinkedIn ({summary.byChannel.linkedin.leads})</option>
              </Select>
            )}
          </div>

          {filteredLeads.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-[var(--q-muted)] bg-[var(--q-surface)]/70 border-b border-[var(--q-border)]">
                    <th className="py-2.5 px-4 font-medium">Business</th>
                    <th className="py-2.5 px-3 font-medium">Channels Sent</th>
                    <th className="py-2.5 px-3 font-medium">Stage</th>
                    <th className="py-2.5 px-3 font-medium">Follow-Up</th>
                    <th className="py-2.5 px-3 font-medium">Last Activity</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--q-border)]">
                  {visibleLeads.map(lead => {
                    const badge = getStageBadge({
                      status: lead.status,
                      sequence_step: lead.sequence_step,
                      contacted_at: lead.contacted_at
                    });
                    const channelEntries = Object.entries(lead.channelsSent);
                    const isMenuOpen = rescheduleLeadId === lead.id;
                    const isBusy = busyLeadId === lead.id;
                    const stageDot = lead.isWon
                      ? 'bg-[var(--q-ok)]'
                      : lead.isReplied
                      ? 'bg-blue-500'
                      : lead.isContacted
                      ? 'bg-blue-500'
                      : 'bg-[var(--q-border-strong)]';

                    return (
                      <tr key={lead.id} className="hover:bg-[var(--q-surface)]/60 transition-colors">
                        <td className="py-2.5 px-4 align-middle max-w-[280px]">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-[10px] font-semibold bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                              {getBizInitials(lead.business_name)}
                            </div>
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onInspectLead?.(lead.id)}
                                className="font-semibold text-left hover:underline block truncate max-w-full text-[var(--q-ink)] cursor-pointer"
                              >
                                {lead.business_name}
                              </button>
                              <div className="text-[11px] truncate text-[var(--q-muted)]">
                                {lead.city || 'No city'}
                                {lead.email ? ` · ${lead.email}` : lead.phone ? ` · ${lead.phone}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 align-middle">
                          {channelEntries.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {channelEntries.map(([ch, info]) => {
                                const m = CHANNEL_META[ch] || CHANNEL_META.system;
                                const dotColor = ch === 'whatsapp' ? 'bg-[var(--q-ok)]' : ch === 'email' ? 'bg-blue-500' : 'bg-[var(--q-muted)]';
                                return (
                                  <span
                                    key={ch}
                                    className="px-2 py-0.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 whitespace-nowrap bg-[var(--q-card)] border border-[var(--q-border)] text-[var(--q-ink)]"
                                    title={`${m.label}: ${info.count} msg${info.count === 1 ? '' : 's'}${info.lastAt ? ` (last ${formatTimestampShort(info.lastAt)})` : ''}`}
                                  >
                                    <span className={cn('w-1.5 h-1.5 rounded-full', dotColor)} />
                                    {ch === 'phone' && <Phone className="w-2.5 h-2.5" />}
                                    <span className="tabular-nums">{m.short} {info.count}x</span>
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--q-muted)]">Not sent</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 align-middle">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="px-2 py-0.5 rounded-md text-[10.5px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 bg-[var(--q-card)] border border-[var(--q-border)] text-[var(--q-ink)]">
                              <span className={cn('w-1.5 h-1.5 rounded-full', stageDot)} />
                              {badge.label}
                            </span>
                            {lead.isBounced && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap border border-rose-500/30 bg-rose-500/8 text-rose-600 dark:text-rose-400">
                                Bounced
                              </span>
                            )}
                            {lead.isOpened && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums whitespace-nowrap inline-flex items-center gap-1 border border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)]">
                                <Eye className="w-2.5 h-2.5 text-[var(--q-muted)]" /> {lead.preview_opens}x
                              </span>
                            )}
                            {lead.sentWithoutPreview && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap border border-amber-500/30 bg-amber-500/8 text-amber-600 dark:text-amber-400">
                                No link
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          {lead.followUp ? (
                            <div className="space-y-0.5">
                              <span
                                className={cn(
                                  'px-2 py-0.5 rounded-md text-[10.5px] font-medium inline-flex items-center gap-1.5 border',
                                  lead.followUp.bucket === 'overdue'
                                    ? 'border-rose-500/30 bg-rose-500/8 text-rose-600 dark:text-rose-400'
                                    : lead.followUp.bucket === 'today'
                                    ? 'border-amber-500/30 bg-amber-500/8 text-amber-700 dark:text-amber-400'
                                    : 'border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]'
                                )}
                              >
                                {formatDaysRemainingLabel(lead.followUp.daysRemaining)}
                              </span>
                              <div className="text-[10px] font-mono pl-0.5 text-[var(--q-muted)]">
                                {formatShortDate(lead.followUp.date)}
                              </div>
                            </div>
                          ) : lead.isReplied ? (
                            <span className="text-[11px] font-medium text-[var(--q-ink)]">Replied</span>
                          ) : lead.isWon ? (
                            <span className="text-[11px] font-medium text-[var(--q-ok)]">Client</span>
                          ) : lead.isBounced ? (
                            <span className="text-[11px] text-[var(--q-danger)]">Stopped (bounced)</span>
                          ) : lead.isUntouched ? (
                            <span className="text-[11px] text-[var(--q-muted)]">-</span>
                          ) : (
                            <span className="text-[11px] text-[var(--q-muted)]">No date</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 align-middle max-w-[240px]">
                          {lead.lastActivity ? (
                            <div className="space-y-0.5">
                              <div className="text-[11px] font-medium truncate text-[var(--q-ink)]">
                                {lead.lastActivity.title || lead.lastActivity.type}
                              </div>
                              <div className="text-[10px] truncate text-[var(--q-muted)]">
                                {formatTimestampShort(lead.lastActivity.created_at)}
                                {lead.lastActivity.details ? ` · ${lead.lastActivity.details}` : ''}
                              </div>
                            </div>
                          ) : lead.lastContactedAt ? (
                            <div className="text-[11px] text-[var(--q-muted)]">
                              {formatTimestampShort(lead.lastContactedAt)}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--q-muted)]">No activity yet</span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 relative">
                            {onOpenLeadInOutreach && (
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => onOpenLeadInOutreach(lead.id, getDefaultFollowUpChannel(lead))}
                                className="font-medium"
                              >
                                <Send className="w-3 h-3" />
                                <span>{lead.isUntouched ? 'Send' : 'Follow up'}</span>
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-7 w-7 text-[var(--q-muted)]"
                              disabled={isBusy}
                              onClick={() => {
                                setCustomDate(lead.followUp?.date || addDaysIsoDate(3));
                                setRescheduleLeadId(prev => (prev === lead.id ? null : lead.id));
                              }}
                              title="Reschedule follow-up date"
                            >
                              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CalendarDays className="w-3.5 h-3.5" />}
                            </Button>

                            {isMenuOpen && (
                              <Card
                                ref={rescheduleMenuRef}
                                className="absolute right-0 top-8 z-[1100] w-48 p-2 shadow-xl space-y-1.5 text-left border-[var(--q-border-strong)]"
                              >
                                <div className="text-[10px] font-semibold uppercase tracking-wide px-1 text-[var(--q-muted)]">
                                  Set follow-up
                                </div>
                                <div className="grid grid-cols-2 gap-1">
                                  {[
                                    { label: 'Today', days: 0 },
                                    { label: '+1 day', days: 1 },
                                    { label: '+3 days', days: 3 },
                                    { label: '+7 days', days: 7 }
                                  ].map(opt => (
                                    <Button
                                      key={opt.label}
                                      variant="secondary"
                                      size="xs"
                                      className="h-6"
                                      onClick={() => handleSchedule(lead, addDaysIsoDate(opt.days))}
                                    >
                                      {opt.label}
                                    </Button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-1 pt-1 border-t border-[var(--q-border)]">
                                  <Input
                                    type="date"
                                    value={customDate}
                                    onChange={(e) => setCustomDate(e.target.value)}
                                    className="h-6 px-1.5 text-[10px] flex-1 min-w-0"
                                  />
                                  <Button
                                    size="xs"
                                    className="h-6 px-2 text-[10px] font-semibold"
                                    disabled={!customDate}
                                    onClick={() => handleSchedule(lead, customDate)}
                                  >
                                    Set
                                  </Button>
                                </div>
                                {lead.follow_up_at && (
                                  <button
                                    type="button"
                                    onClick={() => handleClearFollowUp(lead)}
                                    className="w-full h-6 rounded text-[11px] font-medium hover:underline text-center text-[var(--q-danger)] cursor-pointer"
                                  >
                                    Clear follow-up
                                  </button>
                                )}
                              </Card>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {filteredLeads.length > 50 && (
                <div className="px-4 py-2.5 flex items-center justify-center border-t border-[var(--q-border)] bg-[var(--q-surface)]">
                  <Button variant="secondary" size="xs" onClick={() => setShowAllRows(v => !v)} className="font-semibold">
                    {showAllRows ? `Show first 50 only` : `Show all ${filteredLeads.length} leads (+${filteredLeads.length - 50} more)`}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-[var(--q-ink)]">No leads match this filter</div>
              <Button variant="secondary" size="xs" onClick={() => { setViewFilter('all'); setBucketFilter(null); setSearchQuery(''); setSocialSub('all'); }}>
                Reset filters
              </Button>
            </div>
          )}
        </Card>
      ) : (
        /* Sub-Tab 2: Chronological Activity Timeline */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: 'All Events' },
              { id: 'email', label: 'Email' },
              { id: 'whatsapp', label: 'WhatsApp' },
              { id: 'social', label: 'Social' },
              { id: 'replies', label: 'Replies' },
              { id: 'bounces', label: 'Bounces / Blocked' }
            ] as Array<{ id: TimelineFilter; label: string }>).map(f => (
              <Button
                key={f.id}
                variant={timelineFilter === f.id ? 'default' : 'secondary'}
                size="xs"
                onClick={() => setTimelineFilter(f.id)}
                className="rounded-full px-3"
              >
                {f.label}
              </Button>
            ))}
          </div>

          {filteredTimelineDays.length > 0 ? (
            filteredTimelineDays.map((day, idx) => {
              const isCollapsed = idx > 0 ? Boolean(collapsedDays[day.date]) : Boolean(collapsedDays[day.date]);
              return (
                <Card key={day.date} className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setCollapsedDays(prev => ({ ...prev, [day.date]: !prev[day.date] }))}
                    className={cn(
                      'w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left bg-[var(--q-surface)] cursor-pointer',
                      !isCollapsed && 'border-b border-[var(--q-border)]'
                    )}
                  >
                    <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--q-ink)]">
                      {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>{formatDayHeading(day.date, today)}</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium text-[var(--q-ink)] tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                        {day.outreachCount} sent
                      </span>
                      {day.replyCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium text-[var(--q-ink)] tabular-nums">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                          {day.replyCount} replied
                        </span>
                      )}
                      {day.bounceCount > 0 && (
                        <Badge variant="destructive" className="rounded-full px-2 py-0 text-[10px]">
                          {day.bounceCount} bounced
                        </Badge>
                      )}
                    </div>
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-[var(--q-border)]">
                      {day.entries.map(e => {
                        const m = CHANNEL_META[e.channel] || CHANNEL_META.system;
                        return (
                          <div key={e.id} className="px-4 py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span className="font-mono text-[10px] shrink-0 mt-0.5 w-14 text-[var(--q-muted)]">
                                {formatTimeOnly(e.created_at)}
                              </span>
                              <span
                                className="px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
                                style={{ backgroundColor: m.bg, color: m.color, border: `1px solid ${m.border}` }}
                              >
                                {m.short}
                              </span>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onInspectLead?.(e.lead_id)}
                                    className="font-semibold hover:underline text-[var(--q-ink)] cursor-pointer"
                                  >
                                    {e.business_name}
                                  </button>
                                  <span className="text-[var(--q-muted)]">{e.title}</span>
                                </div>
                                {e.details && (
                                  <div className="text-[11px] break-words text-[var(--q-muted)]">
                                    {e.details}
                                  </div>
                                )}
                              </div>
                            </div>
                            {onInspectLead && (
                              <Button variant="secondary" size="xs" className="h-6 text-[10px] shrink-0" onClick={() => onInspectLead(e.lead_id)}>
                                <ExternalLink className="w-2.5 h-2.5" />
                                <span>Open</span>
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })
          ) : (
            <Card className="p-10 text-center text-xs text-[var(--q-muted)]">
              No timeline events recorded for this filter yet.
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
