'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  createColumnHelper,
  SortingState,
  PaginationState
} from '@tanstack/react-table';
import Fuse from 'fuse.js';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { getLeadDispositions, getDispositionStyle } from '@/constants/dispositions';
import { getStageBadge, getFollowUpInfo, isFollowUpDue, isRepliedLead, isClientLead } from '@/constants/crmStatus';
import { SocialIconsRow } from './SocialIconsRow';
import {
  Search,
  Check,
  ArrowUpDown,
  Radar,
  Send,
  CloudUpload,
  FileSpreadsheet,
  Plus,
  ExternalLink,
  RefreshCw,
  Eye,
  Target,
  X,
  Star,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ShieldAlert
} from 'lucide-react';

interface ProspectsScreenProps {
  onInspect: (b: BusinessItem) => void;
  onGoToDiscover: () => void;
  onBulkResearch: (ids: Array<string | number>) => void;
  onBulkOutreach: () => void;
}

const columnHelper = createColumnHelper<BusinessItem>();

function initials(name: string) {
  const parts = (name || 'B').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'B';
}

function isLeadWeakWebsite(b: BusinessItem): boolean {
  const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
  if (hasNoWeb) return false;
  const hasScore = b.audit_overall_score !== null && b.audit_overall_score !== undefined;
  const hasProblems = b.audit_problems_count !== null && b.audit_problems_count !== undefined;
  if (!hasScore && !hasProblems) return false;
  return (hasScore && Number(b.audit_overall_score) < 75) || (hasProblems && Number(b.audit_problems_count) >= 2);
}

function getAuditIssueLabels(b: BusinessItem): string[] {
  const labels: string[] = [];
  if (b.sig_no_ssl === 'problem') labels.push('No SSL');
  if (b.sig_not_mobile === 'problem') labels.push('Not mobile-friendly');
  if (b.sig_no_booking === 'problem') labels.push('No online booking');
  if (b.sig_no_form === 'problem') labels.push('No contact form');
  if (b.sig_outdated === 'problem') labels.push('Outdated site');
  if (b.sig_no_call === 'problem') labels.push('No click-to-call');
  if (b.sig_diy_builder === 'problem') labels.push('DIY builder');
  if (b.sig_ad_leaking === 'problem') labels.push('Ad spend leaking');
  if (b.sig_blocks_ai === 'problem') labels.push('Blocks AI search');
  return labels;
}

