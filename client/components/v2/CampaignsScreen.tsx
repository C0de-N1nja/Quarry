'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { ComboInput, ComboOption } from './ComboInput';
import { CampaignTrackerView } from './CampaignTrackerView';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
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
  ChevronRight,
  CalendarDays,
  FolderOpen,
  Folder,
  PowerOff,
  History,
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
  selectedCampaignId?: number | null;
  onSelectCampaign?: (campaignId: number | null) => void;
  onGoToDiscover: () => void;
  onOpenCampaignProspects: () => void;
  onOpenActivity?: () => void;
  onInspectLead?: (leadId: number) => void;
  onOpenLeadInOutreach?: (leadId: number, channel?: string) => void;
  onOpenDueInOutreach?: () => void;
  onBulkResearch: (ids: Array<string | number>) => void;
  onBulkOutreach: () => void;
}

export function CampaignsScreen({
  selectedCampaignId = null,
  onSelectCampaign,
  onGoToDiscover,
  onOpenCampaignProspects,
  onOpenActivity,
  onInspectLead,
  onOpenLeadInOutreach,
  onOpenDueInOutreach,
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
  const [collapsedCountries, setCollapsedCountries] = useState<Record<string, boolean>>({});
  const toggleCountryGroup = (key: string) => {
    setCollapsedCountries(prev => ({ ...prev, [key]: !prev[key] }));
  };
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'pending' | 'active'>('all');
  const [campaignSearch, setCampaignSearch] = useState<string>('');
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [localTrackingId, setLocalTrackingId] = useState<number | null>(null);
  const trackingCampaignId = onSelectCampaign ? selectedCampaignId : localTrackingId;
  const openCampaignDetail = (id: number | null) => {
    setConfirmDeleteId(null);
    if (onSelectCampaign) onSelectCampaign(id);
    else setLocalTrackingId(id);
  };

  const normalizeCountryFolder = (location?: string | null): string => {
    const raw = String(location || '').trim();
    if (!raw) return 'Other';
    const parts = raw.split(',').map(p => p.trim()).filter(Boolean);
    const tail = (parts[parts.length - 1] || raw).toLowerCase();
    const aliases: Record<string, string> = {
      usa: 'United States',
      us: 'United States',
      'united states': 'United States',
      'united states of america': 'United States',
      uk: 'United Kingdom',
      gb: 'United Kingdom',
      'united kingdom': 'United Kingdom',
      england: 'United Kingdom',
      uae: 'UAE',
      'united arab emirates': 'UAE',
      canada: 'Canada',
      australia: 'Australia',
      'new zealand': 'New Zealand',
      nz: 'New Zealand',
      turkey: 'Turkey',
      'türkiye': 'Turkey',
      turkiye: 'Turkey',
      qatar: 'Qatar',
      kuwait: 'Kuwait',
      singapore: 'Singapore',
      netherlands: 'Netherlands',
      ireland: 'Ireland',
      germany: 'Germany',
      france: 'France',
      spain: 'Spain',
      italy: 'Italy',
      pakistan: 'Pakistan',
      india: 'India',
      'saudi arabia': 'Saudi Arabia',
      ksa: 'Saudi Arabia',
      bahrain: 'Bahrain',
      oman: 'Oman'
    };
    if (aliases[tail]) return aliases[tail];
    return parts[parts.length - 1] || 'Other';
  };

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

    return Array.from(map.values())
      .map(g => ({
        ...g,
        items: [...g.items].sort((a, b) => {
          const aAct = a.id === activeCampaignId;
          const bAct = b.id === activeCampaignId;
          if (aAct !== bAct) return aAct ? -1 : 1;
          return 0;
        })
      }))
      .sort((a, b) => {
        if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
        if (b.items.length !== a.items.length) return b.items.length - a.items.length;
        return a.niche.localeCompare(b.niche);
      });
  }, [campaigns, activeCampaignId]);

  const campaignTotals = useMemo(() => {
    let totalLeads = 0;
    let noWebsite = 0;
    let contacted = 0;
    let opened = 0;
    let followUpsDue = 0;
    let notStarted = 0;
    for (const c of campaigns) {
      const s = c.stats;
      totalLeads += Number(s?.total_leads) || 0;
      noWebsite += Number(s?.no_website_leads) || 0;
      contacted += Number(s?.contacted_leads) || 0;
      opened += Number(s?.opened_leads) || 0;
      followUpsDue += Number(s?.follow_up_due) || 0;
      if ((Number(s?.contacted_leads) || 0) === 0) notStarted++;
    }
    return { totalLeads, noWebsite, contacted, opened, followUpsDue, notStarted };
  }, [campaigns]);

  const getInitials = (label: string) => {
    const parts = label.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return label.slice(0, 2).toUpperCase() || 'CM';
  };

  const visibleFolders = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    return nicheFolders
      .filter(f => activeNicheTab === 'all' || f.niche === activeNicheTab)
      .map(f => ({
        ...f,
        items: f.items.filter(c => {
          if (statusFilter === 'due' && !(c.stats?.follow_up_due > 0)) return false;
          if (statusFilter === 'pending' && (Number(c.stats?.contacted_leads) || 0) > 0) return false;
          if (statusFilter === 'active' && activeCampaignId !== c.id) return false;
          if (!q) return true;
          return `${c.name} ${c.location} ${c.niche}`.toLowerCase().includes(q);
        })
      }))
      .filter(f => f.items.length > 0);
  }, [nicheFolders, activeNicheTab, statusFilter, campaignSearch, activeCampaignId]);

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
      if (trackingCampaignId === c.id) openCampaignDetail(null);
      await Promise.all([loadCampaigns(), refreshCampaigns()]);
    } catch {
      toast.error('Could not delete campaign');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-xs text-[var(--q-muted)]">
        Loading campaigns...
      </div>
    );
  }

  if (trackingCampaignId !== null) {
    const selectedCamp = campaigns.find(item => item.id === trackingCampaignId);
    const isActive = selectedCamp ? activeCampaignId === selectedCamp.id : false;
    const isBusy = selectedCamp ? busyId === selectedCamp.id : false;
    const cs = selectedCamp?.stats;

    const managementBar = selectedCamp && cs ? (
      <div className="space-y-3">
        <Card className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <Button variant="ghost" size="xs" disabled={isBusy} onClick={() => handleAutoPull(selectedCamp)} className="text-[var(--q-muted)] hover:text-[var(--q-ink)]">
              <Download className="w-3.5 h-3.5" />
              <span>Pull Matching</span>
            </Button>

            <Button
              variant="ghost"
              size="xs"
              disabled={isBusy}
              onClick={() => {
                activateCampaign(selectedCamp);
                onGoToDiscover();
              }}
              className="text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Find Prospects</span>
            </Button>

            <Button variant="ghost" size="xs" disabled={isBusy || cs.total_leads === 0} onClick={() => handleVerifyCampaign(selectedCamp)} className="text-[var(--q-muted)] hover:text-[var(--q-ink)]">
              <Radar className="w-3.5 h-3.5" />
              <span>Verify Details</span>
            </Button>

            <Button variant="ghost" size="xs" disabled={isBusy || cs.total_leads === 0} onClick={() => handleGeneratePreviews(selectedCamp)} className="text-[var(--q-muted)] hover:text-[var(--q-ink)]">
              <Link2 className="w-3.5 h-3.5" />
              <span>Generate Previews</span>
            </Button>

            <span className="h-4 w-px bg-[var(--q-border)] mx-1 hidden sm:inline-block" />

            <Button
              variant="outline"
              size="xs"
              disabled={isBusy || cs.total_leads === 0}
              onClick={() => {
                activateCampaign(selectedCamp);
                onOpenCampaignProspects();
              }}
              className="font-medium"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Prospects ({cs.total_leads})</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isActive ? (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  setActiveCampaignId(null);
                  toast.info(`Deactivated "${selectedCamp.name}" - now viewing all leads`);
                }}
                className="font-medium gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)]" />
                <span>Active</span>
              </Button>
            ) : (
              <Button variant="outline" size="xs" onClick={() => activateCampaign(selectedCamp)} className="font-medium">
                <Target className="w-3.5 h-3.5" />
                <span>Set Active</span>
              </Button>
            )}

            <Button
              size="xs"
              disabled={isBusy || cs.total_leads === 0}
              onClick={() => handleStartOutreach(selectedCamp)}
              className="font-semibold"
            >
              <Send className="w-3 h-3" />
              <span>Start Outreach</span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => {
                setDeleteWithLeads(true);
                setConfirmDeleteId(confirmDeleteId === selectedCamp.id ? null : selectedCamp.id);
              }}
              title="Delete campaign"
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-danger)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        </Card>

        {confirmDeleteId === selectedCamp.id && (
          <div className="rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 bg-[var(--q-danger-soft)] border border-[var(--q-danger-border)]">
            <label className="flex items-center gap-2 text-xs cursor-pointer text-[var(--q-ink)]">
              <input
                type="checkbox"
                checked={deleteWithLeads}
                onChange={(e) => setDeleteWithLeads(e.target.checked)}
                className="accent-rose-500"
              />
              <span>
                Also permanently delete all <strong>{cs.total_leads}</strong> leads in this campaign
              </span>
            </label>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="xs" onClick={() => setConfirmDeleteId(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="xs"
                disabled={isBusy}
                onClick={() => handleDelete(selectedCamp)}
                className="bg-[var(--q-danger)] text-white font-semibold"
              >
                {isBusy ? 'Deleting...' : 'Confirm Delete'}
              </Button>
            </div>
          </div>
        )}
      </div>
    ) : null;

    return (
      <CampaignTrackerView
        campaignId={trackingCampaignId}
        onBack={() => {
          openCampaignDetail(null);
          loadCampaigns();
        }}
        onInspectLead={onInspectLead}
        onOpenLeadInOutreach={(leadId, ch) => {
          if (selectedCamp) activateCampaign(selectedCamp);
          onOpenLeadInOutreach?.(leadId, ch);
        }}
        onOpenDueInOutreach={() => {
          if (selectedCamp) activateCampaign(selectedCamp);
          if (onOpenDueInOutreach) onOpenDueInOutreach();
          else onBulkOutreach();
        }}
        managementBar={managementBar}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Campaigns
          </h1>
          <p className="text-xs mt-0.5 text-[var(--q-muted)]">
            Organize leads by niche and city, track your outreach funnel, and run batch actions per campaign.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenActivity && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenActivity}
              title="View full day-by-day outreach history across all campaigns and channels"
              className="gap-2 font-normal"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)]" />
              <span className="text-[var(--q-muted)]">Today:</span>
              <strong className="font-mono tabular-nums font-semibold text-[var(--q-ink)]">
                {todaySummary?.totalSent ?? 0} sent
              </strong>
              {todaySummary && todaySummary.campaignCount > 0 && (
                <span className="text-[var(--q-muted)] hidden sm:inline">
                  ({todaySummary.campaignCount})
                </span>
              )}
            </Button>
          )}
          <Button size="sm" onClick={() => openCreateForNiche()} className="font-semibold">
            <Plus className="w-3.5 h-3.5" />
            <span>{showCreate ? 'Close' : (activeNicheTab !== 'all' ? `New ${activeNicheTab} Campaign` : 'New Campaign')}</span>
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      {campaigns.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="px-4 py-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">Total Leads</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--q-muted)]">{campaigns.length} campaigns</span>
            </div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.totalLeads.toLocaleString()}
            </div>
          </Card>

          <Card className="px-4 py-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">No Website</span>
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.noWebsite.toLocaleString()}
            </div>
          </Card>

          <Card className="px-4 py-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">Contacted</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--q-muted)]">
                {campaignTotals.opened.toLocaleString()} opened
              </span>
            </div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.contacted.toLocaleString()}
            </div>
          </Card>

          <Card className="px-4 py-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">Follow-Ups Due</span>
              <span className={cn('w-1.5 h-1.5 rounded-full', campaignTotals.followUpsDue > 0 ? 'bg-amber-500' : 'bg-[var(--q-border)]')} />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.followUpsDue.toLocaleString()}
            </div>
          </Card>
        </div>
      )}

      {/* Create Form */}
      {showCreate && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Campaign Name
                </label>
                <Input
                  type="text"
                  value={name}
                  onChange={e => {
                    const val = e.target.value;
                    setName(val);
                    setNameTouched(Boolean(val.trim()));
                  }}
                  placeholder="e.g. Dubai Dentists - Dec"
                  className="h-8"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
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
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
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
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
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
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Primary Channel
                </label>
                <Select
                  value={channel}
                  onChange={e => setChannel(e.target.value as 'whatsapp' | 'email')}
                  className="w-full"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                </Select>
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">
                  Target Leads Goal
                </label>
                <Input
                  type="number"
                  min={1}
                  value={goalCount}
                  onChange={e => setGoalCount(e.target.value)}
                  className="h-8"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={creating} className="font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{creating ? 'Creating...' : 'Create & Activate Campaign'}</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Niche Folder Tabs + Status Filter + Search */}
      {campaigns.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
              <Button
                variant={activeNicheTab === 'all' ? 'secondary' : 'ghost'}
                size="xs"
                onClick={() => setActiveNicheTab('all')}
                className={cn(
                  'rounded-md px-2.5 font-medium',
                  activeNicheTab === 'all' && 'bg-[var(--q-card)] shadow-xs text-[var(--q-ink)] border border-[var(--q-border)]'
                )}
              >
                All ({campaigns.length})
              </Button>
              {nicheFolders.map(folder => {
                const isSelected = activeNicheTab === folder.niche;
                return (
                  <Button
                    key={folder.niche}
                    variant={isSelected ? 'secondary' : 'ghost'}
                    size="xs"
                    onClick={() => setActiveNicheTab(folder.niche)}
                    className={cn(
                      'rounded-md px-2.5 font-medium',
                      isSelected && 'bg-[var(--q-card)] shadow-xs text-[var(--q-ink)] border border-[var(--q-border)]'
                    )}
                  >
                    <Folder className="w-3 h-3" />
                    <span>{folder.niche} ({folder.items.length})</span>
                  </Button>
                );
              })}
            </div>

            <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
              {([
                { id: 'all', label: 'Any status' },
                { id: 'due', label: `Due (${campaigns.filter(c => c.stats?.follow_up_due > 0).length})` },
                { id: 'pending', label: `Not started (${campaignTotals.notStarted})` },
              ] as const).map(tab => {
                const active = statusFilter === tab.id;
                return (
                  <Button
                    key={tab.id}
                    variant={active ? 'secondary' : 'ghost'}
                    size="xs"
                    onClick={() => setStatusFilter(tab.id)}
                    className={cn(
                      'rounded-md px-2.5 font-medium',
                      active && 'bg-[var(--q-card)] shadow-xs text-[var(--q-ink)] border border-[var(--q-border)]'
                    )}
                  >
                    {tab.label}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
            <Input
              type="text"
              value={campaignSearch}
              onChange={(e) => setCampaignSearch(e.target.value)}
              placeholder="Search campaigns or cities..."
              className="h-8 pl-8 pr-3 w-56"
            />
          </div>
        </div>
      )}

      {/* Niche-Grouped Campaign Folders */}
      {campaigns.length > 0 ? (
        visibleFolders.length > 0 ? (
          <div className="space-y-4">
            {visibleFolders.map(folder => {
              const isCollapsed = activeNicheTab === 'all' && Boolean(collapsedFolders[folder.niche]);
              return (
                <Card key={folder.niche} className="overflow-hidden">
                  {/* Unified Folder Header */}
                  <div className={cn('px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-[var(--q-card)]', !isCollapsed && 'border-b border-[var(--q-border)]')}>
                    <button
                      type="button"
                      onClick={() => activeNicheTab === 'all' && toggleFolder(folder.niche)}
                      className="flex flex-wrap items-center gap-2.5 text-left min-w-0 cursor-pointer"
                    >
                      {isCollapsed ? (
                        <Folder className="w-4 h-4 shrink-0 text-[var(--q-muted)]" />
                      ) : (
                        <FolderOpen className="w-4 h-4 shrink-0 text-[var(--q-ink)]" />
                      )}
                      <span className="text-sm font-semibold tracking-tight text-[var(--q-ink)]">
                        {folder.niche}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                        {folder.items.length}
                      </span>
                      <span className="text-xs hidden sm:inline text-[var(--q-muted)] tabular-nums">
                        {folder.totalLeads.toLocaleString()} leads · {folder.noWebsiteLeads.toLocaleString()} no site · {folder.contactedLeads.toLocaleString()} sent · {folder.wonLeads} won
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button variant="outline" size="xs" onClick={() => openCreateForNiche(folder.niche)} className="font-medium">
                        <Plus className="w-3 h-3" />
                        <span>New {folder.niche}</span>
                      </Button>
                      {activeNicheTab === 'all' && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-[var(--q-muted)]"
                          onClick={() => toggleFolder(folder.niche)}
                          title={isCollapsed ? `Expand ${folder.niche} folder` : `Collapse ${folder.niche} folder`}
                        >
                          {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Campaigns inside this Niche Folder */}
                  {!isCollapsed && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="text-[11px] uppercase tracking-wider text-[var(--q-muted)] bg-[var(--q-surface)]/70 border-b border-[var(--q-border)]">
                            <th className="py-2 px-4 font-medium">Campaign</th>
                            <th className="py-2 px-2.5 font-medium text-right">Leads</th>
                            <th className="py-2 px-2.5 font-medium text-right hidden md:table-cell">No Site</th>
                            <th className="py-2 px-2.5 font-medium text-right hidden md:table-cell">Emails</th>
                            <th className="py-2 px-2.5 font-medium text-right hidden lg:table-cell">Previews</th>
                            <th className="py-2 px-3 font-medium text-right w-32">Sent</th>
                            <th className="py-2 px-2.5 font-medium text-right hidden sm:table-cell">Opened</th>
                            <th className="py-2 px-2.5 font-medium text-right hidden sm:table-cell">Won</th>
                            <th className="py-2 px-4 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--q-border)]">
                          {(() => {
                            const countryMap = new Map<string, CampaignItem[]>();
                            for (const c of folder.items) {
                              const country = normalizeCountryFolder(c.location);
                              if (!countryMap.has(country)) countryMap.set(country, []);
                              countryMap.get(country)!.push(c);
                            }
                            const countryGroups = Array.from(countryMap.entries())
                              .map(([country, items]) => ({
                                country,
                                items,
                                totalLeads: items.reduce((acc, it) => acc + (Number(it.stats?.total_leads) || 0), 0),
                                noSite: items.reduce((acc, it) => acc + (Number(it.stats?.no_website_leads) || 0), 0),
                                sent: items.reduce((acc, it) => acc + (Number(it.stats?.contacted_leads) || 0), 0),
                                hasActive: items.some(it => activeCampaignId === it.id)
                              }))
                              .sort((a, b) => {
                                if (a.hasActive !== b.hasActive) return a.hasActive ? -1 : 1;
                                if (b.items.length !== a.items.length) return b.items.length - a.items.length;
                                return a.country.localeCompare(b.country);
                              });

                            return countryGroups.map(cg => {
                              const cgKey = `${folder.niche}::${cg.country}`;
                              const cgCollapsed = Boolean(collapsedCountries[cgKey]);
                              return (
                                <React.Fragment key={cgKey}>
                                  <tr
                                    onClick={() => toggleCountryGroup(cgKey)}
                                    className="bg-[var(--q-surface)]/90 hover:bg-[var(--q-surface)] cursor-pointer select-none"
                                  >
                                    <td colSpan={9} className="py-2 px-4">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                          {cgCollapsed ? (
                                            <ChevronRight className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                                          ) : (
                                            <ChevronDown className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                                          )}
                                          <span className="text-[11.5px] font-semibold text-[var(--q-ink)]">
                                            {cg.country}
                                          </span>
                                          <span className="text-[10.5px] font-mono tabular-nums px-1.5 py-0 rounded bg-[var(--q-card)] border border-[var(--q-border)] text-[var(--q-muted)]">
                                            {cg.items.length}
                                          </span>
                                        </div>
                                        <span className="text-[11px] text-[var(--q-muted)] tabular-nums">
                                          {cg.totalLeads.toLocaleString()} leads · {cg.noSite.toLocaleString()} no site · {cg.sent.toLocaleString()} sent
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                  {!cgCollapsed && cg.items.map(c => {
                            const isActive = activeCampaignId === c.id;
                            const s = c.stats;
                            const total = Math.max(1, Number(s.total_leads) || 0);
                            const sentPct = s.total_leads > 0 ? Math.min(100, Math.round(((Number(s.contacted_leads) || 0) / total) * 100)) : 0;
                            const channelLabel = c.channel === 'email' ? 'Email' : 'WhatsApp';

                            return (
                              <tr
                                key={c.id}
                                onClick={() => openCampaignDetail(c.id)}
                                className={cn(
                                  'group cursor-pointer transition-colors hover:bg-[var(--q-surface)]/60',
                                  isActive && 'bg-[var(--q-surface)]/50'
                                )}
                              >
                                <td className={cn('py-3 px-4 min-w-[220px]', isActive && 'shadow-[inset_2px_0_0_var(--q-ink)]')}>
                                  <div className="flex items-center gap-3">
                                    <div
                                      className={cn(
                                        'w-8 h-8 rounded-lg shrink-0 flex items-center justify-center text-[11px] font-semibold border transition-colors',
                                        isActive
                                          ? 'bg-[var(--q-ink)] text-[var(--q-card)] border-[var(--q-ink)]'
                                          : 'bg-[var(--q-surface)] text-[var(--q-ink)] border-[var(--q-border)]'
                                      )}
                                    >
                                      {getInitials(c.name)}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold text-[13px] text-[var(--q-ink)] truncate">
                                          {c.name}
                                        </span>
                                        {isActive && (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[var(--q-card)] border border-[var(--q-border)] text-[var(--q-ink)]">
                                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)]" />
                                            Active
                                          </span>
                                        )}
                                        {s.follow_up_due > 0 && (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums bg-[var(--q-card)] border border-amber-500/30 text-amber-600 dark:text-amber-400">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                            {s.follow_up_due} due
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] mt-0.5 text-[var(--q-muted)] truncate">
                                        {c.location || 'Any region'} · {channelLabel}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-[var(--q-ink)]">
                                  {s.total_leads.toLocaleString()}
                                </td>
                                <td className="py-3 px-2.5 text-right font-mono tabular-nums hidden md:table-cell text-[var(--q-muted)]">
                                  {s.no_website_leads.toLocaleString()}
                                </td>
                                <td className="py-3 px-2.5 text-right font-mono tabular-nums hidden md:table-cell text-[var(--q-muted)]">
                                  {s.emails_found.toLocaleString()}
                                </td>
                                <td className="py-3 px-2.5 text-right font-mono tabular-nums hidden lg:table-cell text-[var(--q-muted)]">
                                  {s.preview_ready_leads.toLocaleString()}
                                </td>
                                <td className="py-3 px-3 text-right">
                                  <div className="inline-flex flex-col items-end gap-1 w-20">
                                    <span className={cn('font-mono tabular-nums font-semibold', s.contacted_leads > 0 ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')}>
                                      {s.contacted_leads.toLocaleString()}
                                    </span>
                                    <Progress value={sentPct} className="h-1 w-full bg-[var(--q-border)]/70" />
                                  </div>
                                </td>
                                <td className={cn('py-3 px-2.5 text-right font-mono tabular-nums hidden sm:table-cell', s.opened_leads > 0 ? 'font-semibold text-[var(--q-ink)]' : 'text-[var(--q-muted)]')}>
                                  {s.opened_leads.toLocaleString()}
                                </td>
                                <td className={cn('py-3 px-2.5 text-right font-mono tabular-nums hidden sm:table-cell', s.won_leads > 0 ? 'font-semibold text-[var(--q-ok)]' : 'text-[var(--q-muted)]')}>
                                  {s.won_leads}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    {isActive ? (
                                      <Button
                                        variant="outline"
                                        size="xs"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setActiveCampaignId(null);
                                          toast.info(`Deactivated "${c.name}" - now viewing all leads`);
                                        }}
                                        className="text-[var(--q-muted)] hover:text-[var(--q-ink)]"
                                      >
                                        <PowerOff className="w-3 h-3" />
                                        <span>Deactivate</span>
                                      </Button>
                                    ) : (
                                      <Button
                                        variant="outline"
                                        size="xs"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          activateCampaign(c);
                                        }}
                                      >
                                        <Target className="w-3 h-3" />
                                        <span>Set Active</span>
                                      </Button>
                                    )}
                                    <ChevronRight className="w-4 h-4 shrink-0 text-[var(--q-muted)] transition-transform group-hover:translate-x-0.5" />
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                                </React.Fragment>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        ) : (
          <Card className="p-8 text-center space-y-2">
            <div className="text-sm font-semibold text-[var(--q-ink)]">
              No campaigns match your filters
            </div>
            <Button variant="outline" size="xs" onClick={() => { setCampaignSearch(''); setActiveNicheTab('all'); setStatusFilter('all'); }}>
              Clear filters
            </Button>
          </Card>
        )
      ) : (
        <Card className="p-10 text-center space-y-3">
          <Target className="w-7 h-7 mx-auto text-[var(--q-muted)]" />
          <div className="text-sm font-semibold text-[var(--q-ink)]">
            No campaigns yet
          </div>
          <p className="text-xs max-w-md mx-auto text-[var(--q-muted)]">
            Create your first campaign (like &ldquo;Dubai Dentists&rdquo;) to group leads, auto-generate niche preview links, and track your outreach funnel in one place.
          </p>
          <Button size="sm" onClick={() => setShowCreate(true)} className="font-semibold">
            <Plus className="w-3.5 h-3.5" />
            <span>Create First Campaign</span>
          </Button>
        </Card>
      )}
    </div>
  );
}
