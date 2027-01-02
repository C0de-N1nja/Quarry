'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BusinessItem } from '@/types/quarry';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { hasFlag } from '@/constants/dispositions';
import { isFollowUpDue } from '@/constants/crmStatus';
import { hasValidPreviewUrl, getFollowUpTemplateKind, isWithinSendCooldown, cleanEmailAddress, getEmailDefectReason } from '@/constants/sendGuards';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  X
} from 'lucide-react';

export type EmailProviderChoice = string;

interface ProviderStatusItem {
  id: string;
  label: string;
  configured: boolean;
  used: number;
  limit: number;
  remaining: number;
  isCustom?: boolean;
}

interface BulkEmailLaunchModalProps {
  isOpen: boolean;
  onClose: () => void;
  queueLeads: BusinessItem[];
  selectedLeads: BusinessItem[];
  smtpReady: boolean;
  sendMode?: 'initial' | 'followup';
  onConfirmSend: (
    targets: BusinessItem[],
    options: { delayMs: number; mode: 'batch' | 'selected'; provider: EmailProviderChoice; allowMissingPreview: boolean; strictVerified?: boolean; autoGenerateLinks?: boolean }
  ) => void;
  onGenerateMissingLinks?: (missing: BusinessItem[]) => Promise<void> | void;
  isGeneratingLinks?: boolean;
  linkProgress?: { completed: number; total: number } | null;
}

function hasUniquePreviewUrl(lead: BusinessItem): boolean {
  return hasValidPreviewUrl(lead);
}

interface QuotaInfo {
  used: number;
  limit: number;
  remaining: number;
  resetAtUtc: string;
  minutesUntilReset: number;
}

const PACING_OPTIONS = [
  { id: 'fast', label: 'Fast', sub: '0.3s / email', delayMs: 300 },
  { id: 'safe', label: 'Safe', sub: '1s / email (Rec)', delayMs: 1000 },
  { id: 'careful', label: 'Careful', sub: '3s / email', delayMs: 3000 }
] as const;

