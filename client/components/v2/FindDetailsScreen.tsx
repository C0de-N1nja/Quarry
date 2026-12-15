'use client';

import React, { useState, useMemo } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import {
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Radar,
  RefreshCw,
  StopCircle,
  Globe,
  Mail,
  Phone,
  Send
} from 'lucide-react';

interface FindDetailsScreenProps {
  onGoToOutreach: () => void;
}

export function FindDetailsScreen({ onGoToOutreach }: FindDetailsScreenProps) {
  const {
    searchResult,
    leads,
    bulkSelectedIds,
    researchState,
    isOsinting,
    osintLead,
    runBatchOsint,
    cancelResearchJob
  } = useQuarry();

  const allLeads = searchResult?.businesses || leads;

  // Determine the queue items to display: live research items if a run exists, else selected leads (or top 10)
  const queueItems = useMemo(() => {
    if (researchState && researchState.items.length > 0) {
      return researchState.items;
    }
    const base = bulkSelectedIds.size > 0
      ? allLeads.filter(b => bulkSelectedIds.has(b.id))
      : allLeads.slice(0, 12);
    return base.map(b => ({
      leadId: b.id,
      businessName: b.business_name,
      city: b.city || '',
      status: (b.email ? 'done' : 'queued') as 'queued' | 'running' | 'done' | 'uncertain' | 'failed',
      currentStep: b.email ? 'Email already on file' : 'Ready to verify',
      decision: (b.has_no_website === true || b.has_no_website === 1 || !b.website) ? 'no_website' : 'has_website',
      verifiedWebsite: b.website || null,
      email: b.email || null,
      phone: b.phone || null,
      socialCount: 0,
      error: null
    }));
  }, [researchState, bulkSelectedIds, allLeads]);

  const [activeId, setActiveId] = useState<string | number | null>(null);
  const activeItem = queueItems.find(it => String(it.leadId) === String(activeId)) || queueItems[0] || null;
  const activeLeadObj = activeItem ? allLeads.find(b => String(b.id) === String(activeItem.leadId)) : null;

  const total = researchState?.total ?? queueItems.length;
  const processed = researchState?.processed ?? queueItems.filter(i => i.status === 'done').length;
  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  const isRunning = researchState?.status === 'running' || isOsinting;
  const emailsFound = researchState?.emailsFoundCount ?? queueItems.filter(i => Boolean(i.email)).length;
  const noWebCount = researchState?.noWebsiteCount ?? queueItems.filter(i => i.decision === 'no_website').length;
  const elapsed = researchState?.elapsedSeconds ?? 0;

  const targetIds = queueItems.map(i => i.leadId);

  return (
    <div className="space-y-4">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            Find business details
          </h1>
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            Verify official websites, discover emails, phones, and social profiles. Free — reads public records only.
          </p>
        </div>
      </div>

      {/* Connected 4-Metric Strip (WarmyBiz Pattern) */}
      <div className="q-card rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x overflow-hidden" style={{ borderColor: 'var(--q-border)' }}>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Checked</div>
          <div className="text-xl font-semibold font-mono mt-0.5" style={{ color: 'var(--q-ink)' }}>
            {processed} / {total}
          </div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Emails found</div>
          <div className="text-xl font-semibold font-mono mt-0.5" style={{ color: 'var(--q-ok)' }}>
            {emailsFound}
          </div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Confirmed no website</div>
          <div className="text-xl font-semibold font-mono mt-0.5" style={{ color: 'var(--q-warn)' }}>
            {noWebCount}
          </div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Elapsed time</div>
          <div className="text-xl font-semibold font-mono mt-0.5" style={{ color: 'var(--q-ink)' }}>
            {elapsed}s
          </div>
        </div>
      </div>

      {/* Live Progress Bar */}
      <div className="q-card rounded-[10px] px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--q-ink)' }}>
            {isRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--q-accent)' }} />}
            <span>
              {isRunning
                ? `Finding emails, websites, and socials (${processed} of ${total})...`
                : researchState?.status === 'completed'
                  ? 'Verification complete — all discovered details saved'
                  : 'Select businesses and click Find Details to verify websites and find emails'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isRunning && researchState?.jobId && (
              <button
                type="button"
                onClick={cancelResearchJob}
                className="q-btn h-7 px-2.5 rounded-[6px] text-xs font-semibold flex items-center gap-1"
                style={{ color: 'var(--q-danger)' }}
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="button"
              disabled={isRunning || targetIds.length === 0}
              onClick={() => runBatchOsint(targetIds, false)}
              className="q-btn h-7 px-2.5 rounded-[6px] text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <Radar className="w-3.5 h-3.5" />
              <span>Run Batch ({targetIds.length})</span>
            </button>
            <button
              type="button"
              disabled={isRunning || targetIds.length === 0}
              onClick={() => runBatchOsint(targetIds, true)}
              className="q-btn h-7 px-2.5 rounded-[6px] text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-check Fresh</span>
            </button>
          </div>
        </div>

        <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--q-muted-bg)' }}>
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${Math.max(isRunning ? 8 : 0, pct)}%`,
              backgroundColor: isRunning ? 'var(--q-accent)' : 'var(--q-ok)'
            }}
          />
        </div>
      </div>

      {/* Layout B: Split Queue (Left) + Live Verification Dossier (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4 items-start">
        {/* Left Queue */}
        <div className="q-card rounded-[10px] overflow-hidden flex flex-col max-h-[480px]">
          <div
            className="px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider"
            style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
          >
            Verification Queue ({queueItems.length})
          </div>
          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--q-border)' }}>
            {queueItems.map(item => {
              const isSelected = activeItem && String(activeItem.leadId) === String(item.leadId);
              return (
                <div
                  key={String(item.leadId)}
                  onClick={() => setActiveId(item.leadId)}
                  className="px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-2"
                  style={{
                    backgroundColor: isSelected ? 'var(--q-accent-soft)' : 'transparent',
                    borderLeft: isSelected ? '2px solid var(--q-accent)' : '2px solid transparent',
                    borderBottom: '1px solid var(--q-border)'
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                      {item.businessName}
                    </div>
                    <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--q-muted)' }}>
                      {item.currentStep}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {item.status === 'running' ? (
                      <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--q-accent)' }} />
                    ) : item.status === 'done' ? (
                      <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--q-ok)' }} />
                    ) : item.status === 'uncertain' || item.status === 'failed' ? (
                      <AlertTriangle className="w-4 h-4" style={{ color: 'var(--q-warn)' }} />
                    ) : (
                      <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: 'var(--q-border-strong)' }} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Verification Dossier */}
        <div className="q-card rounded-[10px] p-5 space-y-4">
          {activeItem ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--q-border)' }}>
                <div>
                  <h3 className="text-[15px] font-semibold" style={{ color: 'var(--q-ink)' }}>
                    {activeItem.businessName} — Verification Dossier
                  </h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--q-muted)' }}>
                    {activeItem.city || activeLeadObj?.city || 'Local'} · {activeItem.currentStep}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {activeLeadObj && (
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => osintLead(activeLeadObj, true)}
                      className="q-btn h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Re-check This Lead</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onGoToOutreach}
                    className="q-cta h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Go to Outreach</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                    <Mail className="w-3 h-3" /> Email Discovery
                  </div>
                  <div className="text-sm font-mono font-semibold mt-1.5 break-all" style={{ color: activeItem.email ? 'var(--q-ok)' : 'var(--q-muted)' }}>
                    {activeItem.email || activeLeadObj?.email || 'No public email found yet'}
                  </div>
                </div>

                <div className="p-3.5 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                    <Globe className="w-3 h-3" /> Website Verification
                  </div>
                  <div className="text-sm font-semibold mt-1.5 truncate" style={{ color: activeItem.verifiedWebsite ? 'var(--q-ink)' : 'var(--q-danger)' }}>
                    {activeItem.verifiedWebsite || activeLeadObj?.website || 'Confirmed No Official Website'}
                  </div>
                </div>

                <div className="p-3.5 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                    <Phone className="w-3 h-3" /> Phone / WhatsApp
                  </div>
                  <div className="text-sm font-mono font-semibold mt-1.5" style={{ color: 'var(--q-ink)' }}>
                    {activeItem.phone || activeLeadObj?.phone || 'Not listed'}
                  </div>
                </div>

                <div className="p-3.5 rounded-[9px]" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                    Social Footprints
                  </div>
                  <div className="text-sm font-semibold mt-1.5" style={{ color: 'var(--q-ink)' }}>
                    {activeItem.socialCount ? `${activeItem.socialCount} profile(s) verified` : 'Checked during live run'}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
              No businesses in queue. Select leads on 1. Discover first.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
