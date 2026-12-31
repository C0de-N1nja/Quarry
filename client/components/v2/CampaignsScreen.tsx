'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuarry } from '@/context/QuarryContext';
import { ComboInput, ComboOption } from './ComboInput';
import { CampaignTrackerView } from './CampaignTrackerView';
import { Card } from '@/components/ui/card';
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
  Sparkles,
  Download,
  Users,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  FolderOpen,
  Folder,
  FolderTree,
  LayoutGrid,
  List,
  SlidersHorizontal,
  ArrowLeft,
  ArrowUpDown,
  PowerOff,
  Pencil,
  X,
  Check,
  Globe,
  Mail,
  MessageCircle,
  Trophy,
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
  replied_leads?: number;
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
  created_at?: string;
  updated_at?: string;
  target_date?: string | null;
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

type ViewMode = 'folders' | 'grid' | 'list' | 'tree';
type GroupByMode = 'niche-country' | 'country-niche' | 'flat';
type SortByMode = 'created-asc' | 'created-desc' | 'leads' | 'name' | 'updated' | 'uncontacted' | 'no-website';
type DensityMode = 'comfortable' | 'compact';
type GroupLevel = 'niche' | 'country';

interface VisibleMetrics {
  noWebsite: boolean;
  hasEmail: boolean;
  repliedWon: boolean;
  channel: boolean;
  progress: boolean;
}

interface StoredPrefs {
  viewMode: ViewMode;
  groupBy: GroupByMode;
  sortBy: SortByMode;
  density: DensityMode;
  visibleMetrics: VisibleMetrics;
}

const PREFS_STORAGE_KEY = 'quarry_campaigns_prefs_v2';

const DEFAULT_VISIBLE_METRICS: VisibleMetrics = {
  noWebsite: true,
  hasEmail: true,
  repliedWon: true,
  channel: true,
  progress: true,
};

const DEFAULT_PREFS: StoredPrefs = {
  viewMode: 'folders',
  groupBy: 'niche-country',
  sortBy: 'created-asc',
  density: 'comfortable',
  visibleMetrics: DEFAULT_VISIBLE_METRICS,
};

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'United States',
  us: 'United States',
  'united states': 'United States',
  'united states of america': 'United States',
  uk: 'United Kingdom',
  gb: 'United Kingdom',
  'united kingdom': 'United Kingdom',
  england: 'United Kingdom',
  scotland: 'United Kingdom',
  wales: 'United Kingdom',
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
  oman: 'Oman',
};

function normalizeCountryFolder(location?: string | null): string {
  const raw = String(location || '').trim();
  if (!raw) return 'Other';
  const parts = raw.split(',').map(p => p.trim()).filter(Boolean);
  const tail = (parts[parts.length - 1] || raw).toLowerCase();
  if (COUNTRY_ALIASES[tail]) return COUNTRY_ALIASES[tail];
  return parts[parts.length - 1] || 'Other';
}

function extractCityLabel(location?: string | null): string {
  const raw = String(location || '').trim();
  if (!raw) return '';
  return raw.split(',')[0].trim();
}

function getGroupLevels(groupBy: GroupByMode): GroupLevel[] {
  if (groupBy === 'niche-country') return ['niche', 'country'];
  if (groupBy === 'country-niche') return ['country', 'niche'];
  return [];
}

function getGroupValue(c: CampaignItem, level: GroupLevel): string {
  return level === 'niche'
    ? normalizeNicheFolder(c.niche)
    : normalizeCountryFolder(c.location);
}

function getUncontactedCount(c: CampaignItem): number {
  return Math.max(0, (Number(c.stats?.total_leads) || 0) - (Number(c.stats?.contacted_leads) || 0));
}

function getSentPct(s: CampaignStats): number {
  const total = Number(s?.total_leads) || 0;
  if (total <= 0) return 0;
  return Math.min(100, Math.round(((Number(s?.contacted_leads) || 0) / total) * 100));
}

function parseTimestamp(ts?: string | null): number {
  if (!ts) return 0;
  const iso = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return label.slice(0, 2).toUpperCase() || 'CM';
}

function sortCampaignList(items: CampaignItem[], sortBy: SortByMode, sortDir: 'asc' | 'desc' = 'desc'): CampaignItem[] {
  const isNaturalAsc = sortBy === 'name' || sortBy === 'created-asc';
  const factor = isNaturalAsc ? (sortDir === 'desc' ? -1 : 1) : (sortDir === 'asc' ? -1 : 1);
  return [...items].sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'created-asc':
        cmp = (parseTimestamp(a.created_at) - parseTimestamp(b.created_at)) || (a.id - b.id);
        break;
      case 'created-desc':
        cmp = (parseTimestamp(b.created_at) - parseTimestamp(a.created_at)) || (b.id - a.id);
        break;
      case 'name':
        cmp = a.name.localeCompare(b.name);
        break;
      case 'updated':
        cmp = parseTimestamp(b.updated_at || b.created_at) - parseTimestamp(a.updated_at || a.created_at);
        break;
      case 'uncontacted':
        cmp = getUncontactedCount(b) - getUncontactedCount(a);
        break;
      case 'no-website':
        cmp = (Number(b.stats?.no_website_leads) || 0) - (Number(a.stats?.no_website_leads) || 0);
        break;
      case 'leads':
      default:
        cmp = (Number(b.stats?.total_leads) || 0) - (Number(a.stats?.total_leads) || 0);
        break;
    }
    if (cmp !== 0) return cmp * factor;
    return a.name.localeCompare(b.name);
  });
}

interface FolderSummary {
  key: string;
  label: string;
  level: GroupLevel;
  items: CampaignItem[];
  subCount: number;
  totalLeads: number;
  noWebsiteLeads: number;
  emailsFound: number;
  contactedLeads: number;
  uncontactedLeads: number;
  repliedLeads: number;
  wonLeads: number;
  followUpsDue: number;
  latestUpdated: number;
  hasActive: boolean;
}

