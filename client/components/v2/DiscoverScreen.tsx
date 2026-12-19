'use client';

import React, { useMemo, useState, useRef, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Fuse from 'fuse.js';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem, CityCoverage } from '@/types/quarry';
import { PRESET_CITIES, PRESET_NICHES } from '@/constants/presets';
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
  RotateCcw
} from 'lucide-react';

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
}

export function DiscoverScreen({
  onInspect,
  onOpenAddLead,
  onBulkResearch,
  onBulkOutreach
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
    toggleInterested
  } = useQuarry();

  const [websiteFilter, setWebsiteFilter] = useState<'any' | 'no_website' | 'has_website'>('any');
  const [reviewFilter, setReviewFilter] = useState<'any' | 'low'>('any');
  const [emailFilter, setEmailFilter] = useState<'any' | 'has_email' | 'needs_email'>('any');
  const [onlyNewInRun, setOnlyNewInRun] = useState<boolean>(false);
  const [coverage, setCoverage] = useState<CityCoverage | null>(null);
  const prevScanningRef = useRef<boolean>(false);

  const [isNicheOpen, setIsNicheOpen] = useState(false);
  const [isCityOpen, setIsCityOpen] = useState(false);
  const [isLimitOpen, setIsLimitOpen] = useState(false);
  const [customLimitDraft, setCustomLimitDraft] = useState(String(scanLimit || 100));
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const nicheRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<HTMLDivElement>(null);
  const limitRef = useRef<HTMLDivElement>(null);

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
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (nicheRef.current && !nicheRef.current.contains(e.target as Node)) setIsNicheOpen(false);
      if (cityRef.current && !cityRef.current.contains(e.target as Node)) setIsCityOpen(false);
      if (limitRef.current && !limitRef.current.contains(e.target as Node)) setIsLimitOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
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

  const fuse = useMemo(() => new Fuse(businesses, {
    keys: ['business_name', 'category', 'city', 'phone', 'email', 'address'],
    threshold: 0.35
  }), [businesses]);

  const filtered = useMemo(() => {
    const list = filterQuery.trim()
      ? fuse.search(filterQuery.trim()).map(r => r.item)
      : businesses;

    return list.filter(b => {
      const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
      if (websiteFilter === 'no_website' && !hasNoWeb) return false;
      if (websiteFilter === 'has_website' && hasNoWeb) return false;
      if (reviewFilter === 'low' && (b.reviews_count || 0) >= 20) return false;
      if (emailFilter === 'has_email' && !b.email) return false;
      if (emailFilter === 'needs_email' && b.email) return false;
      if (onlyNewInRun && b.isNewInRun !== true) return false;
      return true;
    });
  }, [businesses, fuse, filterQuery, websiteFilter, reviewFilter, emailFilter, onlyNewInRun]);

  const allCities = Array.from(new Set([...searchHistory, ...PRESET_CITIES]));
  const filteredCities = allCities.filter(c =>
    !regionInput.trim() || c.toLowerCase().includes(regionInput.trim().toLowerCase())
  );

  const allNiches = Array.from(new Set([...templateNiches, ...PRESET_NICHES]));
  const filteredNiches = allNiches.filter(n =>
    !category.trim() || n.toLowerCase().includes(category.trim().toLowerCase())
  );

  const noWebsiteCount = businesses.filter(b => b.has_no_website === true || b.has_no_website === 1 || !b.website).length;
  const hasWebsiteCount = businesses.length - noWebsiteCount;
  const lowReviewsCount = businesses.filter(b => (b.reviews_count || 0) < 20).length;
  const emailCount = businesses.filter(b => Boolean(b.email)).length;
  const needsEmailCount = businesses.length - emailCount;
  const newInRunCount = businesses.filter(b => b.isNewInRun === true).length;
  const previewCount = businesses.filter(b => Boolean(b.preview_url)).length;
  const hasActiveFilters = websiteFilter !== 'any' || reviewFilter !== 'any' || emailFilter !== 'any' || onlyNewInRun || Boolean(filterQuery.trim());
  const allFilteredSelected = filtered.length > 0 && filtered.every(b => bulkSelectedIds.has(b.id));

  const targetIdsForAction = bulkSelectedIds.size > 0
    ? Array.from(bulkSelectedIds)
    : filtered.map(b => b.id);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setIsCityOpen(false);
    setIsNicheOpen(false);
    setIsLimitOpen(false);
    runScan(regionInput, category, scanLimit, { wholeCity: wholeCityMode });
  };

  const applyCustomLimit = () => {
    const parsed = parseInt(customLimitDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const clamped = Math.max(1, Math.min(2000, parsed));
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
      {/* Inline Page Header (WarmyBiz Pattern) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            Find prospects
          </h1>
          <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
            Search a trade and a city. Narrow it down, find contact details, then send previews. Nothing sends until you approve it.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAddLead}
          className="q-btn h-8 px-3 rounded-[9px] text-xs font-medium flex items-center gap-1.5 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add lead</span>
        </button>
      </div>

      {/* Unified Single Pill Search Bar (WarmyBiz Pattern) */}
      <div className="space-y-1.5 relative z-[1050]">
        <form
          onSubmit={handleSearch}
          className="q-card rounded-2xl p-1.5 flex flex-col md:flex-row items-stretch md:items-center shadow-sm"
        >
          {/* Keyword / Niche */}
          <div className="relative flex-1 px-2.5 py-1 md:border-r" style={{ borderColor: 'var(--q-border)' }} ref={nicheRef}>
            <div className="text-[10px] font-medium" style={{ color: 'var(--q-muted)' }}>Keyword</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--q-muted)' }} />
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                onFocus={() => { setIsNicheOpen(true); setIsCityOpen(false); }}
                onKeyDown={(e) => { if (e.key === 'Escape') setIsNicheOpen(false); }}
                placeholder="e.g. dentist, roofing, plumbing"
                className="w-full bg-transparent text-sm outline-none"
                style={{ color: 'var(--q-ink)' }}
              />
              {category && (
                <button type="button" onClick={() => setCategory('')} className="p-0.5" style={{ color: 'var(--q-muted)' }}>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={() => { setIsNicheOpen(p => !p); setIsCityOpen(false); }} className="p-0.5" style={{ color: 'var(--q-muted)' }}>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isNicheOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>

            {isNicheOpen && (
              <div
                className="absolute left-0 right-0 top-full mt-2 rounded-xl p-1.5 shadow-2xl z-[1200] max-h-60 overflow-y-auto"
                style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
              >
                {filteredNiches.map(n => {
                  const hasTpl = templateNiches.some(t => t.toLowerCase() === n.toLowerCase());
                  return (
                    <div
                      key={n}
                      onClick={() => { setCategory(n); setIsNicheOpen(false); }}
                      className="px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between hover:bg-[var(--q-hover)]"
                      style={{ color: 'var(--q-ink)' }}
                    >
                      <span>{n}</span>
                      {hasTpl && (
                        <span
                          className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                          style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                        >
                          Template ready
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Location / City */}
          <div className="relative flex-1 px-2.5 py-1 md:border-r" style={{ borderColor: 'var(--q-border)' }} ref={cityRef}>
            <div className="text-[10px] font-medium" style={{ color: 'var(--q-muted)' }}>Location</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--q-muted)' }} />
              <input
                type="text"
                value={regionInput}
                onChange={(e) => setRegionInput(e.target.value)}
                onFocus={() => { setIsCityOpen(true); setIsNicheOpen(false); }}
                onKeyDown={(e) => { if (e.key === 'Escape') setIsCityOpen(false); }}
                placeholder="City, address or ZIP"
                className="w-full bg-transparent text-sm outline-none"
                style={{ color: 'var(--q-ink)' }}
              />
              {regionInput && (
                <button type="button" onClick={() => setRegionInput('')} className="p-0.5" style={{ color: 'var(--q-muted)' }}>
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={() => { setIsCityOpen(p => !p); setIsNicheOpen(false); }} className="p-0.5" style={{ color: 'var(--q-muted)' }}>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isCityOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>

            {isCityOpen && (
              <div
                className="absolute left-0 right-0 top-full mt-2 rounded-xl p-1.5 shadow-2xl z-[1200] max-h-60 overflow-y-auto"
                style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)' }}
              >
                {filteredCities.map(c => (
                  <div
                    key={c}
                    onClick={() => { setRegionInput(c); setIsCityOpen(false); }}
                    className="px-2.5 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between hover:bg-[var(--q-hover)]"
                    style={{ color: 'var(--q-ink)' }}
                  >
                    <span>{c}</span>
                    {regionInput.trim().toLowerCase() === c.toLowerCase() && <Check className="w-3 h-3" style={{ color: 'var(--q-ok)' }} />}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Leads Limit: Custom Number or Whole City (Auto) */}
          <div className="relative px-3 py-1 md:w-44 shrink-0" ref={limitRef}>
            <div className="text-[10px] font-medium" style={{ color: 'var(--q-muted)' }}>Coverage / Limit</div>
            <button
              type="button"
              onClick={() => {
                setIsLimitOpen(p => !p);
                setIsCityOpen(false);
                setIsNicheOpen(false);
              }}
              aria-label="Coverage and lead limit"
              className="w-full flex items-center justify-between gap-1.5 text-sm font-medium mt-0.5 text-left"
              style={{ color: wholeCityMode ? 'var(--q-ok)' : 'var(--q-ink)' }}
            >
              <span className="truncate">
                {wholeCityMode ? 'Whole City (Auto)' : `${scanLimit} leads`}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${isLimitOpen ? 'rotate-180' : ''}`} style={{ color: 'var(--q-muted)' }} />
            </button>

            {isLimitOpen && (
              <div
                className="absolute right-0 top-full mt-2 w-64 rounded-xl p-2 shadow-2xl z-[1200] space-y-2"
                style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border-strong)' }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setWholeCityMode(true);
                    setIsLimitOpen(false);
                  }}
                  className="w-full p-2.5 rounded-lg text-left transition-colors"
                  style={{
                    backgroundColor: wholeCityMode ? 'var(--q-ok-soft)' : 'var(--q-surface)',
                    border: `1px solid ${wholeCityMode ? 'var(--q-ok-border)' : 'var(--q-border)'}`
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold" style={{ color: wholeCityMode ? 'var(--q-ok)' : 'var(--q-ink)' }}>
                      Whole City (Auto)
                    </span>
                    <span
                      className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                      style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                    >
                      Full sweep
                    </span>
                  </div>
                  <p className="text-[10px] mt-0.5 leading-snug" style={{ color: 'var(--q-muted)' }}>
                    Sweeps all city districts automatically and stops when no new businesses remain (up to 1,500).
                  </p>
                </button>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider px-1 mb-1" style={{ color: 'var(--q-muted)' }}>
                    Quick presets
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[25, 50, 100, 250, 500].map(n => {
                      const active = !wholeCityMode && scanLimit === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          onClick={() => {
                            setWholeCityMode(false);
                            setScanLimit(n);
                            setIsLimitOpen(false);
                          }}
                          className={`h-7 rounded-lg text-[11px] font-mono font-semibold transition-colors ${
                            active ? 'q-cta' : 'q-btn'
                          }`}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-1.5" style={{ borderTop: '1px solid var(--q-border)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-wider px-1 mb-1" style={{ color: 'var(--q-muted)' }}>
                    Custom number (1 to 2,000)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={2000}
                      value={customLimitDraft}
                      onChange={(e) => setCustomLimitDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          applyCustomLimit();
                        }
                      }}
                      placeholder="e.g. 300"
                      className="q-input flex-1 h-8 px-2.5 rounded-lg text-xs font-mono outline-none"
                    />
                    <button
                      type="button"
                      onClick={applyCustomLimit}
                      className="q-cta h-8 px-3 rounded-lg text-xs font-semibold shrink-0"
                    >
                      Set
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Primary Search CTA */}
          <button
            type="submit"
            disabled={isScanning}
            className="q-cta h-11 px-6 rounded-xl text-sm font-semibold shrink-0 disabled:opacity-50"
          >
            {isScanning ? 'Searching...' : 'Search'}
          </button>
        </form>

        <p className="text-[11px] px-1" style={{ color: 'var(--q-muted)' }}>
          Type any trade or local business and a city, or pick from the dropdowns.
        </p>

        {/* Incremental City Coverage Strip (only shown when prior saved leads exist for this Niche + City) */}
        {!isScanning && coverage && coverage.savedLeadsCount > 0 && coverage.totalTiles > 0 && (
          <div
            className="q-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
            style={{ backgroundColor: 'var(--q-surface)', borderColor: 'var(--q-border)' }}
          >
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <div className="flex items-center gap-1" title="City GPS sector coverage">
                {coverage.tiles.map(t => (
                  <span
                    key={t.label}
                    title={`${t.label}: ${t.savedInTile} saved (${t.status === 'covered' ? (t.source === 'recorded' ? 'scanned' : 'covered') : 'remaining'})`}
                    className="w-2 h-2 rounded-full inline-block"
                    style={{
                      backgroundColor: t.status === 'covered' ? 'var(--q-ok)' : 'transparent',
                      border: `1.5px solid ${t.status === 'covered' ? 'var(--q-ok)' : 'var(--q-border-strong)'}`
                    }}
                  />
                ))}
              </div>
              <div className="text-xs flex flex-wrap items-center gap-1.5" style={{ color: 'var(--q-body)' }}>
                <span className="font-semibold" style={{ color: 'var(--q-ink)' }}>
                  {coverage.city}
                </span>
                <span style={{ color: 'var(--q-muted)' }}>·</span>
                <span className="font-mono font-semibold" style={{ color: 'var(--q-ink)' }}>
                  {coverage.savedLeadsCount} saved
                </span>
                <span style={{ color: 'var(--q-muted)' }}>·</span>
                <span>
                  <strong style={{ color: coverage.remainingCount === 0 ? 'var(--q-ok)' : 'var(--q-ink)' }}>
                    {coverage.coveredCount}/{coverage.totalTiles}
                  </strong>{' '}
                  sectors covered
                </span>
                {businesses.length === 0 && (
                  <button
                    type="button"
                    onClick={() => loadSavedForSearch(regionInput, category)}
                    className="ml-1 text-[11px] font-semibold hover:underline"
                    style={{ color: 'var(--q-ok)' }}
                  >
                    Show saved on map
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {coverage.remainingCount > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyNewInRun(false);
                      runScan(regionInput, category, scanLimit, { wholeCity: true, resume: true });
                    }}
                    className="q-cta h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                    title="Skip already-covered areas and sweep only the remaining uncovered sectors (keeps all saved leads)"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Resume scan ({coverage.remainingCount} {coverage.remainingCount === 1 ? 'sector' : 'sectors'} left)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyNewInRun(false);
                      runScan(regionInput, category, scanLimit, { wholeCity: wholeCityMode, resume: false });
                    }}
                    className="q-btn h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                    title="Sweep all sectors fresh without deleting any existing saved leads"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Fresh rescan</span>
                  </button>
                </>
              ) : (
                <>
                  <span
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-full"
                    style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                  >
                    All {coverage.totalTiles}/{coverage.totalTiles} sectors covered
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyNewInRun(false);
                      runScan(regionInput, category, scanLimit, { wholeCity: true, resume: false });
                    }}
                    className="q-btn h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                    title="Re-sweep all sectors to catch newly opened businesses (keeps all existing data)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Rescan for new openings</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Inline Google Maps Scan Progress Banner */}
      {isScanning && scanProgress && (
        <div
          className="q-card rounded-2xl p-4 space-y-3"
          style={{ borderColor: 'var(--q-ok-border)', backgroundColor: 'var(--q-card)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)' }}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                  {scanProgress.resume
                    ? 'Resuming Uncovered Sectors'
                    : (scanProgress.wholeCity ? 'Whole City Sweep' : 'Searching Google Maps')} for &ldquo;{scanProgress.keyword}&rdquo; in {scanProgress.city}
                </div>
                <div className="text-xs" style={{ color: 'var(--q-muted)' }}>
                  Area: {scanProgress.currentSubRegion} · Found <span className="font-mono font-semibold" style={{ color: 'var(--q-ink)' }}>{scanProgress.uniqueBusinesses || scanProgress.placesHarvested}{scanProgress.wholeCity ? ' unique' : ` / ${scanProgress.targetLimit}`}</span> · No website: <span className="font-mono font-semibold" style={{ color: 'var(--q-danger)' }}>{scanProgress.noWebsiteCount}</span> · {scanProgress.elapsedSeconds}s
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono font-semibold" style={{ color: 'var(--q-ok)' }}>
                {Math.min(99, Math.round(scanProgress.percent))}%
              </span>
              <button
                type="button"
                onClick={cancelScan}
                className="q-btn h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5"
                style={{ color: 'var(--q-danger)' }}
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>Stop search</span>
              </button>
            </div>
          </div>

          <div className="w-full h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--q-muted-bg)' }}>
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.max(8, Math.min(98, scanProgress.percent))}%`, backgroundColor: 'var(--q-ok)' }}
            />
          </div>

          {scanProgress.recentPlaces.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider mr-1" style={{ color: 'var(--q-muted)' }}>
                Found live:
              </span>
              {scanProgress.recentPlaces.map((p, idx) => (
                <span
                  key={idx}
                  className="text-[11px] px-2 py-0.5 rounded-full truncate max-w-[210px]"
                  style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)', color: 'var(--q-body)' }}
                >
                  {(p as any).name || p.business_name || p.title}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* COMPACT HORIZONTAL FILTER BAR + 2-PANE WORKSPACE: Results | Map */}
      <div className="q-card rounded-2xl overflow-hidden flex flex-col">
        {/* Compact Horizontal Filter Pill Bar */}
        <div
          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
          style={{ borderBottom: '1px solid var(--q-border)', backgroundColor: 'var(--q-surface)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative mr-1">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={`Filter ${businesses.length} prospects...`}
                className="q-input h-7 pl-8 pr-2.5 rounded-lg text-xs w-48 sm:w-56 outline-none"
              />
            </div>

            {[
              { id: 'any', label: `All (${businesses.length})` },
              { id: 'no_website', label: `No website (${noWebsiteCount})` },
              { id: 'has_website', label: `Has website (${hasWebsiteCount})` }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setWebsiteFilter(opt.id as any)}
                className={`h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                  websiteFilter === opt.id ? 'q-cta' : 'q-btn'
                }`}
              >
                {opt.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setReviewFilter(prev => (prev === 'low' ? 'any' : 'low'))}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                reviewFilter === 'low' ? 'q-cta' : 'q-btn'
              }`}
            >
              Under 20 reviews ({lowReviewsCount})
            </button>

            <button
              type="button"
              onClick={() => setEmailFilter(prev => (prev === 'has_email' ? 'any' : 'has_email'))}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                emailFilter === 'has_email' ? 'q-cta' : 'q-btn'
              }`}
            >
              Has email ({emailCount})
            </button>

            <button
              type="button"
              onClick={() => setEmailFilter(prev => (prev === 'needs_email' ? 'any' : 'needs_email'))}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                emailFilter === 'needs_email' ? 'q-cta' : 'q-btn'
              }`}
            >
              Needs email ({needsEmailCount})
            </button>

            {newInRunCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyNewInRun(prev => !prev)}
                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold transition-colors ${
                  onlyNewInRun ? 'q-cta' : ''
                }`}
                style={!onlyNewInRun ? {
                  backgroundColor: 'var(--q-ok-soft)',
                  color: 'var(--q-ok)',
                  border: '1px solid var(--q-ok-border)'
                } : undefined}
              >
                New (+{newInRunCount})
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-7 px-2 text-[11px] font-medium hover:underline"
                style={{ color: 'var(--q-muted)' }}
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] shrink-0" style={{ color: 'var(--q-muted)' }}>
            <span>
              <strong style={{ color: 'var(--q-ink)' }}>{filtered.length}</strong> matching · {bulkSelectedIds.size} selected
            </span>
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={() => allFilteredSelected ? clearBulkSelection() : selectAllBulk(filtered.map(b => b.id))}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
                allFilteredSelected ? 'q-cta' : 'q-btn'
              }`}
              title="Select or deselect all prospects currently shown in this filter"
            >
              <Check className="w-3 h-3" />
              <span>
                {allFilteredSelected
                  ? `Selected all (${filtered.length})`
                  : `Select all (${filtered.length})`}
              </span>
            </button>
            {bulkSelectedIds.size > 0 && (
              <button
                type="button"
                onClick={clearBulkSelection}
                className="h-7 px-2 rounded-lg text-[11px] font-medium hover:underline"
                style={{ color: 'var(--q-muted)' }}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* 2-Pane Split: Spacious Results List | Map */}
        <div className="grid grid-cols-1 lg:grid-cols-[420px_1fr] min-h-[600px]">
          {/* Pane 1: Results List + Sticky Bottom CTA */}
          <div
            className="flex flex-col h-[600px] lg:border-r"
            style={{ borderColor: 'var(--q-border)', backgroundColor: 'var(--q-card)' }}
          >
            <div className="flex-1 overflow-y-auto">
              {filtered.length > 0 ? filtered.map(b => {
                const isSelected = b.id === selectedId;
                const isChecked = bulkSelectedIds.has(b.id);
                const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;

                return (
                  <div
                    key={b.id}
                    onClick={() => selectBusiness(b.id)}
                    className="px-3.5 py-2.5 cursor-pointer flex items-start gap-2.5 transition-colors"
                    style={{
                      backgroundColor: isSelected ? 'var(--q-accent-soft)' : 'transparent',
                      borderLeft: isSelected ? '2px solid var(--q-accent)' : '2px solid transparent',
                      borderBottom: '1px solid var(--q-border)'
                    }}
                  >
                    <button
                      type="button"
                      onClick={(e) => toggleBulkSelect(b.id, e)}
                      aria-label={`Select ${b.business_name}`}
                      className="mt-0.5 w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: isChecked ? 'var(--q-cta-bg)' : 'var(--q-card)',
                        border: `1.5px solid ${isChecked ? 'var(--q-cta-bg)' : 'var(--q-border-strong)'}`,
                        color: 'var(--q-cta-fg)'
                      }}
                    >
                      {isChecked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13px] font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                            {b.business_name}
                          </span>
                          {b.isNewInRun === true && (
                            <span
                              className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                              style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                            >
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
                            className="p-1 rounded hover:bg-[var(--q-hover)] shrink-0"
                            style={{ color: b.is_interested ? '#f59e0b' : 'var(--q-muted)' }}
                          >
                            <Star className={`w-3.5 h-3.5 ${b.is_interested ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onInspect(b); }}
                            title="Inspect business details"
                            className="p-1 rounded hover:bg-[var(--q-hover)] shrink-0"
                            style={{ color: 'var(--q-muted)' }}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-[11px] truncate" style={{ color: 'var(--q-muted)' }}>
                          <span className="font-semibold" style={{ color: 'var(--q-warn)' }}>{b.rating}★</span> ({b.reviews_count}) · {b.city || 'Local'}
                        </span>
                        <span
                          className="text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: hasNoWeb ? 'var(--q-danger-soft)' : 'var(--q-info-soft)',
                            color: hasNoWeb ? 'var(--q-danger)' : 'var(--q-info)',
                            border: `1px solid ${hasNoWeb ? 'var(--q-danger-border)' : 'var(--q-info-border)'}`
                          }}
                        >
                          {hasNoWeb ? 'No website' : 'Has site'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }) : businesses.length > 0 ? (
                <div className="p-8 text-center space-y-2.5">
                  <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                    No prospects match your filters
                  </div>
                  <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                    {businesses.length} prospects were found in this scan, but none match the active filter pills.
                  </p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="q-btn h-8 px-3 rounded-lg text-xs font-semibold"
                  >
                    Show all {businesses.length} prospects
                  </button>
                </div>
              ) : (
                <div className="p-8 text-center space-y-1.5">
                  <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
                    {category && regionInput ? `Ready to search "${category}" in ${regionInput}` : 'Find businesses'}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                    Click Search above to pull live Google Maps prospects here and on the map.
                  </p>
                </div>
              )}
            </div>

            {/* Sticky Bottom CTA */}
            <div className="p-3 space-y-2" style={{ borderTop: '1px solid var(--q-border)', backgroundColor: 'var(--q-surface)' }}>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={targetIdsForAction.length === 0}
                  onClick={() => onBulkResearch(targetIdsForAction)}
                  className="q-btn flex-1 h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Find details ({targetIdsForAction.length})</span>
                </button>
                <button
                  type="button"
                  disabled={targetIdsForAction.length === 0}
                  onClick={() => {
                    if (bulkSelectedIds.size === 0) selectAllBulk(targetIdsForAction);
                    onBulkOutreach();
                  }}
                  className="q-cta flex-1 h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Start outreach</span>
                </button>
              </div>
              <div className="text-center text-[10px]" style={{ color: 'var(--q-muted)' }}>
                Nothing sends until you approve it
              </div>
            </div>
          </div>

          {/* Pane 2: Clean Esri Street / Dark Gray Map */}
          <div className="h-[600px] [&>div]:h-full [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
            <MapView />
          </div>
        </div>
      </div>
    </div>
  );
}