export function ProspectsScreen({
  onInspect,
  onGoToDiscover,
  onBulkResearch,
  onBulkOutreach
}: ProspectsScreenProps) {
  const {
    leads,
    searchResult,
    bulkSelectedIds,
    toggleBulkSelect,
    selectAllBulk,
    clearBulkSelection,
    bulkSyncPreviews,
    syncPreviewOpens,
    toggleInterested,
    bulkSetInterested,
    campaigns,
    activeCampaignId,
    fetchQuarryLeads,
    refreshCampaigns
  } = useQuarry();

  const [viewScope, setViewScope] = useState<string>(() => (activeCampaignId !== null ? 'active' : 'all'));

  useEffect(() => {
    setViewScope(activeCampaignId !== null ? 'active' : 'all');
  }, [activeCampaignId]);

  // Always refresh leads and campaigns on mount so Prospects reflects the latest DB state
  useEffect(() => {
    fetchQuarryLeads();
    refreshCampaigns();
  }, [fetchQuarryLeads, refreshCampaigns]);

  const activeCampaignObj = useMemo(
    () => campaigns.find(c => Number(c.id) === Number(activeCampaignId)) || null,
    [campaigns, activeCampaignId]
  );

  // Merge saved DB leads (authoritative source of truth) + any transient scan results not yet in DB
  const allProspects = useMemo(() => {
    const map = new Map<string, BusinessItem>();
    for (const l of leads) map.set(String(l.id), l);
    for (const b of (searchResult?.businesses || [])) {
      if (!map.has(String(b.id))) map.set(String(b.id), b);
    }
    const merged = Array.from(map.values());
    if (viewScope === 'active' && activeCampaignId !== null) {
      return merged.filter(b => Number(b.campaign_id) === Number(activeCampaignId));
    }
    if (viewScope === 'outside' && activeCampaignId !== null) {
      return merged.filter(b => Number(b.campaign_id) !== Number(activeCampaignId));
    }
    if (viewScope === 'unassigned') {
      return merged.filter(b => !b.campaign_id);
    }
    if (viewScope.startsWith('campaign:')) {
      const targetId = Number(viewScope.slice('campaign:'.length));
      if (targetId) return merged.filter(b => Number(b.campaign_id) === targetId);
    }
    return merged;
  }, [leads, searchResult, viewScope, activeCampaignId]);

  const [query, setQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [nicheFilter, setNicheFilter] = useState('all');
  const [quickFilter, setQuickFilter] = useState<'all' | 'due_today' | 'replied' | 'clients' | 'starred' | 'no_website' | 'has_website' | 'weak_site' | 'has_email' | 'preview_live' | 'opened' | 'flagged'>('all');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'opportunity_score', desc: true }]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 100 });
  const [isSyncingBulk, setIsSyncingBulk] = useState(false);
  const [isAuditingBulk, setIsAuditingBulk] = useState(false);
  const [isAssigningBulk, setIsAssigningBulk] = useState(false);
  const [isRefreshingOpens, setIsRefreshingOpens] = useState(false);
  const didAutoSyncOpensRef = useRef(false);
  const tableTopRef = useRef<HTMLDivElement>(null);

  // Reset to page 1 whenever filters or campaign scope change
  useEffect(() => {
    setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
  }, [query, cityFilter, nicheFilter, quickFilter, viewScope]);

  useEffect(() => {
    if (didAutoSyncOpensRef.current) return;
    didAutoSyncOpensRef.current = true;
    syncPreviewOpens(true);
  }, [syncPreviewOpens]);

  const uniqueCities = useMemo(() => {
    const set = new Set<string>();
    allProspects.forEach(b => { if (b.city?.trim()) set.add(b.city.trim()); });
    return Array.from(set).sort();
  }, [allProspects]);

  const uniqueNiches = useMemo(() => {
    const set = new Set<string>();
    allProspects.forEach(b => { if (b.category?.trim()) set.add(b.category.trim()); });
    return Array.from(set).sort();
  }, [allProspects]);

  const fuse = useMemo(() => new Fuse(allProspects, {
    keys: ['business_name', 'category', 'city', 'phone', 'email', 'website', 'address'],
    threshold: 0.35
  }), [allProspects]);

  const filteredData = useMemo(() => {
    const base = query.trim()
      ? fuse.search(query.trim()).map(r => r.item)
      : allProspects;

    return base.filter(b => {
      const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
      if (cityFilter !== 'all' && (b.city || '').trim() !== cityFilter) return false;
      if (nicheFilter !== 'all' && (b.category || '').trim() !== nicheFilter) return false;
      if (quickFilter === 'due_today' && !isFollowUpDue(b)) return false;
      if (quickFilter === 'replied' && !isRepliedLead(b)) return false;
      if (quickFilter === 'clients' && !isClientLead(b)) return false;
      if (quickFilter === 'starred' && !b.is_interested) return false;
      if (quickFilter === 'no_website' && !hasNoWeb) return false;
      if (quickFilter === 'has_website' && hasNoWeb) return false;
      if (quickFilter === 'weak_site' && !isLeadWeakWebsite(b)) return false;
      if (quickFilter === 'has_email' && !b.email) return false;
      if (quickFilter === 'preview_live' && !b.preview_url) return false;
      if (quickFilter === 'opened' && !(Number(b.preview_opens) > 0)) return false;
      if (quickFilter === 'flagged' && getLeadDispositions(b.tags).length === 0 && !b.opted_out) return false;
      return true;
    });
  }, [allProspects, fuse, query, cityFilter, nicheFilter, quickFilter]);

  const dueTodayCount = allProspects.filter(b => isFollowUpDue(b)).length;
  const repliedCount = allProspects.filter(b => isRepliedLead(b)).length;
  const clientsCount = allProspects.filter(b => isClientLead(b)).length;
  const starredCount = allProspects.filter(b => Boolean(b.is_interested)).length;
  const noWebCount = allProspects.filter(b => b.has_no_website === true || b.has_no_website === 1 || !b.website).length;
  const hasWebCount = allProspects.length - noWebCount;
  const weakSiteCount = allProspects.filter(b => isLeadWeakWebsite(b)).length;
  const emailCount = allProspects.filter(b => Boolean(b.email)).length;
  const previewCount = allProspects.filter(b => Boolean(b.preview_url)).length;
  const openedCount = allProspects.filter(b => Number(b.preview_opens) > 0).length;
  const flaggedCount = allProspects.filter(b => getLeadDispositions(b.tags).length > 0 || Boolean(b.opted_out)).length;
  const contactedCount = allProspects.filter(b => b.status === 'messaged' || b.status === 'contacted' || b.status === 'replied' || b.status === 'won').length;

  const allFilteredSelected = filteredData.length > 0 && filteredData.every(b => bulkSelectedIds.has(b.id));

  const handleBulkAssignToCampaign = async () => {
    if (!activeCampaignObj || bulkSelectedIds.size === 0) return;
    const ids = Array.from(bulkSelectedIds);
    setIsAssigningBulk(true);
    try {
      const res = await fetch(`/api/campaigns/${activeCampaignObj.id}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds: ids })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not assign leads');
      toast.success(`Added ${data.assigned ?? ids.length} leads to "${activeCampaignObj.name}"`);
      clearBulkSelection();
      await Promise.all([fetchQuarryLeads(), refreshCampaigns()]);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add leads to campaign');
    } finally {
      setIsAssigningBulk(false);
    }
  };

  const handleBulkSync = async () => {
    const targets = allProspects.filter(b => bulkSelectedIds.has(b.id));
    if (targets.length === 0) return;
    setIsSyncingBulk(true);
    const res = await bulkSyncPreviews(targets, undefined, { label: 'Generating selected previews' });
    setIsSyncingBulk(false);
    if (res.error) toast.error(res.error);
    else if (res.generatedCount === 0 && (res.skippedCount || 0) > 0) {
      toast.success(`All ${res.skippedCount} selected leads are already synced to Notion.`);
    } else if (res.generatedCount > 0 && res.syncedCount === 0) {
      toast.error('0 leads synced to Notion! Add your Notion API key in Settings (or .env) so preview links load real client details.');
    } else if (res.cancelled) {
      toast.info(`Stopped: generated ${res.generatedCount} preview links (${res.syncedCount} synced to Notion).`);
    } else {
      toast.success(`Synced ${res.syncedCount} / ${res.generatedCount} preview links to Notion`);
    }
  };

  const handleBulkAudit = async () => {
    const selectedLeads = allProspects.filter(b => bulkSelectedIds.has(b.id));
    const withSites = selectedLeads.filter(b => !(b.has_no_website === true || b.has_no_website === 1 || !b.website));
    if (withSites.length === 0) {
      toast.info('Select leads that have a website to audit.');
      return;
    }

    setIsAuditingBulk(true);
    const toastId = toast.loading(`Auditing ${withSites.length} websites for real problems...`);
    try {
      const res = await fetch('/api/leads/audit-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds: withSites.map(b => b.id) })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Bulk audit failed');

      await fetchQuarryLeads();
      const totalChecked = (data.auditedCount || 0) + (data.alreadyAudited || 0);
      toast.success(
        `Checked ${totalChecked} sites: ${data.weakCount || 0} weak sites found, ${data.healthyCount || 0} healthy.${
          data.weakCount > 0 ? ' Click "Weak site" to filter them!' : ''
        }`,
        { id: toastId, duration: 6000 }
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to audit selected websites', { id: toastId });
    } finally {
      setIsAuditingBulk(false);
    }
  };

  const columns = useMemo(() => [
    columnHelper.display({
      id: 'select',
      header: ({ table: tbl }) => {
        const pageIds = tbl.getRowModel().rows.map(r => r.original.id);
        const pageAllSelected = pageIds.length > 0 && pageIds.every(id => bulkSelectedIds.has(id));
        const pageSomeSelected = !pageAllSelected && pageIds.some(id => bulkSelectedIds.has(id));
        return (
          <button
            type="button"
            onClick={() => {
              if (pageAllSelected) {
                const next = Array.from(bulkSelectedIds).filter(id => !pageIds.includes(id));
                if (next.length === 0) clearBulkSelection();
                else selectAllBulk(next);
              } else {
                const merged = new Set<string | number>(bulkSelectedIds);
                pageIds.forEach(id => merged.add(id));
                selectAllBulk(Array.from(merged));
              }
            }}
            aria-label="Select all prospects on this page"
            title={pageAllSelected ? 'Deselect this page' : `Select ${pageIds.length} prospects on this page`}
            className="w-4 h-4 rounded-[4px] flex items-center justify-center"
            style={{
              backgroundColor: pageAllSelected || pageSomeSelected ? 'var(--q-cta-bg)' : 'var(--q-card)',
              border: `1.5px solid ${pageAllSelected || pageSomeSelected ? 'var(--q-cta-bg)' : 'var(--q-border-strong)'}`,
              color: 'var(--q-cta-fg)'
            }}
          >
            {pageAllSelected ? (
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            ) : pageSomeSelected ? (
              <span className="w-2 h-0.5 rounded-full bg-current" />
            ) : null}
          </button>
        );
      },
      cell: ({ row }) => {
        const b = row.original;
        const checked = bulkSelectedIds.has(b.id);
        return (
          <button
            type="button"
            onClick={(e) => toggleBulkSelect(b.id, e)}
            aria-label={`Select ${b.business_name}`}
            className="w-4 h-4 rounded-[4px] flex items-center justify-center"
            style={{
              backgroundColor: checked ? 'var(--q-cta-bg)' : 'var(--q-card)',
              border: `1.5px solid ${checked ? 'var(--q-cta-bg)' : 'var(--q-border-strong)'}`,
              color: 'var(--q-cta-fg)'
            }}
          >
            {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          </button>
        );
      }
    }),
    columnHelper.accessor('business_name', {
      header: 'Business',
      cell: ({ row }) => {
        const b = row.original;
        const starred = Boolean(b.is_interested);
        return (
          <div className="flex items-center gap-2 min-w-[215px] max-w-[295px]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleInterested(b.id);
              }}
              title={starred ? 'Remove from Starred' : 'Star for later research'}
              aria-label={starred ? `Unstar ${b.business_name}` : `Star ${b.business_name}`}
              className="p-1 rounded hover:bg-[var(--q-hover)] shrink-0 transition-colors"
              style={{ color: starred ? '#f59e0b' : 'var(--q-muted)' }}
            >
              <Star className={`w-3.5 h-3.5 ${starred ? 'fill-current' : ''}`} />
            </button>
            <div
              className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[11px] font-bold shrink-0"
              style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)', color: 'var(--q-ink)' }}
            >
              {initials(b.business_name)}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                {b.business_name}
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--q-muted)' }}>
                {b.category} · {b.city || 'Local'}
              </div>
              {getLeadDispositions(b.tags).length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {getLeadDispositions(b.tags).slice(0, 2).map(flag => (
                    <span
                      key={flag.id}
                      className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full leading-none"
                      style={getDispositionStyle(flag.tone)}
                    >
                      {flag.shortLabel}
                    </span>
                  ))}
                  {getLeadDispositions(b.tags).length > 2 && (
                    <span
                      className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full leading-none"
                      style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)' }}
                    >
                      +{getLeadDispositions(b.tags).length - 2}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      }
    }),
    columnHelper.accessor('rating', {
      header: 'Rating',
      cell: ({ row }) => (
        <span className="font-mono text-xs whitespace-nowrap">
          <span className="font-semibold" style={{ color: 'var(--q-warn)' }}>{row.original.rating}★</span>{' '}
          <span style={{ color: 'var(--q-muted)' }}>({row.original.reviews_count})</span>
        </span>
      )
    }),
    columnHelper.accessor('website', {
      header: 'Website',
      cell: ({ row }) => {
        const b = row.original;
        const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
        const hasScore = b.audit_overall_score !== null && b.audit_overall_score !== undefined;
        const weak = isLeadWeakWebsite(b);
        const issues = getAuditIssueLabels(b);
        const probCount = b.audit_problems_count ?? issues.length;

        return hasNoWeb ? (
          <span
            className="text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap"
            style={{ backgroundColor: 'var(--q-danger-soft)', color: 'var(--q-danger)', border: '1px solid var(--q-danger-border)' }}
          >
            No website
          </span>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <a
              href={b.website!.startsWith('http') ? b.website! : `https://${b.website}`}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-[11px] font-medium px-2 py-0.5 rounded-full inline-flex items-center gap-1 max-w-[160px] truncate hover:underline"
              style={{ backgroundColor: 'var(--q-info-soft)', color: 'var(--q-info)', border: '1px solid var(--q-info-border)' }}
            >
              <span className="truncate">{b.website!.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}</span>
              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
            </a>
            {hasScore && (
              <span
                title={issues.length > 0 ? `Detected issues: ${issues.join(', ')}` : `Audit score: ${b.audit_overall_score}/100`}
                className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full whitespace-nowrap"
                style={
                  weak
                    ? { backgroundColor: 'var(--q-danger-soft)', color: 'var(--q-danger)', border: '1px solid var(--q-danger-border)' }
                    : { backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }
                }
              >
                {weak
                  ? `${b.audit_overall_score}/100 · ${probCount} ${probCount === 1 ? 'issue' : 'issues'}`
                  : `${b.audit_overall_score}/100 · Healthy`}
              </span>
            )}
          </div>
        );
      }
    }),
    columnHelper.accessor('email', {
      header: 'Email',
      cell: ({ row }) => {
        const em = row.original.email;
        return em ? (
          <span className="text-xs font-mono inline-flex items-center gap-1.5 max-w-[190px] truncate" style={{ color: 'var(--q-ink)' }}>
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: 'var(--q-ok)' }} />
            <span className="truncate">{em}</span>
          </span>
        ) : (
          <span className="text-xs" style={{ color: 'var(--q-muted)' }}>Not found</span>
        );
      }
    }),
    columnHelper.display({
      id: 'socials',
      header: 'Socials',
      cell: ({ row }) => <SocialIconsRow business={row.original} />
    }),
    columnHelper.accessor('phone', {
      header: 'Phone / WhatsApp',
      cell: ({ row }) => (
        <span className="text-xs font-mono whitespace-nowrap" style={{ color: 'var(--q-body)' }}>
          {row.original.phone || '—'}
        </span>
      )
    }),
    columnHelper.accessor('preview_url', {
      header: 'Preview & Opens',
      cell: ({ row }) => {
        const url = row.original.preview_url;
        const opens = Number(row.original.preview_opens) || 0;
        const isHot = opens >= 2;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {opens > 0 && (
              <span
                className="text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 whitespace-nowrap"
                style={{
                  backgroundColor: isHot ? 'var(--q-danger-soft)' : 'var(--q-warn-soft)',
                  color: isHot ? 'var(--q-danger)' : 'var(--q-warn)',
                  border: `1px solid ${isHot ? 'var(--q-danger-border)' : 'var(--q-warn-border)'}`
                }}
              >
                <Eye className="w-2.5 h-2.5" />
                <span>{isHot ? `Opened ${opens}x — Hot` : `Opened 1x`}</span>
              </span>
            )}
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-[11px] font-medium px-2 py-0.5 rounded-full inline-flex items-center gap-1 whitespace-nowrap hover:underline"
                style={{ backgroundColor: 'var(--q-accent-soft)', color: 'var(--q-accent)', border: '1px solid var(--q-accent-border)' }}
              >
                <span>Live link</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            ) : opens === 0 ? (
              <span
                className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                style={{ backgroundColor: 'var(--q-muted-bg)', color: 'var(--q-muted)', border: '1px solid var(--q-border)' }}
              >
                None
              </span>
            ) : null}
          </div>
        );
      }
    }),
    columnHelper.accessor('status', {
      header: 'Status / Touch',
      cell: ({ row }) => {
        const b = row.original;
        const badge = getStageBadge(b);
        const followUp = getFollowUpInfo(b);
        return (
          <div className="flex flex-col items-start gap-1">
            <span
              className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
              style={badge.style}
            >
              {badge.label}
            </span>
            {followUp && (
              <span
                className="text-[10px] font-medium whitespace-nowrap"
                style={{ color: followUp.isDue ? 'var(--q-warn)' : 'var(--q-muted)' }}
              >
                {followUp.text}
                {b.last_contact_channel ? ` · ${b.last_contact_channel}` : ''}
              </span>
            )}
          </div>
        );
      }
    }),
    columnHelper.accessor('opportunity_score', {
      header: 'Score',
      cell: ({ row }) => {
        const sc = row.original.opportunity_score || 50;
        return (
          <div className="flex items-center gap-2">
            <div className="w-10 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--q-muted-bg)' }}>
              <div
                className="h-full rounded-full"
                style={{ width: `${sc}%`, backgroundColor: sc >= 80 ? 'var(--q-ok)' : 'var(--q-muted)' }}
              />
            </div>
            <span className="text-xs font-mono font-semibold" style={{ color: 'var(--q-ink)' }}>{sc}</span>
          </div>
        );
      }
    }),
    columnHelper.display({
      id: 'actions',
      header: () => <div className="text-right">Actions</div>,
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => onBulkResearch([b.id])}
              className="q-btn h-7 px-2.5 rounded-[7px] text-[11px] font-medium"
            >
              Find details
            </button>
            <button
              type="button"
              onClick={() => {
                selectAllBulk([b.id]);
                onBulkOutreach();
              }}
              className="q-cta h-7 px-2.5 rounded-[7px] text-[11px] font-semibold"
            >
              Outreach
            </button>
          </div>
        );
      }
    })
  ], [bulkSelectedIds, clearBulkSelection, selectAllBulk, toggleBulkSelect, onBulkResearch, onBulkOutreach]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    autoResetPageIndex: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel()
  });

  const pageCount = Math.max(1, table.getPageCount());
  const currentPage = Math.min(pagination.pageIndex, pageCount - 1);
  const pageRows = table.getRowModel().rows;
  const pageStart = filteredData.length === 0 ? 0 : currentPage * pagination.pageSize + 1;
  const pageEnd = Math.min(filteredData.length, (currentPage + 1) * pagination.pageSize);
  const allOnPageSelected = pageRows.length > 0 && pageRows.every(r => bulkSelectedIds.has(r.original.id));

  // Clamp pageIndex if filteredData shrinks below current page
  useEffect(() => {
    if (pagination.pageIndex > 0 && pagination.pageIndex >= pageCount) {
      setPagination(prev => ({ ...prev, pageIndex: Math.max(0, pageCount - 1) }));
    }
  }, [pagination.pageIndex, pageCount]);

  const goToPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(pageCount - 1, idx));
    setPagination(prev => ({ ...prev, pageIndex: clamped }));
    tableTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const visiblePageNumbers = useMemo(() => {
    const pages: Array<number | 'ellipsis'> = [];
    if (pageCount <= 7) {
      for (let i = 0; i < pageCount; i++) pages.push(i);
      return pages;
    }
    pages.push(0);
    if (currentPage > 2) pages.push('ellipsis');
    const start = Math.max(1, currentPage - 1);
    const end = Math.min(pageCount - 2, currentPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (currentPage < pageCount - 3) pages.push('ellipsis');
    pages.push(pageCount - 1);
    return pages;
  }, [pageCount, currentPage]);

  return (
    <div className="space-y-4 pb-16">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            {viewScope === 'active' && activeCampaignObj
              ? activeCampaignObj.name
              : viewScope === 'outside' && activeCampaignObj
                ? `Outside ${activeCampaignObj.name}`
                : viewScope === 'unassigned'
                  ? 'Unassigned Prospects'
                  : 'All Prospects'}
          </h1>
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            {viewScope === 'active' && activeCampaignObj
              ? `Showing ${allProspects.length} leads in this campaign.`
              : viewScope === 'outside' && activeCampaignObj
                ? `Showing ${allProspects.length} leads not in "${activeCampaignObj.name}".`
                : viewScope === 'unassigned'
                  ? `Showing ${allProspects.length} leads not assigned to any campaign.`
                  : `Showing ${allProspects.length} discovered businesses across Quarry.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <div
              className="h-8 px-2.5 rounded-[9px] flex items-center gap-1.5 text-xs"
              style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)', color: 'var(--q-ink)' }}
            >
              <Target className="w-3.5 h-3.5" style={{ color: viewScope === 'active' && activeCampaignObj ? 'var(--q-ok)' : 'var(--q-muted)' }} />
              <select
                value={viewScope}
                onChange={(e) => setViewScope(e.target.value)}
                aria-label="Filter prospects by campaign scope"
                className="bg-transparent text-xs font-medium outline-none cursor-pointer"
                style={{ color: 'var(--q-ink)' }}
              >
                {activeCampaignId !== null && (
                  <>
                    <option value="active">In {activeCampaignObj?.name || 'Active Campaign'}</option>
                    <option value="outside">Not in {activeCampaignObj?.name || 'Active Campaign'}</option>
                  </>
                )}
                <option value="unassigned">Unassigned (no campaign)</option>
                <option value="all">All Leads</option>
                {campaigns
                  .filter(c => !activeCampaignObj || Number(c.id) !== Number(activeCampaignObj.id))
                  .map(c => (
                    <option key={c.id} value={`campaign:${c.id}`}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            {viewScope !== 'all' && (
              <button
                type="button"
                onClick={() => setViewScope('all')}
                title="Show all leads without deactivating your campaign"
                className="q-btn h-8 px-2 rounded-[9px] text-xs flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>All</span>
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={isRefreshingOpens}
            onClick={async () => {
              setIsRefreshingOpens(true);
              await syncPreviewOpens(false);
              setIsRefreshingOpens(false);
            }}
            className="q-btn h-8 px-3 rounded-[9px] text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingOpens ? 'animate-spin' : ''}`} />
            <span>Refresh opens</span>
          </button>
          <button
            type="button"
            onClick={() => window.open('/api/export/csv?filter=all', '_blank')}
            className="q-btn h-8 px-3 rounded-[9px] text-xs font-medium flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={onGoToDiscover}
            className="q-cta h-8 px-3 rounded-[9px] text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Find more prospects</span>
          </button>
        </div>
      </div>

      {/* Connected 5-Metric Hairline Strip */}
      <div className="q-card rounded-2xl grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x overflow-hidden" style={{ borderColor: 'var(--q-border)' }}>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Total prospects</div>
          <div className="text-lg font-semibold font-mono mt-0.5" style={{ color: 'var(--q-ink)' }}>{allProspects.length}</div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>No website (hot)</div>
          <div className="text-lg font-semibold font-mono mt-0.5" style={{ color: 'var(--q-danger)' }}>{noWebCount}</div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Emails verified</div>
          <div className="text-lg font-semibold font-mono mt-0.5" style={{ color: 'var(--q-ok)' }}>{emailCount}</div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Preview links live</div>
          <div className="text-lg font-semibold font-mono mt-0.5" style={{ color: 'var(--q-accent)' }}>{previewCount}</div>
        </div>
        <div className="px-4 py-3" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Contacted</div>
          <div className="text-lg font-semibold font-mono mt-0.5" style={{ color: 'var(--q-info)' }}>{contactedCount}</div>
        </div>
      </div>

      {/* Layout A: Full-Width Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Fuzzy search name, email, phone, city..."
              className="q-input h-8 pl-8 pr-3 rounded-[8px] text-xs w-60 outline-none"
            />
          </div>

          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            aria-label="Filter by city"
            className="q-input h-8 px-2.5 rounded-[8px] text-xs outline-none cursor-pointer"
          >
            <option value="all">All cities ({uniqueCities.length})</option>
            {uniqueCities.map(c => <option key={c} value={c}>{c}</option>)}
          </select>

          <select
            value={nicheFilter}
            onChange={(e) => setNicheFilter(e.target.value)}
            aria-label="Filter by niche"
            className="q-input h-8 px-2.5 rounded-[8px] text-xs outline-none cursor-pointer"
          >
            <option value="all">All niches ({uniqueNiches.length})</option>
            {uniqueNiches.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${allProspects.length})` },
            { id: 'due_today', label: `Due Today (${dueTodayCount})` },
            { id: 'replied', label: `Replied (${repliedCount})` },
            { id: 'clients', label: `Clients (${clientsCount})` },
            { id: 'starred', label: `★ Starred (${starredCount})` },
            { id: 'opened', label: `Opened (${openedCount})` },
            { id: 'no_website', label: `No website (${noWebCount})` },
            { id: 'has_website', label: `Has website (${hasWebCount})` },
            { id: 'weak_site', label: `Weak site (${weakSiteCount})` },
            { id: 'has_email', label: `Has email (${emailCount})` },
            { id: 'preview_live', label: `Preview live (${previewCount})` },
            { id: 'flagged', label: `Flagged (${flaggedCount})` }
          ].map(ch => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setQuickFilter(ch.id as any)}
              className={`h-7 px-3 rounded-full text-xs font-medium transition-colors ${
                quickFilter === ch.id ? 'q-cta' : 'q-btn'
              }`}
            >
              {ch.label}
            </button>
          ))}
        </div>
      </div>

      {/* Full-Width Master Data Table (Zero Map) */}
      <div ref={tableTopRef} className="q-card rounded-2xl overflow-hidden scroll-mt-4">
        {/* Gmail / Apollo-style "Select all matching across pages" banner */}
        {allOnPageSelected && filteredData.length > pageRows.length && (
          <div
            className="px-4 py-2 text-xs flex flex-wrap items-center justify-center gap-2"
            style={{ backgroundColor: 'var(--q-ok-soft)', borderBottom: '1px solid var(--q-border)', color: 'var(--q-ink)' }}
          >
            {allFilteredSelected ? (
              <>
                <span>
                  All <strong className="font-mono">{filteredData.length}</strong> matching prospects are selected.
                </span>
                <button
                  type="button"
                  onClick={clearBulkSelection}
                  className="font-semibold underline hover:opacity-80"
                  style={{ color: 'var(--q-ok)' }}
                >
                  Clear selection
                </button>
              </>
            ) : (
              <>
                <span>
                  All <strong className="font-mono">{pageRows.length}</strong> prospects on this page are selected.
                </span>
                <button
                  type="button"
                  onClick={() => selectAllBulk(filteredData.map(b => b.id))}
                  className="font-semibold underline hover:opacity-80"
                  style={{ color: 'var(--q-ok)' }}
                >
                  Select all {filteredData.length} matching prospects
                </button>
              </>
            )}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              {table.getHeaderGroups().map(hg => (
                <tr key={hg.id} style={{ backgroundColor: 'var(--q-surface)', borderBottom: '1px solid var(--q-border)' }}>
                  {hg.headers.map(h => {
                    const canSort = h.column.getCanSort();
                    return (
                      <th
                        key={h.id}
                        onClick={canSort ? h.column.getToggleSortingHandler() : undefined}
                        className={`px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap ${
                          canSort ? 'cursor-pointer select-none' : ''
                        }`}
                        style={{ color: 'var(--q-muted)' }}
                      >
                        <div className="inline-flex items-center gap-1">
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {canSort && <ArrowUpDown className="w-3 h-3 opacity-60" />}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.length > 0 ? table.getRowModel().rows.map(row => {
                const checked = bulkSelectedIds.has(row.original.id);
                return (
                  <tr
                    key={row.id}
                    onClick={() => onInspect(row.original)}
                    className="cursor-pointer transition-colors hover:bg-[var(--q-hover)]"
                    style={{
                      backgroundColor: checked ? 'var(--q-ok-soft)' : 'transparent',
                      borderBottom: '1px solid var(--q-border)'
                    }}
                  >
                    {row.getVisibleCells().map(cell => (
                      <td key={cell.id} className="px-3.5 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan={columns.length} className="px-6 py-12 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                    No prospects match your filters. Click <strong>Find more prospects</strong> to run a new Google Maps search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* SaaS Pagination Footer */}
        {filteredData.length > 0 && (
          <div
            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
            style={{ backgroundColor: 'var(--q-surface)', borderTop: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
          >
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Showing <strong className="font-mono" style={{ color: 'var(--q-ink)' }}>{pageStart}-{pageEnd}</strong> of{' '}
                <strong className="font-mono" style={{ color: 'var(--q-ink)' }}>{filteredData.length}</strong>
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Per page</span>
                <select
                  value={pagination.pageSize}
                  onChange={(e) => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })}
                  aria-label="Prospects per page"
                  className="q-input h-7 px-2 rounded-[7px] text-xs font-mono outline-none cursor-pointer"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={250}>250</option>
                </select>
              </label>
            </div>

            {pageCount > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={currentPage === 0}
                  onClick={() => goToPage(0)}
                  aria-label="First page"
                  className="q-btn h-7 w-7 rounded-[7px] flex items-center justify-center disabled:opacity-40"
                >
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={currentPage === 0}
                  onClick={() => goToPage(currentPage - 1)}
                  aria-label="Previous page"
                  className="q-btn h-7 px-2 rounded-[7px] flex items-center gap-1 font-medium disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Prev</span>
                </button>

                <div className="flex items-center gap-1 mx-1">
                  {visiblePageNumbers.map((item, idx) =>
                    item === 'ellipsis' ? (
                      <span key={`e-${idx}`} className="px-1.5 select-none">...</span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => goToPage(item)}
                        className={`h-7 min-w-[28px] px-2 rounded-[7px] font-mono text-xs font-semibold transition-colors ${
                          item === currentPage ? 'q-cta' : 'q-btn'
                        }`}
                      >
                        {item + 1}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => goToPage(currentPage + 1)}
                  aria-label="Next page"
                  className="q-btn h-7 px-2 rounded-[7px] flex items-center gap-1 font-medium disabled:opacity-40"
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => goToPage(pageCount - 1)}
                  aria-label="Last page"
                  className="q-btn h-7 w-7 rounded-[7px] flex items-center justify-center disabled:opacity-40"
                >
                  <ChevronsRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Bulk Action Bar */}
      {bulkSelectedIds.size > 0 && (
        <div
          className="fixed bottom-5 left-1/2 lg:left-[calc(112px+50%)] -translate-x-1/2 z-[1150] px-4 py-2 rounded-xl shadow-2xl flex items-center gap-2.5"
          style={{ backgroundColor: '#0f172a', color: '#f8fafc', border: '1px solid #334155' }}
        >
          <span className="text-xs font-mono font-semibold mr-1">{bulkSelectedIds.size} selected</span>
          <button
            type="button"
            onClick={() => bulkSetInterested(Array.from(bulkSelectedIds), true)}
            className="h-7 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#fbbf24' }}
          >
            <Star className="w-3.5 h-3.5 fill-current" />
            <span>Star</span>
          </button>
          {activeCampaignObj && viewScope !== 'active' && (
            <button
              type="button"
              disabled={isAssigningBulk}
              onClick={handleBulkAssignToCampaign}
              className="h-7 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              style={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#34d399' }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAssigningBulk ? 'Adding...' : `Add to ${activeCampaignObj.name}`}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onBulkResearch(Array.from(bulkSelectedIds))}
            className="h-7 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#f8fafc' }}
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Find details</span>
          </button>
          <button
            type="button"
            disabled={isAuditingBulk}
            onClick={handleBulkAudit}
            title="Audit selected websites to find real problems (no SSL, not mobile, no booking, outdated)"
            className="h-7 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            style={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#fb923c' }}
          >
            <ShieldAlert className={`w-3.5 h-3.5 ${isAuditingBulk ? 'animate-pulse' : ''}`} />
            <span>{isAuditingBulk ? 'Auditing...' : 'Audit sites'}</span>
          </button>
          <button
            type="button"
            disabled={isSyncingBulk}
            onClick={handleBulkSync}
            className="h-7 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            style={{ backgroundColor: '#1e293b', border: '1px solid #334155', color: '#f8fafc' }}
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>{isSyncingBulk ? 'Syncing...' : 'Sync previews'}</span>
          </button>
          <button
            type="button"
            onClick={onBulkOutreach}
            className="h-7 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: '#10b981', color: '#032016' }}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Start outreach</span>
          </button>
          <button
            type="button"
            onClick={clearBulkSelection}
            className="text-xs px-2 py-1 hover:underline"
            style={{ color: '#94a3b8' }}
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
