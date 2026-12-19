'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { ComboInput, ComboOption } from './ComboInput';
import {
  PRESET_CITIES,
  PRESET_NICHES,
  PRESET_COUNTRIES,
  COUNTRY_CITIES,
  formatCampaignLocation,
  normalizeNicheFolder
} from '@/constants/presets';
import {
  Plus,
  Target,
  Search,
  Radar,
  Send,
  Link2,
  Trash2,
  CheckCircle2,
  Sparkles,
  Download,
  Users,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  CalendarDays,
  FolderOpen,
  Folder,
  PowerOff,
} from 'lucide-react';
import { toast } from 'sonner';

interface CampaignStats {
  total_leads: number;
  no_website_leads: number;
  emails_found: number;
  preview_ready_leads: number;
  contacted_leads: number;
  opened_leads: number;
  total_opens: number;
  won_leads: number;
  follow_up_due: number;
}

interface CampaignItem {
  id: number;
  name: string;
  niche: string;
  location: string;
  channel: string;
  status: string;
  goal_count: number;
  notes?: string;
  stats: CampaignStats;
}

interface CampaignsScreenProps {
  onGoToDiscover: () => void;
  onOpenCampaignProspects: () => void;
  onOpenActivity?: () => void;
  onBulkResearch: (ids: Array<string | number>) => void;
  onBulkOutreach: () => void;
}

