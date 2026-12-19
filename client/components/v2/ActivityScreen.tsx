'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { getStageBadge } from '@/constants/crmStatus';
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

export function ActivityScreen({ onInspectLeadId }: ActivityScreenProps) {
  const { leads, fetchQuarryLeads } = useQuarry();

  const [daysRange, setDaysRange] = useState<'7' | '30' | '90' | '0'>('30');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [campaignFilter, setCampaignFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [data, setData] = useState<OutreachHistoryPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [expandedDays, setExpandedDays] = useState<Record<string, boolean>>({});
  const [showAllForDay, setShowAllForDay] = useState<Record<string, boolean>>({});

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
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            Daily History
          </h1>
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            Outreach pace, reply conversion, and searchable day-by-day activity across every campaign.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadHistory(false, true)}
            disabled={loading}
            className="q-btn h-8 px-3 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="q-btn h-8 px-3 rounded-[9px] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="q-card rounded-2xl p-12 flex items-center justify-center gap-2.5 text-sm" style={{ color: 'var(--q-muted)' }}>
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--q-ok)' }} />
          <span>Loading outreach history...</span>
        </div>
      ) : data && (
        <>
          {/* Row 1: High-Signal KPI Strip (Daily Goal + Outcomes + Streak + All-Time) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Card 1: Today's Goal + Active Channel Pills */}
            <div className="q-card rounded-2xl p-3.5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                  <Send className="w-3.5 h-3.5" style={{ color: 'var(--q-ok)' }} />
                  Today&apos;s pace
                </span>
                {editingGoal ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveDailyGoal(); if (e.key === 'Escape') setEditingGoal(false); }}
                      className="q-input w-12 h-6 px-1.5 rounded text-[11px] font-mono outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={saveDailyGoal}
                      className="h-6 px-1.5 rounded text-[10px] font-semibold q-cta"
                      title="Save daily goal"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => { setGoalDraft(String(dailyGoal)); setEditingGoal(true); }}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded hover:underline"
                    style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-muted)', border: '1px solid var(--q-border)' }}
                    title="Click to edit your daily outreach goal"
                  >
                    Goal: {dailyGoal}/day
                  </button>
                )}
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-bold font-mono leading-none" style={{ color: 'var(--q-ok)' }}>
                    {todayCount}
                    <span className="text-xs font-normal ml-1" style={{ color: 'var(--q-muted)' }}>/ {dailyGoal}</span>
                  </span>
                  <span className="text-[11px] font-medium" style={{ color: goalRemaining === 0 ? 'var(--q-ok)' : 'var(--q-muted)' }}>
                    {goalRemaining === 0 ? 'Goal hit!' : `${goalRemaining} left`}
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full overflow-hidden mt-2" style={{ backgroundColor: 'var(--q-muted-bg)' }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${goalPct}%`, backgroundColor: 'var(--q-ok)' }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {activeChannelsToday.length > 0 ? activeChannelsToday.map(([ch, cnt]) => {
                  const meta = CHANNEL_META[ch] || CHANNEL_META.other;
                  return (
                    <span
                      key={ch}
                      className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full inline-flex items-center gap-1"
                      style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)', color: 'var(--q-body)' }}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
                      {meta.label}: {cnt}
                    </span>
                  );
                }) : (
                  <span className="text-[10px]" style={{ color: 'var(--q-muted)' }}>No sends logged yet today</span>
                )}
              </div>
            </div>

            {/* Card 2: Outcomes (Replies & Won) */}
            <div className="q-card rounded-2xl p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                  <MessageSquareCheck className="w-3.5 h-3.5" style={{ color: '#3b82f6' }} />
                  Replies &amp; wins
                </span>
                <span className="text-[10px] font-mono" style={{ color: 'var(--q-muted)' }}>
                  {daysRange === '0' ? 'All time' : `Last ${daysRange}d`}
                </span>
              </div>
              <div className="flex items-baseline gap-3">
                <span className="text-2xl font-bold font-mono leading-none" style={{ color: 'var(--q-ink)' }}>
                  {rangeTotals.replied}
                  <span className="text-xs font-normal ml-1" style={{ color: 'var(--q-muted)' }}>replied</span>
                </span>
                {rangeTotals.won > 0 && (
                  <span
                    className="text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                    style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                  >
                    <Trophy className="w-3 h-3" />
                    {rangeTotals.won} won
                  </span>
                )}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--q-muted)' }}>
                <strong style={{ color: 'var(--q-ink)' }}>{rangeTotals.replyRate}%</strong> reply rate across {rangeTotals.sent} sends
              </div>
            </div>

            {/* Card 3: Active Streak */}
            <div className="q-card rounded-2xl p-3.5 flex flex-col justify-between gap-2">
              <span className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                <Flame className="w-3.5 h-3.5" style={{ color: '#f59e0b' }} />
                Active streak
              </span>
              <div className="text-2xl font-bold font-mono leading-none" style={{ color: 'var(--q-ink)' }}>
                {data.summary.streakDays} {data.summary.streakDays === 1 ? 'day' : 'days'}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--q-muted)' }}>
                Consecutive days with outreach
              </div>
            </div>

            {/* Card 4: Rolling Volume */}
            <div className="q-card rounded-2xl p-3.5 flex flex-col justify-between gap-2">
              <span className="text-[11px] font-medium flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                <Target className="w-3.5 h-3.5" style={{ color: '#6366f1' }} />
                Total volume
              </span>
              <div className="flex items-baseline gap-2.5">
                <span className="text-2xl font-bold font-mono leading-none" style={{ color: '#6366f1' }}>
                  {data.summary.allTimeTotal}
                </span>
                <span className="text-xs font-mono" style={{ color: 'var(--q-muted)' }}>
                  ({data.summary.weekTotal} this week)
                </span>
              </div>
              <div className="text-[11px]" style={{ color: 'var(--q-muted)' }}>
                {data.summary.monthTotal} sent in the last 30 days
              </div>
            </div>
          </div>

          {/* Row 2: Compact Side-by-Side Analytics (14-Day Interactive Chart | Clickable Campaign Breakdown) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* 14-Day Trend (7 cols) */}
            <div className="q-card rounded-2xl p-4 lg:col-span-7 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>
                  <CalendarDays className="w-3.5 h-3.5" style={{ color: 'var(--q-ok)' }} />
                  <span>14-day outreach trend</span>
                </div>
                <span className="text-[10px]" style={{ color: 'var(--q-muted)' }}>
                  Click any bar to jump to that day
                </span>
              </div>

              <div className="grid grid-cols-14 gap-1.5 items-end h-[96px] pt-4" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
                {data.chartDays.map((d) => {
                  const pct = d.totalSent > 0 ? Math.max(12, Math.round((d.totalSent / maxChartVal) * 100)) : 4;
                  const isToday = d.date === data.today.date;
                  const hasData = d.totalSent > 0;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      disabled={!hasData}
                      onClick={() => hasData && jumpToDay(d.date)}
                      title={`${d.label}: ${d.totalSent} sent`}
                      className="flex flex-col items-center justify-end h-full gap-1 group disabled:cursor-default"
                    >
                      <span
                        className="text-[10px] font-mono leading-none transition-opacity"
                        style={{
                          color: hasData ? (isToday ? 'var(--q-ok)' : 'var(--q-ink)') : 'transparent',
                          fontWeight: hasData ? 600 : 400
                        }}
                      >
                        {d.totalSent}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-[4px] transition-all ${hasData ? 'group-hover:opacity-80' : ''}`}
                          style={{
                            height: `${pct}%`,
                            backgroundColor: hasData
                              ? (isToday ? 'var(--q-ok)' : '#6366f1')
                              : 'var(--q-muted-bg)'
                          }}
                        />
                      </div>
                      <span
                        className="text-[9px] font-mono leading-none"
                        style={{ color: isToday ? 'var(--q-ok)' : 'var(--q-muted)', fontWeight: isToday ? 700 : 400 }}
                      >
                        {d.date.slice(8)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clickable Campaign Breakdown (5 cols) */}
            <div className="q-card rounded-2xl p-4 lg:col-span-5 flex flex-col">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>
                  By campaign ({daysRange === '0' ? 'All time' : `${daysRange}d`})
                </span>
                {campaignFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCampaignFilter('all')}
                    className="text-[10px] font-medium hover:underline"
                    style={{ color: 'var(--q-ok)' }}
                  >
                    Show all
                  </button>
                )}
              </div>

              {rangeTotals.topCampaigns.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs py-4" style={{ color: 'var(--q-muted)' }}>
                  No campaign sends in this range yet.
                </div>
              ) : (
                <div className="space-y-1.5 overflow-y-auto max-h-[115px] pr-0.5">
                  {rangeTotals.topCampaigns.map(c => {
                    const share = rangeTotals.sent > 0 ? Math.round((c.count / rangeTotals.sent) * 100) : 0;
                    const isActive = campaignFilter === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCampaignFilter(isActive ? 'all' : c.id)}
                        className="w-full text-left px-2.5 py-2 rounded-xl transition-colors"
                        style={{
                          backgroundColor: isActive ? 'var(--q-ok-soft)' : 'var(--q-surface)',
                          border: `1px solid ${isActive ? 'var(--q-ok-border)' : 'var(--q-border)'}`
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                            {c.name}
                          </span>
                          <span className="font-mono text-[11px] shrink-0" style={{ color: 'var(--q-ok)' }}>
                            {c.count} <span style={{ color: 'var(--q-muted)' }}>({share}%)</span>
                          </span>
                        </div>
                        <div className="w-full h-1 rounded-full overflow-hidden mt-1.5" style={{ backgroundColor: 'var(--q-muted-bg)' }}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.max(4, share)}%`, backgroundColor: 'var(--q-ok)' }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Unified Search & Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: '7', label: '7d' },
                { id: '30', label: '30d' },
                { id: '90', label: '90d' },
                { id: '0', label: 'All time' }
              ].map(r => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setDaysRange(r.id as any)}
                  className={`h-8 px-3 rounded-full text-xs font-medium transition-colors ${
                    daysRange === r.id ? 'q-cta' : 'q-btn'
                  }`}
                >
                  {r.label}
                </button>
              ))}

              <div className="relative ml-1">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search business or city..."
                  className="q-input h-8 pl-8 pr-7 rounded-lg text-xs w-48 sm:w-56 outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2"
                    style={{ color: 'var(--q-muted)' }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                aria-label="Filter by channel"
                className="q-input h-8 px-2.5 rounded-lg text-xs outline-none"
              >
                <option value="all">All channels</option>
                {Object.entries(CHANNEL_META).filter(([k]) => k !== 'other').map(([id, m]) => (
                  <option key={id} value={id}>{m.label}</option>
                ))}
              </select>

              <select
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
                aria-label="Filter by campaign"
                className="q-input h-8 px-2.5 rounded-lg text-xs outline-none max-w-[200px]"
              >
                <option value="all">All campaigns</option>
                {data.campaigns.map(c => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>

              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setChannelFilter('all');
                    setCampaignFilter('all');
                    setSearchQuery('');
                  }}
                  className="h-8 px-2 text-xs font-medium hover:underline"
                  style={{ color: 'var(--q-muted)' }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Row 4: Clean Tabular Day-by-Day Activity Ledger */}
          <div className="space-y-3">
            {filteredDays.length === 0 ? (
              <div className="q-card rounded-2xl p-10 text-center space-y-1">
                <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                  No outreach activity matches this filter
                </div>
                <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                  Try clearing your search or expanding the date range.
                </p>
              </div>
            ) : (
              filteredDays.map(day => {
                const isOpen = Boolean(searchQuery.trim()) || Boolean(expandedDays[day.date]);
                const showingAll = Boolean(searchQuery.trim()) || Boolean(showAllForDay[day.date]);
                const visibleEntries = showingAll ? day.entries : day.entries.slice(0, 10);
                const hiddenCount = day.entries.length - visibleEntries.length;

                return (
                  <div
                    key={day.date}
                    id={`history-day-${day.date}`}
                    className="q-card rounded-2xl overflow-hidden"
                  >
                    {/* Day Accordion Header */}
                    <button
                      type="button"
                      onClick={() => toggleDay(day.date)}
                      className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[var(--q-hover)] transition-colors"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {isOpen
                          ? <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--q-muted)' }} />
                          : <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--q-muted)' }} />}
                        <span className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                          {formatDayHeading(day.date, data.today.date)}
                        </span>
                        <span
                          className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full"
                          style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                        >
                          {day.entries.length} sent
                        </span>
                        {day.repliedCount > 0 && (
                          <span
                            className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: 'rgba(59,130,246,0.12)', color: '#3b82f6' }}
                          >
                            {day.repliedCount} replied
                          </span>
                        )}
                        {day.wonCount > 0 && (
                          <span
                            className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)' }}
                          >
                            {day.wonCount} won
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {day.byCampaign.map((c, idx) => (
                          <span
                            key={`${c.campaign_id ?? 'u'}-${idx}`}
                            className="text-[10px] font-medium px-2 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-body)', border: '1px solid var(--q-border)' }}
                          >
                            {c.campaign_name} ({c.count})
                          </span>
                        ))}
                      </div>
                    </button>

                    {/* Aligned Table Body */}
                    {isOpen && (
                      <div style={{ borderTop: '1px solid var(--q-border)' }}>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr
                                className="text-[10px] font-semibold uppercase tracking-wider"
                                style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-muted)', borderBottom: '1px solid var(--q-border)' }}
                              >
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
                                const liveLead = leadsById.get(Number(entry.lead_id));
                                const stage = getStageBadge(liveLead?.status || 'messaged');
                                const opens = Number(liveLead?.preview_opens) || 0;

                                return (
                                  <tr
                                    key={entry.id}
                                    onClick={() => onInspectLeadId(entry.lead_id)}
                                    className="cursor-pointer transition-colors hover:bg-[var(--q-hover)]"
                                    style={{ borderBottom: '1px solid var(--q-border)' }}
                                  >
                                    <td className="py-2.5 pl-4 pr-2 text-[11px] font-mono whitespace-nowrap" style={{ color: 'var(--q-muted)' }}>
                                      {formatTime(entry.created_at)}
                                    </td>
                                    <td className="py-2.5 px-2 max-w-[320px]">
                                      <div className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                                        {entry.business_name}
                                      </div>
                                      {entry.city && (
                                        <div className="text-[10px] truncate" style={{ color: 'var(--q-muted)' }}>
                                          {entry.city}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2">
                                      <span
                                        className="text-[10px] font-medium px-2 py-0.5 rounded-full inline-block truncate max-w-[150px]"
                                        style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-body)', border: '1px solid var(--q-border)' }}
                                      >
                                        {entry.campaign_name}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-2 whitespace-nowrap">
                                      <span
                                        className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                                        style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-ink)', border: '1px solid var(--q-border)' }}
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: chMeta.color }} />
                                        {chMeta.short} · {touch}
                                      </span>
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
                                          <span
                                            className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full"
                                            style={{ backgroundColor: 'rgba(139,92,246,0.12)', color: '#8b5cf6' }}
                                            title={`Opened preview link ${opens} time(s)`}
                                          >
                                            {opens}x
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={(ev) => { ev.stopPropagation(); onInspectLeadId(entry.lead_id); }}
                                        className="q-btn h-7 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                                      >
                                        <Eye className="w-3 h-3" />
                                        <span>Open</span>
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {hiddenCount > 0 && (
                          <div
                            className="px-4 py-2 flex items-center justify-center"
                            style={{ backgroundColor: 'var(--q-surface)' }}
                          >
                            <button
                              type="button"
                              onClick={() => setShowAllForDay(prev => ({ ...prev, [day.date]: true }))}
                              className="text-xs font-semibold hover:underline"
                              style={{ color: 'var(--q-ok)' }}
                            >
                              Show all {day.entries.length} entries (+{hiddenCount} more)
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
