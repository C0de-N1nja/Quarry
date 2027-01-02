'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { getFollowUpInfo, isActiveDealStatus, normalizeLeadStatus } from '@/constants/crmStatus';
import { isActionableDueFollowUp } from '@/constants/sendGuards';
import { hasFlag } from '@/constants/dispositions';
import { hasSeenTour, markTourSeen, startScreenTour } from '@/lib/quarryTour';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Flame,
  HelpCircle,
  Mail,
  MessageCircle,
  MessageSquareReply,
  Phone,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  X
} from 'lucide-react';

interface TodayScreenProps {
  companionVersion: string | null;
  todaySentCount: number;
  onOpenOutreachWithFilter: (filter: 'all' | 'ready' | 'due' | 'replied') => void;
  onOpenLeadsStep: (step: 'discover' | 'prospects' | 'research') => void;
  onOpenResultsTab: (tab: 'pipeline' | 'activity') => void;
  onOpenCampaigns: () => void;
  onOpenSettings: () => void;
  onOpenTemplates?: () => void;
  onInspectLead: (lead: BusinessItem) => void;
}

interface ResendSnapshot {
  configured: boolean;
  restricted: boolean;
  dailyQuota: number;
  quota?: { used: number; limit: number; remaining: number; resetAtUtc: string; minutesUntilReset: number };
  providers?: Array<{ id: string; label: string; configured: boolean; used: number; limit: number; remaining: number }>;
  combined?: { used: number; limit: number; remaining: number; resetAtUtc: string; minutesUntilReset: number };
  local: { today: number; last24h: number; allTime: number };
  resend: {
    counts: { delivered: number; bounced: number; sent: number; opened: number; total: number };
  } | null;
}

