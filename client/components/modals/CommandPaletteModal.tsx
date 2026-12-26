'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { Command } from 'cmdk';
import Fuse from 'fuse.js';
import { useQuarry } from '@/context/QuarryContext';
import { getStageBadge } from '@/constants/crmStatus';
import {
  Search,
  Users,
  Settings,
  Sun,
  Moon,
  MapPin,
  Building2,
  MessageSquareCheck,
  Copy,
  ExternalLink,
  Check,
  Send,
  Target,
  CalendarDays
} from 'lucide-react';
import { toast } from 'sonner';

function stripDigits(val?: string | null): string {
  return String(val || '').replace(/\D/g, '');
}

export function CommandPaletteModal() {
  const {
    searchResult,
    leads,
    campaigns,
    selectBusiness,
    updateLeadStage,
    theme,
    toggleTheme
  } = useQuarry();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | number | null>(null);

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

  const campaignNameMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of campaigns) m.set(Number(c.id), c.name);
    return m;
  }, [campaigns]);

  const allLeads = useMemo(() => {
    const map = new Map<string | number, any>();
    for (const b of (searchResult?.businesses || [])) map.set(b.id, b);
    for (const l of leads) if (!map.has(l.id)) map.set(l.id, l);
    return Array.from(map.values());
  }, [searchResult, leads]);

  const fuse = useMemo(() => new Fuse(allLeads, {
    keys: ['business_name', 'category', 'city', 'phone', 'email', 'instagram_url', 'facebook_url'],
    threshold: 0.35
  }), [allLeads]);

  const matchedLeads = useMemo(() => {
    const q = query.trim();
    if (!q) {
      // Show recently contacted / replied leads first when opening Ctrl+K empty
      return [...allLeads]
        .sort((a, b) => {
          const aScore = a.status === 'replied' ? 3 : (a.contacted_at ? 2 : 1);
          const bScore = b.status === 'replied' ? 3 : (b.contacted_at ? 2 : 1);
          return bScore - aScore;
        })
        .slice(0, 8);
    }

    const qDigits = stripDigits(q);
    const qLower = q.replace(/^@/, '').toLowerCase();
    const exactMatches: any[] = [];
    const seen = new Set<string>();

    // 1. Exact normalized phone digits (works with "+971 50 483 2029", "0504832029", or last 6 digits "4832029")
    if (qDigits.length >= 5) {
      const tail = qDigits.slice(-Math.min(qDigits.length, 9));
      for (const l of allLeads) {
        const pDigits = stripDigits(l.phone);
        if (pDigits && pDigits.includes(tail)) {
          const k = String(l.id);
          if (!seen.has(k)) {
            seen.add(k);
            exactMatches.push(l);
          }
        }
      }
    }

    // 2. Direct email or social handle match
    if (qLower.length >= 2) {
      for (const l of allLeads) {
        const hay = `${l.email || ''} ${l.instagram_url || ''} ${l.facebook_url || ''} ${l.business_name || ''}`.toLowerCase();
        if (hay.includes(qLower)) {
          const k = String(l.id);
          if (!seen.has(k)) {
            seen.add(k);
            exactMatches.push(l);
          }
        }
      }
    }

    // Prioritize contacted leads among exact matches
    exactMatches.sort((a, b) => (b.contacted_at ? 1 : 0) - (a.contacted_at ? 1 : 0));

    // 3. Fuzzy fallback
    const fuzzy = fuse.search(q).map(r => r.item).filter(item => !seen.has(String(item.id)));
    return [...exactMatches, ...fuzzy].slice(0, 12);
  }, [query, allLeads, fuse]);

  const navigateShell = (screen: string, leadId: string | number | null = null) => {
    window.dispatchEvent(new CustomEvent('quarry:navigate', { detail: { screen, leadId } }));
    setOpen(false);
  };

  const openLeadProfile = (lead: any) => {
    selectBusiness(lead.id);
    navigateShell('prospects', lead.id);
  };

  const handleMarkReplied = async (e: React.MouseEvent, lead: any) => {
    e.stopPropagation();
    const ok = await updateLeadStage(lead.id, 'replied');
    if (ok) {
      toast.success(`Marked "${lead.business_name}" as Replied`);
    }
  };

  const handleCopyPreview = async (e: React.MouseEvent, lead: any) => {
    e.stopPropagation();
    if (!lead.preview_url) {
      openLeadProfile(lead);
      toast.info('No preview link generated yet. Opened Business Profile.');
      return;
    }
    try {
      await navigator.clipboard.writeText(lead.preview_url);
      setCopiedId(lead.id);
      toast.success(`Copied preview link for "${lead.business_name}"`);
      setTimeout(() => setCopiedId(curr => (curr === lead.id ? null : curr)), 1800);
    } catch {
      toast.error('Could not copy link to clipboard');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[1300] bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[10vh] p-4"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border-strong)' }}
      >
        <Command shouldFilter={false} className="w-full">
          <div className="flex items-center gap-2.5 px-4 py-3" style={{ borderBottom: '1px solid var(--q-border)' }}>
            <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--q-muted)' }} />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Paste phone number (any format), email, @handle, or clinic name..."
              autoFocus
              className="w-full bg-transparent text-sm outline-none"
              style={{ color: 'var(--q-ink)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[11px] px-1.5 py-0.5 rounded hover:underline shrink-0"
                style={{ color: 'var(--q-muted)' }}
              >
                Clear
              </button>
            )}
            <kbd
              className="text-[10px] font-mono px-1.5 py-0.5 rounded shrink-0"
              style={{ backgroundColor: 'var(--q-surface)', color: 'var(--q-muted)', border: '1px solid var(--q-border)' }}
            >
              ESC
            </kbd>
          </div>

          <Command.List className="max-h-[420px] overflow-y-auto p-2 space-y-2">
            {/* Matched Leads (shown FIRST when typing so reply lookup is instant) */}
            {matchedLeads.length > 0 && (
              <Command.Group
                heading={query.trim() ? `Matching Leads (${matchedLeads.length})` : 'Recent & Active Leads'}
                className="text-[10.5px] font-semibold uppercase tracking-wider px-2 pt-1"
                style={{ color: 'var(--q-muted)' }}
              >
                {matchedLeads.map((lead) => {
                  const stage = getStageBadge(lead.status);
                  const campName = lead.campaign_id ? campaignNameMap.get(Number(lead.campaign_id)) : null;
                  const isReplied = lead.status === 'replied';

                  return (
                    <Command.Item
                      key={lead.id}
                      onSelect={() => openLeadProfile(lead)}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs cursor-pointer mt-1 transition-colors hover:bg-[var(--q-hover)]"
                      style={{ border: '1px solid var(--q-border)', backgroundColor: 'var(--q-surface)' }}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <Building2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--q-accent)' }} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold truncate" style={{ color: 'var(--q-ink)' }}>
                              {lead.business_name}
                            </span>
                            <span
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                              style={stage.style}
                            >
                              {stage.label}
                            </span>
                            {campName && (
                              <span
                                className="text-[10px] px-1.5 py-0.5 rounded-full truncate max-w-[140px]"
                                style={{ backgroundColor: 'var(--q-card)', color: 'var(--q-muted)', border: '1px solid var(--q-border)' }}
                              >
                                {campName}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--q-muted)' }}>
                            {[lead.phone, lead.email, lead.city, lead.category].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isReplied && lead.status !== 'won' && (
                          <button
                            type="button"
                            onClick={(e) => handleMarkReplied(e, lead)}
                            className="h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                            style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                            title="Mark this lead as Replied in Quarry"
                          >
                            <MessageSquareCheck className="w-3 h-3" />
                            <span>Replied</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleCopyPreview(e, lead)}
                          className="q-btn h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                          title={lead.preview_url ? 'Copy personalized preview link' : 'Open profile to generate preview link'}
                        >
                          {copiedId === lead.id ? <Check className="w-3 h-3" style={{ color: 'var(--q-ok)' }} /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === lead.id ? 'Copied' : (lead.preview_url ? 'Copy link' : 'Preview')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); openLeadProfile(lead); }}
                          className="q-btn h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1"
                          title="Open Business Profile"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}

            {query.trim() && matchedLeads.length === 0 && (
              <div className="px-4 py-6 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                No leads matched &ldquo;{query.trim()}&rdquo;. Try pasting the last 6 digits of their phone number or their clinic name.
              </div>
            )}

            {/* Quick Navigation Actions */}
            {!query.trim() && (
              <Command.Group
                heading="Quick Navigation"
                className="text-[10.5px] font-semibold uppercase tracking-wider px-2 pt-2"
                style={{ color: 'var(--q-muted)', borderTop: '1px solid var(--q-border)' }}
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 mt-1.5">
                  {[
                    { id: 'campaigns', label: 'Campaigns', icon: Target },
                    { id: 'discover', label: 'Find prospects', icon: MapPin },
                    { id: 'prospects', label: `Prospects (${leads.length})`, icon: Users },
                    { id: 'outreach', label: 'Outreach', icon: Send },
                    { id: 'activity', label: 'Daily history', icon: CalendarDays },
                    { id: 'settings', label: 'Settings', icon: Settings }
                  ].map(nav => {
                    const Icon = nav.icon;
                    return (
                      <Command.Item
                        key={nav.id}
                        onSelect={() => navigateShell(nav.id, null)}
                        className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer hover:bg-[var(--q-hover)]"
                        style={{ color: 'var(--q-ink)', border: '1px solid var(--q-border)' }}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--q-accent)' }} />
                        <span className="truncate">{nav.label}</span>
                      </Command.Item>
                    );
                  })}
                </div>
                <Command.Item
                  onSelect={() => {
                    toggleTheme();
                    toast.success(`Switched to ${theme === 'dark' ? 'Light' : 'Dark'} mode`);
                    setOpen(false);
                  }}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer mt-1.5 hover:bg-[var(--q-hover)]"
                  style={{ color: 'var(--q-body)' }}
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-sky-400" />}
                  <span>Toggle {theme === 'dark' ? 'Light' : 'Dark'} Theme</span>
                </Command.Item>
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
