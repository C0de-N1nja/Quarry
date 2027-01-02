'use client';

import React, { useMemo, useState, useRef, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Fuse from 'fuse.js';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem, CityCoverage } from '@/types/quarry';
import { PRESET_CITIES, PRESET_NICHES } from '@/constants/presets';
import { isWeakWebsite } from '@/constants/sendGuards';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  Search,
  MapPin,
  ChevronDown,
  X,
  Check,
  Radar,
  Send,
  Plus,
  Eye,
  Loader2,
  StopCircle,
  Star,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal
} from 'lucide-react';
import { toast } from 'sonner';
import { CustomSourceModal } from './CustomSourceModal';

const MapView = dynamic(() => import('../scanner/MapView'), {
  ssr: false,
  loading: () => (
    <div
      className="w-full h-full min-h-[500px] flex items-center justify-center text-xs font-mono"
      style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-muted)' }}
    >
      Loading map...
    </div>
  )
});

interface DiscoverScreenProps {
  onInspect: (b: BusinessItem) => void;
  onOpenAddLead: () => void;
  onBulkResearch: (ids: Array<string | number>) => void;
  onBulkOutreach: () => void;
  onAddCustomSource?: () => void;
}

export function DiscoverScreen({
  onInspect,
  onOpenAddLead,
  onBulkResearch,
  onBulkOutreach,
  onAddCustomSource
}: DiscoverScreenProps) {
  const {
    regionInput,
    setRegionInput,
    category,
    setCategory,
    scanLimit,
    setScanLimit,
    wholeCityMode,
    setWholeCityMode,
    searchHistory,
    runScan,
    loadSavedForSearch,
    isScanning,
    scanProgress,
    cancelScan,
    searchResult,
    selectedId,
    selectBusiness,
    filterQuery,
    setFilterQuery,
    bulkSelectedIds,
    toggleBulkSelect,
    selectAllBulk,
    clearBulkSelection,
    toggleInterested,
    bulkAuditWebsites,
    siteAuditState,
    activeCampaignId,
    fetchQuarryLeads
  } = useQuarry();
  const [isAuditingBulk, setIsAuditingBulk] = useState(false);
  const [visibleCount, setVisibleCount] = useState(120);
  const [searchSource, setSearchSourceState] = useState<string>(() => {
    if (typeof window === 'undefined') return 'google-maps';
    try {
      const saved = window.localStorage.getItem('quarry_scan_source') || 'google-maps';
      if (saved === 'google-maps-fast' || saved === 'osm-nominatim' || saved === 'photon-poi') {
        window.localStorage.setItem('quarry_scan_source', 'google-maps');
        return 'google-maps';
      }
      return saved;
    } catch {
      return 'google-maps';
    }
  });
  const setSearchSource = (next: string) => {
    setSearchSourceState(next);
    try { window.localStorage.setItem('quarry_scan_source', next); } catch {}
  };
  const [mapsExtractEmails, setMapsExtractEmailsState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem('quarry_maps_extract_emails');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const setMapsExtractEmails = (next: boolean) => {
    setMapsExtractEmailsState(next);
    try { window.localStorage.setItem('quarry_maps_extract_emails', String(next)); } catch {}
  };
  const [autoPipeline, setAutoPipelineState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('quarry_auto_pipeline') === 'true';
    } catch {
      return false;
    }
  });
  const setAutoPipeline = (next: boolean) => {
    setAutoPipelineState(next);
    try { window.localStorage.setItem('quarry_auto_pipeline', String(next)); } catch {}
  };
  const [directoryProviders, setDirectoryProviders] = useState<Array<{ id: string; name: string; description: string; supportsSearch: boolean }>>([]);
  const [isCustomSourceModalOpen, setIsCustomSourceModalOpen] = useState(false);
  const [isDirectorySearching, setIsDirectorySearching] = useState(false);
  const [dirElapsedSec, setDirElapsedSec] = useState(0);
  const dirAbortRef = useRef<AbortController | null>(null);
  const [globalCityHits, setGlobalCityHits] = useState<string[]>([]);

  useEffect(() => {
    if (!isDirectorySearching) {
      setDirElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => setDirElapsedSec(s => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isDirectorySearching]);

  const [websiteFilter, setWebsiteFilter] = useState<'any' | 'no_website' | 'has_website' | 'weak_site'>('any');
  const [reviewFilter, setReviewFilter] = useState<'any' | 'low'>('any');
  const [emailFilter, setEmailFilter] = useState<'any' | 'has_email' | 'needs_email'>('any');
  const [onlyNewInRun, setOnlyNewInRun] = useState<boolean>(false);
  const [coverage, setCoverage] = useState<CityCoverage | null>(null);
  const prevScanningRef = useRef<boolean>(false);

  const [isNicheOpen, setIsNicheOpen] = useState(false);
  const [isCityOpen, setIsCityOpen] = useState(false);
  const [isLimitOpen, setIsLimitOpen] = useState(false);
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState(false);
  const [customLimitDraft, setCustomLimitDraft] = useState(String(scanLimit || 100));
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const nicheRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<HTMLDivElement>(null);
  const limitRef = useRef<HTMLDivElement>(null);
  const moreFiltersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = regionInput.trim();
    if (!isCityOpen || q.length < 2) {
      setGlobalCityHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/geo/cities?q=${encodeURIComponent(q)}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!cancelled && Array.isArray(d?.cities)) {
            setGlobalCityHits(d.cities.map((c: any) => c.label).filter(Boolean));
          }
        })
        .catch(() => {});
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [regionInput, isCityOpen]);

  useEffect(() => {
    fetch('/api/templates')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (Array.isArray(d?.templates)) {
          const names = d.templates
            .map((t: any) => t.niche || t.name)
            .filter(Boolean)
            .map((n: string) => n.charAt(0).toUpperCase() + n.slice(1));
          setTemplateNiches(Array.from(new Set(names)));
        }
      })
      .catch(() => {});

    fetchProviders();
  }, []);

  const fetchProviders = () => {
    fetch('/api/search/providers', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (Array.isArray(d?.providers)) {
          setDirectoryProviders(d.providers.filter((p: any) => p.supportsSearch));
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[role="listbox"]')) return;
      if (nicheRef.current && !nicheRef.current.contains(e.target as Node)) setIsNicheOpen(false);
      if (cityRef.current && !cityRef.current.contains(e.target as Node)) setIsCityOpen(false);
      if (limitRef.current && !limitRef.current.contains(e.target as Node)) setIsLimitOpen(false);
      if (moreFiltersRef.current && !moreFiltersRef.current.contains(e.target as Node)) setIsMoreFiltersOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="listbox"]')) {
        setIsLimitOpen(false);
        setIsMoreFiltersOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    setCustomLimitDraft(String(scanLimit));
  }, [scanLimit]);

  // Fetch persistent GPS sector coverage for the current (Keyword + City)
  useEffect(() => {
    const kw = category.trim();
    const loc = regionInput.trim();
    if (kw.length < 2 || loc.length < 2) {
      setCoverage(null);
      return;
    }
    let cancelled = false;
    const justFinishedScan = prevScanningRef.current && !isScanning;
    prevScanningRef.current = isScanning;
    if (isScanning) return;

    const delayMs = justFinishedScan ? 150 : 420;
    const timer = setTimeout(() => {
      fetch(`/api/search/maps/coverage?keyword=${encodeURIComponent(kw)}&location=${encodeURIComponent(loc)}`)
        .then(r => (r.ok ? r.json() : null))
        .then((d: CityCoverage | null) => {
          if (!cancelled && d?.success) {
            setCoverage(d);
          }
        })
        .catch(() => {});
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [category, regionInput, isScanning]);

  const businesses = useMemo(() => {
    const raw = searchResult?.businesses || [];
    const seen = new Set<string>();
    return raw.filter(b => {
      const key = String(b.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [searchResult]);

  const fuse = useMemo(() => {
    if (!filterQuery.trim()) return null;
    return new Fuse(businesses, {
      keys: ['business_name', 'category', 'city', 'phone', 'email', 'address'],
      threshold: 0.35
    });
  }, [businesses, filterQuery]);

  const filtered = useMemo(() => {
    const list = filterQuery.trim() && fuse
      ? fuse.search(filterQuery.trim()).map(r => r.item)
      : businesses;

    return list.filter(b => {
      const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
      if (websiteFilter === 'no_website' && !hasNoWeb) return false;
      if (websiteFilter === 'has_website' && hasNoWeb) return false;
      if (websiteFilter === 'weak_site' && !isWeakWebsite(b)) return false;
      if (reviewFilter === 'low' && ((b.reviews_count || 0) <= 0 || (b.reviews_count || 0) >= 20)) return false;
      if (emailFilter === 'has_email' && !b.email) return false;
      if (emailFilter === 'needs_email' && b.email) return false;
      if (onlyNewInRun && b.isNewInRun !== true) return false;
      return true;
    });
  }, [businesses, fuse, filterQuery, websiteFilter, reviewFilter, emailFilter, onlyNewInRun]);

  const allCities = Array.from(new Set([...globalCityHits, ...searchHistory, ...PRESET_CITIES]));
  const filteredCities = allCities.filter(c =>
    !regionInput.trim() || c.toLowerCase().includes(regionInput.trim().toLowerCase()) || globalCityHits.includes(c)
  );

  const allNiches = Array.from(new Set([...templateNiches, ...PRESET_NICHES]));
  const filteredNiches = allNiches.filter(n =>
    !category.trim() || n.toLowerCase().includes(category.trim().toLowerCase())
  );

  const noWebsiteCount = businesses.filter(b => b.has_no_website === true || b.has_no_website === 1 || !b.website).length;
  const hasWebsiteCount = businesses.length - noWebsiteCount;
  const weakWebsiteCount = businesses.filter(b => isWeakWebsite(b)).length;
  const lowReviewsCount = businesses.filter(b => (b.reviews_count || 0) > 0 && (b.reviews_count || 0) < 20).length;
  const emailCount = businesses.filter(b => Boolean(b.email)).length;
  const needsEmailCount = businesses.length - emailCount;
  const newInRunCount = businesses.filter(b => b.isNewInRun === true).length;
  const previewCount = businesses.filter(b => Boolean(b.preview_url)).length;
  const hasActiveFilters = websiteFilter !== 'any' || reviewFilter !== 'any' || emailFilter !== 'any' || onlyNewInRun || Boolean(filterQuery.trim());
  const secondaryFilterCount =
    (websiteFilter === 'has_website' ? 1 : 0) +
    (reviewFilter === 'low' ? 1 : 0) +
    (emailFilter === 'needs_email' ? 1 : 0) +
    (onlyNewInRun ? 1 : 0);
  const visibleDirectoryProviders = useMemo(
    () => directoryProviders.filter(p => !/osm|openstreetmap|photon/i.test(`${p.id} ${p.name}`)),
    [directoryProviders]
  );
  const sourceShortLabel = useMemo(() => {
    if (searchSource === 'google-maps' || searchSource === 'google-maps-fast') return 'Google Maps';
    if (searchSource === 'all') return `All (${visibleDirectoryProviders.length})`;
    const match = visibleDirectoryProviders.find(p => p.id === searchSource);
    return (match?.name || 'Google Maps').split(/\s+/)[0];
  }, [searchSource, visibleDirectoryProviders]);
  const allFilteredSelected = filtered.length > 0 && filtered.every(b => bulkSelectedIds.has(b.id));

  const targetIdsForAction = bulkSelectedIds.size > 0
    ? Array.from(bulkSelectedIds)
    : filtered.map(b => b.id);
  const targetLeadsForAction = useMemo(() => {
    const idSet = new Set(targetIdsForAction);
    return businesses.filter(b => idSet.has(b.id));
  }, [businesses, targetIdsForAction]);
  const targetWithSites = useMemo(
    () => targetLeadsForAction.filter(b => !(b.has_no_website === true || b.has_no_website === 1 || !b.website)),
    [targetLeadsForAction]
  );

  const handleBulkAudit = async () => {
    if (targetWithSites.length === 0) {
      toast.info('Select or filter leads that have a website to audit.');
      return;
    }
    setIsAuditingBulk(true);
    const res = await bulkAuditWebsites(targetWithSites, { label: 'Auditing selected websites' });
    setIsAuditingBulk(false);
    if (res.error) {
      toast.error(res.error);
    } else if (res.auditedCount === 0 && res.skippedCount > 0) {
      toast.success(`All ${res.skippedCount} websites are already audited (${res.weakCount} weak found).`);
    } else if (res.cancelled) {
      toast.info(`Stopped: audited ${res.auditedCount} sites (${res.weakCount} weak, ${res.healthyCount} healthy).`);
    } else {
      toast.success(`Audited ${res.auditedCount} sites: ${res.weakCount} weak, ${res.healthyCount} healthy.`);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCityOpen(false);
    setIsNicheOpen(false);
    setIsLimitOpen(false);
    if (searchSource === 'google-maps' || searchSource === 'google-maps-fast') {
      runScan(regionInput, category, scanLimit, {
        wholeCity: wholeCityMode,
        fastMode: true,
        extractEmails: false,
        autoPipeline
      });
      return;
    }
    if (!regionInput.trim() || !category.trim()) {
      toast.info('Enter both a keyword and a city to search.');
      return;
    }
    setIsDirectorySearching(true);
    setDirElapsedSec(0);
    const controller = new AbortController();
    dirAbortRef.current = controller;
    const t0 = Date.now();
    try {
      const res = await fetch('/api/search/directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          providerId: searchSource,
          city: regionInput.trim(),
          niche: category.trim(),
          limit: wholeCityMode ? 300 : scanLimit,
          campaignId: activeCampaignId
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || `Directory search failed (HTTP ${res.status})`);
      }
      const directLeads = Array.isArray(data.leads)
        ? data.leads.map((l: any) => ({ ...l, isNewInRun: true }))
        : undefined;
      loadSavedForSearch(regionInput.trim(), category.trim(), directLeads);
      fetchQuarryLeads();
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      const breakdown = Array.isArray(data.providerBreakdown) ? data.providerBreakdown : [];
      if (searchSource === 'all' && breakdown.length > 0) {
        const okCount = breakdown.filter((b: any) => !b.error).length;
        toast.success(`Found ${data.total || 0} unique leads across ${okCount}/${breakdown.length} sources in ${sec}s (${data.newCount || 0} new)`);
      } else {
        toast.success(`Found ${data.total || 0} leads via ${searchSource} in ${sec}s (${data.newCount || 0} new)`);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        toast.info('Fast directory search cancelled');
      } else {
        toast.error(err?.message || 'Fast directory search failed');
      }
    } finally {
      dirAbortRef.current = null;
      setIsDirectorySearching(false);
    }
  };

  const applyCustomLimit = () => {
    const parsed = parseInt(customLimitDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const clamped = Math.max(1, Math.min(10000, parsed));
    setWholeCityMode(false);
    setScanLimit(clamped);
    setCustomLimitDraft(String(clamped));
    setIsLimitOpen(false);
  };

  const resetFilters = () => {
    setWebsiteFilter('any');
    setReviewFilter('any');
    setEmailFilter('any');
    setOnlyNewInRun(false);
    setFilterQuery('');
  };

  return (
    <div className="space-y-4">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Find prospects
          </h1>
          <p className="text-xs text-[var(--q-muted)]">
            Search a trade and a city. Narrow it down, find contact details, then send previews. Nothing sends until you approve it.
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={onOpenAddLead} className="shrink-0">
          <Plus className="w-3.5 h-3.5" />
          <span>Add lead</span>
        </Button>
      </div>

      {/* Unified Single Pill Search Bar */}
      <div className="space-y-1.5 relative z-[1050]">
        <form
          onSubmit={handleSearch}
          className="rounded-2xl border border-[var(--q-border)] bg-[var(--q-card)] p-1.5 flex flex-col md:flex-row items-stretch md:items-center shadow-sm"
        >
          {/* Keyword / Niche */}
          <div className="relative flex-1 px-2.5 py-1 md:border-r border-[var(--q-border)]" ref={nicheRef}>
            <div className="text-[10px] font-medium text-[var(--q-muted)]">Keyword</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Search className="w-3.5 h-3.5 shrink-0 text-[var(--q-muted)]" />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                onFocus={() => { setIsNicheOpen(true); setIsCityOpen(false); }}
                onKeyDown={(e) => { if (e.key === 'Escape') setIsNicheOpen(false); }}
                placeholder="e.g. dentist, roofing, plumbing"
                className="w-full bg-transparent text-sm outline-none text-[var(--q-ink)]"
              />
              {category && (
                <button type="button" onClick={() => setCategory('')} className="p-0.5 text-[var(--q-muted)] cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={() => { setIsNicheOpen(p => !p); setIsCityOpen(false); }} className="p-0.5 text-[var(--q-muted)] cursor-pointer">
                <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', isNicheOpen && 'rotate-180')} />
              </button>
            </div>

            {isNicheOpen && (
              <Card className="absolute left-0 right-0 top-full mt-2 p-1.5 shadow-2xl z-[1200] max-h-60 overflow-y-auto">
                {filteredNiches.map(n => {
                  const hasTpl = templateNiches.some(t => t.toLowerCase() === n.toLowerCase());
                  return (
                    <div
                      key={n}
                      onClick={() => { setCategory(n); setIsNicheOpen(false); }}
                      className="px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between hover:bg-[var(--q-hover)] text-[var(--q-ink)]"
                    >
                      <span>{n}</span>
                      {hasTpl && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-ink)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                          Template ready
                        </span>
                      )}
                    </div>
                  );
                })}
              </Card>
            )}
          </div>

          {/* Location / City */}
          <div className="relative flex-1 px-2.5 py-1 md:border-r border-[var(--q-border)]" ref={cityRef}>
            <div className="text-[10px] font-medium text-[var(--q-muted)]">Location</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[var(--q-muted)]" />
              <input
                type="text"
                value={regionInput}
                onChange={(e) => setRegionInput(e.target.value)}
                onFocus={() => { setIsCityOpen(true); setIsNicheOpen(false); }}
                onKeyDown={(e) => { if (e.key === 'Escape') setIsCityOpen(false); }}
                placeholder="City, address or ZIP"
                className="w-full bg-transparent text-sm outline-none text-[var(--q-ink)]"
              />
              {regionInput && (
                <button type="button" onClick={() => setRegionInput('')} className="p-0.5 text-[var(--q-muted)] cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={() => { setIsCityOpen(p => !p); setIsNicheOpen(false); }} className="p-0.5 text-[var(--q-muted)] cursor-pointer">
                <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', isCityOpen && 'rotate-180')} />
              </button>
            </div>

            {isCityOpen && (
              <Card className="absolute left-0 right-0 top-full mt-2 p-1.5 shadow-2xl z-[1200] max-h-60 overflow-y-auto">
                {filteredCities.map(c => (
                  <div
                    key={c}
                    onClick={() => { setRegionInput(c); setIsCityOpen(false); }}
                    className="px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between hover:bg-[var(--q-hover)] text-[var(--q-ink)]"
                  >
                    <span>{c}</span>
                    {regionInput.trim().toLowerCase() === c.toLowerCase() && <Check className="w-3 h-3 text-[var(--q-ok)]" />}
                  </div>
                ))}
              </Card>
            )}
          </div>

          {/* Options Popover (Source + Coverage / Limit) */}
          <div className="relative px-2 py-1 shrink-0 flex items-center" ref={limitRef}>
            <button
              type="button"
              onClick={() => {
                setIsLimitOpen(p => !p);
                setIsCityOpen(false);
                setIsNicheOpen(false);
              }}
              aria-expanded={isLimitOpen}
              aria-haspopup="dialog"
              aria-label="Search options: source and coverage limit"
              className={cn(
                'h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap',
                isLimitOpen
                  ? 'border-[var(--q-accent-border)] bg-[var(--q-accent-soft)] text-[var(--q-accent)]'
                  : 'border-[var(--q-border)] bg-[var(--q-surface)] text-[var(--q-ink)] hover:border-[var(--q-border-strong)] hover:bg-[var(--q-hover)]'
              )}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Options</span>
              <span className="text-[var(--q-muted)] font-normal">· {sourceShortLabel}</span>
              <ChevronDown className={cn('w-3 h-3 shrink-0 transition-transform text-[var(--q-muted)]', isLimitOpen && 'rotate-180')} />
            </button>

            {isLimitOpen && (
              <Card
                role="dialog"
                aria-label="Search options"
                className="absolute right-0 top-full mt-2 w-72 p-3 shadow-2xl z-[1200] space-y-3 border-[var(--q-border-strong)]"
              >
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider px-0.5 text-[var(--q-muted)]">
                    Source
                  </div>
                  <Select
                    value={searchSource}
                    onChange={(e) => setSearchSource(e.target.value)}
                    aria-label="Lead search source"
                    minMenuWidth={220}
                    className="h-8 w-full"
                  >
                    <option value="google-maps">Google Maps</option>
                    {visibleDirectoryProviders.length > 1 && (
                      <option value="all">All custom sources ({visibleDirectoryProviders.length})</option>
                    )}
                    {visibleDirectoryProviders.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </Select>
                  <button
                    type="button"
                    onClick={() => {
                      setIsLimitOpen(false);
                      if (onAddCustomSource) {
                        onAddCustomSource();
                      } else {
                        setIsCustomSourceModalOpen(true);
                      }
                    }}
                    className="w-full text-left px-1 text-[11px] font-medium text-[var(--q-accent)] hover:underline cursor-pointer"
                  >
                    + Add custom source...
                  </button>
                </div>

                <div className="space-y-2 pt-2.5 border-t border-[var(--q-border)]">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                      Coverage / Limit
                    </span>
                    <span className="text-[10.5px] font-mono text-[var(--q-muted)]">
                      {wholeCityMode ? 'Complete City' : `${scanLimit} leads`}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setWholeCityMode(true);
                      setIsLimitOpen(false);
                    }}
                    className={cn(
                      'w-full p-2.5 rounded-lg text-left transition-colors border cursor-pointer',
                      wholeCityMode
                        ? 'bg-[var(--q-card)] border-[var(--q-ink)] shadow-xs'
                        : 'bg-[var(--q-surface)]/60 border-[var(--q-border)] hover:bg-[var(--q-surface)]'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--q-ink)]">
                        Complete City (All leads)
                      </span>
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-ink)]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                        No cap
                      </span>
                    </div>
                    <p className="text-[10px] mt-0.5 leading-snug text-[var(--q-muted)]">
                      Sweeps every sector of the city with no lead cap until all niche businesses are found.
                    </p>
                  </button>

                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider px-0.5 mb-1 text-[var(--q-muted)]">
                      Quick presets
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[25, 50, 100, 250, 500].map(n => {
                        const active = !wholeCityMode && scanLimit === n;
                        return (
                          <Button
                            key={n}
                            variant={active ? 'default' : 'secondary'}
                            size="xs"
                            onClick={() => {
                              setWholeCityMode(false);
                              setScanLimit(n);
                              setIsLimitOpen(false);
                            }}
                            className="font-mono font-semibold px-0"
                          >
                            {n}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-1.5 border-t border-[var(--q-border)]">
                    <label className="flex items-start gap-2 cursor-pointer select-none px-0.5 py-1 rounded-md hover:bg-[var(--q-surface)]/60">
                      <input
                        type="checkbox"
                        checked={autoPipeline}
                        onChange={(e) => setAutoPipeline(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 rounded accent-[var(--q-ink)] cursor-pointer shrink-0"
                      />
                      <span className="text-[11px] leading-snug text-[var(--q-ink)]">
                        <strong className="font-semibold">Auto-Pipeline</strong>
                        <span className="block text-[10px] text-[var(--q-muted)]">
                          Auto-run Find Emails, Audit &amp; Preview Links after scan (never auto-sends).
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="pt-1.5 border-t border-[var(--q-border)]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider px-0.5 mb-1 text-[var(--q-muted)]">
                      Custom number (1 to 10,000)
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        max={10000}
                        value={customLimitDraft}
                        onChange={(e) => setCustomLimitDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            applyCustomLimit();
                          }
                        }}
                        placeholder="e.g. 300"
                        className="flex-1 h-8 font-mono"
                      />
                      <Button size="sm" onClick={applyCustomLimit} className="shrink-0 font-semibold">
                        Set
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            )}
          </div>

          {/* Primary Search CTA */}
          <Button type="submit" disabled={isScanning || isDirectorySearching} className="h-11 px-6 rounded-xl text-sm font-semibold shrink-0">
            {isScanning || isDirectorySearching ? 'Searching...' : 'Search'}
          </Button>
        </form>

        <p className="text-[11px] px-1 text-[var(--q-muted)]">
          Type any trade or local business and a city, or pick from the dropdowns.
        </p>

        {/* Compact City Coverage Bar (Google Maps sector grid only) */}
        {(searchSource === 'google-maps' || searchSource === 'google-maps-fast') && !isScanning && coverage && coverage.savedLeadsCount > 0 && coverage.totalTiles > 0 && (
          <div className="px-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[11px] font-medium tabular-nums text-[var(--q-ink)]">
                <span className={cn('w-1.5 h-1.5 rounded-full', coverage.remainingCount === 0 ? 'bg-[var(--q-ok)]' : 'bg-amber-500')} />
                {coverage.coveredCount}/{coverage.totalTiles} sectors covered
              </span>
              <span className="font-medium text-[var(--q-ink)]">{coverage.city}</span>
              <span className="text-[var(--q-muted)] tabular-nums">{coverage.savedLeadsCount} saved</span>
              {businesses.length === 0 && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => loadSavedForSearch(regionInput, category)}
                  className="h-6 px-2 text-[11px] font-semibold text-[var(--q-ok)] hover:text-[var(--q-ok)]"
                >
                  Show saved on map
                </Button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {coverage.remainingCount > 0 ? (
                <>
                  <Button
                    size="xs"
                    onClick={() => {
                      setOnlyNewInRun(false);
                      runScan(regionInput, category, scanLimit, {
                        wholeCity: true,
                        resume: true,
                        fastMode: true,
                        extractEmails: false
                      });
                    }}
                    title="Skip already-covered areas and sweep only the remaining uncovered sectors (keeps all saved leads)"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Resume ({coverage.remainingCount} left)</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setOnlyNewInRun(false);
                      runScan(regionInput, category, scanLimit, {
                        wholeCity: wholeCityMode,
                        resume: false,
                        fastMode: true,
                        extractEmails: false
                      });
                    }}
                    title="Sweep all sectors fresh without deleting any existing saved leads"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Fresh rescan</span>
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setOnlyNewInRun(false);
                    runScan(regionInput, category, scanLimit, {
                      wholeCity: true,
                      resume: false,
                      fastMode: true,
                      extractEmails: false
                    });
                  }}
                  title="Re-sweep all sectors to catch newly opened businesses (keeps all existing data)"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Rescan for new openings</span>
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Inline Fast Directory Provider Loading Bar */}
      {isDirectorySearching && !isScanning && (
        <Card className="p-4 space-y-3 border-[var(--q-border)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--q-accent-soft)] border border-[var(--q-accent-border)] text-[var(--q-accent)]">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate text-[var(--q-ink)]">
                  Searching {directoryProviders.find(p => p.id === searchSource)?.name || searchSource} for &ldquo;{category}&rdquo; in {regionInput}
                </div>
                <div className="text-xs text-[var(--q-muted)] tabular-nums">
                  Querying public directory API, deduplicating, and saving to Quarry · {dirElapsedSec}s
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono font-semibold tabular-nums text-[var(--q-accent)]">
                {Math.min(92, 16 + dirElapsedSec * 12)}%
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => dirAbortRef.current?.abort()}
                className="font-medium text-[var(--q-muted)] hover:text-rose-600 hover:border-rose-500/35"
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>Stop</span>
              </Button>
            </div>
          </div>
          <Progress
            value={Math.min(92, 16 + dirElapsedSec * 12)}
            className="h-1.5"
            indicatorClassName="bg-[var(--q-accent)]"
          />
        </Card>
      )}

      {/* Live Inline Google Maps Scan Progress Banner */}
      {isScanning && scanProgress && (
        <Card className="p-4 space-y-3 border-[var(--q-border)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-ink)]">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate text-[var(--q-ink)]">
                  {scanProgress.resume
                    ? 'Resuming Uncovered Sectors'
                    : (scanProgress.wholeCity ? 'Whole City Sweep' : 'Searching Google Maps')} for &ldquo;{scanProgress.keyword}&rdquo; in {scanProgress.city}
                </div>
                <div className="text-xs text-[var(--q-muted)] tabular-nums">
                  {(scanProgress.status === 'deduplicating' || scanProgress.status === 'saving') ? 'Finalizing & saving leads...' : `Area: ${scanProgress.currentSubRegion}`} · <span className="font-mono font-semibold text-[var(--q-ink)]">{scanProgress.uniqueBusinesses || scanProgress.placesHarvested}{scanProgress.wholeCity ? ' raw found' : ` / ${scanProgress.targetLimit}`}</span> · No website: <span className={cn('font-mono font-semibold', scanProgress.noWebsiteCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--q-ink)]')}>{scanProgress.noWebsiteCount}</span> · {scanProgress.elapsedSeconds}s
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono font-semibold tabular-nums text-[var(--q-ink)]">
                {Math.min(99, Math.round(scanProgress.percent))}%
              </span>
              <Button variant="outline" size="sm" onClick={cancelScan} className="font-medium text-[var(--q-muted)] hover:text-rose-600 hover:border-rose-500/35">
                <StopCircle className="w-3.5 h-3.5" />
                <span>Stop search</span>
              </Button>
            </div>
          </div>

          <Progress value={Math.max(8, Math.min(98, scanProgress.percent))} className="h-1.5" indicatorClassName="bg-[var(--q-ink)]" />

          {scanProgress.recentPlaces.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider mr-1 text-[var(--q-muted)]">
                Found live:
              </span>
              {scanProgress.recentPlaces.map((p, idx) => (
                <Badge key={idx} className="truncate max-w-[210px] text-[var(--q-body)]">
                  {(p as any).name || p.business_name || p.title}
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* COMPACT HORIZONTAL FILTER BAR + 2-PANE WORKSPACE: Results | Map */}
      <Card className="overflow-hidden flex flex-col">
        {/* Compact Horizontal Filter Pill Bar */}
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--q-border)] bg-[var(--q-surface)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative mr-1">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
              <Input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={`Filter ${businesses.length} prospects...`}
                className="h-7 pl-8 pr-2.5 w-48 sm:w-56 bg-[var(--q-card)]"
              />
            </div>

            <Button
              variant={websiteFilter === 'any' && emailFilter === 'any' && reviewFilter === 'any' && !onlyNewInRun ? 'default' : 'outline'}
              size="xs"
              onClick={() => {
                setWebsiteFilter('any');
                setEmailFilter('any');
                setReviewFilter('any');
                setOnlyNewInRun(false);
              }}
              className="h-7 px-2.5 text-[11px] tabular-nums"
            >
              All ({businesses.length})
            </Button>

            <Button
              variant={websiteFilter === 'no_website' ? 'default' : 'outline'}
              size="xs"
              onClick={() => setWebsiteFilter(prev => (prev === 'no_website' ? 'any' : 'no_website'))}
              className="h-7 px-2.5 text-[11px] tabular-nums"
            >
              No Website ({noWebsiteCount})
            </Button>

            <Button
              variant={websiteFilter === 'has_website' ? 'default' : 'outline'}
              size="xs"
              onClick={() => setWebsiteFilter(prev => (prev === 'has_website' ? 'any' : 'has_website'))}
              className="h-7 px-2.5 text-[11px] tabular-nums"
            >
              Has Website ({hasWebsiteCount})
            </Button>

            <Button
              variant={websiteFilter === 'weak_site' ? 'default' : 'outline'}
              size="xs"
              onClick={() => setWebsiteFilter(prev => (prev === 'weak_site' ? 'any' : 'weak_site'))}
              className="h-7 px-2.5 text-[11px] tabular-nums"
            >
              Weak Website ({weakWebsiteCount})
            </Button>

            <Button
              variant={emailFilter === 'has_email' ? 'default' : 'outline'}
              size="xs"
              onClick={() => setEmailFilter(prev => (prev === 'has_email' ? 'any' : 'has_email'))}
              className="h-7 px-2.5 text-[11px] tabular-nums"
            >
              Has Email ({emailCount})
            </Button>

            {/* More filters popover */}
            <div className="relative" ref={moreFiltersRef}>
              <Button
                variant={secondaryFilterCount > 0 ? 'secondary' : 'outline'}
                size="xs"
                onClick={() => setIsMoreFiltersOpen(v => !v)}
                aria-expanded={isMoreFiltersOpen}
                aria-haspopup="dialog"
                className={cn(
                  'h-7 px-2.5 text-[11px] gap-1.5',
                  (isMoreFiltersOpen || secondaryFilterCount > 0) && 'border-[var(--q-accent-border)] bg-[var(--q-accent-soft)] text-[var(--q-accent)]'
                )}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>More filters</span>
                {secondaryFilterCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-semibold bg-[var(--q-accent)] text-white tabular-nums">
                    {secondaryFilterCount}
                  </span>
                )}
              </Button>

              {isMoreFiltersOpen && (
                <div
                  role="dialog"
                  aria-label="More filters"
                  className="absolute left-0 top-full mt-1.5 w-60 rounded-xl border border-[var(--q-border-strong)] bg-[var(--q-card)] p-3 shadow-[0_12px_32px_rgba(0,0,0,0.12)] z-[1100] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                      More filters
                    </span>
                    {secondaryFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (websiteFilter === 'has_website') setWebsiteFilter('any');
                          setReviewFilter('any');
                          if (emailFilter === 'needs_email') setEmailFilter('any');
                          setOnlyNewInRun(false);
                        }}
                        className="text-[10.5px] font-medium text-[var(--q-accent)] hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Button
                      variant={websiteFilter === 'has_website' ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => setWebsiteFilter(prev => (prev === 'has_website' ? 'any' : 'has_website'))}
                      className="justify-between h-8 px-2.5 text-[11px] tabular-nums"
                    >
                      <span>Has website</span>
                      <span className="opacity-70">{hasWebsiteCount}</span>
                    </Button>

                    <Button
                      variant={reviewFilter === 'low' ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => setReviewFilter(prev => (prev === 'low' ? 'any' : 'low'))}
                      className="justify-between h-8 px-2.5 text-[11px] tabular-nums"
                    >
                      <span>Under 20 reviews</span>
                      <span className="opacity-70">{lowReviewsCount}</span>
                    </Button>

                    <Button
                      variant={emailFilter === 'needs_email' ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => setEmailFilter(prev => (prev === 'needs_email' ? 'any' : 'needs_email'))}
                      className="justify-between h-8 px-2.5 text-[11px] tabular-nums"
                    >
                      <span>Needs email</span>
                      <span className="opacity-70">{needsEmailCount}</span>
                    </Button>

                    {newInRunCount > 0 && (
                      <Button
                        variant={onlyNewInRun ? 'default' : 'outline'}
                        size="xs"
                        onClick={() => setOnlyNewInRun(prev => !prev)}
                        className="justify-between h-8 px-2.5 text-[11px] tabular-nums"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className={cn('w-1.5 h-1.5 rounded-full', onlyNewInRun ? 'bg-current' : 'bg-[var(--q-ok)]')} />
                          New in this search
                        </span>
                        <span className="opacity-70">+{newInRunCount}</span>
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="xs"
                onClick={resetFilters}
                className="h-7 px-2 text-[11px]"
              >
                Clear
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] shrink-0 text-[var(--q-muted)]">
            <span>
              <strong className="text-[var(--q-ink)]">{filtered.length}</strong> matching · {bulkSelectedIds.size} selected
            </span>
            <Button
              variant={allFilteredSelected ? 'default' : 'secondary'}
              size="xs"
              disabled={filtered.length === 0}
              onClick={() => allFilteredSelected ? clearBulkSelection() : selectAllBulk(filtered.map(b => b.id))}
              title="Select or deselect all prospects currently shown in this filter"
              className="font-semibold"
            >
              <Check className="w-3 h-3" />
              <span>
                {allFilteredSelected
                  ? `Selected all (${filtered.length})`
                  : `Select all (${filtered.length})`}
              </span>
            </Button>
            {bulkSelectedIds.size > 0 && (
              <button
                type="button"
                onClick={clearBulkSelection}
                className="h-7 px-2 rounded-lg text-[11px] font-medium hover:underline text-[var(--q-muted)] cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* 2-Pane Split: Spacious Results List | Map */}
        <div className="grid grid-cols-1 lg:grid-cols-[420px_1fr] min-h-[600px]">
          {/* Pane 1: Results List + Sticky Bottom CTA */}
          <div className="flex flex-col h-[600px] lg:border-r border-[var(--q-border)] bg-[var(--q-card)]">
            <div className="flex-1 overflow-y-auto">
              {filtered.length > 0 ? filtered.slice(0, visibleCount).map(b => {
                const isSelected = b.id === selectedId;
                const isChecked = bulkSelectedIds.has(b.id);
                const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;

                return (
                  <div
                    key={b.id}
                    onClick={() => selectBusiness(b.id)}
                    className={cn(
                      'px-3.5 py-2.5 cursor-pointer flex items-start gap-2.5 transition-colors border-b border-[var(--q-border)] border-l-2',
                      isSelected
                        ? 'bg-[var(--q-surface)]/80 border-l-[var(--q-ink)]'
                        : 'bg-transparent border-l-transparent hover:bg-[var(--q-surface)]/50'
                    )}
                  >
                    <button
                      type="button"
                      onClick={(e) => toggleBulkSelect(b.id, e)}
                      aria-label={`Select ${b.business_name}`}
                      className={cn(
                        'mt-0.5 w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0 border-[1.5px] cursor-pointer',
                        isChecked
                          ? 'bg-[var(--q-cta-bg)] border-[var(--q-cta-bg)] text-[var(--q-cta-fg)]'
                          : 'bg-[var(--q-card)] border-[var(--q-border-strong)]'
                      )}
                    >
                      {isChecked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13px] font-semibold truncate text-[var(--q-ink)]">
                            {b.business_name}
                          </span>
                          {b.isNewInRun === true && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-ink)] shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                              New
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); toggleInterested(b.id); }}
                            title={b.is_interested ? 'Remove from Starred' : 'Star for later research'}
                            aria-label={b.is_interested ? `Unstar ${b.business_name}` : `Star ${b.business_name}`}
                            className={cn(
                              'p-1 rounded hover:bg-[var(--q-hover)] shrink-0 cursor-pointer',
                              b.is_interested ? 'text-amber-500' : 'text-[var(--q-muted)]'
                            )}
                          >
                            <Star className={cn('w-3.5 h-3.5', b.is_interested && 'fill-current')} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onInspect(b); }}
                            title="Inspect business details"
                            className="p-1 rounded hover:bg-[var(--q-hover)] shrink-0 text-[var(--q-muted)] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-[11px] truncate text-[var(--q-muted)]">
                          {Number(b.rating) > 0 ? (
                            <>
                              <span className="font-semibold text-[var(--q-warn)]">{b.rating}★</span> ({b.reviews_count || 0}) · {b.city || 'Local'}
                            </>
                          ) : (
                            [b.city || 'Local', b.phone].filter(Boolean).join(' · ')
                          )}
                        </span>
                        <Badge variant={hasNoWeb ? 'destructive' : 'info'} className="rounded-full text-[10px] px-2 py-0 shrink-0">
                          {hasNoWeb ? 'No website' : 'Has site'}
                        </Badge>
                      </div>
                    </div>
                  </div>
                );
              }) : businesses.length > 0 ? (
                <div className="p-8 text-center space-y-2.5">
                  <div className="text-sm font-semibold text-[var(--q-ink)]">
                    No prospects match your filters
                  </div>
                  <p className="text-xs text-[var(--q-muted)]">
                    {businesses.length} prospects were found in this scan, but none match the active filter pills.
                  </p>
                  <Button variant="secondary" size="sm" onClick={resetFilters} className="font-semibold">
                    Show all {businesses.length} prospects
                  </Button>
                </div>
              ) : (
                <div className="p-8 text-center space-y-1.5">
                  <div className="text-sm font-semibold text-[var(--q-ink)]">
                    {category && regionInput ? `Ready to search "${category}" in ${regionInput}` : 'Find businesses'}
                  </div>
                  <p className="text-xs text-[var(--q-muted)]">
                    Click Search above to pull live Google Maps prospects here and on the map.
                  </p>
                </div>
              )}
              {filtered.length > visibleCount && (
                <div className="p-3 border-t border-[var(--q-border)] bg-[var(--q-surface)]/40 text-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setVisibleCount(prev => prev + 120)}
                    className="w-full"
                  >
                    Show more ({filtered.length - visibleCount} remaining)
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Pane 2: Clean Esri Street / Dark Gray Map */}
          <div className="h-[600px] [&>div]:h-full [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
            <MapView />
          </div>
        </div>
      </Card>

      {/* Calm Floating Action Bar (appears only when leads are selected) */}
      {bulkSelectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 lg:left-[calc(112px+50%)] -translate-x-1/2 z-[1150] px-3 py-2 rounded-xl shadow-[0_12px_36px_rgba(0,0,0,0.16)] flex items-center gap-1.5 bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border-strong)] whitespace-nowrap">
          <span className="text-xs font-semibold tabular-nums px-2 whitespace-nowrap">
            {bulkSelectedIds.size} <span className="font-normal text-[var(--q-muted)]">selected</span>
          </span>
          <div className="w-px h-5 bg-[var(--q-border)] mx-0.5" />
          <Button
            variant="outline"
            size="xs"
            disabled={targetWithSites.length === 0 || isAuditingBulk || Boolean(siteAuditState?.active)}
            onClick={handleBulkAudit}
            title="Check websites for SSL, mobile readiness, booking, and design issues"
          >
            <ShieldAlert className={cn('w-3.5 h-3.5 text-[var(--q-warn)]', (isAuditingBulk || siteAuditState?.active) && 'animate-pulse')} />
            <span>{(isAuditingBulk || siteAuditState?.active) ? 'Checking...' : `Check websites (${targetWithSites.length})`}</span>
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={targetIdsForAction.length === 0}
            onClick={() => onBulkResearch(targetIdsForAction)}
            title="Find verified emails, phones, WhatsApp links, and socials"
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Find emails ({targetIdsForAction.length})</span>
          </Button>
          {!allFilteredSelected && filtered.length > bulkSelectedIds.size && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => selectAllBulk(filtered.map(b => b.id))}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Select all ({filtered.length})</span>
            </Button>
          )}
          <Button
            size="xs"
            disabled={targetIdsForAction.length === 0}
            onClick={onBulkOutreach}
            className="ml-0.5 font-semibold"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Start outreach ({targetIdsForAction.length})</span>
          </Button>
          <Button variant="ghost" size="xs" onClick={clearBulkSelection} className="text-[var(--q-muted)]">
            Clear
          </Button>
        </div>
      )}

      <CustomSourceModal
        isOpen={isCustomSourceModalOpen}
        onClose={() => setIsCustomSourceModalOpen(false)}
        onSaved={(provider) => {
          fetchProviders();
          setSearchSource(provider.id);
        }}
      />
    </div>
  );
}