function formatResetCountdown(resetAtUtc?: string | null): string | null {
  if (!resetAtUtc) return null;
  const target = new Date(resetAtUtc);
  if (Number.isNaN(target.getTime())) return null;
  const totalMin = Math.ceil(Math.max(0, target.getTime() - Date.now()) / 60000);
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  const localTime = target.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `Resets in ${hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`} (${localTime})`;
}

export function TodayScreen({
  companionVersion,
  todaySentCount,
  onOpenOutreachWithFilter,
  onOpenLeadsStep,
  onOpenResultsTab,
  onOpenCampaigns,
  onOpenSettings,
  onOpenTemplates,
  onInspectLead
}: TodayScreenProps) {
  const { leads, campaigns, activeCampaignId, realtimeRevision } = useQuarry();

  const [showWelcomeStrip, setShowWelcomeStrip] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState<boolean | null>(null);
  const [readiness, setReadiness] = useState<{ smtp: boolean; senderName: boolean; notion: boolean; templates: boolean } | null>(null);
  const [resendSnap, setResendSnap] = useState<ResendSnapshot | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);

  const handleSyncNow = async () => {
    if (syncingNow) return;
    setSyncingNow(true);
    try {
      const [imapRes, openRes] = await Promise.allSettled([
        fetch('/api/settings/imap/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }).then(r => r.json()),
        fetch('/api/notion/sync-opens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }).then(r => r.json())
      ]);
      const matched = imapRes.status === 'fulfilled' && imapRes.value?.ok ? Number(imapRes.value.matched || 0) : 0;
      const opensUpdated = openRes.status === 'fulfilled' && openRes.value?.synced ? Number(openRes.value.updatedCount || 0) : 0;
      toast.success(`Synced: ${matched} new repl${matched === 1 ? 'y' : 'ies'}, ${opensUpdated} preview open${opensUpdated === 1 ? '' : 's'} updated.`);
    } catch {
      toast.error('Could not complete sync right now.');
    } finally {
      setSyncingNow(false);
    }
  };

  useEffect(() => {
    setShowWelcomeStrip(!hasSeenTour());
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/templates/email-status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) {
          setSmtpConfigured(Boolean(d.configured));
          if (d.readiness) setReadiness(d.readiness);
        }
      })
      .catch(() => {});

    fetch('/api/templates/resend-stats', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d?.success) setResendSnap(d);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [realtimeRevision]);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => Number(c.id) === Number(activeCampaignId)) || null,
    [campaigns, activeCampaignId]
  );

  const scopedLeads = useMemo(() => {
    if (activeCampaignId !== null) {
      return leads.filter((l) => Number(l.campaign_id) === Number(activeCampaignId));
    }
    return leads;
  }, [leads, activeCampaignId]);

  const repliedLeads = useMemo(
    () => leads.filter((l) => l.status === 'replied' || l.status === 'negotiating'),
    [leads]
  );

  const dueFollowUps = useMemo(
    () => leads.filter((l) => isActionableDueFollowUp(l)),
    [leads]
  );

  const dueBreakdownText = useMemo(() => {
    if (dueFollowUps.length === 0) return '';
    const chCounts: Record<string, number> = {};
    const cIds = new Set<string>();
    for (const l of dueFollowUps) {
      const ch = String(l.last_contact_channel || (l.phone ? 'whatsapp' : l.email ? 'email' : 'whatsapp')).toLowerCase();
      chCounts[ch] = (chCounts[ch] || 0) + 1;
      if (l.campaign_id != null) cIds.add(String(l.campaign_id));
    }
    const labels: Record<string, string> = { whatsapp: 'WhatsApp', email: 'Email', instagram: 'IG', facebook: 'FB', linkedin: 'LI' };
    const parts = Object.entries(chCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${v} ${labels[k] || k}`);
    const campSuffix = cIds.size > 1 ? ` across ${cIds.size} campaigns` : '';
    return `${parts.join(' · ')}${campSuffix}`;
  }, [dueFollowUps]);

  const unsentReadyLeads = useMemo(
    () =>
      scopedLeads.filter((l) => {
        if (l.contacted_at || normalizeLeadStatus(l.status) !== 'new') return false;
        if (hasFlag(l.tags, 'do_not_contact') || hasFlag(l.tags, 'not_interested') || hasFlag(l.tags, 'off_niche')) return false;
        const hasValidEmail = Boolean(l.email) && !hasFlag(l.tags, 'email_bounced');
        const hasValidPhone = Boolean(l.phone) && !hasFlag(l.tags, 'not_on_whatsapp') && !hasFlag(l.tags, 'wrong_number');
        return hasValidEmail || hasValidPhone;
      }),
    [scopedLeads]
  );

  const hotOpens = useMemo(
    () =>
      leads
        .filter((l) => (Number(l.preview_opens) || 0) > 0 && l.status !== 'won' && l.status !== 'lost')
        .sort((a, b) => (Number(b.preview_opens) || 0) - (Number(a.preview_opens) || 0))
        .slice(0, 5),
    [leads]
  );

  const contactedCount = useMemo(
    () => leads.filter((l) => isActiveDealStatus(l.status)).length,
    [leads]
  );

  const wonCount = useMemo(
    () => leads.filter((l) => l.status === 'won' || l.status === 'closed').length,
    [leads]
  );

  const activeQuota = resendSnap?.combined && resendSnap.combined.limit > 0 ? resendSnap.combined : resendSnap?.quota;
  const dailyQuota = activeQuota?.limit || resendSnap?.dailyQuota || 100;
  const emailSentToday = activeQuota?.used ?? resendSnap?.local?.today ?? 0;
  const emailRemaining = activeQuota?.remaining ?? Math.max(0, dailyQuota - emailSentToday);
  const quotaResetLabel = formatResetCountdown(activeQuota?.resetAtUtc);
  const quotaPct = Math.min(100, Math.round((emailSentToday / Math.max(1, dailyQuota)) * 100));
  const configuredProviders = (resendSnap?.providers || []).filter(p => p.configured);

  const initials = (name?: string | null) =>
    String(name || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || '?';

  const last7DaysPath = useMemo(() => {
    const counts = new Map<string, number>();
    const days: string[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push(key);
      counts.set(key, 0);
    }
    for (const l of leads) {
      const raw = l.contacted_at ? String(l.contacted_at).slice(0, 10) : '';
      if (raw && counts.has(raw)) {
        counts.set(raw, (counts.get(raw) || 0) + 1);
      }
    }
    const vals = days.map((k) => counts.get(k) || 0);
    const labels = days.map((k, idx) => {
      if (idx === days.length - 1) return 'Today';
      const [yy, mm, dd] = k.split('-').map(Number);
      return new Date(yy, mm - 1, dd).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    });
    const max = Math.max(1, ...vals);
    const w = 100;
    const h = 100;
    const padTop = 12;
    const padBottom = 6;
    const pts = vals.map((v, idx) => {
      const pctX = (idx / 6) * 100;
      const pctY = h - padBottom - (v / max) * (h - padTop - padBottom);
      return { x: pctX, y: pctY, value: v, label: labels[idx], key: days[idx] };
    });
    const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
    const area = `${line} L100,${h} L0,${h} Z`;
    return {
      line,
      area,
      pts,
      last: pts[pts.length - 1],
      peak: pts.reduce((a, b) => (b.y < a.y ? b : a), pts[0])
    };
  }, [leads]);

  const dismissWelcome = () => {
    markTourSeen();
    setShowWelcomeStrip(false);
  };

  return (
    <div className="w-full space-y-5 pb-10">
      {/* Gentle First-Run Welcome Strip */}
      {showWelcomeStrip && (
        <div
          className="rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--q-ok-soft)',
            border: '1px solid var(--q-ok-border)'
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--q-ok)' }} />
            <p className="text-xs font-medium" style={{ color: 'var(--q-ink)' }}>
              New to Quarry? Take a 30-second spotlight tour so you always know what to click next.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="xs"
              onClick={() => {
                dismissWelcome();
                startScreenTour('today');
              }}
              className="px-3 font-semibold"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Start 30s Tour</span>
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={dismissWelcome}
              aria-label="Dismiss welcome banner"
              className="h-7 w-7 text-[var(--q-muted)]"
            >
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* Calm Header + System Status */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Today
          </h1>
          <p className="text-xs text-[var(--q-muted)] mt-0.5">
            {activeCampaign ? activeCampaign.name : 'All campaigns'} overview
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onOpenCampaigns}>
            <Target className="w-3.5 h-3.5" />
            <span>{activeCampaign ? activeCampaign.name : 'All Campaigns'}</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenSettings}>
            <Mail className="w-3.5 h-3.5" />
            <span>{smtpConfigured ? 'Email ready' : 'Connect email'}</span>
          </Button>
          {resendSnap?.resend && (
            <Button variant="secondary" size="sm" onClick={() => onOpenResultsTab('activity')}>
              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--q-ok)]" />
              <span>Auto-Bounce</span>
            </Button>
          )}
          {!companionVersion && (
            <Badge variant="default">WA Ext Optional</Badge>
          )}
        </div>
      </div>

      {/* Compact Setup Readiness Strip (auto-hides when all 4 checks are green) */}
      {readiness && (!readiness.smtp || !readiness.senderName || !readiness.notion || !readiness.templates) && (
        <div className="rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 bg-[var(--q-warn-soft)] border border-[var(--q-warn-border)]">
          <span className="text-xs font-medium text-[var(--q-warn)]">
            Finish setup before outreach:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {!readiness.smtp && (
              <Button variant="secondary" size="xs" onClick={onOpenSettings}>Connect email</Button>
            )}
            {!readiness.senderName && (
              <Button variant="secondary" size="xs" onClick={onOpenSettings}>Set Sender Name</Button>
            )}
            {!readiness.notion && (
              <Button variant="secondary" size="xs" onClick={onOpenSettings}>Add Notion Key</Button>
            )}
            {!readiness.templates && (
              <Button variant="secondary" size="xs" onClick={onOpenTemplates || onOpenSettings}>Add Preview URL</Button>
            )}
          </div>
        </div>
      )}

      {/* Today's Run Command Strip */}
      {leads.length > 0 && (
        <div className="rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[var(--q-surface)] border border-[var(--q-border)]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[var(--q-ink)]">Today&apos;s Run:</span>
            <Button variant="outline" size="xs" onClick={() => onOpenOutreachWithFilter('replied')}>
              <MessageSquareReply className="w-3 h-3 text-[var(--q-ok)]" />
              <span className="tabular-nums">{repliedLeads.length} replies</span>
            </Button>
            <Button variant="outline" size="xs" onClick={() => onOpenOutreachWithFilter('due')}>
              <CalendarClock className="w-3 h-3 text-[var(--q-warn)]" />
              <span className="tabular-nums">{dueFollowUps.length} due</span>
            </Button>
            <Button variant="outline" size="xs" onClick={() => onOpenOutreachWithFilter('ready')}>
              <Send className="w-3 h-3 text-[var(--q-accent)]" />
              <span className="tabular-nums">{unsentReadyLeads.length} ready</span>
            </Button>
            <Button variant="outline" size="xs" onClick={() => onOpenResultsTab('activity')}>
              <Mail className="w-3 h-3 text-[var(--q-muted)]" />
              <span className="tabular-nums">{emailRemaining}/{dailyQuota} quota</span>
            </Button>
          </div>
          <Button variant="secondary" size="xs" onClick={handleSyncNow} disabled={syncingNow}>
            <RefreshCw className={cn('w-3 h-3', syncingNow && 'animate-spin')} />
            <span>{syncingNow ? 'Syncing...' : 'Sync Now'}</span>
          </Button>
        </div>
      )}

      {/* First-Run Welcome Card for brand-new workspaces (0 leads) */}
      {leads.length === 0 ? (
        <Card className="p-6 md:p-8 space-y-6">
          <div className="space-y-1.5 max-w-xl">
            <Badge variant="default" className="text-[10.5px] font-semibold px-2 py-0.5 inline-flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-[var(--q-accent)]" />
              Welcome to Quarry
            </Badge>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--q-ink)]">
              Find your first leads in 3 simple steps
            </h2>
            <p className="text-xs text-[var(--q-muted)]">
              Nothing sends automatically. Start with a small search, find verified emails, and send your first 5 personalized messages when you are ready.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                step: '1',
                title: 'Pick a city & business type',
                desc: 'Search local businesses like dentists, roofers, or cafes on the map.'
              },
              {
                step: '2',
                title: 'Find emails',
                desc: 'Select a few results to verify real websites, emails, and contact links.'
              },
              {
                step: '3',
                title: 'Connect your email & send 5 messages',
                desc: 'Add your sending email in Settings, review each draft, and hit Send.'
              }
            ].map(item => (
              <div
                key={item.step}
                className="rounded-xl border border-[var(--q-border)] bg-[var(--q-surface)]/70 p-4 space-y-1.5"
              >
                <div className="w-6 h-6 rounded-full bg-[var(--q-card)] border border-[var(--q-border-strong)] flex items-center justify-center text-[11px] font-semibold font-mono text-[var(--q-ink)]">
                  {item.step}
                </div>
                <div className="text-xs font-semibold text-[var(--q-ink)] pt-1">
                  {item.title}
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--q-muted)]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button onClick={() => onOpenLeadsStep('discover')} className="px-4 font-semibold">
              <Search className="w-3.5 h-3.5" />
              <span>Find your first leads</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
            {!smtpConfigured && (
              <Button variant="secondary" onClick={onOpenSettings}>
                <Mail className="w-3.5 h-3.5" />
                <span>Connect email</span>
              </Button>
            )}
          </div>
        </Card>
      ) : (
      <>
      {/* 3 PRIMARY METRIC / MISSION CARDS */}
      <div data-tour="today-missions" className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={repliedLeads.length > 0 ? 'success' : 'default'} className="text-[10.5px] font-semibold px-2 py-0.5 inline-flex items-center gap-1.5">
                <span className={cn('w-1.5 h-1.5 rounded-full', repliedLeads.length > 0 ? 'bg-[var(--q-ok)]' : 'bg-[var(--q-border-strong)]')} />
                Step 1 · Priority
              </Badge>
              <MessageSquareReply className="w-4 h-4 text-[var(--q-muted)]" />
            </div>
            <div className="text-4xl font-semibold tabular-nums tracking-tight pt-2 text-[var(--q-ink)]">
              {repliedLeads.length}
            </div>
            <div className="text-[13px] font-semibold text-[var(--q-ink)] pt-0.5">
              Replies to answer
            </div>
            <CardDescription className="line-clamp-2">
              {repliedLeads.length > 0
                ? `${repliedLeads.slice(0, 2).map((l) => l.business_name).join(', ')}${repliedLeads.length > 2 ? ` +${repliedLeads.length - 2} more` : ''}`
                : 'All caught up on replies.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant={repliedLeads.length > 0 ? 'default' : 'secondary'}
              className="w-full"
              onClick={() => onOpenOutreachWithFilter('replied')}
            >
              <span>{repliedLeads.length > 0 ? 'Open Replies' : 'View Replies'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={dueFollowUps.length > 0 ? 'warning' : 'default'} className="text-[10.5px] font-semibold px-2 py-0.5 inline-flex items-center gap-1.5">
                <span className={cn('w-1.5 h-1.5 rounded-full', dueFollowUps.length > 0 ? 'bg-[var(--q-warn)]' : 'bg-[var(--q-border-strong)]')} />
                Step 2 · Follow-ups
              </Badge>
              <CalendarClock className="w-4 h-4 text-[var(--q-muted)]" />
            </div>
            <div className="text-4xl font-semibold tabular-nums tracking-tight pt-2 text-[var(--q-ink)]">
              {dueFollowUps.length}
            </div>
            <div className="text-[13px] font-semibold text-[var(--q-ink)] pt-0.5">
              Follow-ups due
            </div>
            <CardDescription className="line-clamp-2">
              {dueFollowUps.length > 0
                ? dueBreakdownText
                : 'Nothing overdue today.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant={dueFollowUps.length > 0 && repliedLeads.length === 0 ? 'default' : 'secondary'}
              className="w-full"
              onClick={() => onOpenOutreachWithFilter('due')}
            >
              <span>{dueFollowUps.length > 0 ? 'Start Follow-ups' : 'View Due Queue'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <Badge variant="default" className="text-[10.5px] font-semibold px-2 py-0.5 inline-flex items-center gap-1.5 text-[var(--q-body)]">
                <span className={cn('w-1.5 h-1.5 rounded-full', unsentReadyLeads.length > 0 ? 'bg-[var(--q-info)]' : 'bg-[var(--q-border-strong)]')} />
                Step 3 · New leads
              </Badge>
              <span className="text-[11px] font-medium tabular-nums text-[var(--q-muted)]">
                {emailRemaining} left
              </span>
            </div>
            <div className="text-4xl font-semibold tabular-nums tracking-tight pt-2 text-[var(--q-ink)]">
              {unsentReadyLeads.length}
            </div>
            <div className="text-[13px] font-semibold text-[var(--q-ink)] pt-0.5">
              Find new leads
            </div>
            <div className="pt-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--q-muted)]">Daily quota</span>
                <span className="font-medium tabular-nums text-[var(--q-ink)]">
                  {emailSentToday} / {dailyQuota}
                </span>
              </div>
              <Progress
                value={emailSentToday}
                max={Math.max(1, dailyQuota)}
                indicatorClassName={emailSentToday >= dailyQuota ? 'bg-[var(--q-warn)]' : 'bg-[var(--q-accent)]'}
              />
              {quotaResetLabel && (
                <div className="text-[10px] text-[var(--q-muted)]">{quotaResetLabel}</div>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {unsentReadyLeads.length > 0 ? (
              <Button
                variant={repliedLeads.length === 0 && dueFollowUps.length === 0 ? 'default' : 'secondary'}
                className="w-full"
                onClick={() => onOpenOutreachWithFilter('ready')}
              >
                <span>Open Outreach</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            ) : (
              <Button className="w-full" onClick={() => onOpenLeadsStep('discover')}>
                <Search className="w-3.5 h-3.5" />
                <span>Find new leads</span>
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      {/* PIPELINE SUMMARY */}
      <div data-tour="today-stepper" className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            num: '1',
            title: 'Leads saved',
            value: leads.length.toLocaleString(),
            icon: Users,
            onClick: () => onOpenLeadsStep(leads.length > 0 ? 'prospects' : 'discover')
          },
          {
            num: '2',
            title: 'Contacted',
            value: contactedCount.toLocaleString(),
            icon: Send,
            onClick: () => onOpenOutreachWithFilter('ready')
          },
          {
            num: '3',
            title: 'Sent today',
            value: `${todaySentCount} · ${wonCount} won`,
            icon: TrendingUp,
            onClick: () => onOpenResultsTab('activity')
          }
        ].map((step) => {
          const Icon = step.icon;
          return (
            <button
              key={step.num}
              type="button"
              onClick={step.onClick}
              className="rounded-xl border border-[var(--q-border)] bg-[var(--q-card)] px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors hover:border-[var(--q-border-strong)] hover:bg-[var(--q-hover)] cursor-pointer shadow-[var(--q-card-shadow)]"
            >
              <div>
                <div className="text-[11px] font-medium text-[var(--q-muted)]">{step.title}</div>
                <div className="text-base font-semibold font-mono tabular-nums text-[var(--q-ink)] mt-0.5">{step.value}</div>
              </div>
              <Icon className="w-4 h-4 text-[var(--q-muted)] shrink-0" />
            </button>
          );
        })}
      </div>

      {/* BOTTOM ROW: HOT OPENS + EMAIL HEALTH */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="inline-flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-orange-500" />
              <span>Hot preview opens</span>
            </CardTitle>
            <Badge variant="warning">{hotOpens.length} warm</Badge>
          </CardHeader>
          <CardContent>
            {hotOpens.length > 0 ? (
              <div className="divide-y divide-[var(--q-border)]">
                {hotOpens.map((lead) => {
                  const opens = Number(lead.preview_opens) || 0;
                  const isHot = opens >= 2;
                  const digits = String(lead.phone || '').replace(/\D/g, '');
                  return (
                    <div
                      key={lead.id}
                      onClick={() => onInspectLead(lead)}
                      className="w-full text-left py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--q-hover)]/60 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-semibold shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-body)]">
                          {initials(lead.business_name)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium truncate text-[var(--q-ink)]">
                            {lead.business_name}
                          </div>
                          <div className="text-[11px] truncate text-[var(--q-muted)] tabular-nums">
                            {lead.city || 'Local'} · {lead.rating}★
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {digits.length >= 7 && (
                          <>
                            <a
                              href={`https://wa.me/${digits}`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Open WhatsApp"
                              className="w-7 h-7 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] hover:bg-[var(--q-surface)] flex items-center justify-center text-[var(--q-ok)]"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </a>
                            <a
                              href={`tel:${lead.phone}`}
                              onClick={(e) => e.stopPropagation()}
                              title="Call lead"
                              className="w-7 h-7 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] hover:bg-[var(--q-surface)] flex items-center justify-center text-[var(--q-ink)]"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          </>
                        )}
                        <Badge
                          variant={isHot ? 'warning' : 'success'}
                          className="text-[10.5px] px-2 py-0.5 shrink-0 inline-flex items-center gap-1.5 tabular-nums font-semibold"
                        >
                          <span className={cn('w-1.5 h-1.5 rounded-full', isHot ? 'bg-[var(--q-warn)]' : 'bg-[var(--q-ok)]')} />
                          <span>{opens}x opens</span>
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[var(--q-muted)] py-2">
                Leads appear here as soon as they open your preview link.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="flex-row items-start justify-between space-y-0 pb-2">
            <div>
              <CardTitle>Outreach &amp; email health</CardTitle>
              <CardDescription className="mt-0.5">Last 7 days outbound volume</CardDescription>
            </div>
            <Button variant="ghost" size="xs" onClick={() => onOpenResultsTab('activity')}>
              <span>History</span>
              <ArrowRight className="w-3 h-3" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative px-3" onMouseLeave={() => setHoveredDayIdx(null)}>
              <div className="relative h-[96px] w-full">
                {hoveredDayIdx !== null && last7DaysPath.pts[hoveredDayIdx] && (() => {
                  const p = last7DaysPath.pts[hoveredDayIdx];
                  return (
                    <div
                      className="pointer-events-none absolute -top-2 z-20 px-2 py-1 rounded-md text-[11px] font-medium shadow-md border border-[var(--q-border-strong)] bg-[var(--q-card)] text-[var(--q-ink)] whitespace-nowrap tabular-nums"
                      style={{
                        left: `${p.x}%`,
                        transform:
                          hoveredDayIdx === 0
                            ? 'translate(0, -100%)'
                            : hoveredDayIdx === last7DaysPath.pts.length - 1
                              ? 'translate(-100%, -100%)'
                              : 'translate(-50%, -100%)'
                      }}
                    >
                      <span className="text-[var(--q-muted)]">{p.label}:</span>{' '}
                      <span className="font-semibold text-[var(--q-accent)]">{p.value}</span> contacted
                    </div>
                  );
                })()}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="block w-full h-full"
                >
                  <defs>
                    <linearGradient id="quarryAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--q-accent)" stopOpacity="0.18" />
                      <stop offset="100%" stopColor="var(--q-accent)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={last7DaysPath.area} fill="url(#quarryAreaGrad)" />
                  <path
                    d={last7DaysPath.line}
                    fill="none"
                    stroke="var(--q-accent)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {/* Crisp HTML dots + hover hit zones aligned exactly to % coordinates */}
                {last7DaysPath.pts.map((pt, idx) => {
                  const isHovered = hoveredDayIdx === idx;
                  const isPeak = pt.x === last7DaysPath.peak?.x && pt.y === last7DaysPath.peak?.y;
                  const isLast = idx === last7DaysPath.pts.length - 1;
                  return (
                    <div
                      key={pt.key}
                      onMouseEnter={() => setHoveredDayIdx(idx)}
                      className="absolute inset-y-0 cursor-pointer"
                      style={{
                        left: `${pt.x}%`,
                        width: `${100 / 6}%`,
                        transform: 'translateX(-50%)'
                      }}
                    >
                      {isHovered && (
                        <div className="pointer-events-none absolute inset-y-1 left-1/2 -translate-x-1/2 border-l border-dashed border-[var(--q-accent)]/40" />
                      )}
                      {(isHovered || isPeak || isLast) && (
                        <div
                          className={cn(
                            'pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform',
                            isHovered
                              ? 'w-2.5 h-2.5 bg-[var(--q-accent)] ring-2 ring-[var(--q-card)] scale-110'
                              : isLast
                                ? 'w-2 h-2 bg-[var(--q-accent)]'
                                : 'w-2 h-2 bg-[var(--q-card)] border-2 border-[var(--q-accent)]'
                          )}
                          style={{ top: `${pt.y}%` }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="relative flex items-center justify-between pt-2 text-[10px] text-[var(--q-muted)] tabular-nums">
                {last7DaysPath.pts.map((pt, idx) => (
                  <span
                    key={pt.key}
                    onMouseEnter={() => setHoveredDayIdx(idx)}
                    className={cn(
                      'cursor-pointer transition-colors',
                      hoveredDayIdx === idx ? 'text-[var(--q-accent)] font-semibold' : undefined
                    )}
                  >
                    {pt.label}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)]">
                <div className="text-[11px] text-[var(--q-muted)]">Sent today</div>
                <div className="text-xl font-semibold tabular-nums mt-0.5 text-[var(--q-ink)]">
                  {todaySentCount}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)]">
                <div className="text-[11px] text-[var(--q-muted)]">Delivered</div>
                <div className="text-xl font-semibold tabular-nums mt-0.5 text-[var(--q-ok)]">
                  {resendSnap?.resend ? resendSnap.resend.counts.delivered : '-'}
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[var(--q-border)] bg-[var(--q-surface)]">
                <div className="text-[11px] text-[var(--q-muted)]">Bounced</div>
                <div className="text-xl font-semibold tabular-nums mt-0.5 text-[var(--q-danger)]">
                  {resendSnap?.resend ? resendSnap.resend.counts.bounced : '-'}
                </div>
              </div>
            </div>
            {configuredProviders.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {configuredProviders.map((p) => (
                  <Badge key={p.id} variant="default" className="tabular-nums text-[10px] font-medium text-[var(--q-muted)]">
                    {p.label} {p.used}/{p.limit}
                  </Badge>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      </>
      )}
    </div>
  );
}
