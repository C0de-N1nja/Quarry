'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import Fuse from 'fuse.js';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { Search, Check, Radar, Send, Eye } from 'lucide-react';

const MapView = dynamic(() => import('../scanner/MapView'), {
  ssr: false,
  loading: () => (
    <div
      className="w-full h-[520px] rounded-[10px] flex items-center justify-center text-xs font-mono"
      style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
    >
      Loading interactive map...
    </div>
  )
});

interface DiscoverScreenProps {
  onInspect: (b: BusinessItem) => void;
  onBulkResearch: (ids: Array<string | number>) => void;
  onBulkOutreach: () => void;
}

export function DiscoverScreen({ onInspect, onBulkResearch, onBulkOutreach }: DiscoverScreenProps) {
  const {
    searchResult,
    selectedId,
    selectedBusiness,
    selectBusiness,
    filterChip,
    setFilterChip,
    filterQuery,
    setFilterQuery,
    bulkSelectedIds,
    toggleBulkSelect,
    selectAllBulk,
    clearBulkSelection
  } = useQuarry();

  const businesses = searchResult?.businesses || [];

  const fuse = useMemo(() => new Fuse(businesses, {
    keys: ['business_name', 'category', 'city', 'phone', 'email', 'address'],
    threshold: 0.35
  }), [businesses]);

  const filtered = useMemo(() => {
    let list = filterQuery.trim()
      ? fuse.search(filterQuery.trim()).map(r => r.item)
      : businesses;

    return list.filter(b => {
      const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
      if (filterChip === 'no_website' && !hasNoWeb) return false;
      if (filterChip === 'low_reviews' && (b.reviews_count || 0) >= 20) return false;
      if (filterChip === 'unreviewed' && b.email) return true;
      return true;
    });
  }, [businesses, fuse, filterQuery, filterChip]);

  const noWebsiteCount = businesses.filter(b => b.has_no_website === true || b.has_no_website === 1 || !b.website).length;
  const emailCount = businesses.filter(b => Boolean(b.email)).length;
  const previewCount = businesses.filter(b => Boolean(b.preview_url)).length;
  const allFilteredSelected = filtered.length > 0 && filtered.every(b => bulkSelectedIds.has(b.id));

  return (
    <div className="space-y-4 pb-16">
      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="q-card rounded-[10px] px-4 py-3">
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Leads Found</div>
          <div className="text-xl font-semibold font-mono tracking-tight mt-1" style={{ color: 'var(--q-ink)' }}>
            {businesses.length}
          </div>
        </div>
        <div className="q-card rounded-[10px] px-4 py-3">
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>No Website (Hot)</div>
          <div className="text-xl font-semibold font-mono tracking-tight mt-1" style={{ color: 'var(--q-danger)' }}>
            {noWebsiteCount}
          </div>
        </div>
        <div className="q-card rounded-[10px] px-4 py-3">
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Emails Found</div>
          <div className="text-xl font-semibold font-mono tracking-tight mt-1" style={{ color: 'var(--q-ok)' }}>
            {emailCount}
          </div>
        </div>
        <div className="q-card rounded-[10px] px-4 py-3">
          <div className="text-[11px] font-medium" style={{ color: 'var(--q-muted)' }}>Preview Links Ready</div>
          <div className="text-xl font-semibold font-mono tracking-tight mt-1" style={{ color: 'var(--q-accent)' }}>
            {previewCount}
          </div>
        </div>
      </div>

      {/* Layout B: Split Compact List (Left) + Live Map & Selected Strip (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[390px_1fr] gap-4 items-start">
        {/* Left: Compact Lead List */}
        <div className="q-card rounded-[10px] flex flex-col h-[560px] overflow-hidden">
          <div className="p-3 space-y-2.5" style={{ borderBottom: '1px solid var(--q-border)' }}>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Fuzzy search name, phone, area..."
                className="q-input w-full h-8 pl-8 pr-3 rounded-[7px] text-xs outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 flex-wrap">
                {[
                  { id: 'all', label: `All (${businesses.length})` },
                  { id: 'no_website', label: `No Web (${noWebsiteCount})` },
                  { id: 'low_reviews', label: 'Low Rev' }
                ].map(ch => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setFilterChip(ch.id as any)}
                    className={`h-6 px-2.5 rounded-full text-[11px] font-medium transition-colors ${
                      filterChip === ch.id ? 'q-cta' : 'q-btn'
                    }`}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => allFilteredSelected ? clearBulkSelection() : selectAllBulk(filtered.map(b => b.id))}
                className="text-[11px] font-medium hover:underline shrink-0"
                style={{ color: 'var(--q-muted)' }}
              >
                {allFilteredSelected ? 'Deselect' : 'Select All'}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--q-border)' }}>
            {filtered.length > 0 ? filtered.map((b) => {
              const isSelected = b.id === selectedId;
              const isChecked = bulkSelectedIds.has(b.id);
              const hasNoWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;

              return (
                <div
                  key={b.id}
                  onClick={() => selectBusiness(b.id)}
                  onDoubleClick={() => onInspect(b)}
                  className="px-3 py-2.5 cursor-pointer transition-colors flex items-start gap-2.5"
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
                    className="mt-0.5 w-4 h-4 rounded-[4px] flex items-center justify-center shrink-0 transition-colors"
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
                      <span className="text-[11px] font-mono shrink-0" style={{ color: 'var(--q-muted)' }}>
                        {b.rating}★ ({b.reviews_count})
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <span className="text-[11px] truncate" style={{ color: 'var(--q-muted)' }}>
                        {b.category} · {b.city || 'Local'}
                      </span>
                      <span
                        className="text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: hasNoWeb ? 'var(--q-danger-soft)' : 'var(--q-muted-bg)',
                          color: hasNoWeb ? 'var(--q-danger)' : 'var(--q-body)',
                          border: `1px solid ${hasNoWeb ? 'var(--q-danger-border)' : 'var(--q-border)'}`
                        }}
                      >
                        {hasNoWeb ? 'No Website' : 'Has Website'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            }) : (
              <div className="p-8 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                No leads match this filter. Pick a City &amp; Niche above and click Scan Maps.
              </div>
            )}
          </div>
        </div>

        {/* Right: Live Map + Selected Business Quick Strip */}
        <div className="space-y-3">
          <div className="q-card rounded-[10px] overflow-hidden p-1.5">
            <div className="[&>div]:h-[450px] [&>div]:border-0 [&>div]:shadow-none [&>div]:rounded-[8px]">
              <MapView />
            </div>
          </div>

          {selectedBusiness && (
            <div className="q-card rounded-[10px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                    {selectedBusiness.business_name}
                  </span>
                  <span className="text-xs font-mono" style={{ color: 'var(--q-muted)' }}>
                    Score {selectedBusiness.opportunity_score || 50}/100
                  </span>
                </div>
                <div className="text-xs truncate mt-0.5" style={{ color: 'var(--q-muted)' }}>
                  {selectedBusiness.phone || 'No phone'} · {selectedBusiness.email || 'Email not found yet'}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onInspect(selectedBusiness)}
                  className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Inspect</span>
                </button>
                <button
                  type="button"
                  onClick={() => onBulkResearch([selectedBusiness.id])}
                  className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5"
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Find Details</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectAllBulk([selectedBusiness.id]);
                    onBulkOutreach();
                  }}
                  className="q-cta h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Outreach</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Bulk Action Bar */}
      {bulkSelectedIds.size > 0 && (
        <div
          className="fixed bottom-5 left-1/2 lg:left-[calc(116px+50%)] -translate-x-1/2 z-[1150] px-4 py-2 rounded-xl shadow-2xl flex items-center gap-3"
          style={{ backgroundColor: '#18181b', color: '#fafafa', border: '1px solid #27272a' }}
        >
          <span className="text-xs font-mono font-semibold">{bulkSelectedIds.size} selected</span>
          <button
            type="button"
            onClick={() => onBulkResearch(Array.from(bulkSelectedIds))}
            className="h-7 px-3 rounded-[6px] text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: '#27272a', border: '1px solid #3f3f46', color: '#fafafa' }}
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Find Details</span>
          </button>
          <button
            type="button"
            onClick={onBulkOutreach}
            className="h-7 px-3 rounded-[6px] text-xs font-semibold flex items-center gap-1.5"
            style={{ backgroundColor: '#10b981', color: '#052e16' }}
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Outreach</span>
          </button>
          <button
            type="button"
            onClick={clearBulkSelection}
            className="text-xs px-2 py-1 hover:underline"
            style={{ color: '#a1a1aa' }}
          >
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
