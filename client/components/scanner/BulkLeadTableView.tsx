'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  flexRender,
  createColumnHelper,
  SortingState
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import Fuse from 'fuse.js';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { toast } from 'sonner';
import {
  ArrowUpDown,
  Search,
  Layers,
  CloudUpload,
  CheckSquare,
  Square,
  Globe,
  AlertTriangle,
  ExternalLink,
  Radar
} from 'lucide-react';

const columnHelper = createColumnHelper<BusinessItem>();

interface BulkLeadTableViewProps {
  onInspectLead: (id: string | number) => void;
}

export function BulkLeadTableView({ onInspectLead }: BulkLeadTableViewProps) {
  const {
    searchResult,
    bulkSelectedIds,
    toggleBulkSelect,
    selectAllBulk,
    clearBulkSelection,
    setIsBulkOutreachModalOpen,
    pushToNotion,
    filterChip,
    setFilterChip,
    isOsinting,
    runBatchOsint
  } = useQuarry();

  const [searchQuery, setSearchQuery] = useState('');
  const [sorting, setSorting] = useState<SortingState>([{ id: 'opportunity_score', desc: true }]);
  const [syncingId, setSyncingId] = useState<string | number | null>(null);

  const businesses = searchResult?.businesses || [];

  const fuse = useMemo(() => new Fuse(businesses, {
    keys: ['business_name', 'category', 'city', 'phone', 'email'],
    threshold: 0.35
  }), [businesses]);

  const filteredData = useMemo(() => {
    const base = searchQuery.trim()
      ? fuse.search(searchQuery.trim()).map(r => r.item)
      : businesses;

    return base.filter(b => {
      if (filterChip === 'no_website') return b.has_no_website === true || b.has_no_website === 1 || !b.website;
      if (filterChip === 'low_reviews') return (b.reviews_count || 0) > 0 && (b.reviews_count || 0) < 20;
      return true;
    });
  }, [businesses, searchQuery, fuse, filterChip]);

  const handleQuickNotionSync = async (b: BusinessItem) => {
    setSyncingId(b.id);
    const res = await pushToNotion(b);
    setSyncingId(null);
    if (res.error) toast.error(`Sync failed: ${res.error}`);
    else if (res.synced) toast.success(`Synced ${b.business_name} to Notion (${res.businessId})`);
    else toast.info(`Generated local preview for ${b.business_name}`);
  };

  const columns = useMemo(() => [
    columnHelper.display({
      id: 'select',
      header: () => {
        const allChecked = filteredData.length > 0 && filteredData.every(b => bulkSelectedIds.has(b.id));
        return (
          <button
            type="button"
            onClick={() => allChecked ? clearBulkSelection() : selectAllBulk(filteredData.map(b => b.id))}
            className="text-[#8a8a8a] hover:text-emerald-400"
            title={allChecked ? 'Unselect All' : 'Select All'}
          >
            {allChecked ? <CheckSquare className="w-4 h-4 text-emerald-400" /> : <Square className="w-4 h-4" />}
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
            className="text-[#8a8a8a] hover:text-emerald-400"
          >
            {checked ? <CheckSquare className="w-4 h-4 text-emerald-400" /> : <Square className="w-4 h-4" />}
          </button>
        );
      }
    }),
    columnHelper.accessor('business_name', {
      header: 'Business',
      cell: (info) => {
        const b = info.row.original;
        return (
          <div
            onClick={() => onInspectLead(b.id)}
            className="cursor-pointer group"
          >
            <div className="font-bold text-white group-hover:text-emerald-400 transition-colors">
              {b.business_name}
            </div>
            <div className="text-[11px] text-[#7e7e7e]">
              {b.category}{b.city ? ` · ${b.city}` : ''}
            </div>
          </div>
        );
      }
    }),
    columnHelper.accessor('rating', {
      header: 'Rating',
      cell: (info) => {
        const b = info.row.original;
        return (
          <span className="font-mono text-xs text-amber-400 font-semibold">
            {b.rating}★ <span className="text-[#7e7e7e]">({b.reviews_count})</span>
          </span>
        );
      }
    }),
    columnHelper.accessor('opportunity_score', {
      header: 'Opp Score',
      cell: (info) => (
        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300">
          {info.getValue() || 75}
        </span>
      )
    }),
    columnHelper.display({
      id: 'website_col',
      header: 'Website',
      cell: ({ row }) => {
        const b = row.original;
        const noWeb = b.has_no_website === true || b.has_no_website === 1 || !b.website;
        return noWeb ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300">
            <AlertTriangle className="w-3 h-3" /> No Website
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300">
            <Globe className="w-3 h-3" /> Has Site
          </span>
        );
      }
    }),
    columnHelper.accessor('phone', {
      header: 'Phone / Email',
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="text-[11px] font-mono">
            <div className="text-white">{b.phone || <span className="text-[#7e7e7e]">No phone</span>}</div>
            {b.email && <div className="text-sky-400 truncate max-w-[160px]">{b.email}</div>}
          </div>
        );
      }
    }),
    columnHelper.display({
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onInspectLead(b.id)}
              className="px-2.5 py-1 rounded-lg bg-[#141414] hover:bg-[#1c1c1c] text-[11px] font-semibold text-white"
            >
              Pitch
            </button>
            <button
              type="button"
              disabled={syncingId === b.id}
              onClick={() => handleQuickNotionSync(b)}
              className="px-2.5 py-1 rounded-lg bg-violet-500/15 border border-violet-500/30 text-violet-300 hover:bg-violet-500/25 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <CloudUpload className="w-3 h-3" />
              <span>{syncingId === b.id ? '...' : (b.preview_url ? 'Synced' : 'Notion')}</span>
            </button>
            {b.preview_url && (
              <a
                href={b.preview_url}
                target="_blank"
                rel="noreferrer"
                title="Open Preview Link"
                className="p-1 rounded-lg text-emerald-400 hover:bg-emerald-500/15"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        );
      }
    })
  ], [filteredData, bulkSelectedIds, syncingId]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel()
  });

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const { rows } = table.getRowModel();
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableContainerRef.current,
    estimateSize: () => 60,
    overscan: 8
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0;
  const paddingBottom = virtualRows.length > 0 ? totalSize - virtualRows[virtualRows.length - 1].end : 0;

  return (
    <div className="bg-[#0c0c0c] border border-[#171717] rounded-3xl overflow-hidden shadow-xl">
      {/* Toolbar */}
      <div className="p-4 border-b border-[#141414] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8a8a8a]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Fuzzy search leads, phone, city, niche..."
              className="w-full bg-[#050505] border border-[#171717] focus:border-emerald-500/50 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-[#7e7e7e] outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {[
              { id: 'all', label: `All (${businesses.length})` },
              { id: 'no_website', label: 'No Website' },
              { id: 'low_reviews', label: 'Low Reviews' }
            ].map(chip => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilterChip(chip.id as any)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${
                  filterChip === chip.id
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#050505] border-[#171717] text-[#8a8a8a] hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-[#8a8a8a]">
            {bulkSelectedIds.size} selected
          </span>
          <button
            type="button"
            disabled={bulkSelectedIds.size === 0 || isOsinting}
            onClick={() => runBatchOsint(Array.from(bulkSelectedIds))}
            className="px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
          >
            <Radar className={`w-3.5 h-3.5 ${isOsinting ? 'animate-spin' : ''}`} />
            <span>Find Details ({bulkSelectedIds.size})</span>
          </button>
          <button
            type="button"
            disabled={bulkSelectedIds.size === 0}
            onClick={() => setIsBulkOutreachModalOpen(true)}
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-40"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Bulk Pitch &amp; Sync ({bulkSelectedIds.size})</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div ref={tableContainerRef} className="overflow-auto max-h-[640px]">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-10">
            {table.getHeaderGroups().map(headerGroup => (
              <tr key={headerGroup.id} className="border-b border-[#141414] bg-[#0b0b0b]">
                {headerGroup.headers.map(header => (
                  <th
                    key={header.id}
                    onClick={header.column.getCanSort() ? header.column.getToggleSortingHandler() : undefined}
                    className={`px-4 py-3 text-[11px] font-mono uppercase tracking-wider text-[#7e7e7e] select-none ${
                      header.column.getCanSort() ? 'cursor-pointer hover:text-white' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {header.column.getCanSort() && <ArrowUpDown className="w-3 h-3 opacity-60" />}
                    </div>
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody className="text-xs">
            {rows.length > 0 ? (
              <>
                {paddingTop > 0 && (
                  <tr>
                    <td colSpan={columns.length} style={{ height: paddingTop, padding: 0, border: 0 }} />
                  </tr>
                )}
                {virtualRows.map(virtualRow => {
                  const row = rows[virtualRow.index];
                  return (
                    <tr
                      key={row.id}
                      data-index={virtualRow.index}
                      ref={rowVirtualizer.measureElement}
                      className="border-b border-[#141414] hover:bg-[#111111] transition-colors"
                    >
                      {row.getVisibleCells().map(cell => (
                        <td key={cell.id} className="px-4 py-3">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                {paddingBottom > 0 && (
                  <tr>
                    <td colSpan={columns.length} style={{ height: paddingBottom, padding: 0, border: 0 }} />
                  </tr>
                )}
              </>
            ) : (
              <tr>
                <td colSpan={columns.length} className="p-8 text-center text-[#7e7e7e]">
                  No leads match your current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