function classifyLeadEmail(
  lead: BusinessItem,
  sendMode: 'initial' | 'followup' = 'initial',
  seenEmails?: Set<string>
): 'ready' | 'bounced_or_dnc' | 'already_emailed' | 'cooldown' | 'duplicate_email' | 'invalid_email' {
  const st = String(lead.status || '').toLowerCase();
  if (
    lead.opted_out ||
    hasFlag(lead.tags, 'email_bounced') ||
    hasFlag(lead.tags, 'do_not_contact') ||
    hasFlag(lead.tags, 'not_interested') ||
    hasFlag(lead.tags, 'off_niche') ||
    ['replied', 'negotiating', 'won', 'closed', 'lost', 'archived'].includes(st)
  ) {
    return 'bounced_or_dnc';
  }
  if (isWithinSendCooldown(lead, 20)) {
    return 'cooldown';
  }
  if (sendMode === 'followup') {
    const step = Number(lead.sequence_step || 0);
    if ((st !== 'messaged' && st !== 'contacted' && st !== 'follow_up') || step >= 3 || !isFollowUpDue(lead)) {
      return 'already_emailed';
    }
  } else {
    const alreadySent = Boolean(lead.contacted_at) && lead.last_contact_channel === 'email';
    if (alreadySent) return 'already_emailed';
  }

  if (getEmailDefectReason(lead.email)) return 'invalid_email';
  const email = cleanEmailAddress(lead.email).toLowerCase();
  if (seenEmails) {
    if (seenEmails.has(email)) return 'duplicate_email';
    seenEmails.add(email);
  }
  return 'ready';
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

function formatDuration(count: number, delayMs: number): string {
  if (count <= 1) return 'Instant';
  const totalSec = Math.round(((count - 1) * (delayMs + 250)) / 1000);
  if (totalSec < 60) return `~${totalSec}s`;
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return s > 0 ? `~${m}m ${s}s` : `~${m}m`;
}

export function BulkEmailLaunchModal({
  isOpen,
  onClose,
  queueLeads,
  selectedLeads,
  smtpReady,
  sendMode = 'initial',
  onConfirmSend,
  onGenerateMissingLinks,
  isGeneratingLinks = false,
  linkProgress = null
}: BulkEmailLaunchModalProps) {
  const [loadingQuota, setLoadingQuota] = useState(false);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [providers, setProviders] = useState<ProviderStatusItem[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<EmailProviderChoice>('auto');
  const [mode, setMode] = useState<'batch' | 'selected'>('batch');
  const [batchSize, setBatchSize] = useState<number>(25);
  const [selectedLimit, setSelectedLimit] = useState<number | null>(null);
  const [pacingDelayMs, setPacingDelayMs] = useState<number>(1000);
  const [overrideQuota, setOverrideQuota] = useState(false);
  const [allowMissingPreview, setAllowMissingPreview] = useState(false);
  const [onlyWithPreview, setOnlyWithPreview] = useState(false);
  const [strictVerified, setStrictVerified] = useState(false);

  const hasSelection = selectedLeads.length > 0;

  const summarizePool = (pool: BusinessItem[]) => {
    const ready: BusinessItem[] = [];
    const seen = new Set<string>();
    let alreadyEmailed = 0;
    let bouncedOrDnc = 0;
    let cooldown = 0;
    let duplicateEmail = 0;
    let invalidEmail = 0;
    for (const l of pool) {
      const cat = classifyLeadEmail(l, sendMode, seen);
      if (cat === 'ready') ready.push(l);
      else if (cat === 'already_emailed') alreadyEmailed++;
      else if (cat === 'bounced_or_dnc') bouncedOrDnc++;
      else if (cat === 'cooldown') cooldown++;
      else if (cat === 'duplicate_email') duplicateEmail++;
      else invalidEmail++;
    }
    return { ready, alreadyEmailed, bouncedOrDnc, cooldown, duplicateEmail, invalidEmail };
  };

  // Analyze candidate pool for transparent pre-flight summary
  const queueBreakdown = useMemo(() => summarizePool(queueLeads), [queueLeads, sendMode]);
  const selectedBreakdown = useMemo(() => summarizePool(selectedLeads), [selectedLeads, sendMode]);

  useEffect(() => {
    if (!isOpen) return;
    setOverrideQuota(false);
    setAllowMissingPreview(false);
    setOnlyWithPreview(false);
    setSelectedLimit(null);
    setMode(selectedLeads.length > 0 ? 'selected' : 'batch');
    setLoadingQuota(true);

    // Silent background bounce sync (throttled to every 15m) so dead emails stay filtered out
    try {
      const lastBounce = Number(localStorage.getItem('quarry_last_bounce_sync') || 0);
      if (Date.now() - lastBounce > 15 * 60 * 1000) {
        localStorage.setItem('quarry_last_bounce_sync', String(Date.now()));
        fetch('/api/templates/sync-bounces', { method: 'POST' }).catch(() => {});
      }
    } catch {}

    let cancelled = false;
    fetch('/api/templates/email-providers', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled) return;
        const list: ProviderStatusItem[] = Array.isArray(data?.providers) ? data.providers : [];
        setProviders(list);
        const q: QuotaInfo | null = data?.combined || null;
        setQuota(q);

        const maxEligible = queueBreakdown.ready.length;
        if (q && smtpReady) {
          const suggested = q.remaining > 0 ? Math.min(25, q.remaining, maxEligible) : Math.min(10, maxEligible);
          setBatchSize(Math.max(1, suggested || 1));
        } else {
          setBatchSize(Math.max(1, Math.min(25, maxEligible || 1)));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingQuota(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedLeads.length, queueBreakdown.ready.length, smtpReady]);

  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeBreakdown = mode === 'selected' ? selectedBreakdown : queueBreakdown;
  const readyPool = onlyWithPreview ? activeBreakdown.ready.filter(hasUniquePreviewUrl) : activeBreakdown.ready;
  const withPreviewInReady = activeBreakdown.ready.filter(hasUniquePreviewUrl);
  const maxReady = readyPool.length;
  const safeBatchSize = Math.max(0, Math.min(maxReady, Number.isFinite(batchSize) ? batchSize : 0));
  const targets = mode === 'selected'
    ? (selectedLimit !== null ? readyPool.slice(0, Math.max(0, selectedLimit)) : readyPool)
    : readyPool.slice(0, safeBatchSize);

  const missingPreviewTargets = targets.filter(t => !hasUniquePreviewUrl(t));
  const missingPreviewCount = missingPreviewTargets.length;
  const blockedByMissingLinks = missingPreviewCount > 0 && !allowMissingPreview;

  const activeProviderObj = selectedProvider === 'auto'
    ? null
    : providers.find(p => p.id === selectedProvider) || null;
  const effectiveQuota: QuotaInfo | null = activeProviderObj && quota
    ? {
        used: activeProviderObj.used,
        limit: activeProviderObj.limit,
        remaining: activeProviderObj.remaining,
        resetAtUtc: quota.resetAtUtc,
        minutesUntilReset: quota.minutesUntilReset
      }
    : quota;

  const remainingQuota = effectiveQuota?.remaining ?? null;
  const quotaExceeded = Boolean(
    smtpReady &&
    !overrideQuota &&
    remainingQuota !== null &&
    targets.length > remainingQuota
  );
  const quotaZero = Boolean(smtpReady && !overrideQuota && remainingQuota === 0);
  const resetLabel = formatResetCountdown(effectiveQuota?.resetAtUtc);

  const willAutoGenerate = missingPreviewCount > 0 && !allowMissingPreview && Boolean(onGenerateMissingLinks);
  const canSubmit = targets.length > 0 && !quotaExceeded && !quotaZero && (!blockedByMissingLinks || willAutoGenerate) && !isGeneratingLinks;
  const presetValues = [
    { label: '10', value: Math.min(10, queueBreakdown.ready.length) },
    { label: '25', value: Math.min(25, queueBreakdown.ready.length) },
    { label: '50', value: Math.min(50, queueBreakdown.ready.length) },
    ...(remainingQuota !== null && remainingQuota > 0
      ? [{ label: `Quota left (${remainingQuota})`, value: Math.min(remainingQuota, queueBreakdown.ready.length) }]
      : []),
    { label: `All (${queueBreakdown.ready.length})`, value: queueBreakdown.ready.length }
  ].filter((p, idx, arr) => p.value > 0 && arr.findIndex(x => x.label === p.label) === idx);

  const handleConfirm = () => {
    if (!canSubmit) return;
    onConfirmSend(targets, {
      delayMs: pacingDelayMs,
      mode,
      provider: selectedProvider,
      allowMissingPreview,
      strictVerified,
      autoGenerateLinks: willAutoGenerate
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[1400] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <Card
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl shadow-2xl overflow-hidden border-[var(--q-border-strong)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between gap-3 bg-[var(--q-card)] border-b border-[var(--q-border)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--q-surface)] text-[var(--q-ink)] border border-[var(--q-border)]">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold tracking-tight text-[var(--q-ink)]">
                {sendMode === 'followup'
                  ? (smtpReady ? 'Launch Bulk Follow-Up Emails' : 'Preview Bulk Follow-Ups (Dry Run)')
                  : (smtpReady ? 'Launch Bulk Email Batch' : 'Preview Bulk Email (Dry Run)')}
              </h2>
              <p className="text-[11px] text-[var(--q-muted)]">
                {sendMode === 'followup'
                  ? 'Sends Msg 2 / Msg 3 / Hot-Open follow-up copy (never Msg 1) and stops after Msg 3.'
                  : 'Pick exactly how many emails to send and review before firing.'}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close bulk email dialog" className="h-7 w-7 shrink-0">
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Step 1: Unique Preview Links Check */}
          {activeBreakdown.ready.length > 0 && (() => {
            const totalPoolMissing = activeBreakdown.ready.filter(l => !hasUniquePreviewUrl(l));
            const totalPoolReady = activeBreakdown.ready.length - totalPoolMissing.length;
            const generateTargets = missingPreviewCount > 0 ? missingPreviewTargets : totalPoolMissing;
            const showingMissing = missingPreviewCount > 0;
            const progressLabel = linkProgress && linkProgress.total > 0
              ? `Generating ${linkProgress.completed}/${linkProgress.total}...`
              : 'Generating links...';
            return showingMissing ? (
              <div className="rounded-xl p-3.5 space-y-2.5 bg-[var(--q-danger-soft)] border border-[var(--q-danger-border)]">
                <div className="flex items-start gap-2.5 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--q-danger)]" />
                  <div className="space-y-1 min-w-0">
                    <div className="font-bold text-[13px] text-[var(--q-danger)]">
                      Step 1: {missingPreviewCount} of {targets.length} lead{targets.length === 1 ? '' : 's'} have NO unique preview link!
                    </div>
                    <p className="text-[11px] leading-snug text-[var(--q-ink)]">
                      {totalPoolReady > 0
                        ? `${totalPoolReady} ready with unique links · ${totalPoolMissing.length} missing in this ${mode === 'selected' ? 'selection' : 'queue'}. `
                        : `None of the leads in this ${mode === 'selected' ? 'selection' : 'batch'} have unique links yet. `}
                      Generate them right here, or click the main button below to auto-generate and send in one step.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  {onGenerateMissingLinks && (
                    <Button
                      size="sm"
                      disabled={isGeneratingLinks}
                      onClick={() => onGenerateMissingLinks(generateTargets)}
                      className="text-[11px] font-semibold"
                    >
                      {isGeneratingLinks && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {isGeneratingLinks
                          ? progressLabel
                          : `Generate ${generateTargets.length} Unique Link${generateTargets.length === 1 ? '' : 's'}`}
                      </span>
                    </Button>
                  )}
                  {withPreviewInReady.length > 0 && !onlyWithPreview && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isGeneratingLinks}
                      onClick={() => setOnlyWithPreview(true)}
                      className="text-[11px] font-semibold"
                    >
                      Only send {withPreviewInReady.length} with links
                    </Button>
                  )}
                </div>
                {isGeneratingLinks && linkProgress && linkProgress.total > 0 && (
                  <div className="pl-6">
                    <Progress value={linkProgress.completed} max={Math.max(1, linkProgress.total)} />
                  </div>
                )}
                <label className="pl-6 flex items-center gap-1.5 text-[11px] font-medium cursor-pointer text-[var(--q-ink)]">
                  <input
                    type="checkbox"
                    checked={allowMissingPreview}
                    onChange={(e) => setAllowMissingPreview(e.target.checked)}
                    className="rounded accent-[var(--q-ink)]"
                  />
                  <span>I understand {missingPreviewCount} lead{missingPreviewCount === 1 ? '' : 's'} will send WITHOUT a unique preview link</span>
                </label>
              </div>
            ) : (
              <div className="rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-[var(--q-surface)]/70 border border-[var(--q-border)]">
                <span className="inline-flex items-center gap-2 font-medium text-[var(--q-ink)]">
                  <span className="w-2 h-2 rounded-full bg-[var(--q-ok)] shrink-0" />
                  <span>
                    Step 1 Ready: All {targets.length} lead{targets.length === 1 ? '' : 's'} have unique preview links
                  </span>
                </span>
                {onlyWithPreview && (
                  <button
                    type="button"
                    onClick={() => setOnlyWithPreview(false)}
                    className="text-[11px] underline font-medium cursor-pointer text-[var(--q-muted)]"
                  >
                    Show all ({activeBreakdown.ready.length})
                  </button>
                )}
              </div>
            );
          })()}

          {/* 1-Click Email Provider Switcher */}
          {providers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--q-ink)]">
                Email Provider
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => { setSelectedProvider('auto'); setSelectedLimit(null); }}
                  className={cn(
                    'rounded-lg p-2.5 text-left transition-colors border cursor-pointer',
                    selectedProvider === 'auto'
                      ? 'bg-[var(--q-card)] border-[var(--q-ink)] shadow-xs'
                      : 'bg-[var(--q-surface)]/60 border-[var(--q-border)] hover:bg-[var(--q-surface)]'
                  )}
                >
                  <div className="text-xs font-semibold flex items-center justify-between gap-1 text-[var(--q-ink)]">
                    <span>Auto</span>
                    {selectedProvider === 'auto' && <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />}
                  </div>
                  <div className="text-[10.5px] text-[var(--q-muted)] tabular-nums mt-0.5">
                    {quota ? `${quota.remaining} left total` : 'Use both'}
                  </div>
                </button>
                {providers.map(p => {
                  const active = selectedProvider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!p.configured}
                      onClick={() => { if (p.configured) { setSelectedProvider(p.id); setSelectedLimit(null); } }}
                      className={cn(
                        'rounded-lg p-2.5 text-left transition-colors border cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                        active
                          ? 'bg-[var(--q-card)] border-[var(--q-ink)] shadow-xs'
                          : 'bg-[var(--q-surface)]/60 border-[var(--q-border)] hover:bg-[var(--q-surface)]'
                      )}
                    >
                      <div className="text-xs font-semibold flex items-center justify-between gap-1 text-[var(--q-ink)]">
                        <span>{p.label}</span>
                        {active && <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />}
                      </div>
                      <div className="text-[10.5px] text-[var(--q-muted)] tabular-nums mt-0.5">
                        {p.configured ? `${p.remaining}/${p.limit} left` : 'Add keys in .env'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Daily Quota Meter */}
          <div
            className={cn(
              'rounded-xl p-3 space-y-2 border',
              quotaZero
                ? 'bg-[var(--q-warn-soft)] border-[var(--q-warn-border)]'
                : 'bg-[var(--q-surface)] border-[var(--q-border)]'
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium inline-flex items-center gap-1.5 text-[var(--q-ink)]">
                {loadingQuota ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--q-muted)]" />
                ) : quotaZero ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--q-warn)]" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                )}
                <span>
                  {selectedProvider === 'auto'
                    ? 'Combined Daily Quota (UTC)'
                    : `${activeProviderObj?.label || selectedProvider} Quota (UTC)`}
                </span>
              </span>
              {effectiveQuota ? (
                <span className="font-mono font-semibold text-[11px] tabular-nums text-[var(--q-ink)]">
                  {effectiveQuota.used} / {effectiveQuota.limit} used
                  <span className={cn('ml-1.5 font-normal', effectiveQuota.remaining === 0 ? 'text-[var(--q-danger)]' : 'text-[var(--q-muted)]')}>
                    ({effectiveQuota.remaining} left)
                  </span>
                </span>
              ) : (
                <span className="text-[11px] text-[var(--q-muted)]">Checking...</span>
              )}
            </div>
            {effectiveQuota && (
              <Progress
                value={effectiveQuota.used}
                max={Math.max(1, effectiveQuota.limit)}
                className="h-1.5"
                indicatorClassName={effectiveQuota.remaining === 0 ? 'bg-amber-500' : 'bg-[var(--q-ink)]'}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--q-muted)]">
                {resetLabel || 'Resets daily at 00:00 UTC'}
              </span>
              {quotaZero && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[var(--q-ink)]">
                  <input
                    type="checkbox"
                    checked={overrideQuota}
                    onChange={(e) => setOverrideQuota(e.target.checked)}
                    className="rounded accent-[var(--q-ink)]"
                  />
                  <span>Override quota limit</span>
                </label>
              )}
            </div>
          </div>

          {/* Mode Toggle: Next N Ready vs Selected Leads */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--q-surface)] border border-[var(--q-border)]">
            <button
              type="button"
              onClick={() => setMode('batch')}
              className={cn(
                'h-8 rounded-lg text-xs font-semibold transition-colors border cursor-pointer',
                mode === 'batch'
                  ? 'bg-[var(--q-card)] text-[var(--q-ink)] border-[var(--q-border)] shadow-xs'
                  : 'bg-transparent text-[var(--q-muted)] border-transparent hover:text-[var(--q-ink)]'
              )}
            >
              Next N ready ({queueBreakdown.ready.length})
            </button>
            <button
              type="button"
              disabled={!hasSelection}
              onClick={() => hasSelection && setMode('selected')}
              className={cn(
                'h-8 rounded-lg text-xs font-semibold transition-colors border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                mode === 'selected'
                  ? 'bg-[var(--q-card)] text-[var(--q-ink)] border-[var(--q-border)] shadow-xs'
                  : 'bg-transparent text-[var(--q-muted)] border-transparent hover:text-[var(--q-ink)]'
              )}
            >
              Selected leads ({selectedLeads.length})
            </button>
          </div>

          {/* Batch Size Controls */}
          {mode === 'batch' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--q-ink)]">How many emails to send?</span>
                <span className="text-[11px] text-[var(--q-muted)]">
                  {queueBreakdown.ready.length} eligible in queue
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {presetValues.map(p => {
                  const active = safeBatchSize === p.value;
                  return (
                    <Button
                      key={p.label}
                      variant={active ? 'default' : 'secondary'}
                      size="xs"
                      onClick={() => setBatchSize(p.value)}
                    >
                      {p.label}
                    </Button>
                  );
                })}
                <Input
                  type="number"
                  min={1}
                  max={Math.max(1, queueBreakdown.ready.length)}
                  value={batchSize}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) setBatchSize(Math.max(1, Math.min(Math.max(1, queueBreakdown.ready.length), v)));
                    else setBatchSize(0);
                  }}
                  aria-label="Custom batch size"
                  className="h-7 w-20 font-mono"
                  placeholder="Custom"
                />
              </div>
            </div>
          )}

          {/* Pacing Selector */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--q-ink)]">Sending Pacing</span>
              <span className="text-[11px] inline-flex items-center gap-1 text-[var(--q-muted)]">
                <Clock className="w-3 h-3" />
                <span>Est. {formatDuration(targets.length, pacingDelayMs)}</span>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {PACING_OPTIONS.map(opt => {
                const active = pacingDelayMs === opt.delayMs;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPacingDelayMs(opt.delayMs)}
                    className={cn(
                      'rounded-lg p-2.5 text-left transition-colors border cursor-pointer',
                      active
                        ? 'bg-[var(--q-card)] border-[var(--q-ink)] shadow-xs'
                        : 'bg-[var(--q-surface)]/60 border-[var(--q-border)] hover:bg-[var(--q-surface)]'
                    )}
                  >
                    <div className="text-xs font-semibold flex items-center justify-between gap-1 text-[var(--q-ink)]">
                      <span>{opt.label}</span>
                      {active && <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />}
                    </div>
                    <div className="text-[10.5px] text-[var(--q-muted)] mt-0.5">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pre-Flight Breakdown */}
          <div className="rounded-xl p-3 space-y-2 bg-[var(--q-surface)] border border-[var(--q-border)]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold inline-flex items-center gap-1.5 text-[var(--q-ink)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                <span>
                  Ready to send: {targets.length}
                  {mode === 'selected' && selectedLimit !== null && selectedLimit < selectedBreakdown.ready.length
                    ? ` (of ${selectedBreakdown.ready.length} selected)`
                    : ''}
                </span>
              </span>
              <span className="text-[11px] text-[var(--q-muted)]">
                Auto-skipped: {activeBreakdown.alreadyEmailed} {sendMode === 'followup' ? 'not due/done' : 'sent'} · {activeBreakdown.bouncedOrDnc} bounced/DNC
                {activeBreakdown.duplicateEmail > 0 ? ` · ${activeBreakdown.duplicateEmail} dup` : ''}
                {activeBreakdown.cooldown > 0 ? ` · ${activeBreakdown.cooldown} <20h` : ''}
                {' · '}
                {activeBreakdown.invalidEmail} invalid
              </span>
            </div>

            {activeBreakdown.invalidEmail > 0 && (() => {
              const invalidItems = (mode === 'selected' ? selectedLeads : queueLeads)
                .map(l => ({ lead: l, reason: getEmailDefectReason(l.email) }))
                .filter((x): x is { lead: BusinessItem; reason: string } => Boolean(x.reason))
                .slice(0, 5);
              if (invalidItems.length === 0) return null;
              return (
                <div className="text-[11px] px-2.5 py-2 rounded-lg space-y-1 bg-[var(--q-danger-soft)] border border-[var(--q-danger-border)] text-[var(--q-danger)]">
                  <div className="font-semibold">Skipped defective email(s):</div>
                  {invalidItems.map(({ lead, reason }) => (
                    <div key={lead.id} className="truncate font-mono text-[10px]">
                      {lead.business_name} ({lead.email || 'none'}): {reason}
                    </div>
                  ))}
                  {activeBreakdown.invalidEmail > invalidItems.length && (
                    <div className="text-[10px] opacity-80">+{activeBreakdown.invalidEmail - invalidItems.length} more defective email(s)</div>
                  )}
                </div>
              );
            })()}

            <label className="flex items-center gap-2 text-[11px] font-medium text-[var(--q-ink)] cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={strictVerified}
                onChange={(e) => setStrictVerified(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-[var(--q-ink)] cursor-pointer"
              />
              <span>Verified emails only (skip risky / catch-all before sending)</span>
            </label>

            {sendMode === 'followup' && targets.length > 0 && (() => {
              let opened = 0;
              let msg2 = 0;
              let msg3 = 0;
              for (const t of targets) {
                const k = getFollowUpTemplateKind(t);
                if (k === 'opened') opened++;
                else if (k === 'followup_3') msg3++;
                else msg2++;
              }
              return (
                <div className="text-[11px] font-medium px-2.5 py-1.5 rounded-lg flex flex-wrap items-center gap-2 bg-[var(--q-card)] border border-[var(--q-border)] text-[var(--q-muted)] tabular-nums">
                  <span className="font-semibold text-[var(--q-ink)]">Template routing:</span>
                  <span><strong className="font-semibold text-[var(--q-ink)]">{opened}</strong> Hot-Open</span>
                  <span className="text-[var(--q-border-strong)]">·</span>
                  <span><strong className="font-semibold text-[var(--q-ink)]">{msg2}</strong> Msg 2</span>
                  <span className="text-[var(--q-border-strong)]">·</span>
                  <span><strong className="font-semibold text-[var(--q-ink)]">{msg3}</strong> Msg 3 (final)</span>
                </div>
              );
            })()}

            {targets.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-[var(--q-border)]">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--q-muted)]">
                  First recipients
                </div>
                {targets.slice(0, 3).map(t => {
                  const stepKind = sendMode === 'followup' ? getFollowUpTemplateKind(t) : null;
                  return (
                    <div key={t.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium truncate inline-flex items-center gap-1.5 min-w-0 text-[var(--q-ink)]">
                        <span className="truncate">{t.business_name}</span>
                        {stepKind && (
                          <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9px] font-semibold uppercase tracking-wide text-[var(--q-muted)]">
                            {stepKind === 'opened' && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                            {stepKind === 'opened' ? 'Hot Open' : stepKind === 'followup_3' ? 'Msg 3' : 'Msg 2'}
                          </span>
                        )}
                        {!hasUniquePreviewUrl(t) && (
                          <Badge variant="destructive" className="shrink-0 px-1.5 py-0 text-[9px] font-bold uppercase">
                            No link
                          </Badge>
                        )}
                      </span>
                      <span className="font-mono truncate shrink-0 max-w-[44%] text-[var(--q-muted)]">
                        {cleanEmailAddress(t.email)}
                      </span>
                    </div>
                  );
                })}
                {targets.length > 3 && (
                  <div className="text-[10px] text-[var(--q-muted)]">
                    + {targets.length - 3} more verified recipient{targets.length - 3 === 1 ? '' : 's'}
                  </div>
                )}
              </div>
            )}

            {quotaExceeded && !quotaZero && remainingQuota !== null && (
              <div className="pt-2 border-t border-[var(--q-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--q-ink)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                  <span>Batch ({targets.length}) exceeds remaining quota ({remainingQuota}).</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const limit = Math.max(1, remainingQuota);
                    if (mode === 'selected') {
                      setSelectedLimit(limit);
                    } else {
                      setBatchSize(limit);
                    }
                  }}
                  className="font-medium underline underline-offset-2 shrink-0 hover:opacity-75 cursor-pointer text-[var(--q-ink)]"
                >
                  Clamp to {remainingQuota}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-end gap-2 bg-[var(--q-surface)] border-t border-[var(--q-border)]">
          {quotaExceeded && !quotaZero && remainingQuota !== null && (
            <Button
              variant="outline"
              size="default"
              onClick={() => {
                const limit = Math.max(1, remainingQuota);
                if (mode === 'selected') {
                  setSelectedLimit(limit);
                } else {
                  setBatchSize(limit);
                }
              }}
              className="mr-auto font-medium gap-1.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              Trim to {remainingQuota}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!canSubmit} onClick={handleConfirm} className="px-4 font-semibold">
            <Send className="w-3.5 h-3.5" />
            <span>
              {willAutoGenerate
                ? `Generate ${missingPreviewCount} Link${missingPreviewCount === 1 ? '' : 's'} & ${smtpReady ? 'Send' : 'Preview'} ${targets.length}`
                : blockedByMissingLinks
                  ? `Generate Links First (${missingPreviewCount} missing)`
                  : smtpReady
                    ? `Send ${targets.length} Email${targets.length === 1 ? '' : 's'} Now`
                    : `Preview ${targets.length} Email${targets.length === 1 ? '' : 's'}`}
            </span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