export function CampaignsScreen({
  onGoToDiscover,
  onOpenCampaignProspects,
  onOpenActivity,
  onBulkResearch,
  onBulkOutreach,
}: CampaignsScreenProps) {
  const {
    activeCampaignId,
    setActiveCampaignId,
    setCategory,
    setRegionInput,
    selectAllBulk,
    bulkSyncPreviews,
    setOutreachChannel,
    leads,
    searchHistory,
    fetchQuarryLeads,
    refreshCampaigns,
    removeCampaignLeadsLocally,
  } = useQuarry();

  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [niche, setNiche] = useState('');
  const [country, setCountry] = useState('');
  const [location, setLocation] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [goalCount, setGoalCount] = useState('25');
  const [creating, setCreating] = useState(false);
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deleteWithLeads, setDeleteWithLeads] = useState(true);
  const [todaySummary, setTodaySummary] = useState<{ totalSent: number; campaignCount: number } | null>(null);
  const [activeNicheTab, setActiveNicheTab] = useState<string>('all');
  const [campaignSearch, setCampaignSearch] = useState<string>('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

  const nicheFolders = useMemo(() => {
    const map = new Map<string, {
      niche: string;
      items: CampaignItem[];
      totalLeads: number;
      noWebsiteLeads: number;
      contactedLeads: number;
      wonLeads: number;
      hasActive: boolean;
    }>();

    for (const c of campaigns) {
      const folder = normalizeNicheFolder(c.niche);
      if (!map.has(folder)) {
        map.set(folder, {
          niche: folder,
          items: [],
          totalLeads: 0,
          noWebsiteLeads: 0,
          contactedLeads: 0,
          wonLeads: 0,
          hasActive: false
        });
      }
      const g = map.get(folder)!;
      g.items.push(c);
      g.totalLeads += Number(c.stats?.total_leads) || 0;
      g.noWebsiteLeads += Number(c.stats?.no_website_leads) || 0;
      g.contactedLeads += Number(c.stats?.contacted_leads) || 0;
      g.wonLeads += Number(c.stats?.won_leads) || 0;
      if (activeCampaignId === c.id) g.hasActive = true;
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
      if (b.items.length !== a.items.length) return b.items.length - a.items.length;
      return a.niche.localeCompare(b.niche);
    });
  }, [campaigns, activeCampaignId]);

  const visibleFolders = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    return nicheFolders
      .filter(f => activeNicheTab === 'all' || f.niche === activeNicheTab)
      .map(f => ({
        ...f,
        items: q
          ? f.items.filter(c =>
              `${c.name} ${c.location} ${c.niche}`.toLowerCase().includes(q)
            )
          : f.items
      }))
      .filter(f => f.items.length > 0);
  }, [nicheFolders, activeNicheTab, campaignSearch]);

  const openCreateForNiche = (prefillNiche?: string) => {
    if (prefillNiche) {
      setNiche(prefillNiche);
      setNameTouched(false);
      setShowCreate(true);
    } else if (!showCreate && activeNicheTab !== 'all') {
      setNiche(activeNicheTab);
      setNameTouched(false);
      setShowCreate(true);
    } else {
      setShowCreate(v => !v);
    }
  };

  const toggleFolder = (folderName: string) => {
    setCollapsedFolders(prev => ({ ...prev, [folderName]: !prev[folderName] }));
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/leads/outreach-history?days=1')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled && d?.success && d?.today) {
          setTodaySummary({
            totalSent: Number(d.today.totalSent) || 0,
            campaignCount: Array.isArray(d.today.byCampaign) ? d.today.byCampaign.length : 0
          });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [campaigns.length]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [campaignLeadsMap, setCampaignLeadsMap] = useState<Record<number, any[]>>({});

  const loadCampaigns = async () => {
    try {
      const res = await fetch('/api/campaigns');
      const data = await res.json();
      if (data?.success && Array.isArray(data.campaigns)) {
        setCampaigns(data.campaigns);
      }
    } catch {
      toast.error('Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCampaigns();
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
    if (nameTouched) return;
    const cityShort = location.split(',')[0].trim();
    const cleanNiche = niche.trim();
    const month = new Date().toLocaleString('en-US', { month: 'short' });
    if (cityShort && cleanNiche) {
      setName(`${cityShort} ${cleanNiche} - ${month}`);
    } else if (cleanNiche) {
      setName(`${cleanNiche} - ${month}`);
    } else if (cityShort) {
      setName(`${cityShort} Leads - ${month}`);
    } else {
      setName('');
    }
  }, [niche, location, nameTouched]);

  const nicheOptions = useMemo<ComboOption[]>(() => {
    const seen = new Set<string>();
    const list: ComboOption[] = [];
    const templateSet = new Set(templateNiches.map(t => t.toLowerCase()));
    for (const item of [...templateNiches, ...PRESET_NICHES]) {
      const clean = item.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        value: clean,
        badge: templateSet.has(key) ? 'Template ready' : undefined,
      });
    }
    return list;
  }, [templateNiches]);

  const countryOptions = useMemo<ComboOption[]>(
    () => PRESET_COUNTRIES.map(c => ({ value: c })),
    []
  );

  const cityOptions = useMemo<ComboOption[]>(() => {
    const seen = new Set<string>();
    const list: ComboOption[] = [];
    const countryMatch = PRESET_COUNTRIES.find(
      c => c.toLowerCase() === country.trim().toLowerCase()
    );
    const prioritizedCities = countryMatch ? (COUNTRY_CITIES[countryMatch] || []) : [];

    for (const item of prioritizedCities) {
      const clean = item.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      list.push({ value: clean, badge: countryMatch });
    }

    const leadCities = leads.map((l: any) => l.city).filter(Boolean) as string[];
    for (const item of [...searchHistory, ...leadCities, ...PRESET_CITIES]) {
      const clean = String(item || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ value: clean });
    }
    return list;
  }, [country, searchHistory, leads]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Campaign name is required');
      return;
    }
    const combinedLocation = formatCampaignLocation(location, country);
    setCreating(true);
    try {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          niche: niche.trim(),
          location: combinedLocation,
          channel,
          goal_count: Number(goalCount) || 25,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not create campaign');
      toast.success(`Campaign "${data.campaign.name}" created`);
      setActiveCampaignId(data.campaign.id);
      if (data.campaign.niche) setCategory(data.campaign.niche);
      if (data.campaign.location) setRegionInput(data.campaign.location);
      const createdFolder = normalizeNicheFolder(data.campaign.niche);
      setCollapsedFolders(prev => ({ ...prev, [createdFolder]: false }));
      if (activeNicheTab !== 'all' && activeNicheTab !== createdFolder) {
        setActiveNicheTab(createdFolder);
      }
      setName('');
      setNameTouched(false);
      setNiche('');
      setCountry('');
      setLocation('');
      setShowCreate(false);
      await Promise.all([loadCampaigns(), refreshCampaigns()]);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create campaign');
    } finally {
      setCreating(false);
    }
  };

  const activateCampaign = (c: CampaignItem) => {
    setActiveCampaignId(c.id);
    if (c.niche) setCategory(c.niche);
    if (c.location) setRegionInput(c.location);
    if (c.channel === 'email' || c.channel === 'whatsapp') {
      setOutreachChannel(c.channel);
    }
    toast.success(`Active campaign: ${c.name}`);
  };

  const handleAutoPull = async (c: CampaignItem) => {
    setBusyId(c.id);
    try {
      const res = await fetch(`/api/campaigns/${c.id}/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoMatch: true,
          niche: c.niche,
          location: c.location,
          limit: Math.max(c.goal_count || 25, 50),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Auto-pull failed');
      toast.success(`Added ${data.assigned || 0} matching leads to "${c.name}"`);
      await Promise.all([loadCampaigns(), fetchQuarryLeads(), refreshCampaigns()]);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to pull leads');
    } finally {
      setBusyId(null);
    }
  };

  const fetchCampaignLeads = async (campaignId: number) => {
    const res = await fetch(`/api/campaigns/${campaignId}/leads`);
    const data = await res.json();
    if (!res.ok || data?.success === false) {
      throw new Error(data?.error || 'Could not load campaign leads');
    }
    const list = Array.isArray(data?.leads) ? data.leads : [];
    setCampaignLeadsMap(prev => ({ ...prev, [campaignId]: list }));
    return list;
  };

  const toggleViewLeads = async (c: CampaignItem) => {
    if (expandedId === c.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(c.id);
    setBusyId(c.id);
    try {
      await fetchCampaignLeads(c.id);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load campaign leads');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyCampaign = async (c: CampaignItem) => {
    setBusyId(c.id);
    try {
      const cLeads = await fetchCampaignLeads(c.id);
      const targets = cLeads.filter((l: any) => !l.email).map((l: any) => l.id);
      const finalIds = targets.length > 0 ? targets : cLeads.map((l: any) => l.id);
      if (finalIds.length === 0) {
        toast.info('No leads in this campaign yet. Click "Find Prospects" or "Pull Matching Leads" first.');
        return;
      }
      selectAllBulk(finalIds);
      onBulkResearch(finalIds);
    } finally {
      setBusyId(null);
    }
  };

  const handleGeneratePreviews = async (c: CampaignItem) => {
    try {
      const cLeads = await fetchCampaignLeads(c.id);
      if (cLeads.length === 0) {
        toast.info('No leads in this campaign yet.');
        return;
      }
      const mapped = cLeads.map((l: any) => leads.find(x => String(x.id) === String(l.id)) || l);
      const missingCount = mapped.filter((l: any) => !l.preview_url || !l.notion_page_id).length;
      if (missingCount === 0) {
        toast.success(`All ${mapped.length} leads in "${c.name}" are already synced to Notion.`);
        return;
      }
      toast.info(`Syncing ${missingCount} preview links to Notion in the background...`);
      const res = await bulkSyncPreviews(mapped, c.niche || undefined, {
        label: `Previews: ${c.name}`,
        onChunk: () => { loadCampaigns(); },
      });
      if (res.error) {
        toast.error(res.error);
      } else if (res.cancelled) {
        toast.info(`Stopped: generated ${res.generatedCount} preview links (${res.syncedCount} synced to Notion).`);
      } else if (res.generatedCount > 0 && res.syncedCount === 0) {
        toast.error('0 leads synced to Notion! Add your Notion API key in Settings (or .env) so preview links load real client details.');
      } else {
        const skippedMsg = res.skippedCount ? ` (${res.skippedCount} already synced)` : '';
        toast.success(`Synced ${res.syncedCount} / ${res.generatedCount} preview links to Notion${skippedMsg}`);
      }
      await loadCampaigns();
    } catch (err: any) {
      toast.error(err?.message || 'Preview generation failed');
    }
  };

  const handleStartOutreach = async (c: CampaignItem) => {
    setBusyId(c.id);
    try {
      const cLeads = await fetchCampaignLeads(c.id);
      if (cLeads.length === 0) {
        toast.info('No leads in this campaign yet.');
        return;
      }
      if (c.channel === 'email' || c.channel === 'whatsapp') {
        setOutreachChannel(c.channel);
      }
      selectAllBulk(cLeads.map((l: any) => l.id));
      onBulkOutreach();
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (c: CampaignItem) => {
    setBusyId(c.id);
    try {
      const res = await fetch(`/api/campaigns/${c.id}?deleteLeads=${deleteWithLeads ? 'true' : 'false'}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (activeCampaignId === c.id) setActiveCampaignId(null);
      if (deleteWithLeads) {
        removeCampaignLeadsLocally(c.id);
        await fetchQuarryLeads();
        toast.success(`Deleted "${c.name}" and removed ${data.deletedLeadsCount ?? c.stats.total_leads} leads`);
      } else {
        toast.success(`Deleted campaign "${c.name}" (leads kept in Prospects)`);
      }
      setConfirmDeleteId(null);
      await Promise.all([loadCampaigns(), refreshCampaigns()]);
    } catch {
      toast.error('Could not delete campaign');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
        Loading campaigns...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
            Campaigns
          </h1>
          <p className="text-xs mt-0.5" style={{ color: 'var(--q-muted)' }}>
            Organize leads by niche and city, track your outreach funnel, and run batch actions per campaign.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenActivity && (
            <button
              type="button"
              onClick={onOpenActivity}
              className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium inline-flex items-center gap-1.5"
              title="View full day-by-day outreach history across all campaigns and channels"
            >
              <CalendarDays className="w-3.5 h-3.5" style={{ color: 'var(--q-ok)' }} />
              <span>
                Today: <strong style={{ color: 'var(--q-ok)' }}>{todaySummary?.totalSent ?? 0}</strong> sent
                {todaySummary && todaySummary.campaignCount > 0 ? ` (${todaySummary.campaignCount} ${todaySummary.campaignCount === 1 ? 'campaign' : 'campaigns'})` : ''}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openCreateForNiche()}
            className="q-cta h-8 px-3.5 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreate ? 'Close' : (activeNicheTab !== 'all' ? `New ${activeNicheTab} Campaign` : 'New Campaign')}</span>
          </button>
        </div>
      </div>

      {/* Create Form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="q-card rounded-[10px] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                Campaign Name
              </label>
              <input
                type="text"
                value={name}
                onChange={e => {
                  const val = e.target.value;
                  setName(val);
                  setNameTouched(Boolean(val.trim()));
                }}
                placeholder="e.g. Dubai Dentists - Dec"
                className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                style={{ backgroundColor: 'var(--q-bg)', color: 'var(--q-ink)', border: '1px solid var(--q-border)' }}
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                Niche / Category
              </label>
              <ComboInput
                value={niche}
                onChange={setNiche}
                options={nicheOptions}
                placeholder="Pick or type niche (e.g. Dentist)"
                ariaLabel="Niche or Category"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                Target Country
              </label>
              <ComboInput
                value={country}
                onChange={setCountry}
                options={countryOptions}
                placeholder="Pick or type country (e.g. United Kingdom)"
                ariaLabel="Target Country"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                Target City / Region
              </label>
              <ComboInput
                value={location}
                onChange={setLocation}
                options={cityOptions}
                placeholder={country ? `Pick city in ${country}` : 'Pick or type city (e.g. Manchester)'}
                ariaLabel="Target City or Region"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                Primary Channel
              </label>
              <select
                value={channel}
                onChange={e => setChannel(e.target.value as 'whatsapp' | 'email')}
                className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                style={{ backgroundColor: 'var(--q-bg)', color: 'var(--q-ink)', border: '1px solid var(--q-border)' }}
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--q-muted)' }}>
                Target Leads Goal
              </label>
              <input
                type="number"
                min={1}
                value={goalCount}
                onChange={e => setGoalCount(e.target.value)}
                className="w-full h-8 px-2.5 rounded-[7px] text-xs outline-none"
                style={{ backgroundColor: 'var(--q-bg)', color: 'var(--q-ink)', border: '1px solid var(--q-border)' }}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="q-cta h-8 px-4 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{creating ? 'Creating...' : 'Create & Activate Campaign'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Niche Folder Tabs + Search */}
      {campaigns.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveNicheTab('all')}
              className={`h-7 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                activeNicheTab === 'all' ? 'q-cta' : 'q-btn'
              }`}
            >
              <span>All Niches ({campaigns.length})</span>
            </button>
            {nicheFolders.map(folder => {
              const isSelected = activeNicheTab === folder.niche;
              return (
                <button
                  key={folder.niche}
                  type="button"
                  onClick={() => setActiveNicheTab(folder.niche)}
                  className={`h-7 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    isSelected ? 'q-cta' : 'q-btn'
                  }`}
                >
                  <Folder className="w-3 h-3" />
                  <span>{folder.niche} ({folder.items.length})</span>
                </button>
              );
            })}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--q-muted)' }} />
            <input
              type="text"
              value={campaignSearch}
              onChange={(e) => setCampaignSearch(e.target.value)}
              placeholder="Search campaigns or cities..."
              className="q-input h-8 pl-8 pr-3 rounded-[8px] text-xs w-56 outline-none"
            />
          </div>
        </div>
      )}

      {/* Niche-Grouped Campaign Folders */}
      {campaigns.length > 0 ? (
        visibleFolders.length > 0 ? (
          <div className="space-y-5">
            {visibleFolders.map(folder => {
              const isCollapsed = activeNicheTab === 'all' && Boolean(collapsedFolders[folder.niche]);
              return (
                <div key={folder.niche} className="space-y-3">
                  {/* Folder Header Bar */}
                  <div
                    className="px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2"
                    style={{ backgroundColor: 'var(--q-surface)', border: '1px solid var(--q-border)' }}
                  >
                    <button
                      type="button"
                      onClick={() => activeNicheTab === 'all' && toggleFolder(folder.niche)}
                      className="flex flex-wrap items-center gap-2.5 text-left min-w-0"
                    >
                      {isCollapsed ? (
                        <Folder className="w-4 h-4 shrink-0" style={{ color: 'var(--q-ok)' }} />
                      ) : (
                        <FolderOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--q-ok)' }} />
                      )}
                      <span className="text-sm font-bold tracking-tight" style={{ color: 'var(--q-ink)' }}>
                        {folder.niche}
                      </span>
                      <span
                        className="text-[11px] font-mono px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: 'var(--q-card)', border: '1px solid var(--q-border)', color: 'var(--q-muted)' }}
                      >
                        {folder.items.length} {folder.items.length === 1 ? 'campaign' : 'campaigns'}
                      </span>
                      <span className="text-xs hidden sm:inline" style={{ color: 'var(--q-muted)' }}>
                        {folder.totalLeads} leads · {folder.noWebsiteLeads} no website · {folder.contactedLeads} contacted · {folder.wonLeads} won
                      </span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openCreateForNiche(folder.niche)}
                        className="q-btn h-7 px-2.5 rounded-[7px] text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>New {folder.niche} Campaign</span>
                      </button>
                      {activeNicheTab === 'all' && (
                        <button
                          type="button"
                          onClick={() => toggleFolder(folder.niche)}
                          className="q-btn h-7 w-7 rounded-[7px] flex items-center justify-center"
                          title={isCollapsed ? `Expand ${folder.niche} folder` : `Collapse ${folder.niche} folder`}
                        >
                          {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Campaigns inside this Niche Folder */}
                  {!isCollapsed && (
                    <div className="space-y-3.5 pl-0 sm:pl-3">
                      {folder.items.map(c => {
            const isActive = activeCampaignId === c.id;
            const s = c.stats;
            const pct = Math.min(100, Math.round(((s.total_leads || 0) / Math.max(1, c.goal_count || 25)) * 100));
            const isBusy = busyId === c.id;

            return (
              <div
                key={c.id}
                className="q-card rounded-[10px] p-5 space-y-4"
                style={isActive ? { borderColor: 'var(--q-ok)' } : undefined}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-semibold" style={{ color: 'var(--q-ink)' }}>
                        {c.name}
                      </h2>
                      {isActive && (
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1"
                          style={{ backgroundColor: 'var(--q-ok-soft)', color: 'var(--q-ok)', border: '1px solid var(--q-ok-border)' }}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          Active Campaign
                        </span>
                      )}
                      {s.follow_up_due > 0 && (
                        <span
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                          style={{ backgroundColor: 'var(--q-warn-soft)', color: 'var(--q-warn)' }}
                        >
                          {s.follow_up_due} follow-up due
                        </span>
                      )}
                    </div>
                    <p className="text-xs" style={{ color: 'var(--q-muted)' }}>
                      {c.niche || 'Any niche'} · {c.location || 'Any region'} · {c.channel.toUpperCase()} · Goal {s.total_leads}/{c.goal_count} ({pct}%)
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {isActive ? (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCampaignId(null);
                          toast.info(`Deactivated "${c.name}" - now viewing all leads`);
                        }}
                        title="Deactivate campaign and view all leads"
                        className="q-btn h-7 px-2.5 rounded-[6px] text-xs font-medium flex items-center gap-1"
                        style={{ color: 'var(--q-muted)' }}
                      >
                        <PowerOff className="w-3.5 h-3.5" />
                        <span>Deactivate</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => activateCampaign(c)}
                        className="q-btn h-7 px-2.5 rounded-[6px] text-xs font-medium flex items-center gap-1"
                      >
                        <Target className="w-3.5 h-3.5" />
                        <span>Set Active</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setDeleteWithLeads(true);
                        setConfirmDeleteId(confirmDeleteId === c.id ? null : c.id);
                      }}
                      title="Delete campaign"
                      className="q-btn h-7 w-7 rounded-[6px] flex items-center justify-center"
                      style={{ color: 'var(--q-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmDeleteId === c.id && (
                  <div
                    className="rounded-[8px] p-3 flex flex-wrap items-center justify-between gap-3"
                    style={{ backgroundColor: 'var(--q-danger-soft, rgba(239,68,68,0.08))', border: '1px solid var(--q-danger-border, rgba(239,68,68,0.25))' }}
                  >
                    <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--q-ink)' }}>
                      <input
                        type="checkbox"
                        checked={deleteWithLeads}
                        onChange={(e) => setDeleteWithLeads(e.target.checked)}
                      />
                      <span>
                        Also permanently delete all <strong>{s.total_leads}</strong> leads in this campaign
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="q-btn h-7 px-2.5 rounded-[6px] text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDelete(c)}
                        className="h-7 px-3 rounded-[6px] text-xs font-semibold text-white"
                        style={{ backgroundColor: 'var(--q-danger, #dc2626)' }}
                      >
                        {isBusy ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Funnel Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {[
                    { label: 'Leads', val: s.total_leads },
                    { label: 'No Website', val: s.no_website_leads },
                    { label: 'Emails Found', val: s.emails_found },
                    { label: 'Previews Ready', val: s.preview_ready_leads },
                    { label: 'Contacted', val: s.contacted_leads },
                    { label: 'Opened Link', val: s.opened_leads },
                    { label: 'Won', val: s.won_leads },
                  ].map(metric => (
                    <div
                      key={metric.label}
                      className="rounded-[8px] px-3 py-2"
                      style={{ backgroundColor: 'var(--q-bg)', border: '1px solid var(--q-border)' }}
                    >
                      <div className="text-[10px] uppercase tracking-wide" style={{ color: 'var(--q-muted)' }}>
                        {metric.label}
                      </div>
                      <div className="text-sm font-bold font-mono mt-0.5" style={{ color: 'var(--q-ink)' }}>
                        {metric.val}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Campaign Actions */}
                <div className="pt-3 flex flex-wrap items-center gap-2" style={{ borderTop: '1px solid var(--q-border)' }}>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAutoPull(c)}
                    className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Pull Matching Leads</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      activateCampaign(c);
                      onGoToDiscover();
                    }}
                    className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Find Prospects</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || s.total_leads === 0}
                    onClick={() => handleVerifyCampaign(c)}
                    className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Radar className="w-3.5 h-3.5" />
                    <span>Verify Details</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || s.total_leads === 0}
                    onClick={() => handleGeneratePreviews(c)}
                    className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Generate Previews</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || s.total_leads === 0}
                    onClick={() => {
                      activateCampaign(c);
                      onOpenCampaignProspects();
                    }}
                    className="q-btn h-8 px-3 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
                    style={{ borderColor: 'var(--q-ok-border)', color: 'var(--q-ok)' }}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Open in Prospects ({s.total_leads})</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || s.total_leads === 0}
                    onClick={() => toggleViewLeads(c)}
                    className="q-btn h-8 px-3 rounded-[7px] text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <span>{expandedId === c.id ? 'Hide Quick List' : 'Quick List'}</span>
                    {expandedId === c.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>

                  <button
                    type="button"
                    disabled={isBusy || s.total_leads === 0}
                    onClick={() => handleStartOutreach(c)}
                    className="q-cta h-8 px-3.5 rounded-[7px] text-xs font-semibold flex items-center gap-1.5 ml-auto disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Start Outreach</span>
                  </button>
                </div>

                {expandedId === c.id && (
                  <div className="pt-3 overflow-x-auto" style={{ borderTop: '1px solid var(--q-border)' }}>
                    {(campaignLeadsMap[c.id] || []).length > 0 ? (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr style={{ color: 'var(--q-muted)', borderBottom: '1px solid var(--q-border)' }}>
                            <th className="py-2 pr-3 font-medium">Business</th>
                            <th className="py-2 px-3 font-medium">Rating</th>
                            <th className="py-2 px-3 font-medium">Website</th>
                            <th className="py-2 px-3 font-medium">Phone</th>
                            <th className="py-2 px-3 font-medium">Email</th>
                            <th className="py-2 px-3 font-medium">Preview</th>
                            <th className="py-2 pl-3 font-medium">Stage</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(campaignLeadsMap[c.id] || []).map((lead: any) => (
                            <tr key={lead.id} style={{ borderBottom: '1px solid var(--q-border)' }}>
                              <td className="py-2 pr-3 font-medium" style={{ color: 'var(--q-ink)' }}>
                                {lead.business_name}
                              </td>
                              <td className="py-2 px-3 font-mono" style={{ color: 'var(--q-muted)' }}>
                                {lead.rating ? `${Number(lead.rating).toFixed(1)}★ (${lead.reviews_count || 0})` : '—'}
                              </td>
                              <td className="py-2 px-3">
                                {lead.website && !lead.has_no_website ? (
                                  <a href={lead.website} target="_blank" rel="noreferrer" className="underline" style={{ color: 'var(--q-ink)' }}>
                                    Has site
                                  </a>
                                ) : (
                                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full" style={{ backgroundColor: 'var(--q-danger-soft, rgba(239,68,68,0.1))', color: 'var(--q-danger)' }}>
                                    No website
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono" style={{ color: 'var(--q-muted)' }}>
                                {lead.phone || '—'}
                              </td>
                              <td className="py-2 px-3" style={{ color: 'var(--q-muted)' }}>
                                {lead.email || '—'}
                              </td>
                              <td className="py-2 px-3">
                                {lead.preview_url ? (
                                  <a
                                    href={lead.preview_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 font-medium underline"
                                    style={{ color: 'var(--q-ok)' }}
                                  >
                                    <span>Open{lead.preview_opens > 0 ? ` (${lead.preview_opens}x)` : ''}</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : (
                                  <span style={{ color: 'var(--q-muted)' }}>Not generated</span>
                                )}
                              </td>
                              <td className="py-2 pl-3 capitalize" style={{ color: 'var(--q-muted)' }}>
                                {String(lead.status || 'new').replace('_', ' ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <div className="py-4 text-center text-xs" style={{ color: 'var(--q-muted)' }}>
                        Loading campaign leads...
                      </div>
                    )}
                  </div>
                )}
              </div>
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        ) : (
          <div className="q-card rounded-[10px] p-8 text-center space-y-2">
            <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
              No campaigns match &ldquo;{campaignSearch}&rdquo;
            </div>
            <button
              type="button"
              onClick={() => { setCampaignSearch(''); setActiveNicheTab('all'); }}
              className="q-btn h-7 px-3 rounded-[7px] text-xs font-medium"
            >
              Show all campaigns
            </button>
          </div>
        )
      ) : (
        <div className="q-card rounded-[10px] p-10 text-center space-y-3">
          <Target className="w-7 h-7 mx-auto" style={{ color: 'var(--q-muted)' }} />
          <div className="text-sm font-semibold" style={{ color: 'var(--q-ink)' }}>
            No campaigns yet
          </div>
          <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--q-muted)' }}>
            Create your first campaign (like &ldquo;Dubai Dentists&rdquo;) to group leads, auto-generate niche preview links, and track your outreach funnel in one place.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="q-cta h-8 px-4 rounded-[7px] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create First Campaign</span>
          </button>
        </div>
      )}
    </div>
  );
}
