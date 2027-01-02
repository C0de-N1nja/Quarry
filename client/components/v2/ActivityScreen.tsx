'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { getStageBadge } from '@/constants/crmStatus';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  CalendarDays,
  RefreshCw,
  Download,
  ChevronDown,
  ChevronRight,
  Flame,
  Send,
  Target,
  Eye,
  Loader2,
  Search,
  MessageSquareCheck,
  Trophy,
  X,
  Check
} from 'lucide-react';

interface ActivityEntry {
  id: number;
  lead_id: number;
  business_name: string;
  city: string;
  category: string;
  channel: string;
  title: string;
  details: string;
  campaign_id: number | null;
  campaign_name: string;
  created_at: string;
}

interface CampaignDayStat {
  campaign_id: number | null;
  campaign_name: string;
  count: number;
  channels: Record<string, number>;
}

interface DayBucket {
  date: string;
  totalSent: number;
  uniqueLeads: number;
  repliedCount: number;
  wonCount: number;
  byChannel: Record<string, number>;
  byCampaign: CampaignDayStat[];
  entries: ActivityEntry[];
}

interface OutreachHistoryPayload {
  today: DayBucket;
  summary: {
    todayTotal: number;
    weekTotal: number;
    monthTotal: number;
    allTimeTotal: number;
    streakDays: number;
  };
  chartDays: Array<{
    date: string;
    label: string;
    totalSent: number;
    byChannel: Record<string, number>;
  }>;
  dailyHistory: DayBucket[];
  campaigns: Array<{ id: number; name: string; niche?: string; location?: string }>;
}

interface ActivityScreenProps {
  onInspectLeadId: (leadId: number) => void;
}

const CHANNEL_META: Record<string, { label: string; short: string; color: string }> = {
  whatsapp: { label: 'WhatsApp', short: 'WA', color: '#10b981' },
  email: { label: 'Email', short: 'Email', color: '#3b82f6' },
  instagram: { label: 'Instagram', short: 'IG', color: '#ec4899' },
  facebook: { label: 'Facebook', short: 'FB', color: '#6366f1' },
  linkedin: { label: 'LinkedIn', short: 'LI', color: '#0ea5e9' },
  phone: { label: 'Phone', short: 'Call', color: '#f59e0b' },
  other: { label: 'Other', short: 'Other', color: '#64748b' }
};

