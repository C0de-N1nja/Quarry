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
import { getLeadDispositions } from '@/constants/dispositions';
import { getStageBadge, getFollowUpInfo, isFollowUpDue, isRepliedLead, isClientLead } from '@/constants/crmStatus';
import { isWeakWebsite } from '@/constants/sendGuards';
import { SocialIconsRow } from './SocialIconsRow';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { ScoreRing } from '@/components/ui/score-ring';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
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
  ShieldAlert,
  SlidersHorizontal,
  MoreHorizontal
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

function getLeadTechNames(b: BusinessItem): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (val?: string | null) => {
    const s = String(val || '').trim();
    if (!s || /^no diy builder/i.test(s) || /^none/i.test(s) || /^not found/i.test(s)) return;
    const k = s.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    names.push(s);
  };

  if (b.tech_detected_json) {
    try {
      const parsed = typeof b.tech_detected_json === 'string'
        ? JSON.parse(b.tech_detected_json)
        : b.tech_detected_json;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          add(typeof item === 'string' ? item : item?.name);
        }
      }
    } catch {}
  }
  add(b.tech_primary);
  add(b.tech_builder);
  return names;
}

function getLeadPrimaryTech(b: BusinessItem): string | null {
  const primary = String(b.tech_primary || '').trim();
  if (primary) return primary;
  const builder = String(b.tech_builder || '').trim();
  if (builder && !/^no diy builder/i.test(builder) && !/^none/i.test(builder)) return builder;
  const list = getLeadTechNames(b);
  return list[0] || null;
}

