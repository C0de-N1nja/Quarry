'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { ComboInput, ComboOption } from './ComboInput';
import { PRESET_CITIES, PRESET_NICHES } from '@/constants/presets';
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
  onBulkResearch: (ids: Array<string | number>) => void;
  onBulkOutreach: () => void;
}

export function CampaignsScreen({
  onGoToDiscover,
  onOpenCampaignProspects,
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
  const [location, setLocation] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [goalCount, setGoalCount] = useState('25');
  const [creating, setCreating] = useState(false);
  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deleteWithLeads, setDeleteWithLeads] = useState(true);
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

  const cityOptions = useMemo<ComboOption[]>(() => {
    const seen = new Set<string>();
    const list: ComboOption[] = [];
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
  }, [searchHistory, leads]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Campaign name is required');
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          niche: niche.trim(),
          location: location.trim(),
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
      setName('');
      setNameTouched(false);
      setNiche('');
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
      const missingCount = mapped.filter((l: any) => !l.preview_url).length;
      if (missingCount === 0) {
        toast.success(`All ${mapped.length} leads in "${c.name}" already have preview links.`);
        return;
      }
      toast.info(`Generating ${missingCount} preview links in the background...`);
      const res = await bulkSyncPreviews(mapped, c.niche || undefined, {
        label: `Previews: ${c.name}`,
        onChunk: () => { loadCampaigns(); },
      });
      if (res.error) {
        toast.error(res.error);
      } else if (res.cancelled) {
        toast.info(`Stopped: generated ${res.generatedCount} preview links.`);
      } else {
        const skippedMsg = res.skippedCount ? ` (${res.skippedCount} already ready)` : '';
        toast.success(`Generated ${res.generatedCount} preview links${skippedMsg}`);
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

        <button
          type="button"
          onClick={() => setShowCreate(v => !v)}
          className="q-cta h-8 px-3.5 rounded-[7px] text-xs font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{showCreate ? 'Close' : 'New Campaign'}</span>
        </button>
      </div>

      {/* Create Form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="q-card rounded-[10px] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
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
                Target City / Region
              </label>
              <ComboInput
                value={location}
                onChange={setLocation}
                options={cityOptions}
                placeholder="Pick or type city (e.g. Dubai, UAE)"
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

      {/* Campaign List */}
      {campaigns.length > 0 ? (
        <div className="space-y-4">
          {campaigns.map(c => {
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
                    {!isActive && (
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