function formatDayHeading(dateStr: string, todayStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  if (dateStr === todayStr) {
    return `Today · ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  }
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime(isoOrSql: string): string {
  if (!isoOrSql) return '';
  const normalized = isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function extractTouchLabel(title: string, details: string): string {
  const raw = `${title || ''} ${details || ''}`;
  const m = raw.match(/msg\s*(\d+)/i);
  if (m) return `Msg ${m[1]}`;
  if (/follow.?up\s*3/i.test(raw)) return 'Msg 3';
  if (/follow.?up/i.test(raw)) return 'Msg 2';
  if (/send.?link/i.test(raw)) return 'Link sent';
  return 'Msg 1';
}

function formatResetCountdown(resetAtUtc?: string | null): string | null {
  if (!resetAtUtc) return null;
  const target = new Date(resetAtUtc);
  if (Number.isNaN(target.getTime())) return null;
  const diffMs = Math.max(0, target.getTime() - Date.now());
  const totalMin = Math.ceil(diffMs / 60000);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  const localTime = target.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const countdown = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return `Resets in ${countdown} (${localTime})`;
}

export function ActivityScreen({ onInspectLeadId }: ActivityScreenProps) {
  const { leads, fetchQuarryLeads, realtimeRevision } = useQuarry();

  const [daysRange, setDaysRange] = useState<'7' | '30' | '90' | '0'>('30');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [data, setData] = useState<OutreachHistoryPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [showAllForDay, setShowAllForDay] = useState<Record<string, boolean>>({});
  const [resendStats, setResendStats] = useState<{
    configured: boolean;
    restricted: boolean;
    from: string | null;
    dailyQuota: number;
    quota?: { used: number; limit: number; remaining: number; resetAtUtc: string; minutesUntilReset: number };
    providers?: Array<{ id: string; label: string; configured: boolean; used: number; limit: number; remaining: number }>;
    combined?: { used: number; limit: number; remaining: number; resetAtUtc: string; minutesUntilReset: number };
    local: { today: number; last24h: number; allTime: number };
    resend: {
      counts: { total: number; delivered: number; bounced: number; sent: number; opened: number; clicked: number; complained: number; failed: number };
      recent: Array<{ id: string; to: string; subject: string; status: string; createdAt: string }>;
    } | null;
    mailjet?: {
      counts: { total: number; delivered: number; hardBounced: number; softBounced: number; blocked: number; spam: number; bounced: number };
      recent: Array<{ id: string; to: string; subject: string; status: string; createdAt: string }>;
    } | null;
    error: string | null;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'log' | 'health'>('overview');
  const [providerStatsTab, setProviderStatsTab] = useState<'resend' | 'mailjet'>('resend');
  const [resendLoading, setResendLoading] = useState<boolean>(false);
  const [abStats, setAbStats] = useState<{
    items: Array<{
      angle: string;
      sent: number;
      uniqueLeads: number;
      openedLeads: number;
      repliedLeads: number;
      openRate: number;
      replyRate: number;
      isWinner: boolean;
    }>;
    totalSent: number;
  } | null>(null);

  const loadResendStats = useCallback(async (silent = false, showToast = false) => {
    if (!silent) setResendLoading(true);
    try {
      const res = await fetch('/api/templates/resend-stats', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        setResendStats(json);
        if (showToast) {
          if (json.bouncesSynced > 0) {
            toast.warning(`Auto-labeled ${json.bouncesSynced} newly bounced lead(s) in Quarry`);
          } else {
            toast.success('Resend stats synced');
          }
        }
      }
    } catch {} finally {
      if (!silent) setResendLoading(false);
    }
  }, []);

  useEffect(() => {
    loadResendStats(false);
  }, [loadResendStats, realtimeRevision]);

  useEffect(() => {
    if (activeTab !== 'health') return;
    let cancelled = false;
    fetch('/api/templates/ab-stats', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled && d?.success) {
          setAbStats({ items: d.items || [], totalSent: Number(d.totalSent) || 0 });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeTab, realtimeRevision]);

  // Editable daily outreach goal stored locally
  const [dailyGoal, setDailyGoal] = useState<number>(30);
  const [editingGoal, setEditingGoal] = useState<boolean>(false);
  const [goalDraft, setGoalDraft] = useState<string>('30');

  useEffect(() => {
    try {
      const saved = parseInt(localStorage.getItem('quarry_daily_outreach_goal') || '', 10);
      if (Number.isFinite(saved) && saved >= 1 && saved <= 500) {
        setDailyGoal(saved);
        setGoalDraft(String(saved));
      }
    } catch {}
  }, []);

  const saveDailyGoal = () => {
    const parsed = parseInt(goalDraft, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 500) {
      setDailyGoal(parsed);
      try { localStorage.setItem('quarry_daily_outreach_goal', String(parsed)); } catch {}
    } else {
      setGoalDraft(String(dailyGoal));
    }
    setEditingGoal(false);
  };

  const leadsById = useMemo(() => {
    const m = new Map<number, any>();
    for (const l of leads) {
      const numId = Number(l.id);
      if (Number.isFinite(numId)) m.set(numId, l);
    }
    return m;
  }, [leads]);

  const loadHistory = useCallback(async (silent = false, showToast = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({
        days: daysRange,
        channel: channelFilter,
        campaignId: campaignFilter,
        _t: String(Date.now())
      });
      const [res] = await Promise.all([
        fetch(`/api/leads/outreach-history?${qs.toString()}`, { cache: 'no-store' }),
        showToast ? fetchQuarryLeads().catch(() => {}) : Promise.resolve()
      ]);
      const json = await res.json();
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not load outreach history');
      setData(json);
      if (json.dailyHistory?.length > 0) {
        setExpandedDays(prev => {
          if (Object.keys(prev).length > 0) return prev;
          return { [json.dailyHistory[0].date]: true };
        });
      }
      if (showToast) {
        toast.success('Outreach history refreshed');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load daily history');
    } finally {
      setLoading(false);
    }
  }, [daysRange, channelFilter, campaignFilter, fetchQuarryLeads]);

  useEffect(() => {
    loadHistory(false);
  }, [loadHistory]);

  // Live refresh Daily History silently whenever SSE pushes an outreach or stage update
  useEffect(() => {
    if (realtimeRevision > 0) {
      loadHistory(true, false);
    }
  }, [realtimeRevision, loadHistory]);

  const toggleDay = (date: string) => {
    setExpandedDays(prev => ({ ...prev, [date]: !prev[date] }));
  };

  const jumpToDay = (date: string) => {
    setExpandedDays(prev => ({ ...prev, [date]: true }));
    setTimeout(() => {
      const el = document.getElementById(`history-day-${date}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  // Aggregate range outcomes & active campaigns from dailyHistory
  const rangeTotals = useMemo(() => {
    const days = data?.dailyHistory || [];
    let sent = 0;
    let replied = 0;
    let won = 0;
    const campMap = new Map<string, { id: string; name: string; count: number }>();

    for (const d of days) {
      sent += d.totalSent || 0;
      replied += d.repliedCount || 0;
      won += d.wonCount || 0;
      for (const c of d.byCampaign || []) {
        const key = c.campaign_id ? String(c.campaign_id) : 'unassigned';
        const prev = campMap.get(key);
        if (prev) prev.count += c.count;
        else campMap.set(key, { id: key, name: c.campaign_name, count: c.count });
      }
    }
    const replyRate = sent > 0 ? Math.round((replied / sent) * 1000) / 10 : 0;
    const topCampaigns = Array.from(campMap.values()).sort((a, b) => b.count - a.count);
    return { sent, replied, won, replyRate, topCampaigns };
  }, [data]);

  const activeChannelsToday = useMemo(() => {
    const byCh = data?.today?.byChannel || {};
    return Object.entries(byCh)
      .filter(([, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [data]);

  const filteredDays = useMemo(() => {
    const days = data?.dailyHistory || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return days;
    return days
      .map(d => ({
        ...d,
        entries: d.entries.filter(e =>
          `${e.business_name} ${e.city} ${e.campaign_name} ${e.channel}`.toLowerCase().includes(q)
        )
      }))
      .filter(d => d.entries.length > 0);
  }, [data, searchQuery]);

  const handleExportCsv = () => {
    if (!data || filteredDays.length === 0) {
      toast.info('No outreach history to export for this filter.');
      return;
    }
    const header = ['Date', 'Time', 'Business', 'City', 'Campaign', 'Channel', 'Touch', 'Status'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [header.map(esc).join(',')];
    for (const day of filteredDays) {
      for (const e of day.entries) {
        const liveLead = leadsById.get(Number(e.lead_id));
        const st = liveLead ? getStageBadge(liveLead.status).label : 'Contacted';
        lines.push([
          day.date,
          formatTime(e.created_at),
          e.business_name,
          e.city,
          e.campaign_name,
          e.channel,
          extractTouchLabel(e.title, e.details),
          st
        ].map(esc).join(','));
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quarry-outreach-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Exported outreach history CSV');
  };

  const todayCount = data?.summary?.todayTotal || 0;
  const goalPct = Math.min(100, Math.round((todayCount / Math.max(1, dailyGoal)) * 100));
  const goalRemaining = Math.max(0, dailyGoal - todayCount);
  const maxChartVal = Math.max(1, ...(data?.chartDays || []).map(d => d.totalSent));
  const hasFilters = channelFilter !== 'all' || campaignFilter !== 'all' || Boolean(searchQuery.trim());

  return (
    <div className="space-y-4 max-w-[1400px] mx-auto">
      {/* Header with 3-Tab Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Daily History
          </h1>
          <p className="text-xs text-[var(--q-muted)] mt-0.5">
            Outreach pace, conversion trend, and email deliverability without duplicate noise.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
            {([
              { id: 'overview', label: 'Overview' },
              { id: 'log', label: 'Activity Log' },
              { id: 'health', label: 'Email Health' },
            ] as const).map(t => {
              const active = activeTab === t.id;
              return (
                <Button
                  key={t.id}
                  variant={active ? 'secondary' : 'ghost'}
                  size="xs"
                  onClick={() => setActiveTab(t.id)}
                  className={cn(
                    'rounded-md px-2.5 font-medium',
                    active
                      ? 'bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-xs'
                      : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                  )}
                >
                  {t.label}
                </Button>
              );
            })}
          </div>
          <Button variant="outline" size="sm" onClick={() => loadHistory(false, true)} disabled={loading}>
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>Refresh</span>
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {loading && !data ? (
        <Card className="p-12 flex items-center justify-center gap-2.5 text-sm text-[var(--q-muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--q-ok)]" />
          <span>Loading outreach history...</span>
        </Card>
      ) : data && (
        <>
          {activeTab === 'overview' && (
          <>
          {/* Row 1: High-Signal KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Card 1: Today's Goal + Active Channel Pills */}
            <Card className="p-3.5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                  <Send className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                  Today&apos;s pace
                </span>
                {editingGoal ? (
                  <div className="flex items-center gap-1">
                    <Input
                      type="number"
                      min={1}
                      max={500}
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveDailyGoal(); if (e.key === 'Escape') setEditingGoal(false); }}
                      className="w-12 h-6 px-1.5 text-[11px] font-mono"
                      autoFocus
                    />
                    <Button size="icon" className="h-6 w-6" onClick={saveDailyGoal} title="Save daily goal">
                      <Check className="w-3 h-3" />
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setGoalDraft(String(dailyGoal)); setEditingGoal(true); }}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded hover:underline bg-[var(--q-surface)] text-[var(--q-muted)] border border-[var(--q-border)] cursor-pointer"
                    title="Click to edit your daily outreach goal"
                  >
                    Goal: {dailyGoal}/day
                  </button>
                )}
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-semibold tabular-nums tracking-tight leading-none text-[var(--q-ink)]">
                    {todayCount}
                    <span className="text-xs font-normal ml-1 text-[var(--q-muted)]">/ {dailyGoal}</span>
                  </span>
                  <span className={cn('text-[11px] font-medium', goalRemaining === 0 ? 'text-[var(--q-ok)]' : 'text-[var(--q-muted)]')}>
                    {goalRemaining === 0 ? 'Goal hit' : `${goalRemaining} left`}
                  </span>
                </div>
                <Progress value={goalPct} className="mt-2 h-1.5" indicatorClassName="bg-[var(--q-accent)]" />
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--q-muted)] tabular-nums">
                {activeChannelsToday.length > 0 ? activeChannelsToday.map(([ch, cnt]) => {
                  const meta = CHANNEL_META[ch] || CHANNEL_META.other;
                  return (
                    <span key={ch} className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
                      <span>{meta.label}</span>
                      <strong className="font-medium text-[var(--q-ink)]">{cnt}</strong>
                    </span>
                  );
                }) : (
                  <span className="text-[10.5px] text-[var(--q-muted)]">No sends logged yet today</span>
                )}
              </div>
            </Card>

            {/* Card 2: Outcomes (Replies & Won) */}
            <Card className="p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                  <MessageSquareCheck className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                  Replies &amp; wins
                </span>
                <span className="text-[10px] font-mono text-[var(--q-muted)]">
                  {daysRange === '0' ? 'All time' : `Last ${daysRange}d`}
                </span>
              </div>
              <div className="flex items-baseline gap-3">
                <span className="text-2xl font-semibold tabular-nums tracking-tight leading-none text-[var(--q-ink)]">
                  {rangeTotals.replied}
                  <span className="text-xs font-normal ml-1 text-[var(--q-muted)]">replied</span>
                </span>
                {rangeTotals.won > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] text-[10.5px] font-medium text-[var(--q-ink)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                    {rangeTotals.won} won
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[var(--q-muted)]">
                <strong className="text-[var(--q-ink)]">{rangeTotals.replyRate}%</strong> reply rate across {rangeTotals.sent} sends
              </div>
            </Card>

            {/* Card 3: Active Streak */}
            <Card className="p-3.5 flex flex-col justify-between gap-2">
              <span className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                <Flame className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                Active streak
              </span>
              <div className="text-2xl font-semibold tabular-nums tracking-tight leading-none text-[var(--q-ink)]">
                {data.summary.streakDays} {data.summary.streakDays === 1 ? 'day' : 'days'}
              </div>
              <div className="text-[11px] text-[var(--q-muted)]">
                Consecutive days with outreach
              </div>
            </Card>

            {/* Card 4: Rolling Volume */}
            <Card className="p-3.5 flex flex-col justify-between gap-2">
              <span className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                <Target className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                Total volume
              </span>
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-semibold tabular-nums tracking-tight leading-none text-[var(--q-ink)]">
                  {data.summary.allTimeTotal}
                </span>
                <span className="text-xs font-mono text-[var(--q-muted)]">
                  ({data.summary.weekTotal} this week)
                </span>
              </div>
              <div className="text-[11px] text-[var(--q-muted)]">
                {data.summary.monthTotal} sent in the last 30 days
              </div>
            </Card>
          </div>

          {/* Row 1b: Compact 1-Line Email Quota Strip on Overview (Full console lives in Email Health tab) */}
          {resendStats && (() => {
            const activeProviders = Array.isArray(resendStats.providers)
              ? resendStats.providers.filter(p => p.configured)
              : [];
            const list = activeProviders.length > 0
              ? activeProviders
              : [{
                  id: 'resend',
                  label: 'Resend',
                  configured: true,
                  used: resendStats.quota?.used ?? resendStats.local.today,
                  limit: resendStats.quota?.limit ?? resendStats.dailyQuota,
                  remaining: resendStats.quota?.remaining ?? Math.max(0, (resendStats.quota?.limit ?? resendStats.dailyQuota) - (resendStats.quota?.used ?? resendStats.local.today)),
                }];
            const resetLabel = formatResetCountdown(resendStats.quota?.resetAtUtc);
            return (
              <Card className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                  <span className="font-semibold text-[var(--q-ink)]">Email quotas</span>
                  {list.map(p => {
                    const low = p.remaining <= Math.max(5, Math.round(p.limit * 0.05));
                    return (
                      <span key={p.id} className="inline-flex items-center gap-1.5 text-[var(--q-muted)]">
                        <span className={cn('w-1.5 h-1.5 rounded-full', low ? 'bg-amber-500' : 'bg-[var(--q-ok)]')} />
                        <span>{p.label}</span>
                        <strong className="font-mono tabular-nums text-[var(--q-ink)]">{p.used}/{p.limit}</strong>
                      </span>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2.5 text-[11px] text-[var(--q-muted)]">
                  {resetLabel && <span>{resetLabel}</span>}
                  <Button variant="outline" size="xs" onClick={() => setActiveTab('health')}>
                    View delivery log
                  </Button>
                </div>
              </Card>
            );
          })()}

          {/* Compact Today Preview on Overview */}
          {(() => {
            const todayGroup = filteredDays.find(d => d.date === data.today.date) || filteredDays[0];
            if (!todayGroup || todayGroup.entries.length === 0) return null;
            const previewRows = todayGroup.entries.slice(0, 6);
            return (
              <Card className="overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[var(--q-border)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--q-ink)]">
                    <span>{formatDayHeading(todayGroup.date, data.today.date)}</span>
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-mono tabular-nums bg-[var(--q-surface)] text-[var(--q-muted)]">
                      {todayGroup.entries.length} sent
                    </span>
                  </div>
                  <Button variant="ghost" size="xs" onClick={() => setActiveTab('log')} className="text-[var(--q-muted)] hover:text-[var(--q-ink)]">
                    View full log ({todayGroup.entries.length})
                  </Button>
                </div>
                <div className="divide-y divide-[var(--q-border)]">
                  {previewRows.map(entry => {
                    const chMeta = CHANNEL_META[entry.channel] || CHANNEL_META.other;
                    const touch = extractTouchLabel(entry.title, entry.details);
                    return (
                      <div key={entry.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[var(--q-surface)]/50 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-[11px] text-[var(--q-muted)] w-16 shrink-0 tabular-nums">
                            {new Date(entry.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span className="font-semibold text-[var(--q-ink)] truncate">{entry.business_name}</span>
                          {entry.campaign_name && (
                            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-md text-[10px] bg-[var(--q-surface)] text-[var(--q-muted)] shrink-0">
                              {entry.campaign_name}
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] text-[10.5px] font-medium text-[var(--q-ink)] shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: chMeta.color }} />
                          {touch}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })()}
          </>
          )}

          {/* Dedicated Email Health Tab */}
          {activeTab === 'health' && resendStats && (
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-[var(--q-ink)]">
                    Email Provider Stats
                  </span>
                  {(resendStats.resend || resendStats.mailjet) && (
                    <span
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10.5px] font-medium text-[var(--q-ink)]"
                      title="Bounced and blocked emails from Resend and Mailjet are automatically tagged Email Bounced in Quarry every 10 minutes"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                      Auto-bounce sync
                    </span>
                  )}
                  {resendStats.from && (
                    <span className="text-[11px] font-mono truncate text-[var(--q-muted)]">
                      {resendStats.from}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const activeProviders = Array.isArray(resendStats.providers)
                      ? resendStats.providers.filter(p => p.configured)
                      : [];
                    const totalUsed = activeProviders.length > 0
                      ? activeProviders.reduce((s, p) => s + (Number(p.used) || 0), 0)
                      : (resendStats.quota?.used ?? resendStats.local.today);
                    const totalLimit = activeProviders.length > 0
                      ? activeProviders.reduce((s, p) => s + (Number(p.limit) || 0), 0)
                      : (resendStats.quota?.limit ?? resendStats.dailyQuota);
                    const totalRemaining = activeProviders.length > 0
                      ? activeProviders.reduce((s, p) => s + Math.max(0, Number(p.remaining) || 0), 0)
                      : Math.max(0, totalLimit - totalUsed);
                    const resetLabel = formatResetCountdown(resendStats.quota?.resetAtUtc);
                    return (
                      <>
                        <span className="text-[11px] font-mono font-semibold text-[var(--q-ink)]">
                          Total: {totalUsed}/{totalLimit}
                          <span className={cn('ml-1 font-normal', totalRemaining === 0 ? 'text-[var(--q-danger)]' : 'text-[var(--q-ok)]')}>
                            ({totalRemaining} left)
                          </span>
                        </span>
                        {resetLabel && (
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-surface)] text-[10.5px] font-medium text-[var(--q-muted)]"
                            title="Daily sending limits reset at 00:00 UTC"
                          >
                            {resetLabel}
                          </span>
                        )}
                      </>
                    );
                  })()}
                  <Button variant="outline" size="xs" onClick={() => loadResendStats(false, true)} disabled={resendLoading}>
                    <RefreshCw className={cn('w-3 h-3', resendLoading && 'animate-spin')} />
                    <span>Sync</span>
                  </Button>
                </div>
              </div>

              <>
              {/* Provider Quota Bars */}
              {(() => {
                const activeProviders = Array.isArray(resendStats.providers)
                  ? resendStats.providers.filter(p => p.configured)
                  : [];
                const fallbackList = activeProviders.length > 0
                  ? activeProviders
                  : [{
                      id: 'resend',
                      label: 'Resend',
                      configured: true,
                      used: resendStats.quota?.used ?? resendStats.local.today,
                      limit: resendStats.quota?.limit ?? resendStats.dailyQuota,
                      remaining: resendStats.quota?.remaining ?? Math.max(0, (resendStats.quota?.limit ?? resendStats.dailyQuota) - (resendStats.quota?.used ?? resendStats.local.today))
                    }];
                const barClasses = ['bg-[var(--q-accent)]', 'bg-[var(--q-ink)]/80', 'bg-[var(--q-info)]', 'bg-[var(--q-ink)]/60', 'bg-[var(--q-accent)]/75', 'bg-[var(--q-ok)]/80'];
                const gridCols = fallbackList.length >= 3
                  ? 'md:grid-cols-2 lg:grid-cols-3'
                  : fallbackList.length === 2
                    ? 'md:grid-cols-2'
                    : '';
                return (
                  <div className={cn('grid grid-cols-1 gap-3', gridCols)}>
                    {fallbackList.map((p) => {
                      const low = p.remaining <= Math.max(5, Math.round(p.limit * 0.05));
                      const barClass = low ? 'bg-amber-500' : 'bg-[var(--q-ink)]';
                      return (
                        <div key={p.id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-medium truncate text-[var(--q-muted)]">{p.label} daily quota</span>
                            <span className="font-mono font-semibold shrink-0 text-[var(--q-ink)] tabular-nums">
                              {p.used} / {p.limit}
                              <span className={cn('ml-1 font-normal', low ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--q-muted)]')}>
                                ({p.remaining} left)
                              </span>
                            </span>
                          </div>
                          <Progress value={p.used} max={Math.max(1, p.limit)} className="h-1.5" indicatorClassName={barClass} />
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {abStats && abStats.items.length > 0 && (
                <div className="pt-3 border-t border-[var(--q-border)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--q-ink)]">
                      Template &amp; Angle Performance (A/B)
                    </span>
                    <span className="text-[10.5px] font-mono text-[var(--q-muted)] tabular-nums">
                      {abStats.totalSent} sent tracked
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--q-border)] overflow-hidden divide-y divide-[var(--q-border)]">
                    {abStats.items.map(row => (
                      <div key={row.angle} className="px-3 py-2 flex items-center justify-between gap-3 text-[11px] bg-[var(--q-card)]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono font-medium truncate text-[var(--q-ink)]">{row.angle}</span>
                          {row.isWinner && (
                            <Badge variant="success" className="text-[9.5px] px-1.5 py-0 font-semibold shrink-0">
                              Winner
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-[var(--q-muted)]">
                          <span>{row.sent} sent</span>
                          <span>{row.openRate}% opens</span>
                          <span className={row.repliedLeads > 0 ? 'text-[var(--q-ok)] font-semibold' : ''}>
                            {row.replyRate}% replies
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(resendStats.resend || resendStats.mailjet) ? (
                <div className="space-y-3">
                  {resendStats.resend && resendStats.mailjet && (
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)]">
                      <Button
                        variant={providerStatsTab === 'resend' ? 'secondary' : 'ghost'}
                        size="xs"
                        onClick={() => setProviderStatsTab('resend')}
                        className="h-6 font-semibold"
                      >
                        Resend ({resendStats.resend.counts.total})
                      </Button>
                      <Button
                        variant={providerStatsTab === 'mailjet' ? 'secondary' : 'ghost'}
                        size="xs"
                        onClick={() => setProviderStatsTab('mailjet')}
                        className="h-6 font-semibold"
                      >
                        Mailjet ({resendStats.mailjet.counts.total})
                      </Button>
                    </div>
                  )}

                  {(() => {
                    const activeTab = (providerStatsTab === 'mailjet' && resendStats.mailjet) ? 'mailjet' : (resendStats.resend ? 'resend' : 'mailjet');
                    if (activeTab === 'mailjet' && resendStats.mailjet) {
                      const mc = resendStats.mailjet.counts;
                      return (
                        <>
                          <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--q-border)] rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)]/45 overflow-hidden">
                            {[
                              { label: 'Delivered', value: mc.delivered, cls: 'text-[var(--q-ink)]' },
                              { label: 'Hard Bounced', value: mc.hardBounced, cls: mc.hardBounced > 0 ? 'text-[var(--q-danger)]' : 'text-[var(--q-ink)]' },
                              { label: 'Blocked', value: mc.blocked, cls: mc.blocked > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--q-ink)]' },
                              { label: 'Soft Bounced', value: mc.softBounced, cls: 'text-[var(--q-muted)]' },
                              { label: 'Total', value: mc.total, cls: 'text-[var(--q-ink)]' }
                            ].map(stat => (
                              <div key={stat.label} className="px-3.5 py-2.5">
                                <div className="text-[10.5px] font-medium text-[var(--q-muted)]">{stat.label}</div>
                                <div className={cn('text-lg font-semibold tabular-nums leading-tight mt-0.5', stat.cls)}>
                                  {stat.value}
                                </div>
                              </div>
                            ))}
                          </div>
                          {resendStats.mailjet.recent.length > 0 && (
                            <div className="rounded-lg border border-[var(--q-border)] overflow-hidden divide-y divide-[var(--q-border)] max-h-64 overflow-y-auto">
                              {resendStats.mailjet.recent.map(item => (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-3 px-3 py-2 text-[11px] bg-[var(--q-card)] hover:bg-[var(--q-surface)]/55 transition-colors"
                                >
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className="font-medium tabular-nums truncate text-[var(--q-ink)]">{item.to}</span>
                                    <span className="hidden md:inline truncate text-[10.5px] text-[var(--q-muted)]">· {item.subject}</span>
                                  </div>
                                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium capitalize text-[var(--q-ink)]">
                                    <span className={cn('w-1.5 h-1.5 rounded-full', item.status === 'sent' ? 'bg-[var(--q-ok)]' : item.status === 'softbounced' ? 'bg-amber-500' : 'bg-rose-500')} />
                                    {item.status === 'sent' ? 'delivered' : item.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      );
                    }
                    if (!resendStats.resend) return null;
                    return (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--q-border)] rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)]/45 overflow-hidden">
                          {[
                            { label: 'Delivered', value: resendStats.resend.counts.delivered, cls: 'text-[var(--q-ok)]' },
                            { label: 'Sent', value: resendStats.resend.counts.sent, cls: 'text-[var(--q-info)]' },
                            { label: 'Bounced', value: resendStats.resend.counts.bounced, cls: 'text-[var(--q-danger)]' },
                            { label: 'Opened', value: resendStats.resend.counts.opened, cls: 'text-[var(--q-ink)]' },
                            { label: 'Last 100', value: resendStats.resend.counts.total, cls: 'text-[var(--q-ink)]' }
                          ].map(stat => (
                            <div key={stat.label} className="px-3.5 py-2.5">
                              <div className="text-[10.5px] font-medium text-[var(--q-muted)]">{stat.label}</div>
                              <div className={cn('text-lg font-semibold tabular-nums leading-tight mt-0.5', stat.cls)}>
                                {stat.value}
                              </div>
                            </div>
                          ))}
                        </div>
                        {resendStats.resend.recent.length > 0 && (
                          <div className="rounded-lg border border-[var(--q-border)] overflow-hidden divide-y divide-[var(--q-border)] max-h-48 overflow-y-auto">
                            {resendStats.resend.recent.map(item => (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-3 px-3 py-2 text-[11px] bg-[var(--q-card)] hover:bg-[var(--q-surface)]/55 transition-colors"
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="font-medium tabular-nums truncate text-[var(--q-ink)]">{item.to}</span>
                                  <span className="hidden md:inline truncate text-[10.5px] text-[var(--q-muted)]">· {item.subject}</span>
                                </div>
                                <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium capitalize text-[var(--q-ink)]">
                                  <span className={cn('w-1.5 h-1.5 rounded-full', item.status === 'delivered' || item.status === 'opened' ? 'bg-[var(--q-ok)]' : item.status === 'bounced' || item.status === 'failed' ? 'bg-rose-500' : 'bg-[var(--q-border-strong)]')} />
                                  {item.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div className="rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                  <span>
                    {resendStats.error || 'Connect a Full Access Resend API key to view live Delivered and Bounced counts.'}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--q-ink)]">
                    24h local: {resendStats.local.last24h} | All-time: {resendStats.local.allTime}
                  </span>
                </div>
              )}
              </>
            </Card>
          )}

          {/* Row 2: Compact Side-by-Side Analytics (Overview tab) */}
          {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* 14-Day Trend (7 cols) */}
            <Card className="p-4 lg:col-span-7 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--q-ink)]">
                  <CalendarDays className="w-3.5 h-3.5 text-[var(--q-ok)]" />
                  <span>14-day outreach trend</span>
                </div>
                <span className="text-[10px] text-[var(--q-muted)]">
                  Click any bar to jump to that day
                </span>
              </div>

              <div className="grid gap-1.5 items-end h-[96px] pt-4" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
                {data.chartDays.map((d) => {
                  const pct = d.totalSent > 0 ? Math.max(12, Math.round((d.totalSent / maxChartVal) * 100)) : 4;
                  const isToday = d.date === data.today.date;
                  const hasData = d.totalSent > 0;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      disabled={!hasData}
                      onClick={() => {
                        if (!hasData) return;
                        setActiveTab('log');
                        setTimeout(() => jumpToDay(d.date), 40);
                      }}
                      title={`${d.label}: ${d.totalSent} sent`}
                      className="flex flex-col items-center justify-end h-full gap-1 group disabled:cursor-default cursor-pointer"
                    >
                      <span
                        className={cn(
                          'text-[10px] font-mono leading-none transition-opacity',
                          hasData ? (isToday ? 'text-[var(--q-ok)] font-semibold' : 'text-[var(--q-ink)] font-semibold') : 'text-transparent'
                        )}
                      >
                        {d.totalSent}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={cn(
                            'w-full rounded-t-[4px] transition-all',
                            hasData ? (isToday ? 'bg-[var(--q-accent)] group-hover:opacity-85' : 'bg-[var(--q-ink)]/75 group-hover:bg-[var(--q-ink)]') : 'bg-[var(--q-muted-bg)]'
                          )}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className={cn('text-[9px] font-mono leading-none', isToday ? 'text-[var(--q-ok)] font-bold' : 'text-[var(--q-muted)]')}>
                        {d.date.slice(8)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* Clickable Campaign Breakdown (5 cols) */}
            <Card className="p-4 lg:col-span-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-semibold text-[var(--q-ink)]">
                  By campaign ({daysRange === '0' ? 'All time' : `${daysRange}d`})
                </span>
                {campaignFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCampaignFilter('all')}
                    className="text-[10px] font-medium hover:underline text-[var(--q-ok)] cursor-pointer"
                  >
                    Show all
                  </button>
                )}
              </div>

              {rangeTotals.topCampaigns.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs py-4 text-[var(--q-muted)]">
                  No campaign sends in this range yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {rangeTotals.topCampaigns.slice(0, 4).map(c => {
                    const share = rangeTotals.sent > 0 ? Math.round((c.count / rangeTotals.sent) * 100) : 0;
                    const isActive = campaignFilter === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCampaignFilter(isActive ? 'all' : c.id);
                          if (!isActive) setActiveTab('log');
                        }}
                        className={cn(
                          'w-full text-left py-1 px-1.5 -mx-1.5 rounded-md transition-colors cursor-pointer',
                          isActive ? 'bg-[var(--q-ok-soft)]' : 'hover:bg-[var(--q-surface)]/70'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium truncate text-[var(--q-ink)]">
                            {c.name}
                          </span>
                          <span className="tabular-nums text-[11px] shrink-0 text-[var(--q-muted)]">
                            <span className="font-semibold text-[var(--q-ink)]">{c.count}</span> ({share}%)
                          </span>
                        </div>
                        <Progress value={Math.max(4, share)} className="h-1.5 mt-1.5" />
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
          )}

          {/* Row 3: Unified Search & Filter Toolbar (Activity Log tab) */}
          {activeTab === 'log' && (
          <>
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: '7', label: '7d' },
                { id: '30', label: '30d' },
                { id: '90', label: '90d' },
                { id: '0', label: 'All time' }
              ].map(r => (
                <Button
                  key={r.id}
                  variant={daysRange === r.id ? 'default' : 'secondary'}
                  size="sm"
                  onClick={() => setDaysRange(r.id as any)}
                  className="rounded-full"
                >
                  {r.label}
                </Button>
              ))}

              <div className="relative ml-1">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search business or city..."
                  className="h-8 pl-8 pr-7 w-48 sm:w-56"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--q-muted)] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                aria-label="Filter by channel"
                minMenuWidth={150}
              >
                <option value="all">All channels</option>
                {Object.entries(CHANNEL_META).filter(([k]) => k !== 'other').map(([id, m]) => (
                  <option key={id} value={id}>{m.label}</option>
                ))}
              </Select>

              <Select
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
                aria-label="Filter by campaign"
                className="max-w-[200px]"
                minMenuWidth={200}
              >
                <option value="all">All campaigns</option>
                {data.campaigns.map(c => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </Select>

              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setChannelFilter('all');
                    setCampaignFilter('all');
                    setSearchQuery('');
                  }}
                  className="h-8 px-2 text-xs font-medium hover:underline text-[var(--q-muted)] cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Row 4: Clean Tabular Day-by-Day Activity Ledger */}
          <div className="space-y-3">
            {filteredDays.length === 0 ? (
              <Card className="p-10 text-center space-y-1">
                <div className="text-sm font-semibold text-[var(--q-ink)]">
                  No outreach activity matches this filter
                </div>
                <p className="text-xs text-[var(--q-muted)]">
                  Try clearing your search or expanding the date range.
                </p>
              </Card>
            ) : (
              filteredDays.map(day => {
                const isOpen = Boolean(searchQuery.trim()) || Boolean(expandedDays[day.date]);
                const showingAll = Boolean(searchQuery.trim()) || Boolean(showAllForDay[day.date]);
                const visibleEntries = showingAll ? day.entries : day.entries.slice(0, 10);
                const hiddenCount = day.entries.length - visibleEntries.length;

                return (
                  <Card key={day.date} id={`history-day-${day.date}`} className="overflow-hidden">
                    {/* Day Accordion Header */}
                    <button
                      type="button"
                      onClick={() => toggleDay(day.date)}
                      className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[var(--q-hover)] transition-colors cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {isOpen
                          ? <ChevronDown className="w-4 h-4 shrink-0 text-[var(--q-muted)]" />
                          : <ChevronRight className="w-4 h-4 shrink-0 text-[var(--q-muted)]" />}
                        <span className="text-sm font-semibold text-[var(--q-ink)]">
                          {formatDayHeading(day.date, data.today.date)}
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10.5px] font-mono font-medium text-[var(--q-ink)] tabular-nums">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                          {day.entries.length} sent
                        </span>
                        {day.repliedCount > 0 && (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10.5px] font-medium text-[var(--q-ink)] tabular-nums">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                            {day.repliedCount} replied
                          </span>
                        )}
                        {day.wonCount > 0 && (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10.5px] font-medium text-[var(--q-ink)] tabular-nums">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                            {day.wonCount} won
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {day.byCampaign.slice(0, 2).map((c, idx) => (
                          <span
                            key={`${c.campaign_id ?? 'u'}-${idx}`}
                            className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--q-surface)] text-[var(--q-muted)] tabular-nums"
                          >
                            {c.campaign_name} ({c.count})
                          </span>
                        ))}
                        {day.byCampaign.length > 2 && (
                          <span className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--q-surface)] text-[var(--q-muted)] tabular-nums">
                            +{day.byCampaign.length - 2} more
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Aligned Table Body */}
                    {isOpen && (
                      <div className="border-t border-[var(--q-border)]">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="text-[10px] font-semibold uppercase tracking-wider bg-[var(--q-surface)] text-[var(--q-muted)] border-b border-[var(--q-border)]">
                                <th className="py-2 pl-4 pr-2 w-24">Time</th>
                                <th className="py-2 px-2">Business</th>
                                <th className="py-2 px-2 w-40">Campaign</th>
                                <th className="py-2 px-2 w-32">Touch</th>
                                <th className="py-2 px-2 w-32">Status</th>
                                <th className="py-2 pl-2 pr-4 w-20 text-right">Action</th>
                              </tr>
                            </thead>
                            <tbody>
                              {visibleEntries.map(entry => {
                                const chMeta = CHANNEL_META[entry.channel] || CHANNEL_META.other;
                                const touch = extractTouchLabel(entry.title, entry.details);
                                const viaMatch = String(entry.details || '').match(/\[via (mailjet|resend)\]/i);
                                const providerTag = viaMatch ? (viaMatch[1].toLowerCase() === 'mailjet' ? 'Mailjet' : 'Resend') : null;
                                const liveLead = leadsById.get(Number(entry.lead_id));
                                const stage = getStageBadge(liveLead || { status: 'messaged', sequence_step: 1 });
                                const opens = Number(liveLead?.preview_opens) || 0;

                                return (
                                  <tr
                                    key={entry.id}
                                    onClick={() => onInspectLeadId(entry.lead_id)}
                                    className="cursor-pointer transition-colors hover:bg-[var(--q-hover)] border-b border-[var(--q-border)]"
                                  >
                                    <td className="py-2.5 pl-4 pr-2 text-[11px] font-mono whitespace-nowrap text-[var(--q-muted)]">
                                      {formatTime(entry.created_at)}
                                    </td>
                                    <td className="py-2.5 px-2 max-w-[320px]">
                                      <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                                        {entry.business_name}
                                      </div>
                                      {entry.city && (
                                        <div className="text-[10px] truncate text-[var(--q-muted)]">
                                          {entry.city}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2">
                                      <Badge className="rounded-full text-[10px] font-medium px-2 py-0 inline-block truncate max-w-[150px] text-[var(--q-body)]">
                                        {entry.campaign_name}
                                      </Badge>
                                    </td>
                                    <td className="py-2.5 px-2 whitespace-nowrap">
                                      <Badge className="rounded-full text-[10px] font-semibold px-2 py-0">
                                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: chMeta.color }} />
                                        {chMeta.short} · {touch}{providerTag ? ` · ${providerTag}` : ''}
                                      </Badge>
                                    </td>
                                    <td className="py-2.5 px-2 whitespace-nowrap">
                                      <div className="flex items-center gap-1">
                                        <span
                                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                                          style={stage.style}
                                        >
                                          {stage.label}
                                        </span>
                                        {opens > 0 && (
                                          <Badge
                                            className="text-[10px] font-semibold px-1.5 py-0 tabular-nums border-0 bg-[var(--q-warn-soft)] text-[var(--q-warn)]"
                                            title={`Opened preview link ${opens} time(s)`}
                                          >
                                            {opens}x
                                          </Badge>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                                      <Button
                                        variant="secondary"
                                        size="xs"
                                        onClick={(ev) => { ev.stopPropagation(); onInspectLeadId(entry.lead_id); }}
                                      >
                                        <Eye className="w-3 h-3" />
                                        <span>Open</span>
                                      </Button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {hiddenCount > 0 && (
                          <div className="px-4 py-2 flex items-center justify-center bg-[var(--q-surface)]">
                            <button
                              type="button"
                              onClick={() => setShowAllForDay(prev => ({ ...prev, [day.date]: true }))}
                              className="text-xs font-semibold hover:underline text-[var(--q-ok)] cursor-pointer"
                            >
                              Show all {day.entries.length} entries (+{hiddenCount} more)
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })
            )}
          </div>
          </>
          )}
        </>
      )}
    </div>
  );
}
