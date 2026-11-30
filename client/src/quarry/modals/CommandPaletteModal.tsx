'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { Command } from 'cmdk';
import Fuse from 'fuse.js';
import { useQuarry } from '../context/QuarryContext';
import { Search, Users, Layers, Settings, Sun, Moon, MapPin, Building2, Table2 } from 'lucide-react';
import { toast } from 'sonner';

export function CommandPaletteModal() {
  const {
    searchResult,
    leads,
    selectBusiness,
    setActiveWorkspace,
    setIsSettingsModalOpen,
    setIsBulkOutreachModalOpen,
    bulkSelectedIds,
    theme,
    toggleTheme
  } = useQuarry();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(prev => !prev);
      }
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  const allLeads = useMemo(() => {
    const map = new Map<string | number, any>();
    for (const b of (searchResult?.businesses || [])) map.set(b.id, b);
    for (const l of leads) if (!map.has(l.id)) map.set(l.id, l);
    return Array.from(map.values());
  }, [searchResult, leads]);

  const fuse = useMemo(() => new Fuse(allLeads, {
    keys: ['business_name', 'category', 'city', 'phone'],
    threshold: 0.4
  }), [allLeads]);

  const matchedLeads = useMemo(() => {
    if (!query.trim()) return allLeads.slice(0, 8);
    return fuse.search(query.trim()).slice(0, 10).map(r => r.item);
  }, [query, allLeads, fuse]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1100] bg-black/70 backdrop-blur-sm flex items-start justify-center pt-[12vh] p-4"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#0c0c0c] border border-[#1c1c1c] rounded-2xl shadow-2xl overflow-hidden"
      >
        <Command shouldFilter={false} className="w-full">
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#171717]">
            <Search className="w-4 h-4 text-[#8a8a8a] shrink-0" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Jump to any lead, niche, phone, or Quarry command..."
              autoFocus
              className="w-full bg-transparent text-sm text-white placeholder-[#7e7e7e] outline-none"
            />
            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#171717] text-[#8a8a8a] border border-[#242424]">
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2 space-y-2">
            {/* Quick Actions */}
            <Command.Group heading="Quick Actions" className="text-[10px] font-mono uppercase tracking-wider text-[#7e7e7e] px-2">
              <Command.Item
                onSelect={() => { setActiveWorkspace('scanner'); setOpen(false); }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#cfcfcf] hover:bg-[#171717] cursor-pointer mt-1"
              >
                <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                <span>Go to Radar Scanner</span>
              </Command.Item>

              <Command.Item
                onSelect={() => { setActiveWorkspace('leads'); setOpen(false); }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#cfcfcf] hover:bg-[#171717] cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-sky-400" />
                <span>Open Leads CRM ({leads.length})</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  if (bulkSelectedIds.size === 0) {
                    toast.info('Select at least one lead first to open Bulk Pitch');
                  } else {
                    setIsBulkOutreachModalOpen(true);
                  }
                  setOpen(false);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#cfcfcf] hover:bg-[#171717] cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-violet-400" />
                <span>Open Bulk Preview &amp; Outreach ({bulkSelectedIds.size} selected)</span>
              </Command.Item>

              <Command.Item
                onSelect={() => {
                  toggleTheme();
                  toast.success(`Switched to ${theme === 'dark' ? 'Light' : 'Dark'} mode`);
                  setOpen(false);
                }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#cfcfcf] hover:bg-[#171717] cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-sky-400" />}
                <span>Toggle {theme === 'dark' ? 'Light' : 'Dark'} Theme</span>
              </Command.Item>

              <Command.Item
                onSelect={() => { setIsSettingsModalOpen(true); setOpen(false); }}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-[#cfcfcf] hover:bg-[#171717] cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-[#8a8a8a]" />
                <span>Open Settings &amp; Notion Integration</span>
              </Command.Item>
            </Command.Group>

            {/* Fuzzy Matched Leads */}
            {matchedLeads.length > 0 && (
              <Command.Group heading={`Leads (${matchedLeads.length})`} className="text-[10px] font-mono uppercase tracking-wider text-[#7e7e7e] px-2 pt-2 border-t border-[#141414]">
                {matchedLeads.map((lead) => (
                  <Command.Item
                    key={lead.id}
                    onSelect={() => {
                      setActiveWorkspace('scanner');
                      selectBusiness(lead.id);
                      setOpen(false);
                    }}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs text-[#cfcfcf] hover:bg-[#171717] cursor-pointer mt-0.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Building2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="font-semibold text-white truncate">{lead.business_name}</span>
                      <span className="text-[10px] text-[#7e7e7e] truncate">{lead.category}{lead.city ? ` · ${lead.city}` : ''}</span>
                    </div>
                    <span className="text-[10px] font-mono text-amber-400 shrink-0">
                      {lead.rating}★ ({lead.reviews_count})
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
