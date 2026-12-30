'use client';

import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { DISPOSITIONS, getDispositionStyle, hasFlag } from '@/constants/dispositions';
import {
  CrmStage,
  getStageBadge,
  getTouchCount,
  getFollowUpInfo,
  normalizeLeadStatus
} from '@/constants/crmStatus';
import { openWhatsAppChat } from '@/utils/whatsappLauncher';
import { SocialIconsRow } from './SocialIconsRow';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  Phone,
  Mail,
  Globe,
  ExternalLink,
  Copy,
  Check,
  CloudUpload,
  Radar,
  Send,
  MapPin,
  Clock,
  Star,
  Flag,
  History,
  Layers,
  RefreshCw
} from 'lucide-react';

interface BusinessProfileScreenProps {
  business: BusinessItem;
  backLabel: string;
  onBack: () => void;
  onGoToResearch: (b: BusinessItem) => void;
  onGoToOutreach: (b: BusinessItem) => void;
}

function initials(name: string) {
  const parts = (name || 'B').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'B';
}

export function BusinessProfileScreen({
  business,
  backLabel,
  onBack,
  onGoToResearch,
  onGoToOutreach
}: BusinessProfileScreenProps) {
  const { pushToNotion, osintLead, isOsinting, selectAllBulk, logOutreachEvent, toggleInterested, updateLeadNotes, toggleLeadFlag, updateLeadStage, fetchQuarryLeads } = useQuarry();
  const [notesDraft, setNotesDraft] = useState(business.notes || '');
  const [savingNotes, setSavingNotes] = useState(false);
  const [dealDraft, setDealDraft] = useState(business.deal_value ? String(business.deal_value) : '');
  const [savingDeal, setSavingDeal] = useState(false);
  const [activities, setActivities] = useState<Array<{ id: number; type?: string; channel?: string; title?: string; details?: string; created_at?: string }>>([]);
  const [auditRecord, setAuditRecord] = useState<{ overall_score?: number; audited_at?: string; audit_data?: any; tech_stack?: any } | null>(null);
  const [isDetectingTech, setIsDetectingTech] = useState(false);

  useEffect(() => {
    setNotesDraft(business.notes || '');
  }, [business.id, business.notes]);

  useEffect(() => {
    setDealDraft(business.deal_value ? String(business.deal_value) : '');
  }, [business.id, business.deal_value]);

  useEffect(() => {
    if (!/^\d+$/.test(String(business.id))) {
      setActivities([]);
      return;
    }
    let cancelled = false;
    fetch(`/api/leads/${encodeURIComponent(String(business.id))}/activities`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!cancelled && Array.isArray(data?.activities)) {
          setActivities(data.activities);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [business.id, business.status, business.sequence_step, business.contacted_at]);

  useEffect(() => {
    if (!/^\d+$/.test(String(business.id))) {
      setAuditRecord(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/leads/${encodeURIComponent(String(business.id))}/audit`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!cancelled) setAuditRecord(data?.audit || null);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [business.id]);

  const handleDetectTechStack = async () => {
    if (!/^\d+$/.test(String(business.id))) return;
    setIsDetectingTech(true);
    const tid = toast.loading('Checking website & Lighthouse scores...');
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(String(business.id))}/audit-website`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: business.website, useLighthouse: true })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not scan website');
      // Normalize POST response (flat auditData) and GET response (DB row with audit_data)
      const returned = data.audit || null;
      setAuditRecord(
        returned
          ? (returned.audit_data ? returned : { ...returned, audit_data: returned })
          : null
      );
      await fetchQuarryLeads();
      toast.success('Website check & Lighthouse updated', { id: tid });
    } catch (err: any) {
      toast.error(err?.message || 'Tech stack scan failed', { id: tid });
    } finally {
      setIsDetectingTech(false);
    }
  };

  const currentStage = normalizeLeadStatus(business.status);
  const stageBadge = getStageBadge(business);
  const touchCount = getTouchCount(business);
  const followUpInfo = getFollowUpInfo(business);
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPitch, setCopiedPitch] = useState(false);

  const hasNoWeb = business.has_no_website === true || business.has_no_website === 1 || !business.website;
  const existingSiteUrl = !hasNoWeb && business.website
    ? (business.website.startsWith('http') ? business.website : `https://${business.website}`)
    : null;
  const parseMetaJson = (raw: unknown): Record<string, any> | null => {
    if (!raw) return null;
    if (typeof raw === 'object') return raw as Record<string, any>;
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch { return null; }
    }
    return null;
  };
  const siteStatus = String(
    auditRecord?.audit_data?.site_status ||
    parseMetaJson(business.audit_summary)?.site_status ||
    parseMetaJson(business.osint_evidence)?.site_fetch_status ||
    'ok'
  );
  const isSiteBlocked = siteStatus === 'blocked_firewall';
  const isSiteDown = siteStatus === 'dns_error' || siteStatus === 'unreachable';
  const siteStatusNote = isSiteBlocked
    ? 'Site may still be live for local customers, but blocked direct access.'
    : isSiteDown
      ? 'Listed website did not load.'
      : null;

  const hasStrongRating = Number(business.rating) >= 4.0;
  const businessCity = business.city || 'your area';
  const defaultPitch = hasNoWeb
    ? (hasStrongRating
      ? `Hi ${business.business_name}, I saw your ${Number(business.rating).toFixed(1)}★ listing in ${businessCity} has no website linked on Google yet. I made a simple sample site so people on phones can call or book easily. Okay if I send the link here?`
      : `Hi ${business.business_name}, I came across your business in ${businessCity} and noticed there is no website linked on Google yet. I made a simple sample site for you. Okay if I send the link here?`)
    : `Hi ${business.business_name}, I looked at your site in ${businessCity} on my phone and made a simpler sample page so customers can call or request a booking more easily. Okay if I share the link?`;

  const [pitchDraft, setPitchDraft] = useState(defaultPitch);

  useEffect(() => {
    setPitchDraft(defaultPitch);
  }, [business.id, business.preview_url]);

  const handleSyncNotion = async () => {
    setIsSyncing(true);
    const res = await pushToNotion(business);
    setIsSyncing(false);
    if (res.synced) {
      toast.success(`Preview link ready for ${business.business_name}`);
    } else if (res.previewUrl) {
      toast.info('Preview link generated (local mode)');
    } else {
      toast.error(res.error || 'Could not sync to Notion');
    }
  };

  const handleCopyPreview = () => {
    if (!business.preview_url) return;
    navigator.clipboard.writeText(business.preview_url);
    setCopiedUrl(true);
    toast.success('Preview link copied');
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleCopyPitch = () => {
    navigator.clipboard.writeText(pitchDraft);
    setCopiedPitch(true);
    toast.success('Pitch copied');
    setTimeout(() => setCopiedPitch(false), 1800);
  };

  const handleWhatsApp = () => {
    if (!business.phone) {
      handleCopyPitch();
      return;
    }
    openWhatsAppChat(business.phone, pitchDraft);
    logOutreachEvent(business.id, { channel: 'whatsapp', notes: 'Opened WhatsApp from business profile' });
  };

  return (
    <div className="space-y-5 max-w-[1320px]">
      {/* Top Back Row + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="secondary" size="sm" onClick={onBack} className="shrink-0">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {backLabel}</span>
          </Button>

          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
            {initials(business.business_name)}
          </div>

          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight truncate text-[var(--q-ink)]">
              {business.business_name}
            </h1>
            <div className="text-xs flex flex-wrap items-center gap-2 text-[var(--q-muted)]">
              <span>{business.category}</span>
              <span>·</span>
              <span>{business.city || 'Local'}</span>
              <span>·</span>
              <span className="font-mono font-semibold text-[var(--q-warn)]">
                {business.rating}★ ({business.reviews_count} reviews)
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.business_name + ' ' + (business.city || ''))}`}
            target="_blank"
            rel="noreferrer"
            className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)] hover:bg-[var(--q-hover)] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Google Maps</span>
          </a>

          {existingSiteUrl && (
            <a
              href={existingSiteUrl}
              target="_blank"
              rel="noreferrer"
              className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)] hover:bg-[var(--q-hover)] transition-colors"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Open website</span>
            </a>
          )}

          <Button
            variant="secondary"
            size="sm"
            onClick={() => toggleInterested(business.id)}
            className={cn(
              'font-semibold',
              business.is_interested && 'bg-amber-500/15 border-amber-500 text-amber-600'
            )}
          >
            <Star className={cn('w-3.5 h-3.5', business.is_interested && 'fill-current')} />
            <span>{business.is_interested ? 'Starred' : 'Star'}</span>
          </Button>

          <Button
            variant="secondary"
            size="sm"
            disabled={isOsinting}
            onClick={() => {
              osintLead(business, true);
              onGoToResearch(business);
            }}
            className="font-semibold"
          >
            <Radar className={cn('w-3.5 h-3.5', isOsinting && 'animate-spin')} />
            <span>Find details</span>
          </Button>

          <Button
            size="sm"
            onClick={() => {
              selectAllBulk([business.id]);
              onGoToOutreach(business);
            }}
            className="font-semibold"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Start outreach</span>
          </Button>
        </div>
      </div>

      {/* Connected 4-Metric Contact Strip */}
      <Card className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-[var(--q-border)] overflow-hidden">
        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
            <Phone className="w-3 h-3" /> Phone / WhatsApp
          </div>
          <div className="text-sm font-mono font-semibold mt-1 break-all text-[var(--q-ink)]">
            {business.phone || 'Not listed'}
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
            <Mail className="w-3 h-3" /> Email
          </div>
          <div className={cn('text-sm font-mono font-semibold mt-1 break-all', business.email ? 'text-[var(--q-ok)]' : 'text-[var(--q-danger)]')}>
            {business.email || 'Not found yet'}
          </div>
        </div>

        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium flex flex-wrap items-center gap-1.5 text-[var(--q-muted)]">
            <Globe className="w-3 h-3" /> Website
            {isSiteBlocked && (
              <Badge variant="warning" className="text-[10px] px-1.5 py-0" title={siteStatusNote || undefined}>
                Blocked by firewall
              </Badge>
            )}
            {isSiteDown && (
              <Badge variant="destructive" className="text-[10px] px-1.5 py-0" title={siteStatusNote || undefined}>
                Site down
              </Badge>
            )}
          </div>
          <div className={cn('text-sm font-semibold mt-1 truncate', hasNoWeb ? 'text-[var(--q-danger)]' : 'text-[var(--q-info)]')}>
            {existingSiteUrl ? (
              <a
                href={existingSiteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:underline max-w-full"
              >
                <span className="truncate">{business.website?.replace(/^https?:\/\/(www\.)?/, '')}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ) : (
              'No official website'
            )}
          </div>
          {siteStatusNote && (
            <p className="text-[11px] mt-1 leading-snug text-[var(--q-muted)]">{siteStatusNote}</p>
          )}
        </div>

        <div className="px-4 py-3.5">
          <div className="text-[11px] font-medium text-[var(--q-muted)]">Opportunity score</div>
          <div className="text-sm font-mono font-semibold mt-1 text-[var(--q-ink)]">
            {business.opportunity_score || 50} / 100
          </div>
        </div>
      </Card>

      {/* Spacious 2-Column Profile Body */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-5 items-start">
        {/* Left Column: Preview Link, Location/Hours, Detected Gaps */}
        <div className="space-y-4">
          {/* Personalized Preview Link */}
          <Card className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2 text-[var(--q-ink)]">
                  <span>Personalized Website Preview Link</span>
                  {(Number(business.preview_opens) || 0) > 0 && (
                    <Badge
                      variant={(Number(business.preview_opens) || 0) >= 2 ? 'destructive' : 'warning'}
                      className="rounded-full px-2 py-0.5 font-semibold"
                    >
                      {(Number(business.preview_opens) || 0) >= 2 ? `Opened ${business.preview_opens}x - Hot` : 'Opened 1x'}
                    </Badge>
                  )}
                </h2>
                <p className="text-xs mt-0.5 text-[var(--q-muted)]">
                  {business.last_opened_at
                    ? `Last opened by client: ${new Date(business.last_opened_at).toLocaleString()}`
                    : 'Syncs this business to Notion and creates a unique 14-day expiring template preview.'}
                </p>
              </div>
              <Button size="sm" disabled={isSyncing} onClick={handleSyncNotion} className="font-semibold">
                <CloudUpload className="w-3.5 h-3.5" />
                <span>{isSyncing ? 'Syncing...' : (business.preview_url ? 'Re-sync Notion' : 'Generate link')}</span>
              </Button>
            </div>

            {business.preview_url ? (
              <div className="p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 bg-[var(--q-surface)] border border-[var(--q-border)]">
                <a
                  href={business.preview_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono truncate hover:underline text-[var(--q-accent)]"
                >
                  {business.preview_url}
                </a>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="secondary" size="xs" onClick={handleCopyPreview}>
                    {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                  </Button>
                  <a
                    href={business.preview_url}
                    target="_blank"
                    rel="noreferrer"
                    className="h-7 px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)] hover:bg-[var(--q-hover)] transition-colors"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl text-xs bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                No preview link generated yet. Click <strong>Generate link</strong> to create one.
              </div>
            )}
          </Card>

          {/* Tech Stack */}
          {!hasNoWeb && (
            <Card className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold flex flex-wrap items-center gap-2 text-[var(--q-ink)]">
                    <Layers className="w-4 h-4 text-[var(--q-accent)]" />
                    <span>Website Tech Stack</span>
                    {isSiteBlocked && (
                      <Badge variant="warning" className="text-[10px] px-1.5 py-0" title={siteStatusNote || undefined}>
                        Blocked by firewall
                      </Badge>
                    )}
                    {isSiteDown && (
                      <Badge variant="destructive" className="text-[10px] px-1.5 py-0" title={siteStatusNote || undefined}>
                        Site down
                      </Badge>
                    )}
                  </h2>
                  <p className="text-xs mt-0.5 text-[var(--q-muted)]">
                    {siteStatusNote || 'Detected from HTML, meta tags, scripts, and HTTP headers (free local scan).'}
                  </p>
                </div>
                <Button variant="secondary" size="sm" disabled={isDetectingTech} onClick={handleDetectTechStack}>
                  <RefreshCw className={cn('w-3.5 h-3.5', isDetectingTech && 'animate-spin')} />
                  <span>{isDetectingTech ? 'Checking...' : (auditRecord ? 'Re-check website' : 'Check website')}</span>
                </Button>
              </div>

              {(() => {
                const ts = auditRecord?.audit_data?.tech_stack || auditRecord?.tech_stack;
                if (!ts) {
                  return (
                    <div className="p-3 rounded-xl text-xs bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                      Not scanned yet. Click <strong>Check website</strong> to inspect tech stack, site speed, and Lighthouse scores.
                    </div>
                  );
                }
                const detectedList: Array<{ name: string; category: string }> = Array.isArray(ts.detected_list) ? ts.detected_list : [];
                const detailRows = [
                  { label: 'CMS / Builder', value: ts.builder },
                  { label: 'Hosting / CDN', value: Array.isArray(ts.hosting) && ts.hosting.length > 0 ? ts.hosting.join(', ') : null },
                  { label: 'Frameworks', value: Array.isArray(ts.frameworks) && ts.frameworks.length > 0 ? ts.frameworks.join(', ') : null },
                  { label: 'Page Builder', value: Array.isArray(ts.page_builders) && ts.page_builders.length > 0 ? ts.page_builders.join(', ') : null },
                  { label: 'CSS', value: Array.isArray(ts.css) && ts.css.length > 0 ? ts.css.join(', ') : null },
                  { label: 'Backend Hints', value: Array.isArray(ts.backend) && ts.backend.length > 0 ? ts.backend.join(', ') : null },
                  { label: 'Analytics', value: ts.analytics },
                  { label: 'Ads / Pixels', value: ts.ads_pixels },
                  { label: 'Booking Tool', value: ts.booking },
                  { label: 'Live Chat', value: ts.live_chat },
                  { label: 'Call Tracking', value: ts.call_tracking },
                  { label: 'Agency Credit', value: ts.agency_credit },
                  { label: 'Sitemap Pages', value: ts.sitemap_pages }
                ].filter(r => r.value && String(r.value).trim());

                return (
                  <div className="space-y-3">
                    {detectedList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {detectedList.map((item, idx) => (
                          <Badge key={`${item.name}-${idx}`} className="rounded-full px-2.5 py-1">
                            <span className="font-semibold">{item.name}</span>
                            <span className="text-[10px] text-[var(--q-muted)]">{item.category}</span>
                          </Badge>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {detailRows.map(row => (
                        <div key={row.label} className="px-3 py-2 rounded-lg text-xs bg-[var(--q-surface)] border border-[var(--q-border)]">
                          <div className="text-[10px] uppercase tracking-wide text-[var(--q-muted)]">
                            {row.label}
                          </div>
                          <div className="font-medium mt-0.5 break-words text-[var(--q-ink)]">
                            {row.value}
                          </div>
                        </div>
                      ))}
                    </div>
                    {detectedList.length === 0 && (
                      <div className="text-[11px] text-[var(--q-muted)]">
                        This is an earlier audit. Click <strong>Re-scan Stack</strong> to detect frameworks, hosting/CDN, page builders, CSS, and backend hints.
                      </div>
                    )}
                  </div>
                );
              })()}
              {(() => {
                const lh = auditRecord?.audit_data?.lighthouse;
                if (!lh || !lh.ok || !lh.scores) return null;
                const scoreItems = [
                  { label: 'Performance', value: lh.scores.performance },
                  { label: 'Accessibility', value: lh.scores.accessibility },
                  { label: 'SEO', value: lh.scores.seo },
                  { label: 'Best Practices', value: lh.scores.bestPractices },
                ];
                return (
                  <div className="pt-3 border-t border-[var(--q-border)] space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[var(--q-muted)]">
                      <span>Google Lighthouse Scores</span>
                      {typeof lh.metrics?.lcpMs === 'number' && (
                        <span className="tabular-nums">LCP {(lh.metrics.lcpMs / 1000).toFixed(1)}s</span>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {scoreItems.map(item => (
                        <div key={item.label} className="p-2.5 rounded-xl bg-[var(--q-surface)] border border-[var(--q-border)] text-center">
                          <div className="text-base font-bold tabular-nums text-[var(--q-ink)]">
                            {typeof item.value === 'number' ? item.value : '-'}
                          </div>
                          <div className="text-[10px] text-[var(--q-muted)] mt-0.5">{item.label}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </Card>
          )}

          {/* Detected Gaps */}
          {Array.isArray(business.gaps) && business.gaps.length > 0 && (
            <Card className="p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--q-ink)]">
                Detected Website &amp; Growth Gaps
              </h2>
              <div className="space-y-2.5">
                {business.gaps.map((g, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-[var(--q-surface)] border border-[var(--q-border)]">
                    <div className="text-xs font-semibold flex items-center gap-2 text-[var(--q-ink)]">
                      <span
                        className={cn(
                          'w-2 h-2 rounded-full shrink-0',
                          g.severity === 'critical'
                            ? 'bg-[var(--q-danger)]'
                            : g.severity === 'warning'
                              ? 'bg-[var(--q-warn)]'
                              : 'bg-[var(--q-info)]'
                        )}
                      />
                      <span>{g.title}</span>
                    </div>
                    <p className="text-xs mt-1 leading-relaxed text-[var(--q-muted)]">
                      {g.description}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Location & Hours */}
          <Card className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                <MapPin className="w-3.5 h-3.5" /> Address
              </div>
              <div className="text-xs font-medium mt-1 leading-relaxed text-[var(--q-ink)]">
                {business.address || business.city || 'Not listed'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                <Clock className="w-3.5 h-3.5" /> Business Hours
              </div>
              <div className="text-xs font-medium mt-1 text-[var(--q-ink)]">
                {business.hours || 'Not listed'}
              </div>
            </div>
            <div className="sm:col-span-2 pt-3 border-t border-[var(--q-border)]">
              <div className="text-[11px] font-medium mb-1.5 text-[var(--q-muted)]">
                Social Profiles
              </div>
              <SocialIconsRow business={business} showLabels />
            </div>
            <div className="sm:col-span-2 pt-3 space-y-2.5 border-t border-[var(--q-border)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-medium flex items-center gap-2 text-[var(--q-muted)]">
                  <span>Relationship Stage</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full" style={stageBadge.style}>
                    {stageBadge.label}
                  </span>
                </div>
                <div className={cn('text-[11px]', followUpInfo?.isDue ? 'text-[var(--q-warn)]' : 'text-[var(--q-muted)]')}>
                  {touchCount > 0 ? `${touchCount} message${touchCount === 1 ? '' : 's'} sent` : 'Not messaged yet'}
                  {followUpInfo ? ` · ${followUpInfo.text}` : ''}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  { id: 'new', label: 'New' },
                  { id: 'messaged', label: 'Contacted' },
                  { id: 'replied', label: 'Replied' },
                  { id: 'won', label: 'Won Client' },
                  { id: 'lost', label: 'Lost' }
                ] as Array<{ id: CrmStage; label: string }>).map(st => {
                  const active = currentStage === st.id;
                  return (
                    <Button
                      key={st.id}
                      variant={active ? 'default' : 'secondary'}
                      size="xs"
                      onClick={() => updateLeadStage(business.id, st.id)}
                      className="rounded-full"
                    >
                      {st.label}
                    </Button>
                  );
                })}
              </div>
              {(currentStage === 'replied' || currentStage === 'won') && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="text-[11px] text-[var(--q-muted)]">
                    Deal Value ($):
                  </label>
                  <Input
                    type="number"
                    min="0"
                    value={dealDraft}
                    onChange={(e) => setDealDraft(e.target.value)}
                    placeholder="e.g. 800"
                    className="h-7 w-28 font-mono"
                  />
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={savingDeal}
                    onClick={async () => {
                      setSavingDeal(true);
                      const val = Number(dealDraft);
                      await updateLeadStage(business.id, currentStage, Number.isFinite(val) ? val : 0);
                      setSavingDeal(false);
                    }}
                    className="font-semibold"
                  >
                    {savingDeal ? 'Saving...' : 'Save Value'}
                  </Button>
                </div>
              )}
            </div>
            <div className="sm:col-span-2 pt-3 space-y-2 border-t border-[var(--q-border)]">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-medium flex items-center gap-1.5 text-[var(--q-muted)]">
                  <Flag className="w-3 h-3" />
                  <span>Outreach Flags &amp; Channel Status</span>
                </div>
                <span className="text-[10px] text-[var(--q-muted)]">
                  Channel flags only hide that channel&apos;s Ready queue
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DISPOSITIONS.map(flag => {
                  const active = hasFlag(business.tags, flag.id);
                  return (
                    <button
                      key={flag.id}
                      type="button"
                      onClick={() => toggleLeadFlag(business.id, flag.id)}
                      className={cn(
                        'h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                        !active && 'bg-[var(--q-surface)] text-[var(--q-muted)] border border-[var(--q-border)] hover:text-[var(--q-ink)]'
                      )}
                      style={active ? getDispositionStyle(flag.tone) : undefined}
                    >
                      {active && <Check className="w-3 h-3" />}
                      <span>{flag.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="sm:col-span-2 pt-3 space-y-2 border-t border-[var(--q-border)]">
              <div className="flex items-center justify-between">
                <div className="text-[11px] font-medium text-[var(--q-muted)]">
                  Research Notes
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  className="h-6 font-semibold"
                  disabled={savingNotes || notesDraft === (business.notes || '')}
                  onClick={async () => {
                    setSavingNotes(true);
                    await updateLeadNotes(business.id, notesDraft);
                    setSavingNotes(false);
                  }}
                >
                  {savingNotes ? 'Saving...' : 'Save Note'}
                </Button>
              </div>
              <Textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                rows={3}
                placeholder="Jot down why this lead is interesting or what to research later..."
                className="p-2.5 resize-y"
              />
            </div>
          </Card>

          {/* Outreach & Activity Timeline */}
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-1.5 text-[var(--q-ink)]">
                <History className="w-4 h-4" />
                <span>Outreach &amp; Activity Timeline</span>
              </h2>
              <span className="text-[11px] font-mono text-[var(--q-muted)]">
                {activities.length} {activities.length === 1 ? 'event' : 'events'}
              </span>
            </div>
            {activities.length > 0 ? (
              <div className="space-y-2">
                {activities.slice(0, 15).map(act => (
                  <div
                    key={act.id}
                    className="p-3 rounded-xl flex items-start justify-between gap-3 bg-[var(--q-surface)] border border-[var(--q-border)]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--q-ink)]">
                        {act.title || 'Outreach event'}
                      </div>
                      {act.details && (() => {
                        const splitIdx = act.details.indexOf('\n\n');
                        if (splitIdx === -1) {
                          return (
                            <div className="text-[11px] mt-0.5 leading-relaxed text-[var(--q-muted)] whitespace-pre-wrap">
                              {act.details}
                            </div>
                          );
                        }
                        const headerLine = act.details.slice(0, splitIdx);
                        const bodyText = act.details.slice(splitIdx + 2);
                        return (
                          <details className="mt-1 group">
                            <summary className="text-[11px] leading-relaxed text-[var(--q-muted)] cursor-pointer hover:text-[var(--q-ink)] list-none flex flex-wrap items-center gap-1.5">
                              <span>{headerLine}</span>
                              <span className="text-[10px] font-medium text-[var(--q-accent)] group-open:hidden">View message</span>
                              <span className="text-[10px] font-medium text-[var(--q-muted)] hidden group-open:inline">Hide message</span>
                            </summary>
                            <div className="mt-2 p-2.5 rounded-lg border border-[var(--q-border)] bg-[var(--q-card)] text-[11px] leading-relaxed text-[var(--q-ink)] whitespace-pre-wrap">
                              {bodyText}
                            </div>
                          </details>
                        );
                      })()}
                    </div>
                    <div className="text-[10px] font-mono shrink-0 text-right text-[var(--q-muted)]">
                      {act.created_at ? new Date(act.created_at.replace(' ', 'T') + (act.created_at.includes('Z') ? '' : 'Z')).toLocaleString() : ''}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-xl text-xs bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                No outreach messages or stage changes recorded yet. Sending a message from Outreach or updating the stage above logs here automatically.
              </div>
            )}
          </Card>
        </div>

        {/* Right Column: Instant Quick Pitch Composer */}
        <Card className="p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--q-ink)]">Quick Pitch</h2>
            <p className="text-xs mt-0.5 text-[var(--q-muted)]">
              Send directly or open in full multi-channel Outreach.
            </p>
          </div>

          <Textarea
            value={pitchDraft}
            onChange={(e) => setPitchDraft(e.target.value)}
            rows={10}
            className="p-3 rounded-xl leading-relaxed resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={handleCopyPitch}>
              {copiedPitch ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPitch ? 'Copied' : 'Copy'}</span>
            </Button>

            <Button size="sm" onClick={handleWhatsApp} className="font-semibold">
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open in WhatsApp</span>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