function buildFolderSummaries(
  items: CampaignItem[],
  level: GroupLevel,
  nextLevel: GroupLevel | null,
  activeCampaignId: number | null,
  sortBy: SortByMode
): FolderSummary[] {
  const map = new Map<string, FolderSummary & { subSet: Set<string> }>();
  for (const c of items) {
    const label = getGroupValue(c, level);
    if (!map.has(label)) {
      map.set(label, {
        key: label,
        label,
        level,
        items: [],
        subCount: 0,
        subSet: new Set<string>(),
        totalLeads: 0,
        noWebsiteLeads: 0,
        emailsFound: 0,
        contactedLeads: 0,
        uncontactedLeads: 0,
        repliedLeads: 0,
        wonLeads: 0,
        followUpsDue: 0,
        latestUpdated: 0,
        hasActive: false,
      });
    }
    const g = map.get(label)!;
    g.items.push(c);
    if (nextLevel) g.subSet.add(getGroupValue(c, nextLevel));
    g.totalLeads += Number(c.stats?.total_leads) || 0;
    g.noWebsiteLeads += Number(c.stats?.no_website_leads) || 0;
    g.emailsFound += Number(c.stats?.emails_found) || 0;
    g.contactedLeads += Number(c.stats?.contacted_leads) || 0;
    g.uncontactedLeads += getUncontactedCount(c);
    g.repliedLeads += Number(c.stats?.replied_leads) || 0;
    g.wonLeads += Number(c.stats?.won_leads) || 0;
    g.followUpsDue += Number(c.stats?.follow_up_due) || 0;
    const ts = parseTimestamp(c.updated_at || c.created_at);
    if (ts > g.latestUpdated) g.latestUpdated = ts;
    if (activeCampaignId === c.id) g.hasActive = true;
  }

  const list: FolderSummary[] = Array.from(map.values()).map(({ subSet, ...rest }) => ({
    ...rest,
    subCount: subSet.size,
  }));

  list.sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'name':
        cmp = a.label.localeCompare(b.label);
        break;
      case 'updated':
        cmp = b.latestUpdated - a.latestUpdated;
        break;
      case 'uncontacted':
        cmp = b.uncontactedLeads - a.uncontactedLeads;
        break;
      case 'no-website':
        cmp = b.noWebsiteLeads - a.noWebsiteLeads;
        break;
      case 'leads':
      default:
        cmp = b.totalLeads - a.totalLeads;
        break;
    }
    if (cmp !== 0) return cmp;
    return a.label.localeCompare(b.label);
  });

  return list;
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

  // Create form state
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [niche, setNiche] = useState('');
  const [country, setCountry] = useState('');
  const [location, setLocation] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [goalCount, setGoalCount] = useState('25');
  const [creating, setCreating] = useState(false);

  // Edit form state (in campaign detail)
  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState('');
  const [editNiche, setEditNiche] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editChannel, setEditChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [editStatus, setEditStatus] = useState('active');
  const [editGoal, setEditGoal] = useState('25');
  const [savingEdit, setSavingEdit] = useState(false);

  const [templateNiches, setTemplateNiches] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deleteWithLeads, setDeleteWithLeads] = useState(true);
  const [todaySummary, setTodaySummary] = useState<{ totalSent: number; campaignCount: number } | null>(null);

  // Persisted view preferences
  const [viewMode, setViewMode] = useState<ViewMode>(DEFAULT_PREFS.viewMode);
  const [groupBy, setGroupBy] = useState<GroupByMode>(DEFAULT_PREFS.groupBy);
  const [sortBy, setSortBy] = useState<SortByMode>(DEFAULT_PREFS.sortBy);
  const [listSortDir, setListSortDir] = useState<'asc' | 'desc'>('asc');
  const [density, setDensity] = useState<DensityMode>(DEFAULT_PREFS.density);
  const [visibleMetrics, setVisibleMetrics] = useState<VisibleMetrics>(DEFAULT_VISIBLE_METRICS);
  const prefsHydrated = useRef(false);

  // Display options popover
  const [showDisplayMenu, setShowDisplayMenu] = useState(false);
  const displayMenuRef = useRef<HTMLDivElement>(null);

  // Navigation / filter state
  const [folderPath, setFolderPath] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'pending' | 'active'>('all');
  const [campaignSearch, setCampaignSearch] = useState('');
  const [collapsedTopGroups, setCollapsedTopGroups] = useState<Record<string, boolean>>({});
  const [collapsedSubGroups, setCollapsedSubGroups] = useState<Record<string, boolean>>({});
  const [localTrackingId, setLocalTrackingId] = useState<number | null>(null);

  const trackingCampaignId = onSelectCampaign ? selectedCampaignId : localTrackingId;

  const openCampaignDetail = (id: number | null) => {
    setConfirmDeleteId(null);
    setShowEdit(false);
    if (onSelectCampaign) onSelectCampaign(id);
    else setLocalTrackingId(id);
  };

  // Load persisted preferences from localStorage once after mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
        if (parsed.viewMode && ['folders', 'grid', 'list', 'tree'].includes(parsed.viewMode)) {
          setViewMode(parsed.viewMode);
        }
        if (parsed.groupBy && ['niche-country', 'country-niche', 'flat'].includes(parsed.groupBy)) {
          setGroupBy(parsed.groupBy);
        }
        if (parsed.sortBy && ['leads', 'name', 'updated', 'uncontacted', 'no-website'].includes(parsed.sortBy)) {
          setSortBy(parsed.sortBy);
        }
        if (parsed.density && ['comfortable', 'compact'].includes(parsed.density)) {
          setDensity(parsed.density);
        }
        if (parsed.visibleMetrics && typeof parsed.visibleMetrics === 'object') {
          setVisibleMetrics({
            noWebsite: parsed.visibleMetrics.noWebsite !== false,
            hasEmail: parsed.visibleMetrics.hasEmail !== false,
            repliedWon: parsed.visibleMetrics.repliedWon !== false,
            channel: parsed.visibleMetrics.channel !== false,
            progress: parsed.visibleMetrics.progress !== false,
          });
        }
      }
    } catch {
      // Ignore storage errors
    } finally {
      prefsHydrated.current = true;
    }
  }, []);

  // Save preferences whenever changed after hydration
  useEffect(() => {
    if (!prefsHydrated.current) return;
    try {
      const payload: StoredPrefs = { viewMode, groupBy, sortBy, density, visibleMetrics };
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
  }, [viewMode, groupBy, sortBy, density, visibleMetrics]);

  // Close View popover on outside click or Escape (ignoring portaled Select menus)
  useEffect(() => {
    if (!showDisplayMenu) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[role="listbox"]')) return;
      if (displayMenuRef.current && !displayMenuRef.current.contains(e.target as Node)) {
        setShowDisplayMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="listbox"]')) {
        setShowDisplayMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showDisplayMenu]);

  // Keep sortDir sensible when sortBy changes via dropdown
  const handleSelectSort = (next: SortByMode) => {
    setSortBy(next);
    setListSortDir(next === 'name' ? 'asc' : 'desc');
  };

  const handleToggleColumnSort = (col: SortByMode) => {
    if (sortBy === col) {
      setListSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setListSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  const handleGroupByChange = (next: GroupByMode) => {
    setGroupBy(next);
    setFolderPath([]);
    setCollapsedTopGroups({});
    setCollapsedSubGroups({});
  };

  const levels = useMemo(() => getGroupLevels(groupBy), [groupBy]);
  const isCompact = density === 'compact';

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

  const campaignTotals = useMemo(() => {
    let totalLeads = 0;
    let noWebsite = 0;
    let contacted = 0;
    let opened = 0;
    let followUpsDue = 0;
    let dueCampaigns = 0;
    let notStarted = 0;
    for (const c of campaigns) {
      const s = c.stats;
      totalLeads += Number(s?.total_leads) || 0;
      noWebsite += Number(s?.no_website_leads) || 0;
      contacted += Number(s?.contacted_leads) || 0;
      opened += Number(s?.opened_leads) || 0;
      const due = Number(s?.follow_up_due) || 0;
      followUpsDue += due;
      if (due > 0) dueCampaigns++;
      if ((Number(s?.contacted_leads) || 0) === 0) notStarted++;
    }
    return { totalLeads, noWebsite, contacted, opened, followUpsDue, dueCampaigns, notStarted };
  }, [campaigns]);

  // Global status + search filter (searches across all levels)
  const searchQuery = campaignSearch.trim().toLowerCase();
  const filteredCampaigns = useMemo(() => {
    const matched = campaigns.filter(c => {
      if (statusFilter === 'due' && !(c.stats?.follow_up_due > 0)) return false;
      if (statusFilter === 'pending' && (Number(c.stats?.contacted_leads) || 0) > 0) return false;
      if (statusFilter === 'active' && activeCampaignId !== c.id) return false;
      if (!searchQuery) return true;
      const normNiche = normalizeNicheFolder(c.niche);
      const normCountry = normalizeCountryFolder(c.location);
      return `${c.name} ${c.location} ${c.niche} ${normNiche} ${normCountry}`.toLowerCase().includes(searchQuery);
    });
    return sortCampaignList(matched, sortBy, viewMode === 'list' ? listSortDir : (sortBy === 'name' || sortBy === 'created-asc' ? 'asc' : 'desc'));
  }, [campaigns, statusFilter, searchQuery, activeCampaignId, sortBy, viewMode, listSortDir]);

  // Folder drill-down scope
  const clampedFolderPath = useMemo(() => {
    const out: string[] = [];
    for (let i = 0; i < folderPath.length && i < levels.length; i++) {
      out.push(folderPath[i]);
    }
    return out;
  }, [folderPath, levels]);

  const scopedCampaigns = useMemo(() => {
    if (clampedFolderPath.length === 0) return filteredCampaigns;
    return filteredCampaigns.filter(c =>
      clampedFolderPath.every((seg, i) => getGroupValue(c, levels[i]) === seg)
    );
  }, [filteredCampaigns, clampedFolderPath, levels]);

  const currentFolderDepth = clampedFolderPath.length;
  const showingSubFolders = !searchQuery && currentFolderDepth < levels.length;

  const currentFolders = useMemo(() => {
    if (!showingSubFolders) return [];
    const currentLevel = levels[currentFolderDepth];
    const nextLevel = levels[currentFolderDepth + 1] || null;
    return buildFolderSummaries(scopedCampaigns, currentLevel, nextLevel, activeCampaignId, sortBy);
  }, [showingSubFolders, levels, currentFolderDepth, scopedCampaigns, activeCampaignId, sortBy]);

  // Tree view grouping
  const treeGroups = useMemo(() => {
    const primaryLevel = levels[0] || null;
    const secondaryLevel = levels[1] || null;
    if (!primaryLevel) {
      return [{
        key: '__all__',
        label: 'All Campaigns',
        level: 'niche' as GroupLevel,
        items: filteredCampaigns,
        subCount: 0,
        totalLeads: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.total_leads) || 0), 0),
        noWebsiteLeads: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.no_website_leads) || 0), 0),
        emailsFound: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.emails_found) || 0), 0),
        contactedLeads: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.contacted_leads) || 0), 0),
        uncontactedLeads: filteredCampaigns.reduce((acc, c) => acc + getUncontactedCount(c), 0),
        repliedLeads: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.replied_leads) || 0), 0),
        wonLeads: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.won_leads) || 0), 0),
        followUpsDue: filteredCampaigns.reduce((acc, c) => acc + (Number(c.stats?.follow_up_due) || 0), 0),
        latestUpdated: 0,
        hasActive: filteredCampaigns.some(c => activeCampaignId === c.id),
        subGroups: [] as Array<{ key: string; label: string; items: CampaignItem[]; totalLeads: number; noSite: number; sent: number }>,
      }];
    }
    const topFolders = buildFolderSummaries(filteredCampaigns, primaryLevel, secondaryLevel, activeCampaignId, sortBy);
    return topFolders.map(tf => {
      if (!secondaryLevel) {
        return {
          ...tf,
          items: sortCampaignList(tf.items, sortBy, sortBy === 'name' || sortBy === 'created-asc' ? 'asc' : 'desc'),
          subGroups: [],
        };
      }
      const subFolders = buildFolderSummaries(tf.items, secondaryLevel, null, activeCampaignId, sortBy);
      return {
        ...tf,
        subGroups: subFolders.map(sf => ({
          key: `${tf.key}::${sf.key}`,
          label: sf.label,
          items: sortCampaignList(sf.items, sortBy, sortBy === 'name' || sortBy === 'created-asc' ? 'asc' : 'desc'),
          totalLeads: sf.totalLeads,
          noSite: sf.noWebsiteLeads,
          sent: sf.contactedLeads,
        })),
      };
    });
  }, [filteredCampaigns, levels, activeCampaignId, sortBy]);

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

  // Context-aware create prefill from current folder path
  const currentContextPrefill = useMemo(() => {
    let prefillNiche = '';
    let prefillCountry = '';
    clampedFolderPath.forEach((seg, idx) => {
      if (levels[idx] === 'niche') prefillNiche = seg;
      if (levels[idx] === 'country') prefillCountry = seg;
    });
    return { niche: prefillNiche, country: prefillCountry };
  }, [clampedFolderPath, levels]);

  const openCreateWithPrefill = (prefillNiche?: string, prefillCountry?: string) => {
    if (prefillNiche !== undefined || prefillCountry !== undefined) {
      if (prefillNiche) setNiche(prefillNiche);
      if (prefillCountry && prefillCountry !== 'Other') setCountry(prefillCountry);
      setNameTouched(false);
      setShowCreate(true);
    } else if (!showCreate && (currentContextPrefill.niche || currentContextPrefill.country)) {
      if (currentContextPrefill.niche) setNiche(currentContextPrefill.niche);
      if (currentContextPrefill.country && currentContextPrefill.country !== 'Other') {
        setCountry(currentContextPrefill.country);
      }
      setNameTouched(false);
      setShowCreate(true);
    } else {
      setShowCreate(v => !v);
    }
  };

  const toggleTopGroup = (key: string) => {
    setCollapsedTopGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSubGroup = (key: string) => {
    setCollapsedSubGroups(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleMetric = (key: keyof VisibleMetrics) => {
    setVisibleMetrics(prev => ({ ...prev, [key]: !prev[key] }));
  };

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
      const createdTop = levels[0] ? getGroupValue(data.campaign, levels[0]) : '';
      if (createdTop) {
        setCollapsedTopGroups(prev => ({ ...prev, [createdTop]: false }));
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

  const openEditForm = (c: CampaignItem) => {
    setEditName(c.name);
    setEditNiche(c.niche || '');
    setEditLocation(c.location || '');
    setEditChannel(c.channel === 'email' ? 'email' : 'whatsapp');
    setEditStatus(c.status || 'active');
    setEditGoal(String(c.goal_count || 25));
    setShowEdit(v => !v);
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async (e: React.FormEvent, c: CampaignItem) => {
    e.preventDefault();
    if (!editName.trim()) {
      toast.error('Campaign name is required');
      return;
    }
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/campaigns/${c.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          niche: editNiche.trim(),
          location: editLocation.trim(),
          channel: editChannel,
          status: editStatus,
          goal_count: Math.max(1, Number(editGoal) || 25),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not update campaign');
      toast.success(`Updated "${data.campaign.name}"`);
      setShowEdit(false);
      await Promise.all([loadCampaigns(), refreshCampaigns()]);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update campaign');
    } finally {
      setSavingEdit(false);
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
    return Array.isArray(data?.leads) ? data.leads : [];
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
      } else if (res.queued) {
        toast.success(`Generated ${res.generatedCount} preview link${res.generatedCount === 1 ? '' : 's'} (syncing to Notion in background)`);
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

  const renderChannelChip = (ch: string) => {
    const isEmail = ch === 'email';
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
        {isEmail ? <Mail className="w-2.5 h-2.5" /> : <MessageCircle className="w-2.5 h-2.5" />}
        {isEmail ? 'Email' : 'WhatsApp'}
      </span>
    );
  };

  const renderCampaignCard = (c: CampaignItem, showContextPath: boolean) => {
    const isActive = activeCampaignId === c.id;
    const s = c.stats;
    const sentPct = getSentPct(s);
    const uncontacted = getUncontactedCount(c);
    const cityLabel = extractCityLabel(c.location);
    const nicheLabel = normalizeNicheFolder(c.niche);
    const countryLabel = normalizeCountryFolder(c.location);
    const replied = Number(s.replied_leads) || 0;
    const won = Number(s.won_leads) || 0;
    const contextSubtitle = showContextPath
      ? `${nicheLabel} / ${countryLabel}`
      : (cityLabel && cityLabel.toLowerCase() !== c.name.toLowerCase() ? cityLabel : (c.location || 'Any region'));

    return (
      <div
        key={c.id}
        role="button"
        tabIndex={0}
        onClick={() => openCampaignDetail(c.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openCampaignDetail(c.id);
          }
        }}
        className={cn(
          'group rounded-xl border bg-[var(--q-card)] text-left transition-colors cursor-pointer flex flex-col justify-between',
          'hover:border-[var(--q-border-strong)] hover:bg-[var(--q-hover)]/40',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40',
          isActive ? 'border-[var(--q-accent-border)]' : 'border-[var(--q-border)]',
          isCompact ? 'p-3 gap-2' : 'p-4 gap-3'
        )}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={cn(
                  'rounded-lg shrink-0 flex items-center justify-center font-semibold border transition-colors',
                  isCompact ? 'w-8 h-8 text-[10px]' : 'w-10 h-10 text-[11px]',
                  isActive
                    ? 'bg-[var(--q-accent-soft)] text-[var(--q-accent)] border-[var(--q-accent-border)]'
                    : 'bg-[var(--q-surface)] text-[var(--q-ink)] border-[var(--q-border)]'
                )}
              >
                {getInitials(c.name)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={cn('font-semibold text-[var(--q-ink)] truncate', isCompact ? 'text-xs' : 'text-sm')}>
                    {c.name}
                  </span>
                  {isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)] shrink-0" title="Active campaign" />
                  )}
                </div>
                <div className="text-[11px] text-[var(--q-muted)] truncate">
                  {contextSubtitle}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {s.follow_up_due > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums bg-[var(--q-warn-soft)] border border-[var(--q-warn-border)] text-[var(--q-warn)]">
                  {s.follow_up_due} due
                </span>
              )}
              <ChevronRight className="w-3.5 h-3.5 text-[var(--q-muted)] transition-transform group-hover:translate-x-0.5" />
            </div>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className={cn('font-semibold font-mono text-[var(--q-ink)]', isCompact ? 'text-base' : 'text-lg')}>
                {(Number(s.total_leads) || 0).toLocaleString()}
              </span>
              <span className="text-[11px] text-[var(--q-muted)]">leads</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-[var(--q-muted)]">
              {uncontacted.toLocaleString()} uncontacted
            </span>
          </div>

          {visibleMetrics.progress && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] tabular-nums text-[var(--q-muted)]">
                <span>{(Number(s.contacted_leads) || 0).toLocaleString()} sent</span>
                <span className="font-mono">{sentPct}%</span>
              </div>
              <Progress value={sentPct} className="h-1 bg-[var(--q-border)]/80" />
            </div>
          )}

          {(visibleMetrics.noWebsite || visibleMetrics.hasEmail || visibleMetrics.repliedWon || visibleMetrics.channel) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {visibleMetrics.noWebsite && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                  <Globe className="w-2.5 h-2.5 text-[var(--q-warn)]" />
                  {(Number(s.no_website_leads) || 0).toLocaleString()} no site
                </span>
              )}
              {visibleMetrics.hasEmail && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                  <Mail className="w-2.5 h-2.5 text-[var(--q-accent)]" />
                  {(Number(s.emails_found) || 0).toLocaleString()}
                </span>
              )}
              {visibleMetrics.repliedWon && (
                <span className={cn(
                  'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums bg-[var(--q-surface)] border border-[var(--q-border)]',
                  (replied > 0 || won > 0) ? 'text-[var(--q-ok)]' : 'text-[var(--q-muted)]'
                )}>
                  <Trophy className="w-2.5 h-2.5" />
                  {replied > 0 ? `${replied} rep / ${won} won` : `${won} won`}
                </span>
              )}
              {visibleMetrics.channel && renderChannelChip(c.channel)}
            </div>
          )}
        </div>

        <div className={cn('flex items-center justify-between gap-2 pt-2 border-t border-[var(--q-border)]')}>
          <span className="text-[10.5px] text-[var(--q-muted)] capitalize">
            {c.status || 'active'}
          </span>
          {isActive ? (
            <Button
              variant="outline"
              size="xs"
              onClick={(e) => {
                e.stopPropagation();
                setActiveCampaignId(null);
                toast.info(`Deactivated "${c.name}" - now viewing all leads`);
              }}
              className="h-6 px-2 text-[10.5px] text-[var(--q-accent)] border-[var(--q-accent-border)] bg-[var(--q-accent-soft)]"
            >
              <Check className="w-2.5 h-2.5" />
              <span>Active</span>
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              onClick={(e) => {
                e.stopPropagation();
                activateCampaign(c);
              }}
              className="h-6 px-2 text-[10.5px]"
            >
              <Target className="w-2.5 h-2.5" />
              <span>Set Active</span>
            </Button>
          )}
        </div>
      </div>
    );
  };

  const renderBreadcrumbBar = (detailCampaign?: CampaignItem | null) => {
    const segs: Array<{ label: string; targetPath: string[] }> = [];
    if (detailCampaign) {
      levels.forEach((lvl, idx) => {
        const val = getGroupValue(detailCampaign, lvl);
        const prefix = levels.slice(0, idx + 1).map(l => getGroupValue(detailCampaign, l));
        segs.push({ label: val, targetPath: prefix });
      });
    } else {
      clampedFolderPath.forEach((seg, idx) => {
        segs.push({ label: seg, targetPath: clampedFolderPath.slice(0, idx + 1) });
      });
    }

    const canGoBack = Boolean(detailCampaign) || clampedFolderPath.length > 0;
    const handleBack = () => {
      if (detailCampaign) {
        if (levels.length > 0 && clampedFolderPath.length === 0) {
          setFolderPath(levels.map(l => getGroupValue(detailCampaign, l)));
        }
        openCampaignDetail(null);
        loadCampaigns();
      } else if (clampedFolderPath.length > 0) {
        setFolderPath(prev => prev.slice(0, -1));
      }
    };

    return (
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--q-border)] bg-[var(--q-card)]">
        <nav aria-label="Campaign folder path" className="flex flex-wrap items-center gap-1 min-w-0 text-xs">
          <Button
            variant="ghost"
            size="icon"
            disabled={!canGoBack}
            onClick={handleBack}
            aria-label="Go back"
            title="Go back"
            className="h-7 w-7 shrink-0 mr-0.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </Button>

          <button
            type="button"
            onClick={() => {
              setFolderPath([]);
              if (detailCampaign) {
                openCampaignDetail(null);
                loadCampaigns();
              }
            }}
            className={cn(
              'inline-flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40',
              segs.length === 0 && !detailCampaign
                ? 'font-semibold text-[var(--q-ink)] bg-[var(--q-surface)]'
                : 'text-[var(--q-muted)] hover:text-[var(--q-ink)] hover:bg-[var(--q-hover)]'
            )}
          >
            <FolderOpen className="w-3.5 h-3.5 text-[var(--q-accent)]" />
            <span>All Campaigns</span>
          </button>

          {segs.map((seg, i) => {
            const isCurrent = !detailCampaign && i === segs.length - 1;
            return (
              <React.Fragment key={`${seg.label}-${i}`}>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--q-muted)] shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    setFolderPath(seg.targetPath);
                    if (detailCampaign) {
                      setViewMode('folders');
                      openCampaignDetail(null);
                      loadCampaigns();
                    }
                  }}
                  className={cn(
                    'px-2 py-1 rounded-md transition-colors cursor-pointer truncate max-w-[180px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40',
                    isCurrent
                      ? 'font-semibold text-[var(--q-ink)] bg-[var(--q-surface)]'
                      : 'text-[var(--q-muted)] hover:text-[var(--q-ink)] hover:bg-[var(--q-hover)]'
                  )}
                >
                  {seg.label}
                </button>
              </React.Fragment>
            );
          })}

          {detailCampaign && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--q-muted)] shrink-0" />
              <span className="px-2 py-1 rounded-md font-semibold text-[var(--q-ink)] bg-[var(--q-surface)] truncate max-w-[220px]">
                {detailCampaign.name}
              </span>
            </>
          )}
        </nav>

        {!detailCampaign && clampedFolderPath.length > 0 && (
          <Button
            variant="outline"
            size="xs"
            onClick={() => openCreateWithPrefill(currentContextPrefill.niche, currentContextPrefill.country)}
            className="shrink-0 font-medium"
          >
            <Plus className="w-3 h-3" />
            <span>New here</span>
          </Button>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-xs text-[var(--q-muted)]">
        Loading campaigns...
      </div>
    );
  }

  // Campaign Detail View with Breadcrumbs + Existing Management Actions + Inline Edit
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
              <span>Create sample sites</span>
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
              onClick={() => openEditForm(selectedCamp)}
              title="Edit campaign"
              aria-label="Edit campaign"
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              <Pencil className="w-3.5 h-3.5" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              disabled={isBusy}
              onClick={() => {
                setShowEdit(false);
                setDeleteWithLeads(true);
                setConfirmDeleteId(confirmDeleteId === selectedCamp.id ? null : selectedCamp.id);
              }}
              title="Delete campaign"
              aria-label="Delete campaign"
              className="h-7 w-7 text-[var(--q-muted)] hover:text-[var(--q-danger)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        </Card>

        {showEdit && (
          <Card className="p-4">
            <form onSubmit={(e) => handleSaveEdit(e, selectedCamp)} className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--q-ink)]">Edit Campaign</span>
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setShowEdit(false)} aria-label="Close edit form">
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">Name</label>
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">Niche</label>
                  <Input value={editNiche} onChange={(e) => setEditNiche(e.target.value)} className="h-8" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">Location</label>
                  <Input value={editLocation} onChange={(e) => setEditLocation(e.target.value)} className="h-8" placeholder="City, Country" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">Channel</label>
                  <Select value={editChannel} onValueChange={(v) => setEditChannel(v as 'whatsapp' | 'email')} className="w-full">
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">Status</label>
                  <Select value={editStatus} onValueChange={setEditStatus} className="w-full">
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                  </Select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-[var(--q-muted)]">Goal</label>
                  <Input type="number" min={1} value={editGoal} onChange={(e) => setEditGoal(e.target.value)} className="h-8" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="xs" onClick={() => setShowEdit(false)}>
                  Cancel
                </Button>
                <Button type="submit" size="xs" disabled={savingEdit} className="font-semibold">
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </Card>
        )}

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
      <div className="space-y-3">
        {renderBreadcrumbBar(selectedCamp || null)}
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
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            Campaigns
          </h1>
          <p className="text-xs mt-0.5 text-[var(--q-muted)]">
            Browse by niche, country, and city, switch views freely, and manage outreach per campaign.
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
          {campaigns.length === 0 && (
            <Button size="sm" onClick={() => openCreateWithPrefill()} className="font-semibold">
              <Plus className="w-3.5 h-3.5" />
              <span>{showCreate ? 'Close' : 'New'}</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      {campaigns.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">Total Leads</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--q-muted)]">{campaigns.length} campaigns</span>
            </div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.totalLeads.toLocaleString()}
            </div>
          </Card>

          <Card className="px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">No Website</span>
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-warn)]" />
            </div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.noWebsite.toLocaleString()}
            </div>
          </Card>

          <Card className="px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">Contacted</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--q-muted)]">
                {campaignTotals.opened.toLocaleString()} opened
              </span>
            </div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
              {campaignTotals.contacted.toLocaleString()}
            </div>
          </Card>

          <Card className="px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--q-muted)]">Follow-Ups Due</span>
              <span className={cn('w-1.5 h-1.5 rounded-full', campaignTotals.followUpsDue > 0 ? 'bg-[var(--q-warn)]' : 'bg-[var(--q-border-strong)]')} />
            </div>
            <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-[var(--q-ink)]">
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
                  onValueChange={v => setChannel(v as 'whatsapp' | 'email')}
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

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={creating} className="font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{creating ? 'Creating...' : 'Create & Activate Campaign'}</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Calm Toolbar: Search + minimal status pills | single View popover + New */}
      {campaigns.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Search + Status filter pills */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)] pointer-events-none" />
              <Input
                type="text"
                value={campaignSearch}
                onChange={(e) => setCampaignSearch(e.target.value)}
                placeholder="Search campaigns..."
                aria-label="Search campaigns"
                className="h-8 pl-8 pr-7 w-52 sm:w-60"
              />
              {campaignSearch && (
                <button
                  type="button"
                  onClick={() => setCampaignSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--q-muted)] hover:text-[var(--q-ink)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5">
              {([
                { id: 'all', label: 'All' },
                ...(activeCampaignId ? [{ id: 'active' as const, label: 'Active' }] : []),
                { id: 'pending', label: 'Not started' },
                { id: 'due', label: 'Due' },
              ] as Array<{ id: 'all' | 'due' | 'pending' | 'active'; label: string }>).map(tab => {
                const active = statusFilter === tab.id;
                return (
                  <Button
                    key={tab.id}
                    variant={active ? 'secondary' : 'ghost'}
                    size="xs"
                    onClick={() => setStatusFilter(tab.id)}
                    className={cn(
                      'rounded-md px-2.5 font-medium h-7',
                      active && 'bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-none'
                    )}
                  >
                    {tab.label}
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Right: Single View popover + Cobalt + New primary button */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative" ref={displayMenuRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDisplayMenu(v => !v)}
                aria-expanded={showDisplayMenu}
                aria-haspopup="dialog"
                className={cn(
                  'h-8 px-2.5 gap-1.5 font-medium',
                  showDisplayMenu && 'border-[var(--q-accent-border)] bg-[var(--q-accent-soft)] text-[var(--q-accent)]'
                )}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>View</span>
                <span className="text-[10.5px] font-normal text-[var(--q-muted)] capitalize">
                  · {viewMode}
                </span>
              </Button>

              {showDisplayMenu && (
                <div
                  role="dialog"
                  aria-label="View options"
                  className="absolute right-0 mt-1.5 w-72 rounded-xl border border-[var(--q-border-strong)] bg-[var(--q-card)] p-3.5 z-40 shadow-[0_12px_32px_rgba(0,0,0,0.12)] space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                      Layout
                    </div>
                    <div
                      role="group"
                      aria-label="Campaign view layout"
                      className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)]"
                    >
                      {([
                        { id: 'folders', label: 'Folders', icon: Folder },
                        { id: 'grid', label: 'Grid', icon: LayoutGrid },
                        { id: 'list', label: 'List', icon: List },
                        { id: 'tree', label: 'Tree', icon: FolderTree },
                      ] as const).map(opt => {
                        const Icon = opt.icon;
                        const active = viewMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-label={`${opt.label} view`}
                            aria-pressed={active}
                            onClick={() => setViewMode(opt.id)}
                            className={cn(
                              'flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40',
                              active
                                ? 'bg-[var(--q-card)] text-[var(--q-accent)] border border-[var(--q-border)]'
                                : 'text-[var(--q-muted)] hover:text-[var(--q-ink)] border border-transparent'
                            )}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 pt-2.5 border-t border-[var(--q-border)]">
                    {(viewMode === 'folders' || viewMode === 'tree') && (
                      <div className="space-y-1">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                          Group by
                        </div>
                        <Select
                          value={groupBy}
                          onValueChange={v => handleGroupByChange(v as GroupByMode)}
                          aria-label="Group campaigns by"
                          className="h-8 w-full"
                          leadingIcon={<FolderTree className="w-3.5 h-3.5 text-[var(--q-muted)]" />}
                          minMenuWidth={220}
                        >
                          <option value="niche-country">Niche &gt; Country &gt; City</option>
                          <option value="country-niche">Country &gt; Niche &gt; City</option>
                          <option value="flat">None (Flat)</option>
                        </Select>
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                        Sort by
                      </div>
                      <Select
                        value={sortBy}
                        onValueChange={v => handleSelectSort(v as SortByMode)}
                        aria-label="Sort campaigns by"
                        className="h-8 w-full"
                        leadingIcon={<ArrowUpDown className="w-3.5 h-3.5 text-[var(--q-muted)]" />}
                        minMenuWidth={220}
                      >
                        <option value="created-asc">Date Added (Oldest First)</option>
                        <option value="created-desc">Date Added (Newest First)</option>
                        <option value="leads">Most Leads</option>
                        <option value="name">Name (A-Z)</option>
                        <option value="updated">Recently Updated</option>
                        <option value="uncontacted">Most Uncontacted</option>
                        <option value="no-website">Most No-Website</option>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2.5 border-t border-[var(--q-border)]">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                      Display density
                    </div>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)]">
                      {(['comfortable', 'compact'] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setDensity(mode)}
                          className={cn(
                            'px-2 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer',
                            density === mode
                              ? 'bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)]'
                              : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                          )}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1 pt-2.5 border-t border-[var(--q-border)]">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--q-muted)] pb-0.5">
                      Visible metrics
                    </div>
                    {([
                      { key: 'noWebsite', label: 'No website' },
                      { key: 'hasEmail', label: 'Has email' },
                      { key: 'repliedWon', label: 'Replied / Won' },
                      { key: 'channel', label: 'Channel badge' },
                      { key: 'progress', label: 'Progress bar' },
                    ] as Array<{ key: keyof VisibleMetrics; label: string }>).map(item => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 py-1 px-1 rounded-md text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer select-none"
                      >
                        <input
                          type="checkbox"
                          checked={visibleMetrics[item.key]}
                          onChange={() => toggleMetric(item.key)}
                          className="accent-[var(--q-accent)] rounded"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <Button size="sm" onClick={() => openCreateWithPrefill()} className="h-8 px-3 font-semibold">
              <Plus className="w-3.5 h-3.5" />
              <span>{showCreate ? 'Close' : 'New'}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Breadcrumb Bar (Folders mode) */}
      {campaigns.length > 0 && viewMode === 'folders' && !searchQuery && renderBreadcrumbBar(null)}

      {/* Search indicator when jumping across folders */}
      {campaigns.length > 0 && viewMode === 'folders' && searchQuery && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--q-border)] bg-[var(--q-surface)] text-xs">
          <span className="text-[var(--q-muted)]">
            Showing <strong className="text-[var(--q-ink)]">{filteredCampaigns.length}</strong> campaign{filteredCampaigns.length === 1 ? '' : 's'} matching &ldquo;{campaignSearch.trim()}&rdquo; across all folders
          </span>
          <Button variant="ghost" size="xs" onClick={() => setCampaignSearch('')}>
            Clear
          </Button>
        </div>
      )}

      {/* Main Content */}
      {campaigns.length === 0 ? (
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
      ) : filteredCampaigns.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <div className="text-sm font-semibold text-[var(--q-ink)]">
            No campaigns match your filters
          </div>
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setCampaignSearch('');
              setStatusFilter('all');
              setFolderPath([]);
            }}
          >
            Clear filters
          </Button>
        </Card>
      ) : viewMode === 'folders' ? (
        showingSubFolders ? (
          currentFolders.length > 0 ? (
            <div className={cn(
              'grid gap-3',
              isCompact
                ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5'
                : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
            )}>
              {currentFolders.map(folder => {
                const isTopLevel = currentFolderDepth === 0;
                const nextLevel = levels[currentFolderDepth + 1] || null;
                const nextLabelPlural = nextLevel === 'country'
                  ? (folder.subCount === 1 ? 'country' : 'countries')
                  : (folder.subCount === 1 ? 'niche' : 'niches');
                const sentPct = folder.totalLeads > 0
                  ? Math.min(100, Math.round((folder.contactedLeads / folder.totalLeads) * 100))
                  : 0;

                return (
                  <button
                    key={folder.key}
                    type="button"
                    onClick={() => setFolderPath(prev => [...prev, folder.key])}
                    className={cn(
                      'group rounded-xl border bg-[var(--q-card)] text-left transition-colors cursor-pointer flex flex-col justify-between',
                      'hover:border-[var(--q-border-strong)] hover:bg-[var(--q-hover)]/45',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40',
                      folder.hasActive ? 'border-[var(--q-accent-border)]' : 'border-[var(--q-border)]',
                      isCompact ? 'p-3 gap-2' : 'p-4 gap-3'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2.5 w-full">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cn(
                            'rounded-lg border shrink-0 flex items-center justify-center transition-colors',
                            isCompact ? 'w-9 h-9' : 'w-11 h-11',
                            isTopLevel
                              ? 'bg-[var(--q-accent-soft)] border-[var(--q-accent-border)]/70 text-[var(--q-accent)]'
                              : 'bg-[var(--q-surface)] border-[var(--q-border-strong)] text-[var(--q-accent)]'
                          )}
                        >
                          <Folder
                            className={cn(
                              isCompact ? 'w-4 h-4' : 'w-5 h-5',
                              isTopLevel ? 'fill-[var(--q-accent)]/20' : 'fill-[var(--q-accent)]/12'
                            )}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={cn('font-semibold text-[var(--q-ink)] truncate', isCompact ? 'text-[13px]' : 'text-sm')}>
                              {folder.label}
                            </span>
                            {folder.hasActive && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)] shrink-0" title="Contains active campaign" />
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--q-muted)] tabular-nums truncate mt-0.5">
                            {nextLevel ? `${folder.subCount} ${nextLabelPlural} · ` : ''}
                            {folder.items.length} campaign{folder.items.length === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[var(--q-muted)] shrink-0 mt-1 transition-transform group-hover:translate-x-0.5" />
                    </div>

                    <div className="w-full space-y-2">
                      <div className="flex items-baseline justify-between gap-2 tabular-nums">
                        <span className={cn('font-mono font-semibold text-[var(--q-ink)]', isCompact ? 'text-xs' : 'text-sm')}>
                          {folder.totalLeads.toLocaleString()} leads
                        </span>
                        {folder.followUpsDue > 0 && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[var(--q-warn-soft)] border border-[var(--q-warn-border)] text-[var(--q-warn)]">
                            {folder.followUpsDue} due
                          </span>
                        )}
                      </div>

                      {visibleMetrics.progress && (
                        <Progress value={sentPct} className="h-1 bg-[var(--q-border)]/80" />
                      )}

                      {!isCompact && (visibleMetrics.noWebsite || visibleMetrics.hasEmail || visibleMetrics.repliedWon) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-mono tabular-nums text-[var(--q-muted)]">
                          {visibleMetrics.noWebsite && (
                            <span>{folder.noWebsiteLeads.toLocaleString()} no site</span>
                          )}
                          {visibleMetrics.hasEmail && (
                            <span>{folder.emailsFound.toLocaleString()} email</span>
                          )}
                          {visibleMetrics.repliedWon && (
                            <span className={(folder.repliedLeads > 0 || folder.wonLeads > 0) ? 'text-[var(--q-ok)]' : undefined}>
                              {folder.repliedLeads > 0
                                ? `${folder.repliedLeads} rep / ${folder.wonLeads} won`
                                : `${folder.wonLeads} won`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <Card className="p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-[var(--q-ink)]">This folder is empty</div>
              <Button variant="outline" size="xs" onClick={() => setFolderPath([])}>
                Back to All Campaigns
              </Button>
            </Card>
          )
        ) : (
          <div className={cn(
            'grid gap-3',
            isCompact
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5'
              : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
          )}>
            {(searchQuery ? filteredCampaigns : scopedCampaigns).map(c =>
              renderCampaignCard(c, Boolean(searchQuery) || levels.length === 0)
            )}
          </div>
        )
      ) : viewMode === 'grid' ? (
        <div className={cn(
          'grid gap-3',
          isCompact
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
        )}>
          {filteredCampaigns.map(c => renderCampaignCard(c, true))}
        </div>
      ) : viewMode === 'list' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-[var(--q-muted)] bg-[var(--q-surface)]/80 border-b border-[var(--q-border)]">
                  <th className="py-2.5 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('name')}
                      className="inline-flex items-center gap-1 hover:text-[var(--q-ink)] cursor-pointer uppercase"
                    >
                      Campaign
                      <ArrowUpDown className={cn('w-3 h-3', sortBy === 'name' && 'text-[var(--q-accent)]')} />
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 font-medium hidden md:table-cell">Niche</th>
                  <th className="py-2.5 px-2.5 font-medium hidden lg:table-cell">Country</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('leads')}
                      className="inline-flex items-center gap-1 hover:text-[var(--q-ink)] cursor-pointer uppercase ml-auto"
                    >
                      Leads
                      <ArrowUpDown className={cn('w-3 h-3', sortBy === 'leads' && 'text-[var(--q-accent)]')} />
                    </button>
                  </th>
                  <th className="py-2.5 px-2.5 font-medium text-right hidden sm:table-cell">
                    <button
                      type="button"
                      onClick={() => handleToggleColumnSort('uncontacted')}
                      className="inline-flex items-center gap-1 hover:text-[var(--q-ink)] cursor-pointer uppercase ml-auto"
                    >
                      Uncontacted
                      <ArrowUpDown className={cn('w-3 h-3', sortBy === 'uncontacted' && 'text-[var(--q-accent)]')} />
                    </button>
                  </th>
                  {visibleMetrics.noWebsite && (
                    <th className="py-2.5 px-2.5 font-medium text-right hidden md:table-cell">
                      <button
                        type="button"
                        onClick={() => handleToggleColumnSort('no-website')}
                        className="inline-flex items-center gap-1 hover:text-[var(--q-ink)] cursor-pointer uppercase ml-auto"
                      >
                        No Site
                        <ArrowUpDown className={cn('w-3 h-3', sortBy === 'no-website' && 'text-[var(--q-accent)]')} />
                      </button>
                    </th>
                  )}
                  {visibleMetrics.hasEmail && (
                    <th className="py-2.5 px-2.5 font-medium text-right hidden md:table-cell">Emails</th>
                  )}
                  <th className="py-2.5 px-3 font-medium text-right w-28">Sent</th>
                  {visibleMetrics.repliedWon && (
                    <th className="py-2.5 px-2.5 font-medium text-right hidden sm:table-cell">Won</th>
                  )}
                  {visibleMetrics.channel && (
                    <th className="py-2.5 px-2.5 font-medium hidden lg:table-cell">Channel</th>
                  )}
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--q-border)]">
                {filteredCampaigns.map(c => {
                  const isActive = activeCampaignId === c.id;
                  const s = c.stats;
                  const sentPct = getSentPct(s);
                  const uncontacted = getUncontactedCount(c);
                  const cellPy = isCompact ? 'py-2' : 'py-3';

                  return (
                    <tr
                      key={c.id}
                      onClick={() => openCampaignDetail(c.id)}
                      className={cn(
                        'group cursor-pointer transition-colors hover:bg-[var(--q-hover)]/50',
                        isActive && 'bg-[var(--q-accent-soft)]/30'
                      )}
                    >
                      <td className={cn(cellPy, 'px-4 min-w-[200px]', isActive && 'shadow-[inset_2px_0_0_var(--q-accent)]')}>
                        <div className="flex items-center gap-2.5">
                          <div
                            className={cn(
                              'rounded-lg shrink-0 flex items-center justify-center font-semibold border',
                              isCompact ? 'w-7 h-7 text-[10px]' : 'w-8 h-8 text-[11px]',
                              isActive
                                ? 'bg-[var(--q-accent-soft)] text-[var(--q-accent)] border-[var(--q-accent-border)]'
                                : 'bg-[var(--q-surface)] text-[var(--q-ink)] border-[var(--q-border)]'
                            )}
                          >
                            {getInitials(c.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[13px] text-[var(--q-ink)] truncate">
                                {c.name}
                              </span>
                              {s.follow_up_due > 0 && (
                                <span className="px-1.5 py-0 rounded text-[10px] font-medium tabular-nums bg-[var(--q-warn-soft)] border border-[var(--q-warn-border)] text-[var(--q-warn)]">
                                  {s.follow_up_due} due
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--q-muted)] truncate md:hidden">
                              {normalizeNicheFolder(c.niche)} · {c.location || 'Any region'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className={cn(cellPy, 'px-2.5 hidden md:table-cell text-[var(--q-muted)] whitespace-nowrap')}>
                        {normalizeNicheFolder(c.niche)}
                      </td>
                      <td className={cn(cellPy, 'px-2.5 hidden lg:table-cell text-[var(--q-muted)] whitespace-nowrap')}>
                        {normalizeCountryFolder(c.location)}
                      </td>
                      <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums font-semibold text-[var(--q-ink)]')}>
                        {(Number(s.total_leads) || 0).toLocaleString()}
                      </td>
                      <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden sm:table-cell text-[var(--q-muted)]')}>
                        {uncontacted.toLocaleString()}
                      </td>
                      {visibleMetrics.noWebsite && (
                        <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden md:table-cell text-[var(--q-muted)]')}>
                          {(Number(s.no_website_leads) || 0).toLocaleString()}
                        </td>
                      )}
                      {visibleMetrics.hasEmail && (
                        <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden md:table-cell text-[var(--q-muted)]')}>
                          {(Number(s.emails_found) || 0).toLocaleString()}
                        </td>
                      )}
                      <td className={cn(cellPy, 'px-3 text-right')}>
                        <div className="inline-flex flex-col items-end gap-1 w-20">
                          <span className={cn('font-mono tabular-nums font-semibold', s.contacted_leads > 0 ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')}>
                            {(Number(s.contacted_leads) || 0).toLocaleString()}
                          </span>
                          {visibleMetrics.progress && (
                            <Progress value={sentPct} className="h-1 w-full bg-[var(--q-border)]/70" />
                          )}
                        </div>
                      </td>
                      {visibleMetrics.repliedWon && (
                        <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden sm:table-cell', s.won_leads > 0 ? 'font-semibold text-[var(--q-ok)]' : 'text-[var(--q-muted)]')}>
                          {s.replied_leads ? `${s.replied_leads}/${s.won_leads}` : s.won_leads}
                        </td>
                      )}
                      {visibleMetrics.channel && (
                        <td className={cn(cellPy, 'px-2.5 hidden lg:table-cell whitespace-nowrap')}>
                          {renderChannelChip(c.channel)}
                        </td>
                      )}
                      <td className={cn(cellPy, 'px-4 text-right whitespace-nowrap')}>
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
                              <span className="hidden xl:inline">Deactivate</span>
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
                              <span className="hidden xl:inline">Set Active</span>
                            </Button>
                          )}
                          <ChevronRight className="w-4 h-4 shrink-0 text-[var(--q-muted)] transition-transform group-hover:translate-x-0.5" />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        /* Tree View (Nested expandable groups respecting groupBy, sortBy, density, visibleMetrics) */
        <div className="space-y-4">
          {treeGroups.map(folder => {
            const isCollapsed = Boolean(collapsedTopGroups[folder.key]);
            const cellPy = isCompact ? 'py-2' : 'py-3';

            const renderCampaignRow = (c: CampaignItem) => {
              const isActive = activeCampaignId === c.id;
              const s = c.stats;
              const sentPct = getSentPct(s);

              return (
                <tr
                  key={c.id}
                  onClick={() => openCampaignDetail(c.id)}
                  className={cn(
                    'group cursor-pointer transition-colors hover:bg-[var(--q-hover)]/50',
                    isActive && 'bg-[var(--q-accent-soft)]/30'
                  )}
                >
                  <td className={cn(cellPy, 'px-4 min-w-[220px]', isActive && 'shadow-[inset_2px_0_0_var(--q-accent)]')}>
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          'rounded-lg shrink-0 flex items-center justify-center font-semibold border transition-colors',
                          isCompact ? 'w-7 h-7 text-[10px]' : 'w-8 h-8 text-[11px]',
                          isActive
                            ? 'bg-[var(--q-accent-soft)] text-[var(--q-accent)] border-[var(--q-accent-border)]'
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
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[var(--q-card)] border border-[var(--q-accent-border)] text-[var(--q-accent)]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-accent)]" />
                              Active
                            </span>
                          )}
                          {s.follow_up_due > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums bg-[var(--q-warn-soft)] border border-[var(--q-warn-border)] text-[var(--q-warn)]">
                              {s.follow_up_due} due
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] mt-0.5 text-[var(--q-muted)] truncate">
                          <span>{c.location || 'Any region'}</span>
                          {visibleMetrics.channel && renderChannelChip(c.channel)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums font-semibold text-[var(--q-ink)]')}>
                    {(Number(s.total_leads) || 0).toLocaleString()}
                  </td>
                  {visibleMetrics.noWebsite && (
                    <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden md:table-cell text-[var(--q-muted)]')}>
                      {(Number(s.no_website_leads) || 0).toLocaleString()}
                    </td>
                  )}
                  {visibleMetrics.hasEmail && (
                    <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden md:table-cell text-[var(--q-muted)]')}>
                      {(Number(s.emails_found) || 0).toLocaleString()}
                    </td>
                  )}
                  <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden lg:table-cell text-[var(--q-muted)]')}>
                    {(Number(s.preview_ready_leads) || 0).toLocaleString()}
                  </td>
                  <td className={cn(cellPy, 'px-3 text-right')}>
                    <div className="inline-flex flex-col items-end gap-1 w-20">
                      <span className={cn('font-mono tabular-nums font-semibold', s.contacted_leads > 0 ? 'text-[var(--q-accent)]' : 'text-[var(--q-muted)]')}>
                        {(Number(s.contacted_leads) || 0).toLocaleString()}
                      </span>
                      {visibleMetrics.progress && (
                        <Progress value={sentPct} className="h-1 w-full bg-[var(--q-border)]/70" />
                      )}
                    </div>
                  </td>
                  <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden sm:table-cell', s.opened_leads > 0 ? 'font-semibold text-[var(--q-ink)]' : 'text-[var(--q-muted)]')}>
                    {(Number(s.opened_leads) || 0).toLocaleString()}
                  </td>
                  {visibleMetrics.repliedWon && (
                    <td className={cn(cellPy, 'px-2.5 text-right font-mono tabular-nums hidden sm:table-cell', s.won_leads > 0 ? 'font-semibold text-[var(--q-ok)]' : 'text-[var(--q-muted)]')}>
                      {s.replied_leads ? `${s.replied_leads}/${s.won_leads}` : s.won_leads}
                    </td>
                  )}
                  <td className={cn(cellPy, 'px-4 text-right whitespace-nowrap')}>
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
            };

            const colSpan =
              6 +
              (visibleMetrics.noWebsite ? 1 : 0) +
              (visibleMetrics.hasEmail ? 1 : 0) +
              (visibleMetrics.repliedWon ? 1 : 0);

            return (
              <Card key={folder.key} className="overflow-hidden">
                <div className={cn('px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-[var(--q-card)]', !isCollapsed && 'border-b border-[var(--q-border)]')}>
                  <button
                    type="button"
                    onClick={() => toggleTopGroup(folder.key)}
                    className="flex flex-wrap items-center gap-2.5 text-left min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--q-accent)]/40 rounded-md"
                  >
                    {isCollapsed ? (
                      <Folder className="w-4 h-4 shrink-0 text-[var(--q-accent)]" />
                    ) : (
                      <FolderOpen className="w-4 h-4 shrink-0 text-[var(--q-accent)]" />
                    )}
                    <span className="text-sm font-semibold tracking-tight text-[var(--q-ink)]">
                      {folder.label}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-[var(--q-surface)] border border-[var(--q-border)] text-[var(--q-muted)]">
                      {folder.items.length}
                    </span>
                    <span className="text-xs hidden sm:inline text-[var(--q-muted)] tabular-nums">
                      {folder.totalLeads.toLocaleString()} leads · {folder.noWebsiteLeads.toLocaleString()} no site · {folder.contactedLeads.toLocaleString()} sent · {folder.wonLeads} won
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {folder.key !== '__all__' && (
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          openCreateWithPrefill(
                            levels[0] === 'niche' ? folder.label : '',
                            levels[0] === 'country' ? folder.label : ''
                          )
                        }
                        className="font-medium"
                      >
                        <Plus className="w-3 h-3" />
                        <span>New {folder.label}</span>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-[var(--q-muted)]"
                      onClick={() => toggleTopGroup(folder.key)}
                      aria-label={isCollapsed ? `Expand ${folder.label} group` : `Collapse ${folder.label} group`}
                      title={isCollapsed ? `Expand ${folder.label}` : `Collapse ${folder.label}`}
                    >
                      {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="text-[11px] uppercase tracking-wider text-[var(--q-muted)] bg-[var(--q-surface)]/70 border-b border-[var(--q-border)]">
                          <th className="py-2 px-4 font-medium">Campaign</th>
                          <th className="py-2 px-2.5 font-medium text-right">Leads</th>
                          {visibleMetrics.noWebsite && (
                            <th className="py-2 px-2.5 font-medium text-right hidden md:table-cell">No Site</th>
                          )}
                          {visibleMetrics.hasEmail && (
                            <th className="py-2 px-2.5 font-medium text-right hidden md:table-cell">Emails</th>
                          )}
                          <th className="py-2 px-2.5 font-medium text-right hidden lg:table-cell">Previews</th>
                          <th className="py-2 px-3 font-medium text-right w-32">Sent</th>
                          <th className="py-2 px-2.5 font-medium text-right hidden sm:table-cell">Opened</th>
                          {visibleMetrics.repliedWon && (
                            <th className="py-2 px-2.5 font-medium text-right hidden sm:table-cell">Won</th>
                          )}
                          <th className="py-2 px-4 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--q-border)]">
                        {folder.subGroups.length > 0
                          ? folder.subGroups.map(sg => {
                              const sgCollapsed = Boolean(collapsedSubGroups[sg.key]);
                              return (
                                <React.Fragment key={sg.key}>
                                  <tr
                                    onClick={() => toggleSubGroup(sg.key)}
                                    className="bg-[var(--q-surface)]/90 hover:bg-[var(--q-surface)] cursor-pointer select-none"
                                  >
                                    <td colSpan={colSpan} className="py-2 px-4">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                          {sgCollapsed ? (
                                            <ChevronRight className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                                          ) : (
                                            <ChevronDown className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                                          )}
                                          <span className="text-[11.5px] font-semibold text-[var(--q-ink)]">
                                            {sg.label}
                                          </span>
                                          <span className="text-[10.5px] font-mono tabular-nums px-1.5 py-0 rounded bg-[var(--q-card)] border border-[var(--q-border)] text-[var(--q-muted)]">
                                            {sg.items.length}
                                          </span>
                                        </div>
                                        <span className="text-[11px] text-[var(--q-muted)] tabular-nums">
                                          {sg.totalLeads.toLocaleString()} leads · {sg.noSite.toLocaleString()} no site · {sg.sent.toLocaleString()} sent
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                  {!sgCollapsed && sg.items.map(renderCampaignRow)}
                                </React.Fragment>
                              );
                            })
                          : folder.items.map(renderCampaignRow)}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
