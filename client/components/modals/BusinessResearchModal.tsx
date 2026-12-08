'use client';

import React from 'react';
import { useQuarry } from '@/context/QuarryContext';
import {
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Mail,
  Loader2,
  StopCircle,
  Clock,
  Cpu,
  RefreshCw
} from 'lucide-react';

export function BusinessResearchModal() {
  const { researchState, closeResearchModal, cancelResearchJob, runBatchOsint } = useQuarry();

  if (!researchState || !researchState.isOpen) return null;

  const {
    status,
    total,
    processed,
    activeThreads,
    elapsedSeconds,
    hasWebsiteCount,
    noWebsiteCount,
    emailsFoundCount,
    failedCount,
    items,
    jobId
  } = researchState;

  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  const isRunning = status === 'running';
  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
  };

  return (
    <div className="fixed inset-0 z-[1300] bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-[#0c0c0c] border border-[#1c1c1c] rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="p-5 border-b border-[#171717] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center border ${
              isRunning
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
                : status === 'completed'
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                  : 'bg-rose-500/15 border-rose-500/35 text-rose-400'
            }`}>
              {isRunning ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white tracking-tight">
                  Finding Business Details
                </h2>
                <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border font-semibold ${
                  isRunning
                    ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                    : status === 'completed'
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                }`}>
                  {isRunning ? 'Searching Live' : status === 'completed' ? 'Finished' : status === 'cancelled' ? 'Stopped' : 'Error'}
                </span>
              </div>
              <p className="text-xs text-[#8a8a8a] mt-0.5">
                Checking official websites, emails, phones, and social profiles for {total} {total === 1 ? 'business' : 'businesses'}.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeResearchModal}
            aria-label="Close research modal"
            className="p-2 rounded-xl text-[#8a8a8a] hover:text-white hover:bg-[#171717] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Progress Bar + Live Meta */}
        <div className="px-5 pt-4 pb-3 border-b border-[#141414] space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">
              {processed} of {total} checked ({pct}%)
            </span>
            <div className="flex items-center gap-3 text-[#8a8a8a] font-mono text-[11px]">
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> {formatTime(elapsedSeconds)}
              </span>
              {isRunning && activeThreads > 0 && (
                <span className="flex items-center gap-1 text-emerald-400">
                  <Cpu className="w-3.5 h-3.5" /> {activeThreads} active
                </span>
              )}
            </div>
          </div>

          <div className="w-full h-2.5 rounded-full bg-[#171717] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isRunning ? 'bg-amber-400' : status === 'completed' ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
              style={{ width: `${Math.max(isRunning ? 8 : 0, pct)}%` }}
            />
          </div>

          {/* 4 Plain-English Stat Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <div className="p-2.5 rounded-2xl bg-[#050505] border border-[#171717]">
              <div className="text-[10px] uppercase tracking-wider text-[#7e7e7e] font-semibold">Emails Found</div>
              <div className="text-lg font-bold text-emerald-400 font-mono mt-0.5">{emailsFoundCount}</div>
            </div>
            <div className="p-2.5 rounded-2xl bg-[#050505] border border-[#171717]">
              <div className="text-[10px] uppercase tracking-wider text-[#7e7e7e] font-semibold">Websites Found</div>
              <div className="text-lg font-bold text-sky-400 font-mono mt-0.5">{hasWebsiteCount}</div>
            </div>
            <div className="p-2.5 rounded-2xl bg-[#050505] border border-[#171717]">
              <div className="text-[10px] uppercase tracking-wider text-[#7e7e7e] font-semibold">No Website</div>
              <div className="text-lg font-bold text-amber-400 font-mono mt-0.5">{noWebsiteCount}</div>
            </div>
            <div className="p-2.5 rounded-2xl bg-[#050505] border border-[#171717]">
              <div className="text-[10px] uppercase tracking-wider text-[#7e7e7e] font-semibold">Could Not Check</div>
              <div className="text-lg font-bold text-rose-400 font-mono mt-0.5">{failedCount}</div>
            </div>
          </div>
        </div>

        {/* Live Per-Business Progress List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {items.map((item) => {
            const isItemRunning = item.status === 'running';
            const isItemDone = item.status === 'done';
            const isItemFailed = item.status === 'failed';
            const isNoWeb = item.decision === 'no_website';

            return (
              <div
                key={String(item.leadId)}
                className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-2 transition-colors ${
                  isItemRunning
                    ? 'bg-[#141414] border-amber-500/40'
                    : isItemDone
                      ? 'bg-[#080808] border-[#1c1c1c]'
                      : 'bg-[#050505] border-[#141414]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {isItemRunning ? (
                    <Loader2 className="w-4 h-4 text-amber-400 animate-spin shrink-0" />
                  ) : isItemDone ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : item.status === 'uncertain' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : isItemFailed ? (
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  ) : (
                    <div className="w-3.5 h-3.5 rounded-full border border-[#333] shrink-0" />
                  )}

                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      {item.businessName}
                    </div>
                    <div className="text-[11px] text-[#8a8a8a] truncate">
                      {item.currentStep}
                    </div>
                  </div>
                </div>

                {/* Discovered Details Badges */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {item.email && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono flex items-center gap-1">
                      <Mail className="w-2.5 h-2.5" /> {item.email}
                    </span>
                  )}
                  {item.verifiedWebsite ? (
                    <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-mono flex items-center gap-1 max-w-[200px] truncate">
                      <Globe className="w-2.5 h-2.5 shrink-0" /> {item.verifiedWebsite.replace(/^https?:\/\/(www\.)?/, '')}
                    </span>
                  ) : isItemDone && isNoWeb ? (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-semibold">
                      No Official Website
                    </span>
                  ) : null}
                  {item.error && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px]">
                      {item.error}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-[#171717] flex items-center justify-between gap-3 bg-[#080808]">
          <span className="text-[11px] text-[#7e7e7e]">
            {isRunning
              ? 'You can keep this open to watch live progress, or close it while it runs.'
              : 'All discovered emails, websites, and contact details are saved to your leads.'}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            {isRunning && jobId && (
              <button
                type="button"
                onClick={cancelResearchJob}
                className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-300 hover:bg-rose-500/25 text-xs font-bold flex items-center gap-1.5"
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>Stop Search</span>
              </button>
            )}
            {!isRunning && researchState.leadIds && researchState.leadIds.length > 0 && (
              <button
                type="button"
                onClick={() => runBatchOsint(researchState.leadIds!, true)}
                className="px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25 text-xs font-bold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Re-check Fresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={closeResearchModal}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold"
            >
              {isRunning ? 'Run in Background' : 'Done & View Leads'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
