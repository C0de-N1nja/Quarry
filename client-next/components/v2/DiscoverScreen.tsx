'use client';

import React, { useMemo, useState, useRef, useEffect } from 'react';
import dynamic from 'next/dynamic';
import Fuse from 'fuse.js';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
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
  StopCircle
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

const PRESET_CITIES = [
  'Dubai, UAE',
  'New York, NY',
  'Austin, TX',
  'Dallas, TX',
  'Houston, TX',
  'Los Angeles, CA',
  'Miami, FL',
  'Chicago, IL',
  'London, UK',
  'Sydney, AU',
  'Melbourne, AU',
  'Hobart, TAS',
  'Toronto, CA'
];

const PRESET_NICHES = [
  'Dentist',
  'Roofing',
  'Plumbing',
  'HVAC',
  'Flooring & Tiling',
  'Electrician',
  'Landscaping',
  'Chiropractor',
  'Med Spa',
  'Auto Detailing',
  'Law Firm',
  'Real Estate',
  'Solar Installation',
  'Kitchen Remodeling'
];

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
    searchHistory,
    runScan,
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
    clearBulkSelection
  } = useQuarry();

  const [websiteFilter, setWebsiteFilter] = useState<'any' | 'no_website' | 'has_website'>('any');
  const [reviewFilter, setReviewFilter] = useState<'any' | 'low'>('any');
  const [emailFilter, setEmailFilter] = useState<'any' | 'has_email' | 'needs_email'>('any');

  const [isNicheOpen, setIsNicheOpen] = useState(false);
  const [isCityOpen, setIsCityOpen] = useState(false);
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const nicheRef = useRef<HTMLDivElement>(null);
  const cityRef = useRef<HTMLDivElement>(null);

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
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const businesses = searchResult?.businesses || [];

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
      return true;
    });
  }, [businesses, fuse, filterQuery, websiteFilter, reviewFilter, emailFilter]);

  const allCities = Array.from(new Set([...searchHistory, ...PRESET_CITIES]));
  const filteredCities = allCities.filter(c =>
    !regionInput.trim() || c.toLowerCase().includes(regionInput.trim().toLowerCase())
  );

  const allNiches = Array.from(new Set([...templateNiches, ...PRESET_NICHES]));
  const filteredNiches = allNiches.filter(n =>
    !category.trim() || n.toLowerCase().includes(category.trim().toLowerCase())
  );

  const noWebsiteCount = businesses.filter(b => b.has_no_website === true || b.has_no_website === 1 || !b.website).length;
  const emailCount = businesses.filter(b => Boolean(b.email)).length;
  const previewCount = businesses.filter(b => Boolean(b.preview_url)).length;
  const hasActiveFilters = websiteFilter !== 'any' || reviewFilter !== 'any' || emailFilter !== 'any' || Boolean(filterQuery.trim());
  const allFilteredSelected = filtered.length > 0 && filtered.every(b => bulkSelectedIds.has(b.id));

  const targetIdsForAction = bulkSelectedIds.size > 0
    ? Array.from(bulkSelectedIds)
    : filtered.slice(0, 10).map(b => b.id);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setIsCityOpen(false);
    setIsNicheOpen(false);
    runScan(regionInput, category, scanLimit);
  };

  const resetFilters = () => {
    setWebsiteFilter('any');
    setReviewFilter('any');
    setEmailFilter('any');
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

          {/* Leads Limit */}
          <div className="px-3 py-1 md:w-36 shrink-0">
            <div className="text-[10px] font-medium" style={{ color: 'var(--q-muted)' }}>Max results</div>
            <select
              value={scanLimit}
              onChange={(e) => setScanLimit(Number(e.target.value))}
              aria-label="Max results"
              className="w-full bg-transparent text-sm font-medium outline-none cursor-pointer mt-0.5"
              style={{ color: 'var(--q-ink)' }}
            >
              <option value={10}>10 leads</option>
              <option value={20}>20 leads</option>
              <option value={50}>50 leads</option>
              <option value={100}>100 leads</option>
            </select>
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
                  Searching Google Maps for &ldquo;{scanProgress.keyword}&rdquo; in {scanProgress.city}
                </div>
                <div className="text-xs" style={{ color: 'var(--q-muted)' }}>
                  Area: {scanProgress.currentSubRegion} · Found <span className="font-mono font-semibold" style={{ color: 'var(--q-ink)' }}>{scanProgress.uniqueBusinesses || scanProgress.placesHarvested} / {scanProgress.targetLimit}</span> · No website: <span className="font-mono font-semibold" style={{ color: 'var(--q-danger)' }}>{scanProgress.noWebsiteCount}</span> · {scanProgress.elapsedSeconds}s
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
                  {p.business_name || p.title}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Connected 4-Metric Hairline Strip */}
      <div className="q-card rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x overflow-hidden" style={{ borderColor: 'var(--q-border)' }}>
        <div className="px-4 py-2.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Prospects found</div>
          <div className="text-lg font-semibold font-mono" style={{ color: 'var(--q-ink)' }}>{businesses.length}</div>
        </div>
        <div className="px-4 py-2.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>No website (hot)</div>
          <div className="text-lg font-semibold font-mono" style={{ color: 'var(--q-danger)' }}>{noWebsiteCount}</div>
        </div>
        <div className="px-4 py-2.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Emails found</div>
          <div className="text-lg font-semibold font-mono" style={{ color: 'var(--q-ok)' }}>{emailCount}</div>
        </div>
        <div className="px-4 py-2.5" style={{ borderColor: 'var(--q-border)' }}>
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Preview links ready</div>
          <div className="text-lg font-semibold font-mono" style={{ color: 'var(--q-accent)' }}>{previewCount}</div>
        </div>
      </div>

      {/* UNIFIED 3-PANE WORKSPACE CONTAINER: Filters | Results | Map */}
      <div className="q-card rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-[196px_360px_1fr] min-h-[540px]">
        {/* Pane 1: Narrow Filters Rail */}
        <div
          className="p-4 space-y-5 lg:border-r"
          style={{ borderColor: 'var(--q-border)', backgroundColor: 'var(--q-card)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--q-muted)' }}>
              Filters
            </span>
            {hasActiveFilters && (
              <button type="button" onClick={resetFilters} className="text-[11px] font-medium hover:underline" style={{ color: 'var(--q-muted)' }}>
                Clear
              </button>
            )}
          </div>

          {/* Website Problem */}
          <div className="space-y-2">
            <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>Website problem</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'any', label: 'Any' },
                { id: 'no_website', label: 'No website' },
                { id: 'has_website', label: 'Has website' }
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
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--q-muted)' }}>
              Deeper email and social checks run free when you click Find details.
            </p>
          </div>

          {/* Reviews */}
          <div className="space-y-2 pt-3" style={{ borderTop: '1px solid var(--q-border)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>Reviews</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'any', label: 'Any' },
                { id: 'low', label: 'Under 20' }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setReviewFilter(opt.id as any)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                    reviewFilter === opt.id ? 'q-cta' : 'q-btn'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Contact */}
          <div className="space-y-2 pt-3" style={{ borderTop: '1px solid var(--q-border)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--q-ink)' }}>Contact info</div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'any', label: 'Any' },
                { id: 'has_email', label: 'Has email' },
                { id: 'needs_email', label: 'Needs email' }
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEmailFilter(opt.id as any)}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                    emailFilter === opt.id ? 'q-cta' : 'q-btn'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Pane 2: Results List + Sticky Bottom CTA */}
        <div
          className="flex flex-col h-[540px] lg:border-r"
          style={{ borderColor: 'var(--q-border)', backgroundColor: 'var(--q-card)' }}
        >
          <div className="p-3 space-y-2" style={{ borderBottom: '1px solid var(--q-border)' }}>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={`Filter ${filtered.length} prospects...`}
                className="q-input w-full h-8 pl-8 pr-3 rounded-lg text-xs outline-none"
              />
            </div>
            <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--q-muted)' }}>
              <span>{filtered.length} matching · {bulkSelectedIds.size} selected</span>
              <button
                type="button"
                onClick={() => allFilteredSelected ? clearBulkSelection() : selectAllBulk(filtered.map(b => b.id))}
                className="font-medium hover:underline"
                style={{ color: 'var(--q-ink)' }}
              >
                {allFilteredSelected ? 'Clear selection' : 'Select all'}
              </button>
            </div>
          </div>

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
                      <span className="text-[13px] font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                        {b.business_name}
                      </span>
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
            }) : (
              <div className="p-8 text-center space-y-1.5">
                <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>Find businesses</div>
                <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                  Search a keyword and a location above to see them here and on the map.
                </p>
              </div>
            )}
          </div>

          {/* Sticky Bottom CTA (WarmyBiz Pattern) */}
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

        {/* Pane 3: Clean CartoDB Positron / Dark Matter Map */}
        <div className="h-[540px] [&>div]:h-full [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
          <MapView />
        </div>
      </div>
    </div>
  );
}