function isLeadWeakWebsite(b: BusinessItem): boolean {
  return isWeakWebsite(b);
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
    bulkAuditWebsites,
    siteAuditState,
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
  const [techFilter, setTechFilter] = useState('all');
  const [reviewsFilter, setReviewsFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState('all');
  const [quickFilter, setQuickFilter] = useState<'all' | 'due_today' | 'replied' | 'clients' | 'starred' | 'no_website' | 'has_website' | 'weak_site' | 'has_email' | 'preview_live' | 'opened' | 'flagged'>('all');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'opportunity_score', desc: true }]);
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 100 });
  const [isSyncingBulk, setIsSyncingBulk] = useState(false);
  const [isAuditingBulk, setIsAuditingBulk] = useState(false);
  const [isAssigningBulk, setIsAssigningBulk] = useState(false);
  const [isRefreshingOpens, setIsRefreshingOpens] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | number | null>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const didAutoSyncOpensRef = useRef(false);
  const tableTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!filtersOpen && openRowMenuId === null) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[role="listbox"]')) return;
      if (filtersOpen && filtersRef.current && !filtersRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
      if (openRowMenuId !== null && !target?.closest?.('[data-row-menu]')) {
        setOpenRowMenuId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="listbox"]')) {
        setFiltersOpen(false);
        setOpenRowMenuId(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen, openRowMenuId]);

  // Reset to page 1 whenever filters or campaign scope change
  useEffect(() => {
    setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
  }, [query, cityFilter, nicheFilter, techFilter, reviewsFilter, ratingFilter, quickFilter, viewScope]);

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

  const uniqueTechStacks = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of allProspects) {
      for (const name of getLeadTechNames(b)) {
        counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [allProspects]);

  const fuse = useMemo(() => new Fuse(allProspects, {
    keys: [
      { name: 'business_name', weight: 0.5 },
      { name: 'email', weight: 0.2 },
      { name: 'phone', weight: 0.1 },
      { name: 'website', weight: 0.1 },
      { name: 'city', weight: 0.05 },
      { name: 'address', weight: 0.03 },
      { name: 'category', weight: 0.02 }
    ],
    ignoreLocation: true,
    threshold: 0.22
  }), [allProspects]);

  const filteredData = useMemo(() => {
    const qRaw = query.trim();
    let base = allProspects;

    if (qRaw) {
      const qLower = qRaw.toLowerCase();
      const qDigits = qRaw.replace(/\D/g, '');
      const tokens = qLower.split(/\s+/).filter(Boolean);
      const getHay = (b: BusinessItem) =>
        `${b.business_name || ''} ${b.email || ''} ${b.phone || ''} ${b.website || ''} ${b.city || ''} ${b.address || ''} ${b.category || ''}`.toLowerCase();

      // 1. Exact phrase match (strongest signal, e.g. "grove smiles", emails, domains)
      const exactHits: BusinessItem[] = [];
      // 2. All-word AND match with light prefix stemming ("dental" matches "dentistry")
      const tokenHits: BusinessItem[] = [];

      for (const b of allProspects) {
        const hay = getHay(b);
        if (hay.includes(qLower)) {
          exactHits.push(b);
          continue;
        }
        if (qDigits.length >= 4 && String(b.phone || '').replace(/\D/g, '').includes(qDigits)) {
          exactHits.push(b);
          continue;
        }
        if (tokens.length > 1) {
          const allMatch = tokens.every(tok => {
            if (hay.includes(tok)) return true;
            // Allow common stem overlap for words >= 4 chars (e.g. "dental" -> "dent", "dentistry")
            if (tok.length >= 4) {
              const stem = tok.slice(0, 4);
              return hay.includes(stem);
            }
            return false;
          });
          if (allMatch) tokenHits.push(b);
        }
      }

      if (exactHits.length > 0 || tokenHits.length > 0) {
        base = [...exactHits, ...tokenHits];
      } else {
        // 3. Fallback to tight typo-tolerant Fuse search only when no exact/all-word match exists
        base = fuse.search(qRaw).map(r => r.item);
      }
    }

    return base.filter(b => {
      const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
      if (cityFilter !== 'all' && (b.city || '').trim() !== cityFilter) return false;
      if (nicheFilter !== 'all' && (b.category || '').trim() !== nicheFilter) return false;
      if (techFilter !== 'all') {
        const names = getLeadTechNames(b);
        if (techFilter === 'unknown') {
          if (names.length > 0) return false;
        } else if (!names.some(n => n.toLowerCase() === techFilter.toLowerCase())) {
          return false;
        }
      }
      if (reviewsFilter !== 'all') {
        const rev = Number(b.reviews_count ?? 0);
        if (reviewsFilter === 'lt10' && (rev <= 0 || rev >= 10)) return false;
        if (reviewsFilter === 'lt20' && (rev <= 0 || rev >= 20)) return false;
        if (reviewsFilter === 'lt50' && (rev <= 0 || rev >= 50)) return false;
        if (reviewsFilter === 'lt100' && (rev <= 0 || rev >= 100)) return false;
        if (reviewsFilter === 'gte50' && rev < 50) return false;
        if (reviewsFilter === 'gte100' && rev < 100) return false;
        if (reviewsFilter === 'gte500' && rev < 500) return false;
      }
      if (ratingFilter !== 'all') {
        const rat = Number(b.rating ?? 0);
        if (ratingFilter === 'lt4' && rat >= 4.0) return false;
        if (ratingFilter === 'lt45' && rat >= 4.5) return false;
        if (ratingFilter === 'gte4' && rat < 4.0) return false;
        if (ratingFilter === 'gte45' && rat < 4.5) return false;
        if (ratingFilter === 'gte48' && rat < 4.8) return false;
      }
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
  }, [allProspects, fuse, query, cityFilter, nicheFilter, techFilter, reviewsFilter, ratingFilter, quickFilter]);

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

  const isSecondaryQuickFilter = !['all', 'no_website', 'has_email'].includes(quickFilter);
  const activePopoverFilterCount =
    (cityFilter !== 'all' ? 1 : 0) +
    (nicheFilter !== 'all' ? 1 : 0) +
    (techFilter !== 'all' ? 1 : 0) +
    (reviewsFilter !== 'all' ? 1 : 0) +
    (ratingFilter !== 'all' ? 1 : 0) +
    (isSecondaryQuickFilter ? 1 : 0);

  const resetAllFilters = () => {
    setCityFilter('all');
    setNicheFilter('all');
    setTechFilter('all');
    setReviewsFilter('all');
    setRatingFilter('all');
    setQuickFilter('all');
  };

  useEffect(() => {
    clearBulkSelection();
  }, [quickFilter, cityFilter, nicheFilter, techFilter, reviewsFilter, ratingFilter, clearBulkSelection]);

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
    } else if (res.queued) {
      toast.success(`Generated ${res.generatedCount} preview link${res.generatedCount === 1 ? '' : 's'} (syncing to Notion in background)`);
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
    const res = await bulkAuditWebsites(withSites, { label: 'Auditing selected websites' });
    setIsAuditingBulk(false);

    if (res.error) {
      toast.error(res.error);
    } else if (res.auditedCount === 0 && res.skippedCount > 0) {
      toast.success(`All ${res.skippedCount} selected websites are already audited (${res.weakCount} weak sites found).`);
    } else if (res.cancelled) {
      toast.info(`Stopped: audited ${res.auditedCount} sites (${res.weakCount} weak, ${res.healthyCount} healthy).`);
    } else {
      toast.success(
        `Audited ${res.auditedCount} sites: ${res.weakCount} weak sites found, ${res.healthyCount} healthy.${
          res.weakCount > 0 ? ' Click "Weak site" to filter them!' : ''
        }`
      );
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
            className={cn(
              'w-4 h-4 rounded-[4px] flex items-center justify-center border-[1.5px] cursor-pointer transition-colors',
              pageAllSelected || pageSomeSelected
                ? 'bg-[var(--q-cta-bg)] border-[var(--q-cta-bg)] text-[var(--q-cta-fg)]'
                : 'bg-[var(--q-card)] border-[var(--q-border-strong)] text-transparent'
            )}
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
            className={cn(
              'w-4 h-4 rounded-[4px] flex items-center justify-center border-[1.5px] cursor-pointer transition-colors',
              checked
                ? 'bg-[var(--q-cta-bg)] border-[var(--q-cta-bg)] text-[var(--q-cta-fg)]'
                : 'bg-[var(--q-card)] border-[var(--q-border-strong)] text-transparent'
            )}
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
        const flags = getLeadDispositions(b.tags);
        return (
          <div className="flex items-center gap-2.5 min-w-[230px] max-w-[300px]">
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                toggleInterested(b.id);
              }}
              title={starred ? 'Remove from Starred' : 'Star for later research'}
              aria-label={starred ? `Unstar ${b.business_name}` : `Star ${b.business_name}`}
              className={cn('h-7 w-7 shrink-0', starred ? 'text-amber-500 hover:text-amber-600' : 'text-[var(--q-muted)]')}
            >
              <Star className={cn('w-3.5 h-3.5', starred && 'fill-current')} />
            </Button>
            <div className="w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-semibold shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
              {initials(b.business_name)}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold truncate text-[var(--q-ink)]">
                {b.business_name}
              </div>
              <div className="text-[11px] truncate text-[var(--q-muted)] flex items-center gap-1.5 tabular-nums">
                <span className="truncate">{b.category} · {b.city || 'Local'}</span>
                {b.rating ? (
                  <span className="shrink-0 font-medium text-[var(--q-warn)]">
                    {b.rating}★ <span className="text-[var(--q-muted)] font-normal">({b.reviews_count || 0})</span>
                  </span>
                ) : null}
              </div>
              {flags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {flags.slice(0, 2).map(flag => {
                    const variant = flag.tone === 'danger'
                      ? 'destructive'
                      : flag.tone === 'warn'
                        ? 'warning'
                        : flag.tone === 'info'
                          ? 'info'
                          : 'default';
                    return (
                      <Badge key={flag.id} variant={variant} className="text-[9px] px-1.5 py-0 leading-tight font-medium">
                        {flag.shortLabel}
                      </Badge>
                    );
                  })}
                  {flags.length > 2 && (
                    <Badge variant="default" className="text-[9px] px-1.5 py-0 leading-tight text-[var(--q-muted)]">
                      +{flags.length - 2}
                    </Badge>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      }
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
          <Badge variant="destructive" className="whitespace-nowrap">
            No website
          </Badge>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <a
              href={b.website!.startsWith('http') ? b.website! : `https://${b.website}`}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="text-xs font-medium inline-flex items-center gap-1 max-w-[160px] truncate text-[var(--q-ink)] hover:underline"
            >
              <span className="truncate">{b.website!.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '')}</span>
              <ExternalLink className="w-3 h-3 shrink-0 text-[var(--q-muted)]" />
            </a>
            <div className="flex flex-wrap items-center gap-1">
              {hasScore && (
                <span
                  title={issues.length > 0 ? `Detected issues: ${issues.join(', ')}` : `Audit score: ${b.audit_overall_score}/100`}
                  className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium tabular-nums whitespace-nowrap text-[var(--q-ink)]"
                >
                  <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', weak ? 'bg-rose-500' : 'bg-[var(--q-ok)]')} />
                  {weak
                    ? `${b.audit_overall_score}/100 · ${probCount} ${probCount === 1 ? 'issue' : 'issues'}`
                    : `${b.audit_overall_score}/100 · Healthy`}
                </span>
              )}
              {(() => {
                const techPrimary = getLeadPrimaryTech(b);
                if (!techPrimary) return null;
                const allTech = getLeadTechNames(b);
                return (
                  <Badge
                    variant="default"
                    title={`Tech stack: ${allTech.join(', ')}`}
                    className="text-[10px] px-1.5 py-0 text-[var(--q-muted)] whitespace-nowrap"
                  >
                    {techPrimary}{allTech.length > 1 ? ` +${allTech.length - 1}` : ''}
                  </Badge>
                );
              })()}
            </div>
          </div>
        );
      }
    }),
    columnHelper.display({
      id: 'reachability',
      header: 'Reachability',
      cell: ({ row }) => {
        const b = row.original;
        const hasPhone = Boolean(b.phone);
        const hasEmail = Boolean(b.email);
        const sp = (b.social_profiles && typeof b.social_profiles === 'object' ? b.social_profiles : {}) as Record<string, any>;
        const hasSocials = Boolean(b.instagram_url || b.facebook_url || sp.instagram || sp.facebook || sp.linkedin);

        if (!hasPhone && !hasEmail && !hasSocials) {
          return <span className="text-xs text-[var(--q-muted)]">No contact yet</span>;
        }

        return (
          <div className="flex flex-col items-start gap-1 min-w-[165px]">
            {hasPhone && (
              <span className="text-xs font-medium tabular-nums whitespace-nowrap text-[var(--q-ink)]">
                {b.phone}
              </span>
            )}
            {hasEmail && (
              <span className="text-[11px] inline-flex items-center gap-1.5 max-w-[190px] truncate text-[var(--q-muted)]">
                <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[var(--q-ok)]" />
                <span className="truncate">{b.email}</span>
              </span>
            )}
            {hasSocials && <SocialIconsRow business={b} />}
          </div>
        );
      }
    }),
    columnHelper.accessor('status', {
      header: 'Status',
      cell: ({ row }) => {
        const b = row.original;
        const badge = getStageBadge(b);
        const followUp = getFollowUpInfo(b);
        const url = b.preview_url;
        const opens = Number(b.preview_opens) || 0;
        const isHot = opens >= 2;
        const stageVariant = badge.stage === 'won'
          ? 'success'
          : badge.stage === 'replied'
            ? 'info'
            : badge.stage === 'lost'
              ? 'destructive'
              : 'default';

        return (
          <div className="flex flex-col items-start gap-1">
            <div className="flex flex-wrap items-center gap-1">
              <Badge variant={stageVariant} className="whitespace-nowrap">
                {badge.label}
              </Badge>
              {opens > 0 && (
                <Badge
                  variant={isHot ? 'destructive' : 'warning'}
                  className="text-[10px] px-1.5 py-0 inline-flex items-center gap-1 tabular-nums whitespace-nowrap"
                >
                  <Eye className="w-2.5 h-2.5" />
                  <span>{isHot ? `${opens}x opens` : '1x open'}</span>
                </Badge>
              )}
              {url && (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex"
                >
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium text-[var(--q-ink)] whitespace-nowrap hover:bg-[var(--q-surface)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                    <span>Live</span>
                    <ExternalLink className="w-2.5 h-2.5 text-[var(--q-muted)]" />
                  </span>
                </a>
              )}
            </div>
            {followUp && (
              <span
                className={cn(
                  'text-[10px] font-medium whitespace-nowrap tabular-nums',
                  followUp.isDue ? 'text-[var(--q-warn)]' : 'text-[var(--q-muted)]'
                )}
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
        return <ScoreRing score={sc} size={22} />;
      }
    }),
    columnHelper.display({
      id: 'actions',
      header: () => <div className="text-right">Action</div>,
      cell: ({ row }) => {
        const b = row.original;
        const hasEmail = Boolean(b.email);
        const menuOpen = openRowMenuId === b.id;
        return (
          <div className="relative flex items-center justify-end gap-1 whitespace-nowrap" data-row-menu onClick={(e) => e.stopPropagation()}>
            {hasEmail ? (
              <Button
                variant="default"
                size="xs"
                onClick={() => {
                  selectAllBulk([b.id]);
                  onBulkOutreach();
                }}
              >
                Outreach
              </Button>
            ) : (
              <Button
                variant="outline"
                size="xs"
                onClick={() => onBulkResearch([b.id])}
              >
                Find email
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
              aria-label={`More actions for ${b.business_name}`}
              aria-expanded={menuOpen}
              onClick={() => setOpenRowMenuId(menuOpen ? null : b.id)}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </Button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1 w-40 rounded-xl border border-[var(--q-border-strong)] bg-[var(--q-card)] p-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)] z-50 text-left"
              >
                {hasEmail ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenRowMenuId(null);
                      onBulkResearch([b.id]);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                  >
                    <Radar className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                    <span>Find email</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenRowMenuId(null);
                      selectAllBulk([b.id]);
                      onBulkOutreach();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                    <span>Outreach</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenRowMenuId(null);
                    onInspect(b);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                  <span>View details</span>
                </button>
              </div>
            )}
          </div>
        );
      }
    })
  ], [bulkSelectedIds, clearBulkSelection, selectAllBulk, toggleBulkSelect, onBulkResearch, onBulkOutreach, onInspect, openRowMenuId]);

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
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            {viewScope === 'active' && activeCampaignObj
              ? activeCampaignObj.name
              : viewScope === 'outside' && activeCampaignObj
                ? `Outside ${activeCampaignObj.name}`
                : viewScope === 'unassigned'
                  ? 'Unassigned Prospects'
                  : 'All Prospects'}
          </h1>
          <p className="text-xs text-[var(--q-muted)]">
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
            <Select
              value={viewScope}
              onChange={(e) => setViewScope(e.target.value)}
              aria-label="Filter prospects by campaign scope"
              minMenuWidth={220}
              leadingIcon={
                <Target className={cn('w-3.5 h-3.5', viewScope === 'active' && activeCampaignObj ? 'text-[var(--q-ok)]' : 'text-[var(--q-muted)]')} />
              }
            >
              <optgroup label="Scope">
                {activeCampaignId !== null && (
                  <>
                    <option value="active">In {activeCampaignObj?.name || 'Active Campaign'}</option>
                    <option value="outside">Not in {activeCampaignObj?.name || 'Active Campaign'}</option>
                  </>
                )}
                <option value="unassigned">Unassigned (no campaign)</option>
                <option value="all">All Leads</option>
              </optgroup>
              {campaigns.some(c => !activeCampaignObj || Number(c.id) !== Number(activeCampaignObj.id)) && (
                <optgroup label="Campaigns">
                  {campaigns
                    .filter(c => !activeCampaignObj || Number(c.id) !== Number(activeCampaignObj.id))
                    .map(c => (
                      <option key={c.id} value={`campaign:${c.id}`}>
                        {c.name}
                      </option>
                    ))}
                </optgroup>
              )}
            </Select>
            {viewScope !== 'all' && (
              <Button variant="secondary" size="sm" onClick={() => setViewScope('all')} title="Show all leads without deactivating your campaign">
                <X className="w-3.5 h-3.5" />
                <span>All</span>
              </Button>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={isRefreshingOpens}
            onClick={async () => {
              setIsRefreshingOpens(true);
              await syncPreviewOpens(false);
              setIsRefreshingOpens(false);
            }}
          >
            <RefreshCw className={cn('w-3.5 h-3.5', isRefreshingOpens && 'animate-spin')} />
            <span>Refresh opens</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => window.open('/api/export/csv?filter=all', '_blank')}>
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button size="sm" onClick={onGoToDiscover} className="font-semibold">
            <Plus className="w-3.5 h-3.5" />
            <span>Find more prospects</span>
          </Button>
        </div>
      </div>

      {/* 5-Metric KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="px-4 py-3.5">
          <div className="text-[11px] font-medium text-[var(--q-muted)]">Total prospects</div>
          <div className="text-2xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-ink)]">{allProspects.length}</div>
        </Card>
        <Card className="px-4 py-3.5">
          <div className="text-[11px] font-medium text-[var(--q-muted)]">No website</div>
          <div className="text-2xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-danger)]">{noWebCount}</div>
        </Card>
        <Card className="px-4 py-3.5">
          <div className="text-[11px] font-medium text-[var(--q-muted)]">Emails verified</div>
          <div className="text-2xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-ok)]">{emailCount}</div>
        </Card>
        <Card className="px-4 py-3.5">
          <div className="text-[11px] font-medium text-[var(--q-muted)]">Preview links live</div>
          <div className="text-2xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-ink)]">{previewCount}</div>
        </Card>
        <Card className="px-4 py-3.5">
          <div className="text-[11px] font-medium text-[var(--q-muted)]">Contacted</div>
          <div className="text-2xl font-semibold tabular-nums tracking-tight mt-1 text-[var(--q-info)]">{contactedCount}</div>
        </Card>
      </div>

      {/* Calm Primary Filter Bar: Search + All, No Website, Has Email + single Filters popover */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
            <Input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, phone, city..."
              className="h-8 pl-8 w-60"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All (${allProspects.length})` },
              { id: 'no_website', label: `No Website (${noWebCount})` },
              { id: 'has_website', label: `Has Website (${hasWebCount})` },
              { id: 'weak_site', label: `Weak Website (${weakSiteCount})` },
              { id: 'has_email', label: `Has Email (${emailCount})` }
            ].map(ch => (
              <Button
                key={ch.id}
                variant={quickFilter === ch.id ? 'default' : 'outline'}
                size="xs"
                onClick={() => setQuickFilter(ch.id as any)}
                className="h-8 px-2.5 text-[11px] tabular-nums"
              >
                {ch.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activePopoverFilterCount > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={resetAllFilters}
              className="h-8 px-2 text-[11px] text-[var(--q-muted)]"
            >
              Reset
            </Button>
          )}
          <div className="relative" ref={filtersRef}>
            <Button
              variant={activePopoverFilterCount > 0 ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setFiltersOpen(v => !v)}
              aria-expanded={filtersOpen}
              aria-haspopup="dialog"
              className={cn(
                'h-8 px-3 gap-1.5 font-medium',
                (filtersOpen || activePopoverFilterCount > 0) && 'border-[var(--q-accent-border)] bg-[var(--q-accent-soft)] text-[var(--q-accent)]'
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
              {activePopoverFilterCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[10px] font-semibold bg-[var(--q-accent)] text-white tabular-nums">
                  {activePopoverFilterCount}
                </span>
              )}
            </Button>

            {filtersOpen && (
              <div
                role="dialog"
                aria-label="Prospect filters"
                className="absolute right-0 top-full mt-1.5 w-80 rounded-xl border border-[var(--q-border-strong)] bg-[var(--q-card)] p-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.12)] z-[1100] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                    Filter prospects
                  </span>
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    disabled={activePopoverFilterCount === 0}
                    className="text-[11px] font-medium text-[var(--q-accent)] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                  >
                    Reset
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-[var(--q-muted)]">City</label>
                    <Select
                      value={cityFilter}
                      onChange={(e) => setCityFilter(e.target.value)}
                      aria-label="Filter by city"
                      className="h-8 w-full"
                      minMenuWidth={220}
                    >
                      <option value="all">All cities ({uniqueCities.length})</option>
                      {uniqueCities.map(c => <option key={c} value={c}>{c}</option>)}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-[var(--q-muted)]">Niche</label>
                    <Select
                      value={nicheFilter}
                      onChange={(e) => setNicheFilter(e.target.value)}
                      aria-label="Filter by niche"
                      className="h-8 w-full"
                      minMenuWidth={220}
                    >
                      <option value="all">All niches ({uniqueNiches.length})</option>
                      {uniqueNiches.map(n => <option key={n} value={n}>{n}</option>)}
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-[var(--q-muted)]">Tech stack</label>
                    <Select
                      value={techFilter}
                      onChange={(e) => setTechFilter(e.target.value)}
                      aria-label="Filter by tech stack"
                      className="h-8 w-full"
                      minMenuWidth={220}
                    >
                      <option value="all">All tech stacks ({uniqueTechStacks.length})</option>
                      {uniqueTechStacks.map(t => (
                        <option key={t.name} value={t.name}>
                          {t.name} ({t.count})
                        </option>
                      ))}
                      <option value="unknown">No tech detected yet</option>
                    </Select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-medium text-[var(--q-muted)]">Reviews</label>
                      <Select
                        value={reviewsFilter}
                        onChange={(e) => setReviewsFilter(e.target.value)}
                        aria-label="Filter by review count"
                        className="h-8 w-full"
                        minMenuWidth={160}
                      >
                        <option value="all">All reviews</option>
                        <option value="lt10">Under 10</option>
                        <option value="lt20">Under 20</option>
                        <option value="lt50">Under 50</option>
                        <option value="lt100">Under 100</option>
                        <option value="gte50">50+</option>
                        <option value="gte100">100+</option>
                        <option value="gte500">500+</option>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-medium text-[var(--q-muted)]">Rating</label>
                      <Select
                        value={ratingFilter}
                        onChange={(e) => setRatingFilter(e.target.value)}
                        aria-label="Filter by rating"
                        className="h-8 w-full"
                        minMenuWidth={140}
                      >
                        <option value="all">All ratings</option>
                        <option value="lt4">Under 4.0★</option>
                        <option value="lt45">Under 4.5★</option>
                        <option value="gte4">4.0★+</option>
                        <option value="gte45">4.5★+</option>
                        <option value="gte48">4.8★+</option>
                      </Select>
                    </div>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[var(--q-border)] space-y-1.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                    Status &amp; signals
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'due_today', label: `Due Today (${dueTodayCount})` },
                      { id: 'replied', label: `Replied (${repliedCount})` },
                      { id: 'clients', label: `Clients (${clientsCount})` },
                      { id: 'starred', label: `Starred (${starredCount})` },
                      { id: 'opened', label: `Opened (${openedCount})` },
                      { id: 'has_website', label: `Has website (${hasWebCount})` },
                      { id: 'weak_site', label: `Weak site (${weakSiteCount})` },
                      { id: 'preview_live', label: `Sample site live (${previewCount})` },
                      { id: 'flagged', label: `Flagged (${flaggedCount})` }
                    ].map(ch => (
                      <Button
                        key={ch.id}
                        variant={quickFilter === ch.id ? 'default' : 'outline'}
                        size="xs"
                        onClick={() => setQuickFilter(prev => (prev === ch.id ? 'all' : (ch.id as any)))}
                        className="h-6 px-2 text-[10.5px] tabular-nums"
                      >
                        {ch.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-Width Master Data Table (Zero Map) */}
      <Card ref={tableTopRef} className="overflow-hidden scroll-mt-4">
        {/* Select all matching across pages banner */}
        {allOnPageSelected && filteredData.length > pageRows.length && (
          <div className="px-4 py-2 text-xs flex flex-wrap items-center justify-center gap-2 bg-[var(--q-surface)] border-b border-[var(--q-border)] text-[var(--q-muted)]">
            {allFilteredSelected ? (
              <>
                <span>
                  All <strong className="font-mono text-[var(--q-ink)]">{filteredData.length}</strong> matching prospects are selected.
                </span>
                <button
                  type="button"
                  onClick={clearBulkSelection}
                  className="font-medium underline underline-offset-2 hover:opacity-80 text-[var(--q-ink)] cursor-pointer"
                >
                  Clear selection
                </button>
              </>
            ) : (
              <>
                <span>
                  All <strong className="font-mono text-[var(--q-ink)]">{pageRows.length}</strong> prospects on this page are selected.
                </span>
                <button
                  type="button"
                  onClick={() => selectAllBulk(filteredData.map(b => b.id))}
                  className="font-medium underline underline-offset-2 hover:opacity-80 text-[var(--q-ink)] cursor-pointer"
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
                <tr key={hg.id} className="bg-[var(--q-surface)] border-b border-[var(--q-border)]">
                  {hg.headers.map(h => {
                    const canSort = h.column.getCanSort();
                    return (
                      <th
                        key={h.id}
                        onClick={canSort ? h.column.getToggleSortingHandler() : undefined}
                        className={cn(
                          'px-3.5 py-2.5 text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap text-[var(--q-muted)]',
                          canSort && 'cursor-pointer select-none'
                        )}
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
                    className={cn(
                      'cursor-pointer transition-colors hover:bg-[var(--q-hover)] border-b border-[var(--q-border)]',
                      checked ? 'bg-[var(--q-surface)]/70 shadow-[inset_2px_0_0_var(--q-ink)]' : 'bg-transparent'
                    )}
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
                  <td colSpan={columns.length} className="px-6 py-12 text-center text-xs text-[var(--q-muted)]">
                    No prospects match your filters. Click <strong>Find more prospects</strong> to run a new Google Maps search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* SaaS Pagination Footer */}
        {filteredData.length > 0 && (
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs bg-[var(--q-surface)] border-t border-[var(--q-border)] text-[var(--q-muted)]">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Showing <strong className="font-mono text-[var(--q-ink)]">{pageStart}-{pageEnd}</strong> of{' '}
                <strong className="font-mono text-[var(--q-ink)]">{filteredData.length}</strong>
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Per page</span>
                <Select
                  value={pagination.pageSize}
                  onChange={(e) => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })}
                  aria-label="Prospects per page"
                  minMenuWidth={84}
                  className="h-7 px-2 font-mono"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={250}>250</option>
                </Select>
              </label>
            </div>

            {pageCount > 1 && (
              <div className="flex items-center gap-1">
                <Button variant="secondary" size="icon" className="h-7 w-7" disabled={currentPage === 0} onClick={() => goToPage(0)} aria-label="First page">
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </Button>
                <Button variant="secondary" size="xs" disabled={currentPage === 0} onClick={() => goToPage(currentPage - 1)} aria-label="Previous page">
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Prev</span>
                </Button>

                <div className="flex items-center gap-1 mx-1">
                  {visiblePageNumbers.map((item, idx) =>
                    item === 'ellipsis' ? (
                      <span key={`e-${idx}`} className="px-1.5 select-none">...</span>
                    ) : (
                      <Button
                        key={item}
                        variant={item === currentPage ? 'default' : 'secondary'}
                        size="xs"
                        onClick={() => goToPage(item)}
                        className="min-w-[28px] font-mono font-semibold"
                      >
                        {item + 1}
                      </Button>
                    )
                  )}
                </div>

                <Button variant="secondary" size="xs" disabled={currentPage >= pageCount - 1} onClick={() => goToPage(currentPage + 1)} aria-label="Next page">
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
                <Button variant="secondary" size="icon" className="h-7 w-7" disabled={currentPage >= pageCount - 1} onClick={() => goToPage(pageCount - 1)} aria-label="Last page">
                  <ChevronsRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Floating Bulk Action Bar (Vercel / Linear Elevated Dock) */}
      {bulkSelectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 lg:left-[calc(112px+50%)] -translate-x-1/2 z-[1150] px-3 py-2 rounded-xl shadow-[0_12px_36px_rgba(0,0,0,0.16)] flex items-center gap-1.5 bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border-strong)] whitespace-nowrap">
          <span className="text-xs font-semibold tabular-nums px-2 whitespace-nowrap">
            {bulkSelectedIds.size} <span className="font-normal text-[var(--q-muted)]">selected</span>
          </span>
          <div className="w-px h-5 bg-[var(--q-border)] mx-0.5" />
          <Button
            variant="outline"
            size="xs"
            onClick={() => bulkSetInterested(Array.from(bulkSelectedIds), true)}
          >
            <Star className="w-3.5 h-3.5 text-amber-500" />
            <span>Star</span>
          </Button>
          {activeCampaignObj && viewScope !== 'active' && (
            <Button
              variant="outline"
              size="xs"
              disabled={isAssigningBulk}
              onClick={handleBulkAssignToCampaign}
            >
              <Plus className="w-3.5 h-3.5 text-[var(--q-ok)]" />
              <span>{isAssigningBulk ? 'Adding...' : `Add to ${activeCampaignObj.name}`}</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="xs"
            onClick={() => onBulkResearch(Array.from(bulkSelectedIds))}
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Find emails ({bulkSelectedIds.size})</span>
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={isAuditingBulk || Boolean(siteAuditState?.active)}
            onClick={handleBulkAudit}
            title="Check selected websites to find real problems (no SSL, not mobile, no booking, outdated)"
          >
            <ShieldAlert className={cn('w-3.5 h-3.5 text-[var(--q-warn)]', (isAuditingBulk || siteAuditState?.active) && 'animate-pulse')} />
            <span>{(isAuditingBulk || siteAuditState?.active) ? 'Checking...' : 'Check websites'}</span>
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={isSyncingBulk}
            onClick={handleBulkSync}
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>{isSyncingBulk ? 'Creating...' : 'Create sample sites'}</span>
          </Button>
          <Button size="xs" onClick={onBulkOutreach} className="ml-0.5">
            <Send className="w-3.5 h-3.5" />
            <span>Start outreach</span>
          </Button>
          <Button variant="ghost" size="xs" onClick={clearBulkSelection} className="text-[var(--q-muted)]">
            Clear
          </Button>
        </div>
      )}
    </div>
  );
}
