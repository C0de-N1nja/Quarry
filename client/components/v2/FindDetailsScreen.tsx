'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { PlatformIcon } from './SocialIconsRow';
import { cn } from '@/lib/utils';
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
  onGoToOutreach: (leadId?: string | number) => void;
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
    cancelResearchJob,
    campaigns,
    activeCampaignId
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
    const selectedKeySet = new Set(Array.from(bulkSelectedIds).map(String));
    const base = selectedKeySet.size > 0
      ? mergedLeads.filter(b => selectedKeySet.has(String(b.id)))
      : (activeCampaignId !== null
        ? mergedLeads.filter(b => Number(b.campaign_id) === Number(activeCampaignId))
        : (searchResult?.businesses?.length ? searchResult.businesses : mergedLeads));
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
  const [statFilter, setStatFilter] = useState<'all' | 'emails' | 'no_website'>('all');
  const itemHasEmail = (i: any) => {
    const lead = leads.find(l => String(l.id) === String(i.leadId));
    const ev = (() => {
      const raw = (lead as any)?.osint_evidence;
      if (!raw) return null;
      if (typeof raw === 'object') return raw;
      try { return JSON.parse(raw); } catch { return null; }
    })();
    const hasEvEmail = Array.isArray(ev?.enriched_contacts?.emails) && ev.enriched_contacts.emails.length > 0;
    return Boolean(i.email || i.contacts?.primary_email || lead?.email || hasEvEmail);
  };
  const visibleQueueItems = useMemo(() => {
    if (statFilter === 'emails') return queueItems.filter(itemHasEmail);
    if (statFilter === 'no_website') return queueItems.filter(i => i.decision === 'no_website');
    return queueItems;
  }, [queueItems, statFilter, leads]);
  const activeItem = visibleQueueItems.find(it => String(it.leadId) === String(activeId)) || visibleQueueItems[0] || null;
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
    const auditData = safeParseJson(dossier?.audit?.audit_data) || dossier?.audit?.audit_data || null;
    const siteFetchStatus: string =
      evidence.site_fetch_status ||
      verification?.siteStatus ||
      auditData?.site_status ||
      'ok';
    const siteFetchNote: string | null =
      siteFetchStatus === 'blocked_firewall'
        ? 'Site may still be live for local customers, but blocked direct access.'
        : (siteFetchStatus === 'dns_error' || siteFetchStatus === 'unreachable')
          ? 'Listed website did not load.'
          : null;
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
      siteFetchStatus,
      siteFetchNote,
      decision: evidence.decision || activeItem?.decision || null,
      reason: evidence.reason || null
    };
  }, [dossier, activeLeadObj, activeItem]);

  const total = researchState?.total ?? queueItems.length;
  const processed = researchState?.processed ?? queueItems.filter(i => i.status === 'done').length;
  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  const isRunning = researchState?.status === 'running' || isOsinting;
  const liveEmailsFromItems = useMemo(() => {
    let count = 0;
    for (const i of queueItems) {
      const lead = leads.find(l => String(l.id) === String(i.leadId));
      const ev = (() => {
        const raw = (lead as any)?.osint_evidence;
        if (!raw) return null;
        if (typeof raw === 'object') return raw;
        try { return JSON.parse(raw); } catch { return null; }
      })();
      const hasEvEmail = Array.isArray(ev?.enriched_contacts?.emails) && ev.enriched_contacts.emails.length > 0;
      if (i.email || (i as any).contacts?.primary_email || lead?.email || hasEvEmail) {
        count++;
      }
    }
    return count;
  }, [queueItems, leads]);
  const emailsFound = Math.max(researchState?.emailsFoundCount ?? 0, liveEmailsFromItems);
  const noWebCount = researchState?.noWebsiteCount ?? queueItems.filter(i => i.decision === 'no_website').length;
  const serverElapsed = researchState?.elapsedSeconds ?? 0;
  const [liveTickSec, setLiveTickSec] = useState(serverElapsed);
  useEffect(() => {
    setLiveTickSec(serverElapsed);
  }, [serverElapsed]);
  useEffect(() => {
    if (!isRunning) return;
    const t = setInterval(() => setLiveTickSec(s => s + 1), 1000);
    return () => clearInterval(t);
  }, [isRunning]);
  const elapsed = isRunning ? Math.max(liveTickSec, serverElapsed) : serverElapsed;

  const targetIds = queueItems.map(i => i.leadId);

  return (
    <div className="space-y-4">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Find business details
          </h1>
          {(() => {
            const scopedCamp = activeCampaignId !== null
              ? campaigns.find(c => Number(c.id) === Number(activeCampaignId))
              : null;
            const leadCity = String(activeLeadObj?.city || '').trim();
            const campLabel = scopedCamp
              ? (scopedCamp.location && scopedCamp.location.toLowerCase().includes(scopedCamp.name.toLowerCase())
                  ? scopedCamp.location
                  : [scopedCamp.name, scopedCamp.location].filter(Boolean).join(' · '))
              : 'All Campaigns';
            const campMatchesLead = !leadCity || (scopedCamp?.location || '').toLowerCase().includes(leadCity.toLowerCase());
            const primaryLabel = campMatchesLead ? campLabel : leadCity;
            const leadCountry = (activeLeadObj as any)?.country;
            const label = leadCountry && !primaryLabel.toLowerCase().includes(String(leadCountry).toLowerCase())
              ? `${primaryLabel}, ${leadCountry}`
              : primaryLabel;
            return (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[11px] font-medium text-[var(--q-ink)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                {label}
              </span>
            );
          })()}
          <p className="text-xs text-[var(--q-muted)]">
            Verify official websites, discover all emails, phones, WhatsApp links, and social profiles. Free, reads public records only.
          </p>
        </div>
      </div>

      {/* Unified Enrichment Bar (4 inline metrics + actions + 3px bottom progress edge) */}
      <Card className="overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between divide-y lg:divide-y-0 lg:divide-x divide-[var(--q-border)]">
          <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--q-border)]">
            <button
              type="button"
              onClick={() => setStatFilter('all')}
              className={cn(
                'px-6 py-4 text-left transition-colors hover:bg-[var(--q-hover)] cursor-pointer',
                statFilter === 'all' && 'bg-[var(--q-accent-soft)]/40'
              )}
              title="Show all leads in queue"
            >
              <div className="text-[11px] font-medium text-[var(--q-muted)]">Checked</div>
              <div className="text-xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-ink)]">
                {processed} <span className="font-normal text-[var(--q-muted)]">/ {total}</span>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setStatFilter(prev => (prev === 'emails' ? 'all' : 'emails'))}
              className={cn(
                'px-6 py-4 text-left transition-colors hover:bg-[var(--q-hover)] cursor-pointer',
                statFilter === 'emails' && 'bg-[var(--q-ok-soft)]/70 ring-1 ring-inset ring-[var(--q-ok)]/30'
              )}
              title="Click to show only leads with emails"
            >
              <div className="text-[11px] font-medium text-[var(--q-muted)]">Emails found</div>
              <div className={cn('text-xl font-semibold tabular-nums tracking-tight mt-1', emailsFound > 0 ? 'text-[var(--q-ok)]' : 'text-[var(--q-ink)]')}>
                {emailsFound}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setStatFilter(prev => (prev === 'no_website' ? 'all' : 'no_website'))}
              className={cn(
                'px-6 py-4 text-left transition-colors hover:bg-[var(--q-hover)] cursor-pointer',
                statFilter === 'no_website' && 'bg-[var(--q-warn-soft)]/70 ring-1 ring-inset ring-[var(--q-warn)]/30'
              )}
              title="Click to show only leads with no website"
            >
              <div className="text-[11px] font-medium text-[var(--q-muted)]">No website</div>
              <div className={cn('text-xl font-semibold tabular-nums tracking-tight mt-1', noWebCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--q-ink)]')}>
                {noWebCount}
              </div>
            </button>
            <div className="px-6 py-4">
              <div className="text-[11px] font-medium text-[var(--q-muted)]">Duration</div>
              <div className="text-xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-ink)]">
                {elapsed}s
              </div>
            </div>
          </div>

          <div className="px-5 py-3.5 flex flex-wrap items-center justify-end gap-2 shrink-0">
            {isRunning ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--q-muted)] mr-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--q-ok)]" />
                  <span className="tabular-nums">{processed}/{total}</span>
                </span>
                {researchState?.jobId && (
                  <Button variant="outline" size="sm" onClick={cancelResearchJob} className="border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10">
                    <StopCircle className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={targetIds.length === 0}
                  onClick={() => runBatchOsint(targetIds, true, 'full')}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-check Fresh</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={targetIds.length === 0}
                  title="Phase 2: Deep search (Yahoo + Scrapling + Crawlee) for leads without emails"
                  onClick={() => runBatchOsint(targetIds, false, 'deep')}
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Deep Scan</span>
                </Button>
                <Button
                  size="sm"
                  disabled={targetIds.length === 0}
                  title="Phase 1: Fast website-only sweep (10 sites at once, ~1 min)"
                  onClick={() => runBatchOsint(targetIds, false, 'fast')}
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Fast Scan ({targetIds.length})</span>
                </Button>
              </>
            )}
          </div>
        </div>
        <div className="h-[3px] w-full bg-[var(--q-surface)]">
          <div
            className="h-full bg-[var(--q-accent)] transition-[width] duration-300 ease-out"
            style={{ width: `${Math.max(isRunning ? 8 : 0, pct)}%` }}
          />
        </div>
      </Card>

      {/* Split Queue (Left) + Single-Surface Record Card (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4 items-start">
        {/* Left Queue */}
        <Card className="overflow-hidden flex flex-col max-h-[580px]">
          <div className="px-3.5 py-2.5 flex items-center justify-between bg-[var(--q-surface)] border-b border-[var(--q-border)]">
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                {statFilter === 'emails' ? 'With Email' : statFilter === 'no_website' ? 'No Website' : 'Queue'}
              </span>
              {statFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStatFilter('all')}
                  className="text-[10px] font-medium text-[var(--q-accent)] hover:underline cursor-pointer"
                >
                  Show all
                </button>
              )}
            </div>
            <span className="text-[11px] tabular-nums text-[var(--q-muted)]">
              {visibleQueueItems.length} leads
            </span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--q-border)]">
            {visibleQueueItems.map(item => {
              const isSelected = activeItem && String(activeItem.leadId) === String(item.leadId);
              return (
                <button
                  key={String(item.leadId)}
                  type="button"
                  onClick={() => setActiveId(item.leadId)}
                  className={cn(
                    'w-full text-left px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-2.5 border-l-2 transition-colors',
                    isSelected
                      ? 'bg-[var(--q-surface)] border-l-[var(--q-ink)]'
                      : 'bg-transparent border-l-transparent hover:bg-[var(--q-surface)]/55'
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate text-[var(--q-ink)]">
                      {item.businessName}
                    </div>
                    <div className="text-[11px] truncate mt-0.5 text-[var(--q-muted)]">
                      {item.status === 'queued' ? 'Queued' : item.currentStep}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {item.status === 'running' ? (
                      isSelected ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--q-ink)]" />
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full inline-block bg-[var(--q-ok)] animate-pulse" />
                      )
                    ) : item.status === 'done' ? (
                      <span className="w-1.5 h-1.5 rounded-full inline-block bg-[var(--q-ok)]" />
                    ) : item.status === 'uncertain' || item.status === 'failed' ? (
                      <span className="w-1.5 h-1.5 rounded-full inline-block bg-amber-500" />
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full inline-block bg-[var(--q-border-strong)]" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        {/* Right: Single-Surface Attio/Clay Record Card (Zero Nested Box Soup) */}
        <Card className="overflow-hidden">
          {activeItem ? (() => {
            const cleanPhones = intel.phones.filter(ph => !/^\d{4}-\d{2}-\d{2}$/.test(String(ph).trim()));
            const monogram = String(activeItem.businessName || '?')
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map(w => w[0]?.toUpperCase() || '')
              .join('') || '?';
            const metaParts = [
              activeItem.city || activeLeadObj?.city || 'Local',
              intel.verification?.httpStatus ? `HTTP ${intel.verification.httpStatus}` : null,
              intel.emails.length > 0 ? `${intel.emails.length} email${intel.emails.length === 1 ? '' : 's'}` : null,
              cleanPhones.length > 0 ? `${cleanPhones.length} phone${cleanPhones.length === 1 ? '' : 's'}` : null,
              intel.verifiedSocials.length > 0 ? `${intel.verifiedSocials.length} social${intel.verifiedSocials.length === 1 ? '' : 's'}` : null
            ].filter(Boolean);

            return (
              <>
                {/* Record Header */}
                <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--q-border)]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                      {monogram}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15px] font-semibold tracking-tight text-[var(--q-ink)] truncate">
                          {activeItem.businessName}
                        </h3>
                        {loadingDossier ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--q-muted)]" />
                        ) : activeItem.status === 'done' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium text-[var(--q-ink)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                            Verified
                          </span>
                        ) : activeItem.status === 'uncertain' || activeItem.status === 'failed' ? (
                          <Badge variant="warning" className="text-[10px] px-1.5 py-0">Needs review</Badge>
                        ) : null}
                      </div>
                      <p className="text-[11px] mt-0.5 text-[var(--q-muted)] tabular-nums truncate">
                        {metaParts.join(' · ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeLeadObj && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isRunning}
                        onClick={() => osintLead(activeLeadObj, true)}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Re-check</span>
                      </Button>
                    )}
                    <Button size="sm" onClick={() => onGoToOutreach(activeItem.leadId)}>
                      <span>Open in Outreach</span>
                      <Send className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {/* 2-Column Flat Hairline Lists */}
                <div className="grid grid-cols-1 md:grid-cols-[1.15fr_1fr] divide-y md:divide-y-0 md:divide-x divide-[var(--q-border)]">
                  {/* Left Column: Emails & Phones */}
                  <div className="min-w-0 divide-y divide-[var(--q-border)]">
                    {/* Emails */}
                    <div className="px-5 py-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)] inline-flex items-center gap-1.5">
                          <Mail className="w-3 h-3" />
                          <span>Emails ({intel.emails.length})</span>
                        </span>
                        {intel.isMxValid && intel.emails.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-ink)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                            MX Valid
                          </span>
                        )}
                      </div>
                      {intel.emails.length > 0 ? (
                        <div className="divide-y divide-[var(--q-border)]">
                          {intel.emails.map(em => (
                            <div key={em.email} className="flex items-center justify-between gap-2 py-2">
                              <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                                <span className={cn('text-xs tabular-nums break-all', em.isPrimary ? 'font-semibold text-[var(--q-ink)]' : 'text-[var(--q-body)]')}>
                                  {em.email}
                                </span>
                                {em.isPrimary && (
                                  <Badge variant="default" className="text-[9px] px-1.5 py-0 font-medium text-[var(--q-muted)]">
                                    Primary
                                  </Badge>
                                )}
                              </div>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)] shrink-0"
                                onClick={() => handleCopy(em.email, 'Email')}
                                title="Copy email"
                                aria-label="Copy email"
                              >
                                {copiedValue === em.email ? (
                                  <Check className="w-3.5 h-3.5 text-[var(--q-ok)]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-[var(--q-muted)] py-1">No public email found yet.</div>
                      )}
                    </div>

                    {/* Phones & WhatsApp */}
                    <div className="px-5 py-4 space-y-2">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)] inline-flex items-center gap-1.5">
                        <Phone className="w-3 h-3" />
                        <span>Phones &amp; WhatsApp ({cleanPhones.length + (intel.whatsapp ? 1 : 0)})</span>
                      </span>
                      {cleanPhones.length > 0 || intel.whatsapp ? (
                        <div className="divide-y divide-[var(--q-border)]">
                          {cleanPhones.map((ph, idx) => (
                            <div key={ph} className="flex items-center justify-between gap-2 py-2">
                              <div className="min-w-0 flex items-center gap-2">
                                <span className={cn('text-xs tabular-nums', idx === 0 ? 'font-semibold text-[var(--q-ink)]' : 'text-[var(--q-body)]')}>
                                  {ph}
                                </span>
                                {idx === 0 && (
                                  <span className="text-[10px] text-[var(--q-muted)]">Primary</span>
                                )}
                              </div>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)] shrink-0"
                                onClick={() => handleCopy(ph, 'Phone')}
                                title="Copy phone"
                                aria-label="Copy phone"
                              >
                                {copiedValue === ph ? (
                                  <Check className="w-3.5 h-3.5 text-[var(--q-ok)]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </Button>
                            </div>
                          ))}
                          {intel.whatsapp && (
                            <div className="flex items-center justify-between gap-2 pt-2.5">
                              <span className="inline-flex items-center gap-1.5 min-w-0 text-xs font-semibold text-[var(--q-ok)]">
                                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate tabular-nums">
                                  WhatsApp: {intel.whatsapp.replace(/^https?:\/\/wa\.me\//i, '').replace(/[?#].*$/, '')}
                                </span>
                              </span>
                              <a
                                href={intel.whatsapp.startsWith('http') ? intel.whatsapp : `https://wa.me/${intel.whatsapp.replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noreferrer"
                                title="Open WhatsApp"
                                aria-label="Open WhatsApp"
                                className="inline-flex items-center justify-center h-7 w-7 rounded-md shrink-0 text-[var(--q-ok)] hover:bg-[var(--q-ok-soft)] transition-colors"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs text-[var(--q-muted)] py-1">No phone or WhatsApp listed.</div>
                      )}
                    </div>
                  </div>

                  {/* Right Column: Website & Social Profiles */}
                  <div className="min-w-0 divide-y divide-[var(--q-border)]">
                    {/* Website */}
                    <div className="px-5 py-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)] inline-flex items-center gap-1.5">
                          <Globe className="w-3 h-3" />
                          <span>Website</span>
                        </span>
                        {intel.siteFetchStatus === 'blocked_firewall' ? (
                          <Badge variant="warning" className="text-[10px] px-1.5 py-0" title={intel.siteFetchNote || undefined}>
                            Blocked by firewall
                          </Badge>
                        ) : (intel.siteFetchStatus === 'dns_error' || intel.siteFetchStatus === 'unreachable') ? (
                          <Badge variant="destructive" className="text-[10px] px-1.5 py-0" title={intel.siteFetchNote || undefined}>
                            Site down
                          </Badge>
                        ) : intel.verification?.httpStatus ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-mono tabular-nums font-medium text-[var(--q-ink)]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                            HTTP {intel.verification.httpStatus}
                          </span>
                        ) : null}
                      </div>
                      {intel.websiteUrl ? (
                        <div className="space-y-1">
                          <a
                            href={formatSocialUrl(intel.websiteUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-semibold inline-flex items-center gap-1.5 hover:underline break-all text-[var(--q-ink)]"
                          >
                            <span>{intel.websiteUrl.replace(/^https?:\/\/(www\.)?/, '')}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 text-[var(--q-muted)]" />
                          </a>
                          {(intel.siteFetchNote || intel.verification?.reason) && (
                            <p className="text-[11px] leading-relaxed text-[var(--q-muted)]">
                              {intel.siteFetchNote || intel.verification.reason}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs font-semibold text-[var(--q-danger)]">
                          Confirmed no official website
                        </div>
                      )}
                    </div>

                    {/* Social Profiles */}
                    <div className="px-5 py-4 space-y-2">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)] inline-flex items-center gap-1.5">
                        <Share2 className="w-3 h-3" />
                        <span>Social profiles ({intel.verifiedSocials.length} verified)</span>
                      </span>

                      {intel.verifiedSocials.length > 0 ? (
                        <div className="divide-y divide-[var(--q-border)]">
                          {intel.verifiedSocials.map(s => (
                            <a
                              key={s.url}
                              href={s.url}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center justify-between gap-2 py-2 hover:opacity-75 transition-opacity"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                                  <PlatformIcon platform={s.label} />
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-[var(--q-ink)]">{s.label}</div>
                                  <div className="text-[11px] truncate text-[var(--q-muted)]">
                                    {formatHandleFromUrl(s.url)}
                                  </div>
                                </div>
                              </div>
                              <ExternalLink className="w-3 h-3 shrink-0 text-[var(--q-muted)]" />
                            </a>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-[var(--q-muted)] py-1">No verified social handles yet.</div>
                      )}

                      {intel.candidateSocials.length > 0 && (
                        <div className="pt-2.5 space-y-1.5 border-t border-[var(--q-border)]">
                          {intel.candidateSocials.map(c => (
                            <a
                              key={c.url}
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              title={c.reason || c.status}
                              className="flex items-center justify-between gap-2 py-1 hover:opacity-75 transition-opacity text-[11px]"
                            >
                              <span className="inline-flex items-center gap-2 min-w-0 text-[var(--q-muted)]">
                                <PlatformIcon platform={c.platform} />
                                <span className="truncate capitalize">
                                  {c.platform} · {formatHandleFromUrl(c.url)}
                                </span>
                              </span>
                              <Badge
                                variant={c.status.includes('rejected') ? 'destructive' : 'warning'}
                                className="text-[9px] px-1.5 py-0 font-medium shrink-0"
                              >
                                {c.status.includes('rejected') ? 'Rejected' : c.status.replace(/_/g, ' ')}
                              </Badge>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            );
          })() : (
            <div className="py-12 text-center text-xs text-[var(--q-muted)]">
              No businesses in queue. Select leads on Find prospects first.
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
