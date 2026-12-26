'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { isActionableDueFollowUp } from '@/constants/sendGuards';
import {
  ChevronLeft,
  ChevronRight,
  Target,
  Clock,
  Send,
  X,
  ArrowRight,
  Plus,
  AlertTriangle
} from 'lucide-react';

interface CalendarCampaign {
  id: number;
  name: string;
  niche?: string;
  location?: string;
  channel?: string;
  status?: string;
  target_date?: string | null;
  stats?: {
    total_leads?: number;
    contacted_leads?: number;
    emails_found?: number;
    preview_ready_leads?: number;
    no_website_leads?: number;
    follow_up_due?: number;
  };
}

interface CalendarScreenProps {
  onOpenCampaign: (campaignId: number) => void;
  onOpenCampaignOutreach?: (campaignId: number) => void;
  onOpenFollowUps: (opts?: { campaignId?: number | null; date?: string | null }) => void;
  onOpenActivity: () => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeDateKey(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function formatDayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function formatShortDate(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function CalendarScreen({
  onOpenCampaign,
  onOpenCampaignOutreach,
  onOpenFollowUps,
  onOpenActivity
}: CalendarScreenProps) {
  const getInitials = (label: string) => {
    const p = label.trim().split(/\s+/).filter(Boolean);
    if (p.length >= 2) return (p[0][0] + p[1][0]).toUpperCase();
    return label.slice(0, 2).toUpperCase() || 'CM';
  };
  const { leads, setActiveCampaignId, refreshCampaigns } = useQuarry();

  const todayKey = useMemo(() => toDayKey(new Date()), []);
  const [viewDate, setViewDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDay, setSelectedDay] = useState<string>(todayKey);
  const [campaignItems, setCampaignItems] = useState<CalendarCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [pickCampaignId, setPickCampaignId] = useState<string>('');
  const [pendingTab, setPendingTab] = useState<'not_started' | 'in_progress' | 'scheduled'>('not_started');

  const loadCampaigns = useCallback(async () => {
    try {
      const res = await fetch('/api/campaigns');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.campaigns)) {
        setCampaignItems(data.campaigns);
      }
    } catch {
      // ignore transient network failures
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const campaignNameMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of campaignItems) m.set(Number(c.id), c.name);
    return m;
  }, [campaignItems]);

  const dayData = useMemo(() => {
    const scheduled = new Map<string, CalendarCampaign[]>();
    const dueByDay = new Map<string, Map<string, { campaignId: number | null; name: string; count: number }>>();
    const sentByDay = new Map<string, number>();
    const sentByDayGroups = new Map<string, Map<string, { campaignId: number | null; name: string; count: number }>>();

    for (const c of campaignItems) {
      const key = normalizeDateKey(c.target_date);
      if (!key) continue;
      const list = scheduled.get(key) || [];
      list.push(c);
      scheduled.set(key, list);
    }

    for (const l of leads) {
      const cid = l.campaign_id ? Number(l.campaign_id) : null;
      const groupKey = cid !== null ? String(cid) : 'unassigned';
      const groupName = cid !== null ? (campaignNameMap.get(cid) || `Campaign #${cid}`) : 'No campaign';

      const followKey = normalizeDateKey(l.follow_up_at);
      if (followKey && isActionableDueFollowUp({ ...l, follow_up_at: `${todayKey}` })) {
        const mapForDay = dueByDay.get(followKey) || new Map();
        const existing = mapForDay.get(groupKey) || { campaignId: cid, name: groupName, count: 0 };
        existing.count += 1;
        mapForDay.set(groupKey, existing);
        dueByDay.set(followKey, mapForDay);
      }

      const sentKey = normalizeDateKey(l.contacted_at);
      if (sentKey) {
        sentByDay.set(sentKey, (sentByDay.get(sentKey) || 0) + 1);
        const sentMap = sentByDayGroups.get(sentKey) || new Map();
        const existingSent = sentMap.get(groupKey) || { campaignId: cid, name: groupName, count: 0 };
        existingSent.count += 1;
        sentMap.set(groupKey, existingSent);
        sentByDayGroups.set(sentKey, sentMap);
      }
    }

    return { scheduled, dueByDay, sentByDay, sentByDayGroups };
  }, [campaignItems, leads, campaignNameMap, todayKey]);

  const overdueDueTotal = useMemo(() => {
    let total = 0;
    for (const [key, map] of dayData.dueByDay.entries()) {
      if (key < todayKey) {
        for (const g of map.values()) total += g.count;
      }
    }
    return total;
  }, [dayData.dueByDay, todayKey]);

  const monthCells = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const leadingBlanks = (first.getDay() + 6) % 7;
    const cells: Array<{ key: string; day: number; inMonth: boolean }> = [];

    for (let i = leadingBlanks - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      cells.push({ key: toDayKey(d), day: d.getDate(), inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      cells.push({ key: toDayKey(dt), day: d, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const d = new Date(year, month + 1, cells.length - leadingBlanks - daysInMonth + 1);
      cells.push({ key: toDayKey(d), day: d.getDate(), inMonth: false });
    }
    return cells;
  }, [viewDate]);

  const campaignBuckets = useMemo(() => {
    const active = campaignItems.filter(c => String(c.status || 'active').toLowerCase() !== 'archived');
    const notStarted = active
      .filter(c => (c.stats?.total_leads || 0) > 0 && (c.stats?.contacted_leads || 0) === 0 && !normalizeDateKey(c.target_date))
      .sort((a, b) => (b.stats?.total_leads || 0) - (a.stats?.total_leads || 0));
    const inProgress = active
      .filter(c => (c.stats?.contacted_leads || 0) > 0 && (c.stats?.total_leads || 0) > (c.stats?.contacted_leads || 0) && !normalizeDateKey(c.target_date))
      .sort((a, b) => {
        const remA = (a.stats?.total_leads || 0) - (a.stats?.contacted_leads || 0);
        const remB = (b.stats?.total_leads || 0) - (b.stats?.contacted_leads || 0);
        return remB - remA;
      });
    const scheduled = active
      .filter(c => Boolean(normalizeDateKey(c.target_date)))
      .sort((a, b) => String(a.target_date).localeCompare(String(b.target_date)));
    return { notStarted, inProgress, scheduled };
  }, [campaignItems]);

  useEffect(() => {
    if (loading) return;
    if (pendingTab === 'not_started' && campaignBuckets.notStarted.length === 0) {
      if (campaignBuckets.inProgress.length > 0) setPendingTab('in_progress');
      else if (campaignBuckets.scheduled.length > 0) setPendingTab('scheduled');
    }
  }, [loading, pendingTab, campaignBuckets.notStarted.length, campaignBuckets.inProgress.length, campaignBuckets.scheduled.length]);

  const visiblePending = pendingTab === 'not_started'
    ? campaignBuckets.notStarted
    : pendingTab === 'in_progress'
      ? campaignBuckets.inProgress
      : campaignBuckets.scheduled;

  const setCampaignTargetDate = async (campaignId: number, targetDate: string | null) => {
    setSavingId(campaignId);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_date: targetDate })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        toast.error(data?.error || 'Could not update campaign date');
        return;
      }
      await loadCampaigns();
      await refreshCampaigns();
      if (targetDate) {
        toast.success(`Scheduled ${data.campaign?.name || 'campaign'} for ${formatDayLabel(targetDate)}`);
        setPickCampaignId('');
      } else {
        toast.success(`Cleared target date for ${data.campaign?.name || 'campaign'}`);
      }
    } catch {
      toast.error('Could not reach server to update campaign date');
    } finally {
      setSavingId(null);
    }
  };

  const selectedScheduled = dayData.scheduled.get(selectedDay) || [];
  const selectedDueGroups = Array.from((dayData.dueByDay.get(selectedDay) || new Map()).values())
    .sort((a, b) => b.count - a.count);
  const selectedDueTotal = selectedDueGroups.reduce((sum, g) => sum + g.count, 0);
  const selectedSent = dayData.sentByDay.get(selectedDay) || 0;
  const selectedSentGroups = Array.from((dayData.sentByDayGroups.get(selectedDay) || new Map()).values())
    .sort((a, b) => b.count - a.count);

  const schedulableOptions = useMemo(
    () => campaignItems.filter(c => normalizeDateKey(c.target_date) !== selectedDay),
    [campaignItems, selectedDay]
  );

  const jumpToMonth = (delta: number) => {
    setViewDate(prev => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const jumpToToday = () => {
    const now = new Date();
    setViewDate(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDay(todayKey);
  };

  const monthLabel = viewDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const isSelectedOverdue = selectedDay < todayKey && selectedDueTotal > 0;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--q-ink)]">
            Calendar
          </h1>
          <p className="text-xs text-[var(--q-muted)] mt-0.5">
            Schedule target campaigns, stay ahead of follow-ups, and review daily outreach.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {overdueDueTotal > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenFollowUps({ date: 'overdue' })}
              className="tabular-nums gap-1.5 border-rose-500/35 text-rose-600 dark:text-rose-400 bg-rose-500/6 hover:bg-rose-500/12"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
              <span>{overdueDueTotal} overdue</span>
            </Button>
          )}

          <Button variant="outline" size="sm" onClick={jumpToToday}>
            Today
          </Button>

          <div className="inline-flex items-center rounded-lg border border-[var(--q-border)] bg-[var(--q-card)] shadow-xs overflow-hidden">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => jumpToMonth(-1)}
              aria-label="Previous month"
              className="h-8 w-8 rounded-none border-r border-[var(--q-border)]"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-[132px] px-3 text-center text-xs font-semibold text-[var(--q-ink)] tabular-nums">
              {monthLabel}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => jumpToMonth(1)}
              aria-label="Next month"
              className="h-8 w-8 rounded-none border-l border-[var(--q-border)]"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Compact Pending Campaigns Strip */}
      {(campaignBuckets.notStarted.length > 0 || campaignBuckets.inProgress.length > 0 || campaignBuckets.scheduled.length > 0) && (
        <Card className="overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[var(--q-border)] flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
              {[
                { id: 'not_started' as const, label: 'Not started', count: campaignBuckets.notStarted.length },
                { id: 'in_progress' as const, label: 'In progress', count: campaignBuckets.inProgress.length },
                { id: 'scheduled' as const, label: 'Scheduled', count: campaignBuckets.scheduled.length }
              ].map(tab => {
                const active = pendingTab === tab.id;
                return (
                  <Button
                    key={tab.id}
                    variant={active ? 'secondary' : 'ghost'}
                    size="xs"
                    onClick={() => setPendingTab(tab.id)}
                    className={cn(
                      'h-6 px-2.5 rounded-md text-[11px] tabular-nums',
                      active
                        ? 'bg-[var(--q-card)] shadow-xs border border-[var(--q-border)] text-[var(--q-ink)] font-medium'
                        : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                    )}
                  >
                    <span>{tab.label}</span>
                    <span className="ml-1 font-mono text-[10px] text-[var(--q-muted)] tabular-nums">
                      {tab.count}
                    </span>
                  </Button>
                );
              })}
            </div>

            <div className="text-[11px] text-[var(--q-muted)]">
              Target date: <span className="font-semibold text-[var(--q-ink)]">{formatShortDate(selectedDay)}</span>
            </div>
          </div>

          {visiblePending.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--q-border)] max-h-[280px] overflow-y-auto">
              {visiblePending.map(c => {
                const total = c.stats?.total_leads || 0;
                const contacted = c.stats?.contacted_leads || 0;
                const emails = c.stats?.emails_found || 0;
                const links = c.stats?.preview_ready_leads || 0;
                const remaining = Math.max(0, total - contacted);
                const targetKey = normalizeDateKey(c.target_date);
                return (
                  <div
                    key={c.id}
                    className="p-3 bg-[var(--q-card)] hover:bg-[var(--q-surface)]/40 transition-colors flex flex-col justify-between gap-2.5 border-b border-[var(--q-border)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-md shrink-0 flex items-center justify-center text-[10px] font-semibold bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                        {getInitials(c.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => { setActiveCampaignId(c.id); onOpenCampaign(c.id); }}
                            className="text-xs font-semibold truncate text-[var(--q-ink)] hover:underline cursor-pointer text-left"
                          >
                            {c.name}
                          </button>
                          {targetKey && pendingTab === 'scheduled' && (
                            <span className="text-[10px] font-mono text-[var(--q-ok)] shrink-0">
                              {formatShortDate(targetKey)}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-[var(--q-muted)] tabular-nums truncate">
                          {remaining} left · {emails} emails · {links} links
                        </div>
                      </div>
                    </div>

                    {total > 0 && <Progress value={contacted} max={total} className="h-[3px]" />}

                    <div className="flex items-center gap-1.5">
                      {targetKey !== selectedDay && (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={savingId === c.id}
                          onClick={() => setCampaignTargetDate(c.id, selectedDay)}
                          className="flex-1 h-7 text-[11px]"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Schedule</span>
                        </Button>
                      )}
                      <Button
                        variant="default"
                        size="xs"
                        onClick={() => {
                          if (onOpenCampaignOutreach) onOpenCampaignOutreach(c.id);
                          else { setActiveCampaignId(c.id); onOpenCampaign(c.id); }
                        }}
                        className="flex-1 h-7 text-[11px] font-semibold"
                      >
                        <Send className="w-3 h-3" />
                        <span>Send</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-[var(--q-muted)] px-4 py-3">
              {pendingTab === 'not_started'
                ? 'All scanned campaigns have been started.'
                : pendingTab === 'in_progress'
                  ? 'No unscheduled campaigns currently in progress.'
                  : 'No campaigns scheduled yet. Pick a date and click Schedule on any campaign.'}
            </div>
          )}
        </Card>
      )}

      {/* Main Split: Month Grid + Selected Day Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-4 items-start">
        <Card className="overflow-hidden">
          <div className="grid grid-cols-7 border-b border-[var(--q-border)] bg-[var(--q-surface)]/50">
            {WEEKDAYS.map(day => (
              <div
                key={day}
                className="px-2.5 py-2 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--q-muted)]"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {monthCells.map((cell, idx) => {
              const scheduled = dayData.scheduled.get(cell.key) || [];
              const dueMap = dayData.dueByDay.get(cell.key);
              const dueTotal = dueMap ? Array.from(dueMap.values()).reduce((s, g) => s + g.count, 0) : 0;
              const sentTotal = dayData.sentByDay.get(cell.key) || 0;
              const isToday = cell.key === todayKey;
              const isSelected = cell.key === selectedDay;
              const isOverdue = cell.key < todayKey && dueTotal > 0;
              const isLastCol = (idx + 1) % 7 === 0;
              const isLastRow = idx >= monthCells.length - 7;

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDay(cell.key)}
                  className={cn(
                    'min-h-[96px] p-2 text-left flex flex-col gap-1.5 transition-colors cursor-pointer align-top',
                    !isLastCol && 'border-r border-[var(--q-border)]',
                    !isLastRow && 'border-b border-[var(--q-border)]',
                    !cell.inMonth && 'bg-[var(--q-surface)]/35 opacity-45',
                    isSelected
                      ? 'bg-[var(--q-surface)]/80 ring-1 ring-inset ring-[var(--q-ink)]/70 z-10'
                      : 'hover:bg-[var(--q-hover)]/50'
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={cn(
                        'text-[11px] font-medium tabular-nums w-6 h-6 rounded-full inline-flex items-center justify-center',
                        isToday
                          ? 'bg-[var(--q-cta-bg)] text-[var(--q-cta-fg)] font-semibold'
                          : 'text-[var(--q-ink)]'
                      )}
                    >
                      {cell.day}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    {scheduled.slice(0, 2).map(c => (
                      <div
                        key={c.id}
                        className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--q-ok)] truncate"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)] shrink-0" />
                        <span className="truncate">{c.name}</span>
                      </div>
                    ))}
                    {scheduled.length > 2 && (
                      <span className="text-[9px] font-medium text-[var(--q-muted)] pl-3">
                        +{scheduled.length - 2} more
                      </span>
                    )}

                    {dueTotal > 0 && (
                      <div
                        className={cn(
                          'flex items-center gap-1.5 text-[10px] font-medium tabular-nums truncate',
                          isOverdue ? 'text-[var(--q-danger)]' : 'text-[var(--q-warn)]'
                        )}
                      >
                        <span
                          className={cn(
                            'w-1.5 h-1.5 rounded-full shrink-0',
                            isOverdue ? 'bg-[var(--q-danger)]' : 'bg-[var(--q-warn)]'
                          )}
                        />
                        <span className="truncate">
                          {dueTotal} {isOverdue ? 'overdue' : 'due'}
                        </span>
                      </div>
                    )}

                    {sentTotal > 0 && (
                      <div className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--q-muted)] tabular-nums truncate">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-border-strong)] shrink-0" />
                        <span className="truncate">{sentTotal} sent</span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Subtle Legend Footer */}
          <div className="px-3.5 py-2 border-t border-[var(--q-border)] bg-[var(--q-surface)]/30 flex flex-wrap items-center gap-4 text-[10px] text-[var(--q-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
              Target campaign
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-warn)]" />
              Follow-ups due
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-danger)]" />
              Overdue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-border-strong)]" />
              Sent outreach
            </span>
          </div>
        </Card>

        {/* Selected Day Inspector */}
        <Card className="p-4 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-[var(--q-border)] pb-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--q-muted)]">
                Selected day
              </div>
              <div className="text-sm font-semibold text-[var(--q-ink)] mt-0.5 tabular-nums">
                {formatDayLabel(selectedDay)}
              </div>
            </div>
            {selectedDay === todayKey && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                Today
              </span>
            )}
          </div>

          {/* 1-Click Day Primary Action */}
          {selectedDueTotal > 0 ? (
            <Button
              size="sm"
              className="w-full font-semibold"
              onClick={() => onOpenFollowUps({ date: selectedDay })}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send {selectedDueTotal} {isSelectedOverdue ? 'overdue' : 'due'} follow-ups</span>
            </Button>
          ) : selectedScheduled.length > 0 && onOpenCampaignOutreach ? (
            <Button
              size="sm"
              className="w-full font-semibold"
              onClick={() => onOpenCampaignOutreach(selectedScheduled[0].id)}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Start {selectedScheduled[0].name}</span>
            </Button>
          ) : null}

          {/* Target Campaigns */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--q-ink)]">
              <span className="inline-flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-[var(--q-ok)]" />
                Target campaigns
              </span>
              <span className="text-[11px] font-medium text-[var(--q-muted)] tabular-nums">
                {selectedScheduled.length}
              </span>
            </div>

            {selectedScheduled.length > 0 ? (
              <div className="space-y-2">
                {selectedScheduled.map(c => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)]/40 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--q-ink)] truncate">{c.name}</div>
                        <div className="text-[10px] text-[var(--q-muted)] truncate mt-0.5">
                          {c.location || c.niche || 'Campaign'}{c.channel ? ` · ${c.channel}` : ''}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={savingId === c.id}
                        onClick={() => setCampaignTargetDate(c.id, null)}
                        title="Clear target date"
                        aria-label="Clear target date"
                        className="h-6 w-6 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        variant="default"
                        size="xs"
                        onClick={() => {
                          if (onOpenCampaignOutreach) onOpenCampaignOutreach(c.id);
                          else { setActiveCampaignId(c.id); onOpenCampaign(c.id); }
                        }}
                        className="font-semibold"
                      >
                        <Send className="w-3 h-3" />
                        <span>Send leads</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setActiveCampaignId(c.id);
                          onOpenCampaign(c.id);
                        }}
                      >
                        Details
                        <ArrowRight className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--q-muted)]">
                {loading ? 'Loading campaigns...' : 'No campaign scheduled for this day.'}
              </p>
            )}

            <div className="flex items-center gap-1.5 pt-0.5">
              <Select
                value={pickCampaignId}
                onChange={(e) => setPickCampaignId(e.target.value)}
                aria-label="Choose campaign to schedule"
                className="flex-1 min-w-0"
              >
                <option value="">Schedule campaign...</option>
                {schedulableOptions.map(c => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}{c.target_date ? ` (${formatShortDate(normalizeDateKey(c.target_date) || '')})` : ''}
                  </option>
                ))}
              </Select>
              <Button
                variant="default"
                size="sm"
                disabled={!pickCampaignId || savingId !== null}
                onClick={() => setCampaignTargetDate(Number(pickCampaignId), selectedDay)}
                className="shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </Button>
            </div>
          </div>

          {/* Follow-Ups Due */}
          <div className="space-y-2 border-t border-[var(--q-border)] pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--q-ink)]">
                <Clock className={cn('w-3.5 h-3.5', isSelectedOverdue ? 'text-[var(--q-danger)]' : 'text-[var(--q-warn)]')} />
                <span>{isSelectedOverdue ? 'Overdue' : 'Follow-ups due'}</span>
                <span className="text-[11px] font-medium text-[var(--q-muted)] tabular-nums">
                  {selectedDueTotal}
                </span>
              </span>
              {selectedDueTotal > 0 && (
                <Button variant="ghost" size="xs" onClick={() => onOpenFollowUps({ date: selectedDay })} className="h-6 px-2 text-[11px] text-[var(--q-muted)] hover:text-[var(--q-ink)]">
                  Open all
                  <ArrowRight className="w-3 h-3" />
                </Button>
              )}
            </div>

            {selectedDueGroups.length > 0 ? (
              <div className="divide-y divide-[var(--q-border)] rounded-lg border border-[var(--q-border)] overflow-hidden">
                {selectedDueGroups.map(g => (
                  <button
                    key={g.campaignId ?? 'none'}
                    type="button"
                    onClick={() => onOpenFollowUps({ campaignId: g.campaignId, date: selectedDay })}
                    className="w-full flex items-center justify-between text-xs px-2.5 py-2 bg-[var(--q-card)] hover:bg-[var(--q-surface)]/70 transition-colors cursor-pointer text-left"
                  >
                    <span className="truncate text-[var(--q-ink)]">{g.name}</span>
                    <span className={cn(
                      'inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums shrink-0',
                      isSelectedOverdue ? 'text-[var(--q-danger)]' : 'text-[var(--q-warn)]'
                    )}>
                      {g.count}
                      <ArrowRight className="w-3 h-3 opacity-60" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--q-muted)]">No follow-ups scheduled for this day.</p>
            )}
          </div>

          {/* Sent Outreach */}
          <div className="space-y-2 border-t border-[var(--q-border)] pt-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--q-ink)]">
                <Send className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                <span>Sent outreach</span>
                <span className="text-[11px] font-medium text-[var(--q-muted)] tabular-nums">
                  {selectedSent}
                </span>
              </span>
              <Button variant="ghost" size="xs" onClick={onOpenActivity} className="h-6 px-2 text-[11px] text-[var(--q-muted)] hover:text-[var(--q-ink)]">
                History
                <ArrowRight className="w-3 h-3" />
              </Button>
            </div>

            {selectedSentGroups.length > 0 ? (
              <div className="divide-y divide-[var(--q-border)] rounded-lg border border-[var(--q-border)] overflow-hidden">
                {selectedSentGroups.map(g => (
                  <button
                    key={g.campaignId ?? 'none'}
                    type="button"
                    onClick={() => g.campaignId !== null ? onOpenCampaign(g.campaignId) : onOpenActivity()}
                    className="w-full flex items-center justify-between text-xs px-2.5 py-2 bg-[var(--q-card)] hover:bg-[var(--q-surface)]/70 transition-colors cursor-pointer text-left"
                  >
                    <span className="truncate text-[var(--q-ink)]">{g.name}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--q-muted)] tabular-nums shrink-0">
                      {g.count}
                      <ArrowRight className="w-3 h-3 opacity-60" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--q-muted)]">No outbound messages recorded on this date.</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
