'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { toast } from 'sonner';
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
  Send,
  ExternalLink,
  Copy,
  Check,
  Share2,
  MessageCircle
} from 'lucide-react';

interface FindDetailsScreenProps {
  onGoToOutreach: () => void;
}

interface LeadDossierResponse {
  lead: any;
  contact: any;
  audit?: any;
}

function safeParseJson(raw: unknown): any {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

function formatSocialUrl(url: string): string {
  return url.startsWith('http') ? url : `https://${url}`;
}

function formatHandleFromUrl(url: string): string {
  try {
    const u = new URL(formatSocialUrl(url));
    const path = u.pathname.replace(/^\/+|\/+$/g, '');
    return path || u.hostname.replace(/^www\./, '');
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, '');
  }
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

  const mergedLeads = useMemo(() => {
    const map = new Map<string, any>();
    for (const l of leads) map.set(String(l.id), l);
    for (const b of (searchResult?.businesses || [])) {
      const existing = map.get(String(b.id));
      map.set(String(b.id), existing ? { ...existing, ...b } : b);
    }
    return Array.from(map.values());
  }, [searchResult, leads]);

  // Determine the queue items to display: live research items if a run exists, else selected leads (or top 12)
  const queueItems = useMemo(() => {
    if (researchState && researchState.items.length > 0) {
      return researchState.items;
    }
    const base = bulkSelectedIds.size > 0
      ? mergedLeads.filter(b => bulkSelectedIds.has(b.id))
      : mergedLeads.slice(0, 12);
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
  }, [researchState, bulkSelectedIds, mergedLeads]);

  const [activeId, setActiveId] = useState<string | number | null>(null);
  const activeItem = queueItems.find(it => String(it.leadId) === String(activeId)) || queueItems[0] || null;
  const activeLeadObj = activeItem ? mergedLeads.find(b => String(b.id) === String(activeItem.leadId)) : null;

  const [dossier, setDossier] = useState<LeadDossierResponse | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  // Fetch complete SQLite OSINT dossier (all emails, phones, WhatsApp, socials, evidence) for selected lead
  useEffect(() => {
    const id = activeItem?.leadId;
    if (!id || !/^\d+$/.test(String(id))) {
      setDossier(null);
      return;
    }
    let cancelled = false;
    setLoadingDossier(true);
    fetch(`/api/leads/${encodeURIComponent(String(id))}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!cancelled && data?.success) {
          setDossier({ lead: data.lead, contact: data.contact, audit: data.audit });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDossier(false);
      });
    return () => { cancelled = true; };
  }, [activeItem?.leadId, activeItem?.status, activeItem?.email]);

  const handleCopy = (val: string, label: string) => {
    navigator.clipboard.writeText(val);
    setCopiedValue(val);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedValue(prev => (prev === val ? null : prev)), 1500);
  };

  // Extract complete lists of emails, phones, WhatsApp, website verification, and social handles
  const intel = useMemo(() => {
    const dbLead = dossier?.lead || activeLeadObj || {};
    const dbContact = dossier?.contact || {};
    const evidence = safeParseJson(dbLead.osint_evidence) || {};
    const enriched = evidence.enriched_contacts || {};
    const emailSources = enriched.email_sources || evidence.email_sources || {};

    // 1. All Emails (deduplicated, preserving primary first)
    const emailSet = new Map<string, { email: string; isPrimary: boolean; source?: string; confidence?: string }>();
    const addEmail = (raw: unknown, isPrimary = false) => {
      if (!raw || typeof raw !== 'string') return;
      const clean = raw.trim().toLowerCase();
      if (!clean || !clean.includes('@')) return;
      const meta = emailSources[clean] || emailSources[raw.trim()] || {};
      const existing = emailSet.get(clean);
      if (!existing) {
        emailSet.set(clean, {
          email: clean,
          isPrimary,
          source: meta.source,
          confidence: meta.confidence
        });
      } else if (isPrimary) {
        existing.isPrimary = true;
      }
    };

    addEmail(activeItem?.email, true);
    addEmail(enriched.primary_email, true);
    addEmail(dbContact.email, true);
    addEmail(dbLead.email, true);
    if (Array.isArray(enriched.emails)) {
      enriched.emails.forEach((em: string) => addEmail(em, false));
    }
    const sp = safeParseJson(dbLead.social_profiles) || safeParseJson(dbContact.social_links) || {};
    if (Array.isArray(sp._snippetEmails)) {
      sp._snippetEmails.forEach((em: string) => addEmail(em, false));
    }

    // 2. All Phones & WhatsApp
    const phoneList: string[] = [];
    const seenDigits = new Set<string>();
    const addPhone = (raw: unknown) => {
      if (!raw || typeof raw !== 'string') return;
      const clean = raw.trim();
      const digits = clean.replace(/\D/g, '');
      if (digits.length < 6 || seenDigits.has(digits)) return;
      seenDigits.add(digits);
      phoneList.push(clean);
    };
    addPhone(activeItem?.phone);
    addPhone(dbLead.phone);
    addPhone(dbContact.phone);
    addPhone(enriched.primary_phone);
    if (Array.isArray(enriched.phones)) {
      enriched.phones.forEach((p: string) => addPhone(p));
    }

    const whatsappRaw: string | null =
      dbContact.whatsapp ||
      enriched.whatsapp ||
      sp.whatsapp ||
      null;

    // 3. Verified Social Profiles
    const socialPlatforms: Array<{ key: string; label: string }> = [
      { key: 'instagram', label: 'Instagram' },
      { key: 'facebook', label: 'Facebook' },
      { key: 'linkedin', label: 'LinkedIn' },
      { key: 'twitter', label: 'X / Twitter' },
      { key: 'tiktok', label: 'TikTok' },
      { key: 'youtube', label: 'YouTube' },
      { key: 'linktree', label: 'Linktree' }
    ];

    const verifiedSocials: Array<{ platform: string; label: string; url: string }> = [];
    const seenUrls = new Set<string>();
    const pushSocial = (platform: string, label: string, rawUrl: unknown) => {
      if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) return;
      const full = formatSocialUrl(rawUrl.trim());
      const norm = full.toLowerCase().replace(/\/+$/, '');
      if (seenUrls.has(norm)) return;
      seenUrls.add(norm);
      verifiedSocials.push({ platform, label, url: full });
    };

    pushSocial('instagram', 'Instagram', dbLead.instagram_url);
    pushSocial('facebook', 'Facebook', dbLead.facebook_url);
    for (const p of socialPlatforms) {
      pushSocial(p.key, p.label, sp[p.key]);
    }

    // 4. Candidate Social Profiles inspected during Scrapling/OSINT (unverified or login-walled)
    const candidateSocials: Array<{ platform: string; url: string; status: string; reason?: string }> = [];
    if (Array.isArray(evidence.profiles_inspected)) {
      for (const prof of evidence.profiles_inspected) {
        if (!prof?.url || typeof prof.url !== 'string') continue;
        const full = formatSocialUrl(prof.url.trim());
        const norm = full.toLowerCase().replace(/\/+$/, '');
        if (seenUrls.has(norm)) continue;
        seenUrls.add(norm);
        candidateSocials.push({
          platform: String(prof.platform || 'social'),
          url: full,
          status: String(prof.status || 'unverified'),
          reason: prof.reason
        });
      }
    }

    // 5. Website Verification
    const websiteUrl = activeItem?.verifiedWebsite || dbLead.website || evidence.website_found || null;
    const verification = evidence.verification || null;
    const isMxValid = dbContact.is_mx_valid === 1 || enriched.is_mx_valid === 1;

    return {
      emails: Array.from(emailSet.values()),
      isMxValid,
      phones: phoneList,
      whatsapp: whatsappRaw,
      verifiedSocials,
      candidateSocials,
      websiteUrl,
      verification,
      decision: evidence.decision || activeItem?.decision || null,
      reason: evidence.reason || null
    };
  }, [dossier, activeLeadObj, activeItem]);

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
            Verify official websites, discover all emails, phones, WhatsApp links, and social profiles. Free, reads public records only.
          </p>
        </div>
      </div>

      {/* Connected 4-Metric Strip */}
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
                  ? 'Verification complete - all discovered details saved'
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

      {/* Split Queue (Left) + Complete Verification Dossier (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 items-start">
        {/* Left Queue */}
        <div className="q-card rounded-[10px] overflow-hidden flex flex-col max-h-[560px]">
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

        {/* Right: Complete Verification Dossier */}
        <div className="q-card rounded-[10px] p-5 space-y-4">
          {activeItem ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--q-border)' }}>
                <div>
                  <h3 className="text-[15px] font-semibold flex items-center gap-2" style={{ color: 'var(--q-ink)' }}>
                    <span>{activeItem.businessName} - Verification Dossier</span>
                    {loadingDossier && <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--q-muted)' }} />}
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* 1. All Discovered Emails */}
                <div className="p-3.5 rounded-[9px] space-y-2" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                      <Mail className="w-3 h-3" />
                      <span>Emails Discovered ({intel.emails.length})</span>
                    </div>
                    {intel.isMxValid && intel.emails.length > 0 && (
                      <span
                        className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                        style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                      >
                        MX Valid
                      </span>
                    )}
                  </div>
                  {intel.emails.length > 0 ? (
                    <div className="space-y-1.5">
                      {intel.emails.map(em => (
                        <div
                          key={em.email}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg"
                          style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-mono font-semibold break-all" style={{ color: 'var(--q-ok)' }}>
                              {em.email}
                            </div>
                            <div className="text-[10px] flex items-center gap-1.5" style={{ color: 'var(--q-muted)' }}>
                              {em.isPrimary && <span className="font-semibold" style={{ color: 'var(--q-ink)' }}>Primary</span>}
                              {em.source && <span>{em.source.replace(/_/g, ' ')}</span>}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(em.email, 'Email')}
                            className="p-1 rounded hover:bg-[var(--q-hover)] shrink-0"
                            title="Copy email"
                            style={{ color: 'var(--q-muted)' }}
                          >
                            {copiedValue === em.email ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--q-ok)' }} /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs" style={{ color: 'var(--q-muted)' }}>
                      No public email found yet
                    </div>
                  )}
                </div>

                {/* 2. Website Verification */}
                <div className="p-3.5 rounded-[9px] space-y-2" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                      <Globe className="w-3 h-3" />
                      <span>Website Verification</span>
                    </div>
                    {intel.verification?.httpStatus && (
                      <span
                        className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded-full"
                        style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                      >
                        HTTP {intel.verification.httpStatus}
                      </span>
                    )}
                  </div>
                  {intel.websiteUrl ? (
                    <div className="space-y-1.5">
                      <a
                        href={formatSocialUrl(intel.websiteUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-mono font-semibold inline-flex items-center gap-1.5 hover:underline break-all"
                        style={{ color: 'var(--q-info)' }}
                      >
                        <span>{intel.websiteUrl}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                      {intel.verification?.reason && (
                        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--q-muted)' }}>
                          {intel.verification.reason}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs font-semibold" style={{ color: 'var(--q-danger)' }}>
                      Confirmed No Official Website
                    </div>
                  )}
                </div>

                {/* 3. All Phones & WhatsApp */}
                <div className="p-3.5 rounded-[9px] space-y-2" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                    <Phone className="w-3 h-3" />
                    <span>Phones &amp; WhatsApp ({intel.phones.length + (intel.whatsapp ? 1 : 0)})</span>
                  </div>
                  {intel.phones.length > 0 || intel.whatsapp ? (
                    <div className="space-y-1.5">
                      {intel.phones.map((ph, idx) => (
                        <div
                          key={ph}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg"
                          style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-mono font-semibold" style={{ color: 'var(--q-ink)' }}>
                              {ph}
                            </div>
                            {idx === 0 && (
                              <div className="text-[10px]" style={{ color: 'var(--q-muted)' }}>
                                Primary phone
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(ph, 'Phone')}
                            className="p-1 rounded hover:bg-[var(--q-hover)] shrink-0"
                            title="Copy phone number"
                            style={{ color: 'var(--q-muted)' }}
                          >
                            {copiedValue === ph ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--q-ok)' }} /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      ))}
                      {intel.whatsapp && (
                        <a
                          href={intel.whatsapp.startsWith('http') ? intel.whatsapp : `https://wa.me/${intel.whatsapp.replace(/\D/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:opacity-85 transition-opacity"
                          style={{ backgroundColor: 'var(--q-ok-soft)', border: '1px solid var(--q-ok-border)', color: 'var(--q-ok)' }}
                        >
                          <span className="text-xs font-semibold inline-flex items-center gap-1.5 truncate">
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">WhatsApp: {intel.whatsapp}</span>
                          </span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs" style={{ color: 'var(--q-muted)' }}>
                      No phone or WhatsApp listed
                    </div>
                  )}
                </div>

                {/* 4. Social Handles & Discovered Profiles */}
                <div className="p-3.5 rounded-[9px] space-y-2.5" style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--q-muted)' }}>
                    <Share2 className="w-3 h-3" />
                    <span>Social Handles ({intel.verifiedSocials.length} verified{intel.candidateSocials.length > 0 ? `, ${intel.candidateSocials.length} candidates` : ''})</span>
                  </div>

                  {intel.verifiedSocials.length > 0 ? (
                    <div className="space-y-1.5">
                      {intel.verifiedSocials.map(s => (
                        <a
                          key={s.url}
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:border-[var(--q-border-strong)] transition-colors"
                          style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>{s.label}</div>
                            <div className="text-[11px] font-mono truncate" style={{ color: 'var(--q-info)' }}>
                              {formatHandleFromUrl(s.url)}
                            </div>
                          </div>
                          <ExternalLink className="w-3 h-3 shrink-0" style={{ color: 'var(--q-muted)' }} />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs" style={{ color: 'var(--q-muted)' }}>
                      No verified social handles attached yet
                    </div>
                  )}

                  {intel.candidateSocials.length > 0 && (
                    <div className="pt-2 space-y-1.5" style={{ borderTop: '1px solid var(--q-border)' }}>
                      <div className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--q-muted)' }}>
                        Discovered candidates (review manually)
                      </div>
                      {intel.candidateSocials.map(c => (
                        <a
                          key={c.url}
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          title={c.reason || c.status}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:opacity-85 transition-opacity"
                          style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold capitalize flex items-center gap-1.5" style={{ color: 'var(--q-ink)' }}>
                              <span>{c.platform}</span>
                              <span
                                className="text-[9px] font-medium px-1.5 py-0.5 rounded-full"
                                style={{
                                  backgroundColor: c.status.includes('rejected') ? 'var(--q-danger-soft)' : 'var(--q-warn-soft)',
                                  color: c.status.includes('rejected') ? 'var(--q-danger)' : 'var(--q-warn)'
                                }}
                              >
                                {c.status.replace(/_/g, ' ')}
                              </span>
                            </div>
                            <div className="text-[10px] font-mono truncate" style={{ color: 'var(--q-muted)' }}>
                              {formatHandleFromUrl(c.url)}
                            </div>
                          </div>
                          <ExternalLink className="w-3 h-3 shrink-0" style={{ color: 'var(--q-muted)' }} />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
              No businesses in queue. Select leads on Find prospects first.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
