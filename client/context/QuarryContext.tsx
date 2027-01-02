'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import { resolveCityCoords, geocodeCity } from '@/constants/presets';
import { DISPOSITION_MAP, DispositionId, parseTags } from '@/constants/dispositions';
import { addDaysIsoDate } from '@/constants/crmStatus';
import { hasValidPreviewUrl, isWeakWebsite } from '@/constants/sendGuards';
import { BusinessItem, SearchResult, TargetSpace } from '@/types/quarry';

export interface ScanProgressState {
  jobId: string;
  keyword: string;
  city: string;
  targetLimit: number;
  status: string;
  placesHarvested: number;
  uniqueBusinesses: number;
  noWebsiteCount: number;
  percent: number;
  elapsedSeconds: number;
  currentSubRegion: string;
  wholeCity?: boolean;
  resume?: boolean;
  recentPlaces: Array<{ title?: string; business_name?: string; rating?: number; reviews_count?: number; has_no_website?: boolean | number }>;
}

export interface ResearchItemProgress {
  leadId: string | number;
  businessName: string;
  city?: string;
  status: 'queued' | 'running' | 'done' | 'uncertain' | 'failed';
  currentStep: string;
  decision?: string | null;
  verifiedWebsite?: string | null;
  email?: string | null;
  phone?: string | null;
  socialCount?: number;
  error?: string | null;
}

export interface ResearchProgressState {
  isOpen: boolean;
  mode: 'single' | 'batch';
  jobId: string | null;
  leadIds?: Array<string | number>;
  status: 'running' | 'completed' | 'cancelled' | 'error';
  total: number;
  processed: number;
  activeThreads: number;
  elapsedSeconds: number;
  hasWebsiteCount: number;
  noWebsiteCount: number;
  emailsFoundCount: number;
  failedCount: number;
  items: ResearchItemProgress[];
  error?: string | null;
}

export interface PreviewSyncState {
  active: boolean;
  label: string;
  total: number;
  completed: number;
  generatedCount: number;
  syncedCount: number;
  skippedCount: number;
  currentBusiness: string;
}

export interface SiteAuditState {
  active: boolean;
  label: string;
  total: number;
  completed: number;
  weakCount: number;
  healthyCount: number;
  failedCount: number;
  skippedCount: number;
  currentBusiness: string;
}

export interface BulkEmailState {
  active: boolean;
  label: string;
  total: number;
  completed: number;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
  currentBusiness: string;
}

interface QuarryContextType {
  // Navigation & Workspace
  activeWorkspace: 'scanner' | 'leads';
  setActiveWorkspace: (ws: 'scanner' | 'leads') => void;

  // Scanner State
  regionInput: string;
  setRegionInput: (r: string) => void;
  category: string;
  setCategory: (c: string) => void;
  radiusKm: number;
  setRadiusKm: (r: number) => void;
  scanLimit: number;
  setScanLimit: (n: number) => void;
  wholeCityMode: boolean;
  setWholeCityMode: (enabled: boolean) => void;
  searchHistory: string[];
  deleteSearchHistoryItem: (item: string) => void;
  clearSearchHistory: () => void;

  // Data & Results
  searchResult: SearchResult | null;
  selectedId: string | number | null;
  selectedBusiness: BusinessItem | null;
  reviewedIds: Set<string | number>;
  targetSpace: TargetSpace;
  filterChip: 'all' | 'unreviewed' | 'no_website' | 'low_reviews';
  setFilterChip: (c: 'all' | 'unreviewed' | 'no_website' | 'low_reviews') => void;
  filterQuery: string;
  setFilterQuery: (q: string) => void;
  isScanning: boolean;
  scanProgress: ScanProgressState | null;
  cancelScan: () => Promise<void>;

  // Actions
  runScan: (region?: string, cat?: string, rad?: number, options?: { wholeCity?: boolean; resume?: boolean; fastMode?: boolean; extractEmails?: boolean; autoPipeline?: boolean }) => Promise<void>;
  loadSavedForSearch: (region?: string, cat?: string, overrideLeads?: BusinessItem[]) => BusinessItem[];
  selectBusiness: (id: string | number) => void;
  toggleReviewed: (id: string | number, e?: React.MouseEvent) => void;
  toggleInterested: (id: string | number, nextValue?: boolean) => Promise<void>;
  bulkSetInterested: (ids: Array<string | number>, nextValue: boolean) => Promise<void>;
  toggleLeadFlag: (id: string | number, flagId: DispositionId) => Promise<boolean>;
  updateLeadNotes: (id: string | number, notes: string) => Promise<void>;
  updateLeadStage: (id: string | number, status: 'new' | 'messaged' | 'replied' | 'negotiating' | 'won' | 'lost', dealValue?: number | null) => Promise<boolean>;
  snoozeFollowUp: (id: string | number, days: number, note?: string) => Promise<boolean>;
  clearLeadFollowUp: (id: string | number) => Promise<boolean>;
  scanAdjacentSector: (dir: 'N' | 'S' | 'E' | 'W') => Promise<void>;
  lookupProfile: (input: string) => Promise<BusinessItem | null>;
  pushToLeads: (business: BusinessItem) => Promise<void>;
  updateStrategyNotes: (notes: string) => void;
  toggleChecklistItem: (id: string) => void;
  addChecklistItem: (text: string) => void;
  logOutreachEvent: (
    leadId: string | number,
    event: {
      channel: 'whatsapp' | 'email' | 'phone' | 'instagram' | 'facebook' | 'linkedin';
      notes: string;
      adminEmail?: string;
      touchStep?: number;
      followUpDays?: number;
    }
  ) => void;

  // Leads CRM state
  leads: BusinessItem[];
  leadsGroupBy: 'region' | 'category' | 'status' | 'flat';
  setLeadsGroupBy: (g: 'region' | 'category' | 'status' | 'flat') => void;
  leadsStatusFilter: string;
  setLeadsStatusFilter: (s: string) => void;
  leadsSearchQuery: string;
  setLeadsSearchQuery: (q: string) => void;

  // Modals
  isOutreachModalOpen: boolean;
  setIsOutreachModalOpen: (open: boolean) => void;
  isEmailSignatureModalOpen: boolean;
  setIsEmailSignatureModalOpen: (open: boolean) => void;
  isSettingsModalOpen: boolean;
  setIsSettingsModalOpen: (open: boolean) => void;
  outreachChannel: 'whatsapp' | 'email';
  setOutreachChannel: (ch: 'whatsapp' | 'email') => void;

  // Theme (Dark / Light)
  theme: 'dark' | 'light';
  toggleTheme: () => void;

  // Notion & Encrypted Preview Pipeline
  notionApiKey: string;
  setNotionApiKey: (k: string) => void;
  previewBaseUrl: string;
  setPreviewBaseUrl: (url: string) => void;
  pushToNotion: (business: BusinessItem) => Promise<{
    synced: boolean;
    mode?: string;
    businessId?: string;
    previewUrl?: string;
    previewMode?: string;
    previewExpiresAt?: string | null;
    notionPageUrl?: string | null;
    error?: string;
  }>;

  // Bulk Selection & Multi-Channel Outreach Queue
  fetchQuarryLeads: () => Promise<void>;
  campaigns: Array<{ id: number; name: string; niche?: string; location?: string }>;
  refreshCampaigns: () => Promise<void>;
  removeCampaignLeadsLocally: (campaignId: number) => void;
  activeCampaignId: number | null;
  setActiveCampaignId: (id: number | null) => void;
  bulkSelectedIds: Set<string | number>;
  toggleBulkSelect: (id: string | number, e?: React.MouseEvent) => void;
  selectAllBulk: (ids: Array<string | number>) => void;
  clearBulkSelection: () => void;
  isBulkOutreachModalOpen: boolean;
  setIsBulkOutreachModalOpen: (open: boolean) => void;
  bulkSyncPreviews: (
    businesses: BusinessItem[],
    nicheOverride?: string,
    options?: { label?: string; force?: boolean; onChunk?: () => void }
  ) => Promise<{
    total: number;
    syncedCount: number;
    generatedCount: number;
    skippedCount?: number;
    queued?: boolean;
    updatedLeads?: BusinessItem[];
    cancelled?: boolean;
    error?: string;
  }>;
  previewSyncState: PreviewSyncState | null;
  cancelPreviewSync: () => void;
  bulkAuditWebsites: (
    businesses: BusinessItem[],
    options?: { label?: string; force?: boolean }
  ) => Promise<{
    total: number;
    auditedCount: number;
    weakCount: number;
    healthyCount: number;
    skippedCount: number;
    failedCount: number;
    cancelled?: boolean;
    error?: string;
  }>;
  siteAuditState: SiteAuditState | null;
  cancelSiteAudit: () => void;
  bulkSendEmails: (
    businesses: BusinessItem[],
    options?: { label?: string; dryRun?: boolean; skipAlreadyEmailed?: boolean; strictVerified?: boolean; templateAngle?: string; allowMissingPreview?: boolean; delayMs?: number; provider?: string; mode?: 'initial' | 'followup' }
  ) => Promise<{
    total: number;
    sentCount: number;
    skippedCount: number;
    failedCount: number;
    cancelled?: boolean;
    error?: string;
    firstError?: string;
  }>;
  bulkEmailState: BulkEmailState | null;
  cancelBulkEmail: () => void;
  realtimeConnected: boolean;
  realtimeRevision: number;
  syncPreviewOpens: (silent?: boolean) => Promise<{
    synced: boolean;
    updatedCount: number;
    hotCount: number;
    error?: string;
  }>;

  // Find Business Details (Single & Batch Live Research)
  isOsinting: boolean;
  researchState: ResearchProgressState | null;
  closeResearchModal: () => void;
  cancelResearchJob: () => Promise<void>;
  osintLead: (business: BusinessItem, force?: boolean) => Promise<{
    success: boolean;
    email?: string | null;
    website?: string | null;
    error?: string;
  }>;
  runBatchOsint: (leadIds: Array<string | number>, forceRefresh?: boolean, mode?: 'fast' | 'deep' | 'full') => Promise<void>;
}

const QuarryContext = createContext<QuarryContextType | undefined>(undefined);

// Generate synthesized Quarry details for a prospect
function enrichBusinessDetails(item: Partial<BusinessItem>): BusinessItem {
  const name = item.business_name || 'Local Business';
  const hasNoWeb = item.has_no_website === true || item.has_no_website === 1 || !item.website;
  const rating = Number(item.rating) > 0 ? Number(item.rating) : 0;
  const reviews = Number(item.reviews_count) > 0 ? Number(item.reviews_count) : 0;

  const hasReachableContact = Boolean(item.email || (item as any).whatsapp);
  const opens = Number(item.preview_opens) || 0;
  const hasAudit = item.audit_problems_count !== null && item.audit_problems_count !== undefined;
  const problemsCount = Number(item.audit_problems_count) || 0;

  // Calculate opportunity score (25-99) driven by the 26 Commercial Sales Signals when audited
  let oppScore: number;
  if (hasNoWeb) {
    oppScore = 65;
    if (reviews < 20) oppScore += 10;
    if (rating >= 4.0) oppScore += 10;
    if (hasReachableContact) oppScore += 5;
    if (opens > 0) oppScore += 5;
  } else if (hasAudit) {
    oppScore = 30 + Math.min(32, problemsCount * 2);
    if (item.sig_ad_leaking === 'problem') oppScore += 12;
    if (item.sig_no_ssl === 'problem') oppScore += 6;
    if (item.sig_not_mobile === 'problem') oppScore += 6;
    if (item.sig_outdated === 'problem') oppScore += 5;
    if (item.sig_diy_builder === 'problem') oppScore += 5;
    if (item.sig_no_booking === 'problem' || item.sig_no_form === 'problem') oppScore += 4;
    if (hasReachableContact) oppScore += 5;
    if (reviews < 20) oppScore += 5;
    if (opens > 0) oppScore += 5;
  } else {
    oppScore = 40;
    if (reviews < 15) oppScore += 10;
    if (rating >= 4.0 && rating <= 4.8) oppScore += 5;
    if (hasReachableContact) oppScore += 5;
    if (opens > 0) oppScore += 5;
  }
  oppScore = Math.min(99, Math.max(25, oppScore));

  const gaps: BusinessItem['gaps'] = [];
  if (hasNoWeb) {
    gaps.push({
      severity: 'critical',
      title: 'Missing Official Business Domain',
      description: 'Google Maps listing links nowhere or uses social/aggregator URL. Zero direct capture or search engine authority.'
    });
    gaps.push({
      severity: 'critical',
      title: 'Invisible to AI Discovery (ChatGPT / Perplexity)',
      description: 'Generative search engines cannot index services, resulting in automatic referral to local competitors.'
    });
  } else {
    gaps.push({
      severity: 'warning',
      title: 'Suboptimal Mobile Speed & Conversion CTAs',
      description: 'Desktop-focused layout with no direct tap-to-WhatsApp or online booking triggers on mobile screens.'
    });
  }

  if (reviews < 20) {
    gaps.push({
      severity: 'warning',
      title: 'Low Review Volume Velocity',
      description: 'Fewer than 20 Google reviews leaves ranking vulnerable to competitors running automated review campaigns.'
    });
  }

  gaps.push({
    severity: 'info',
    title: 'Missing Structured Schema Markup',
    description: 'LocalBusiness and Service schema missing, limiting rich snippet visibility in search engine result cards.'
  });

  return {
    id: item.id || Math.random().toString(36).substring(7),
    business_name: name,
    category: item.category || 'General Service',
    rating,
    reviews_count: reviews,
    phone: item.phone || undefined,
    email: item.email || undefined,
    website: item.website || null,
    has_no_website: hasNoWeb,
    website_status: item.website_status || (hasNoWeb ? 'no_website' : 'has_website'),
    address: item.address || '',
    city: item.city || '',
    latitude: item.latitude || item.lat || 30.2672 + (Math.random() - 0.5) * 0.08,
    longitude: item.longitude || item.lng || -97.7431 + (Math.random() - 0.5) * 0.08,
    opportunity_score: oppScore,
    is_reviewed: Boolean(item.is_reviewed),
    is_interested: Boolean(item.is_interested),
    opted_out: Boolean(item.opted_out),
    tags: parseTags(item.tags),
    notes: item.notes || '',
    status: item.status || 'new',
    sequence_step: item.sequence_step !== undefined ? Number(item.sequence_step) : 0,
    contacted_at: item.contacted_at || null,
    last_sequence_sent_at: item.last_sequence_sent_at || null,
    follow_up_at: item.follow_up_at || null,
    last_contact_channel: item.last_contact_channel || null,
    deal_value: Number(item.deal_value) || 0,
    source: item.source || 'Google Maps',
    maturity: reviews > 50 ? 'Veteran' : (reviews > 15 ? 'Established' : 'New Listing'),
    hours: item.hours || 'Mon–Fri 8:00 AM – 6:00 PM',
    facebook_url: item.facebook_url || undefined,
    instagram_url: item.instagram_url || undefined,
    social_profiles: item.social_profiles || null,
    business_id: item.business_id,
    notion_page_id: item.notion_page_id,
    notion_page_url: item.notion_page_url,
    preview_url: item.preview_url,
    preview_opens: Number(item.preview_opens) || 0,
    last_opened_at: item.last_opened_at || null,
    campaign_id: item.campaign_id ?? null,
    audit_overall_score: item.audit_overall_score ?? null,
    audit_problems_count: item.audit_problems_count ?? null,
    tech_primary: item.tech_primary ?? null,
    tech_builder: item.tech_builder ?? null,
    tech_detected_json: item.tech_detected_json ?? null,
    sig_ad_leaking: item.sig_ad_leaking ?? null,
    sig_no_ssl: item.sig_no_ssl ?? null,
    sig_not_mobile: item.sig_not_mobile ?? null,
    sig_outdated: item.sig_outdated ?? null,
    sig_no_booking: item.sig_no_booking ?? null,
    sig_no_form: item.sig_no_form ?? null,
    sig_no_call: item.sig_no_call ?? null,
    sig_diy_builder: item.sig_diy_builder ?? null,
    sig_blocks_ai: item.sig_blocks_ai ?? null,
    executive_summary: `${name} is an active local provider with strong ${rating}★ reputation across ${reviews} authentic Google reviews. However, the operation currently lacks dedicated digital funnel infrastructure, causing high-intent local requests to leak to higher-ranked competitors.`,
    pitch_angle: hasNoWeb
      ? 'Website Absence & AI Voice Search Displacement Angle (ChatGPT/Perplexity recommends competitors)'
      : 'Speed-to-Lead Conversion Engine & Automated WhatsApp Booking Flow',
    targets: ['Homeowners in affluent suburbs', 'Emergency callout clients', 'Commercial maintenance contracts'],
    products: ['Full Service Installation', 'Urgent Repairs & Diagnostics', 'Scheduled Maintenance Agreements'],
    problems: ['Uncaptured organic map searchers', 'Zero automated lead booking', 'Manual phone-only intake friction'],
    gaps,
    competitors: [
      { name: 'Apex Premier Solutions', rating: 4.8, reviews_count: 84, has_website: true },
      { name: 'Vanguard Local Experts', rating: 4.6, reviews_count: 42, has_website: true },
      { name: 'Metro Regional Care', rating: 4.1, reviews_count: 19, has_website: false },
    ],
    outreach_history: item.outreach_history || []
  };
}

export function QuarryProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [activeWorkspace, setActiveWorkspace] = useState<'scanner' | 'leads'>('scanner');
  const [regionInput, setRegionInput] = useState<string>('Austin, TX');
  const [category, setCategory] = useState<string>('Roofing');
  const [radiusKm, setRadiusKm] = useState<number>(15);
  const [scanLimit, setScanLimit] = useState<number>(100);
  const [wholeCityMode, setWholeCityMode] = useState<boolean>(true);
  const [searchHistory, setSearchHistory] = useState<string[]>(['Austin, TX', 'New York, NY', 'Dallas, TX']);
  const didInitRef = useRef<boolean>(false);

  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | number | null>(null);
  const [reviewedIds, setReviewedIds] = useState<Set<string | number>>(new Set());
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<ScanProgressState | null>(null);

  const [filterChip, setFilterChip] = useState<'all' | 'unreviewed' | 'no_website' | 'low_reviews'>('all');
  const [filterQuery, setFilterQuery] = useState<string>('');

  // Target Space State
  const [targetSpace, setTargetSpace] = useState<TargetSpace>({
    regionLabel: 'Austin, TX',
    savedLeadsCount: 0,
    strategyNotes: 'Focus on high-ticket service trades with strong review velocity but zero official websites. Priority: WhatsApp/SMS voice search hook.',
    checklist: [
      { id: '1', text: 'Scan central commercial corridor', completed: true },
      { id: '2', text: 'Filter no-website prospects', completed: true },
      { id: '3', text: 'Audit top 3 local competitors', completed: true },
      { id: '4', text: 'Draft observation hooks in Pitch Studio', completed: false },
      { id: '5', text: 'Dispatch WhatsApp preview links', completed: false },
    ]
  });

  // Leads CRM State
  const [leads, setLeads] = useState<BusinessItem[]>([]);
  const [leadsGroupBy, setLeadsGroupBy] = useState<'region' | 'category' | 'status' | 'flat'>('status');
  const [leadsStatusFilter, setLeadsStatusFilter] = useState<string>('all');
  const [leadsSearchQuery, setLeadsSearchQuery] = useState<string>('');

  // Modals State
  const [isOutreachModalOpen, setIsOutreachModalOpen] = useState<boolean>(false);
  const [isEmailSignatureModalOpen, setIsEmailSignatureModalOpen] = useState<boolean>(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [outreachChannel, setOutreachChannel] = useState<'whatsapp' | 'email'>('whatsapp');

  // Notion & Preview Pipeline State
  const [notionApiKey, setNotionApiKeyState] = useState<string>('');
  const [previewBaseUrl, setPreviewBaseUrlState] = useState<string>('https://your-preview-site.vercel.app');

  // Bulk Selection & Multi-Channel Queue State
  const [campaigns, setCampaigns] = useState<Array<{ id: number; name: string; niche?: string; location?: string }>>([]);
  const [activeCampaignId, setActiveCampaignIdState] = useState<number | null>(null);
  const activeCampaignIdRef = useRef<number | null>(null);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string | number>>(new Set());
  const [isBulkOutreachModalOpen, setIsBulkOutreachModalOpen] = useState<boolean>(false);
  const [isOsinting, setIsOsinting] = useState<boolean>(false);
  const [researchState, setResearchState] = useState<ResearchProgressState | null>(null);
  const [previewSyncState, setPreviewSyncState] = useState<PreviewSyncState | null>(null);
  const previewSyncCancelledRef = useRef<boolean>(false);
  const [siteAuditState, setSiteAuditState] = useState<SiteAuditState | null>(null);
  const siteAuditCancelledRef = useRef<boolean>(false);
  const [bulkEmailState, setBulkEmailState] = useState<BulkEmailState | null>(null);
  const bulkEmailCancelledRef = useRef<boolean>(false);
  const scanPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeScanJobIdRef = useRef<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [realtimeRevision, setRealtimeRevision] = useState<number>(0);

  const setActiveCampaignId = useCallback((nextId: number | null) => {
    const prevId = activeCampaignIdRef.current;
    activeCampaignIdRef.current = nextId;
    setActiveCampaignIdState(nextId);
    try {
      if (nextId !== null) localStorage.setItem('quarry_active_campaign_id', String(nextId));
      else localStorage.removeItem('quarry_active_campaign_id');
    } catch {}
    if (prevId !== nextId) {
      setSearchResult(null);
      setSelectedId(null);
      setBulkSelectedIds(new Set());
      setResearchState(curr => (curr?.status === 'running' ? curr : null));
    }
  }, []);

  const cancelPreviewSync = useCallback(() => {
    previewSyncCancelledRef.current = true;
  }, []);

  const cancelSiteAudit = useCallback(() => {
    siteAuditCancelledRef.current = true;
  }, []);

  const cancelBulkEmail = useCallback(() => {
    bulkEmailCancelledRef.current = true;
  }, []);

  useEffect(() => {
    try {
      const savedKey = localStorage.getItem('quarry_notion_key');
      if (savedKey) setNotionApiKeyState(savedKey);
      const savedPreviewBase = localStorage.getItem('quarry_preview_base_url');
      if (savedPreviewBase) setPreviewBaseUrlState(savedPreviewBase);
    } catch {}
  }, []);

  // Live two-way SSE subscription for instant Extension <-> Quarry sync
  useEffect(() => {
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    const host = window.location.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
    const streamUrl = `http://${host}:5000/api/events/stream`;
    let es: EventSource | null = null;
    let closed = false;

    try {
      es = new EventSource(streamUrl);
      es.addEventListener('connected', () => {
        if (!closed) setRealtimeConnected(true);
      });
      es.onopen = () => {
        if (!closed) setRealtimeConnected(true);
      };
      es.onerror = () => {
        if (!closed) setRealtimeConnected(false);
      };

      const applyLeadEvent = (evt: MessageEvent, kind: 'updated' | 'outreach' | 'replied') => {
        if (closed) return;
        try {
          const payload = JSON.parse(evt.data || '{}');
          const incoming = payload?.lead;
          if (incoming && incoming.id !== undefined) {
            const incomingId = String(incoming.id);
            setLeads(prev => {
              let found = false;
              const next = prev.map(l => {
                if (String(l.id) !== incomingId) return l;
                found = true;
                return { ...l, ...incoming, email: incoming.email || l.email };
              });
              return found ? next : [incoming, ...prev];
            });
            setSearchResult(prev => {
              if (!prev?.businesses) return prev;
              return {
                ...prev,
                businesses: prev.businesses.map(b => (
                  String(b.id) === incomingId ? { ...b, ...incoming, email: incoming.email || b.email } : b
                ))
              };
            });
          }
          setRealtimeRevision(r => r + 1);

          if (kind === 'outreach' && payload?.channel === 'email' && incoming?.business_name) {
            setBulkEmailState(prev => {
              if (!prev || !prev.active) return prev;
              return {
                ...prev,
                completed: Math.min(prev.total, prev.completed + 1),
                sentCount: prev.sentCount + 1,
                currentBusiness: incoming.business_name
              };
            });
          } else if (payload?.source === 'pre_send_verify' && payload?.action === 'email_bounced' && incoming?.business_name) {
            setBulkEmailState(prev => {
              if (!prev || !prev.active) return prev;
              return {
                ...prev,
                completed: Math.min(prev.total, prev.completed + 1),
                skippedCount: prev.skippedCount + 1,
                currentBusiness: incoming.business_name
              };
            });
          }

          if (payload?.source === 'whatsapp_extension' && incoming?.business_name) {
            if (kind === 'replied') {
              toast.success(`WhatsApp Reply: ${incoming.business_name} moved to Replied`);
            } else if (kind === 'outreach') {
              const stepNum = incoming.sequence_step || payload?.step || 1;
              toast.info(`WhatsApp Sync: ${incoming.business_name} logged (Msg ${stepNum})`);
            } else if (payload?.action === 'preview_generated') {
              toast.success(`Preview link created from WhatsApp for ${incoming.business_name}`);
            }
          } else if (payload?.source === 'resend_sync' && payload?.action === 'email_bounced' && incoming?.business_name) {
            toast.warning(`Auto-labeled Bounced: ${incoming.business_name}`);
          }
        } catch {}
      };

      es.addEventListener('lead:updated', (e) => applyLeadEvent(e as MessageEvent, 'updated'));
      es.addEventListener('lead:outreach_logged', (e) => applyLeadEvent(e as MessageEvent, 'outreach'));
      es.addEventListener('lead:replied', (e) => applyLeadEvent(e as MessageEvent, 'replied'));
    } catch {}

    return () => {
      closed = true;
      if (es) es.close();
    };
  }, []);

  const setNotionApiKey = useCallback((k: string) => {
    setNotionApiKeyState(k);
    try {
      if (k.trim()) localStorage.setItem('quarry_notion_key', k.trim());
      else localStorage.removeItem('quarry_notion_key');
    } catch {}
  }, []);

  const setPreviewBaseUrl = useCallback((url: string) => {
    setPreviewBaseUrlState(url);
    try {
      if (url.trim()) localStorage.setItem('quarry_preview_base_url', url.trim());
      else localStorage.removeItem('quarry_preview_base_url');
    } catch {}
  }, []);

  // Theme initialization from localStorage
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('quarry_theme') as 'dark' | 'light' | null;
      if (savedTheme && (savedTheme === 'light' || savedTheme === 'dark')) {
        setTheme(savedTheme);
        document.documentElement.classList.remove('dark', 'light');
        document.documentElement.classList.add(savedTheme);
        document.documentElement.setAttribute('data-theme', savedTheme);
      } else {
        document.documentElement.classList.add('dark');
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('quarry_theme', next);
        document.documentElement.classList.remove('dark', 'light');
        document.documentElement.classList.add(next);
        document.documentElement.setAttribute('data-theme', next);
      } catch {}
      return next;
    });
  }, []);

  const mapDbLead = useCallback((l: any, fallbackCat?: string): BusinessItem => {
    let parsedSocials: Record<string, any> | null = null;
    const rawSocials = l.social_profiles || l.contact_social_links;
    if (rawSocials && typeof rawSocials === 'object') {
      parsedSocials = rawSocials;
    } else if (typeof rawSocials === 'string' && rawSocials.trim().startsWith('{')) {
      try { parsedSocials = JSON.parse(rawSocials); } catch {}
    }

    return enrichBusinessDetails({
      id: l.id,
      business_name: l.business_name,
      category: l.category || fallbackCat || 'General Service',
      rating: l.rating,
      reviews_count: l.reviews_count,
      phone: l.phone,
      email: l.email,
      website: l.website,
      has_no_website: l.has_no_website === 1 || l.has_no_website === true,
      address: l.address,
      city: l.city || '',
      latitude: l.latitude || l.lat,
      longitude: l.longitude || l.lng,
      status: l.status,
      sequence_step: (l.status === 'new' && !l.contacted_at) ? 0 : (Number(l.sequence_step) || 0),
      contacted_at: l.contacted_at || null,
      last_sequence_sent_at: l.last_sequence_sent_at || null,
      follow_up_at: l.follow_up_at || null,
      last_contact_channel: l.last_contact_channel || null,
      deal_value: Number(l.deal_value) || 0,
      hours: l.hours || undefined,
      is_interested: l.is_interested === 1 || l.is_interested === true,
      opted_out: l.opted_out === 1 || l.opted_out === true,
      tags: parseTags(l.tags),
      notes: l.notes || '',
      facebook_url: l.facebook_url || parsedSocials?.facebook || undefined,
      instagram_url: l.instagram_url || parsedSocials?.instagram || undefined,
      social_profiles: parsedSocials,
      business_id: l.business_id,
      notion_page_id: l.notion_page_id,
      notion_page_url: l.notion_page_url,
      preview_url: l.preview_url,
      preview_opens: Number(l.preview_opens) || 0,
      last_opened_at: l.last_opened_at || null,
      campaign_id: l.campaign_id ?? null,
      audit_overall_score: l.audit_overall_score ?? null,
      audit_problems_count: l.audit_problems_count ?? null,
      tech_primary: l.tech_primary ?? null,
      tech_builder: l.tech_builder ?? null,
      tech_detected_json: l.tech_detected_json ?? null,
      sig_ad_leaking: l.sig_ad_leaking ?? null,
      sig_no_ssl: l.sig_no_ssl ?? null,
      sig_not_mobile: l.sig_not_mobile ?? null,
      sig_outdated: l.sig_outdated ?? null,
      sig_no_booking: l.sig_no_booking ?? null,
      sig_no_form: l.sig_no_form ?? null,
      sig_no_call: l.sig_no_call ?? null,
      sig_diy_builder: l.sig_diy_builder ?? null,
      sig_blocks_ai: l.sig_blocks_ai ?? null
    });
  }, []);

  // Load leads from Quarry API on mount
  const fetchQuarryLeads = useCallback(async () => {
    try {
      const res = await fetch('/api/leads?limit=all');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.leads)) {
          const loadedLeads: BusinessItem[] = data.leads.map((l: any) => mapDbLead(l));
          setLeads(loadedLeads);
          setTargetSpace(prev => ({ ...prev, savedLeadsCount: loadedLeads.length }));
        }
      }
    } catch {
      // Backend not running or proxy offline; retain default state
    }
  }, [mapDbLead]);

  const refreshCampaigns = useCallback(async () => {
    try {
      const res = await fetch('/api/campaigns');
      const data = await res.json();
      if (data?.success && Array.isArray(data.campaigns)) {
        setCampaigns(data.campaigns);
      }
    } catch {}
  }, []);

  const removeCampaignLeadsLocally = useCallback((campaignId: number) => {
    setLeads(prev => prev.filter(l => Number(l.campaign_id) !== Number(campaignId)));
    setSearchResult(prev => prev ? {
      ...prev,
      businesses: prev.businesses.filter(b => Number(b.campaign_id) !== Number(campaignId))
    } : null);
    setCampaigns(prev => prev.filter(c => Number(c.id) !== Number(campaignId)));
  }, []);

  const computeCenter = (businesses: BusinessItem[], fallbackRegion?: string): [number, number] => {
    const valid = businesses.filter(b => Number.isFinite(b.latitude) && Number.isFinite(b.longitude) && (b.latitude !== 0 || b.longitude !== 0));
    if (valid.length === 0) return resolveCityCoords(fallbackRegion) || [40.7128, -74.006];
    // Anchor to the first (most recent) lead and only average nearby leads so cross-continent DB rows never average into the ocean
    const anchorLat = Number(valid[0].latitude);
    const anchorLng = Number(valid[0].longitude);
    const nearby = valid.filter(b => Math.abs(Number(b.latitude) - anchorLat) < 2 && Math.abs(Number(b.longitude) - anchorLng) < 2);
    const lat = nearby.reduce((s, b) => s + Number(b.latitude), 0) / nearby.length;
    const lng = nearby.reduce((s, b) => s + Number(b.longitude), 0) / nearby.length;
    return [lat, lng];
  };

  useEffect(() => {
    return () => {
      if (scanPollTimerRef.current) {
        clearInterval(scanPollTimerRef.current);
        scanPollTimerRef.current = null;
      }
    };
  }, []);

  const cancelScan = useCallback(async () => {
    const jid = scanProgress?.jobId || activeScanJobIdRef.current;
    if (!jid) return;
    try {
      await fetch(`/api/search/maps/cancel/${encodeURIComponent(jid)}`, { method: 'POST' });
      toast.info('Stopping Google Maps search...');
    } catch {}
  }, [scanProgress?.jobId]);

  const extractCityToken = useCallback((rawLocation: string): string => {
    const cleaned = String(rawLocation || '')
      .split(/,|\s+-\s*|\s*-\s+/)
      .map(s => s.trim())
      .filter(Boolean)[0] || '';
    return cleaned.toLowerCase();
  }, []);

  const getMatchingSavedLeads = useCallback((reg: string, cat: string): BusinessItem[] => {
    const cityToken = extractCityToken(reg);
    const kwRaw = cat.trim().toLowerCase();
    const kwStem = kwRaw.length > 4 && kwRaw.endsWith('s') && !kwRaw.endsWith('ss') ? kwRaw.slice(0, -1) : kwRaw;
    if (!cityToken || !kwStem) return [];

    const matched: BusinessItem[] = [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    for (const l of leads) {
      const catHay = `${l.category || ''}`.toLowerCase();
      const locHay = `${l.city || ''} ${l.address || ''}`.toLowerCase();
      const kwMatches = catHay.includes(kwStem);
      const locMatches = locHay.includes(cityToken);
      const campaignMatches = activeCampaignId !== null && l.campaign_id === activeCampaignId && kwMatches;
      if (!kwMatches || (!locMatches && !campaignMatches)) continue;

      const idKey = String(l.id);
      const nameKey = (l.business_name || '').toLowerCase().trim();
      if (seenIds.has(idKey) || (nameKey && seenNames.has(nameKey))) continue;
      seenIds.add(idKey);
      if (nameKey) seenNames.add(nameKey);
      matched.push({ ...l, isNewInRun: false });
    }
    return matched;
  }, [leads, activeCampaignId, extractCityToken]);

  const loadSavedForSearch = useCallback((targetRegion?: string, targetCat?: string, overrideLeads?: BusinessItem[]): BusinessItem[] => {
    const reg = (targetRegion !== undefined ? targetRegion : regionInput).trim();
    const cat = (targetCat !== undefined ? targetCat : category).trim();
    const saved = Array.isArray(overrideLeads) && overrideLeads.length > 0
      ? overrideLeads
      : getMatchingSavedLeads(reg, cat);
    if (saved.length > 0) {
      setSearchResult({
        regionLabel: reg,
        center: computeCenter(saved, reg),
        radiusKm,
        businesses: saved,
        total: saved.length,
        reviewedCount: 0,
        leftCount: saved.length
      });
    }
    return saved;
  }, [regionInput, category, radiusKm, getMatchingSavedLeads]);

  const attachScanPoller = useCallback((
    jobId: string,
    opts: {
      keyword: string;
      city: string;
      limit: number;
      wholeCity: boolean;
      resume: boolean;
      startMs: number;
      baselineBusinesses: BusinessItem[];
    }
  ) => {
    if (scanPollTimerRef.current) {
      clearInterval(scanPollTimerRef.current);
      scanPollTimerRef.current = null;
    }
    activeScanJobIdRef.current = jobId;

    const { keyword: cat, city: reg, limit, wholeCity: useWholeCity, resume: useResume, startMs, baselineBusinesses } = opts;
    const cityToken = extractCityToken(reg);
    const baselineIdSet = new Set<string>(baselineBusinesses.map(b => String(b.id)));
    const baselineNameSet = new Set<string>(
      baselineBusinesses.map(b => (b.business_name || '').toLowerCase().trim()).filter(Boolean)
    );

    const stopPolling = () => {
      if (scanPollTimerRef.current) {
        clearInterval(scanPollTimerRef.current);
        scanPollTimerRef.current = null;
      }
      if (activeScanJobIdRef.current === jobId) {
        activeScanJobIdRef.current = null;
      }
    };

    const initialElapsed = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    setIsScanning(true);
    setScanProgress({
      jobId,
      keyword: cat,
      city: reg,
      targetLimit: limit,
      status: 'initializing',
      placesHarvested: 0,
      uniqueBusinesses: 0,
      noWebsiteCount: 0,
      percent: 5,
      elapsedSeconds: initialElapsed,
      currentSubRegion: reg,
      wholeCity: useWholeCity,
      resume: useResume,
      recentPlaces: []
    });

    let inFlight = false;
    let consecutiveErrors = 0;
    let lastStreamedCount = 0;
    let lastStreamFlushAt = 0;

    const pollOnce = async () => {
      if (inFlight || activeScanJobIdRef.current !== jobId) return;
      inFlight = true;
      const elapsed = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
      try {
        const tRes = await fetch(`/api/search/maps/telemetry/${encodeURIComponent(jobId)}`);
        if (!tRes.ok) {
          consecutiveErrors += 1;
          if (consecutiveErrors >= 20) {
            stopPolling();
            setIsScanning(false);
            setScanProgress(null);
            toast.error('Lost connection to the Google Maps scan job. Check that the Quarry server is running.');
            return;
          }
          setScanProgress(prev => prev ? {
            ...prev,
            elapsedSeconds: elapsed,
            percent: Math.min(92, Math.max(prev.percent, 8 + elapsed * 2))
          } : null);
          return;
        }

        consecutiveErrors = 0;
        const t = await tRes.json();
        const status = String(t.status || 'scraping');
        const activeCat = t.keyword || cat;
        const activeReg = t.city || reg;
        const activeCityToken = extractCityToken(activeReg) || cityToken;

        if (status === 'cancelled') {
          stopPolling();
          await fetchQuarryLeads();
          await refreshCampaigns();
          toast.info(`Google Maps scan stopped for "${activeCat}" in ${activeReg}.`);
          setIsScanning(false);
          setScanProgress(null);
          return;
        }

        if (status === 'error') {
          stopPolling();
          toast.error(t.error || 'Google Maps scan failed. Check that the Quarry server is running.');
          setIsScanning(false);
          setScanProgress(null);
          return;
        }

        if (status === 'completed') {
          stopPolling();
          const data = t.result && typeof t.result === 'object' ? t.result : {};
          if (data.alreadyFullyCovered) {
            await fetchQuarryLeads();
            await refreshCampaigns();
            toast.info(`All sectors for "${activeCat}" in ${activeReg} are already covered. Use Fresh rescan to check for new openings.`);
            setIsScanning(false);
            setScanProgress(null);
            return;
          }

          const returnedLeads: any[] = Array.isArray(data.leads) ? data.leads : [];
          const foundTotal = typeof data.found === 'number'
            ? data.found
            : (typeof t.found === 'number' ? t.found : returnedLeads.length);

          // Merge newly discovered leads (marked New) with previously saved leads for this city+niche
          const mergedNew: BusinessItem[] = [];
          const mergedExisting: BusinessItem[] = [];
          const finalSeenIds = new Set<string>();
          const finalSeenNames = new Set<string>();

          for (const l of returnedLeads) {
            const mapped = mapDbLead(l, activeCat);
            const idKey = String(mapped.id);
            const nameKey = mapped.business_name.toLowerCase().trim();
            if (finalSeenIds.has(idKey) || (nameKey && finalSeenNames.has(nameKey))) continue;
            finalSeenIds.add(idKey);
            if (nameKey) finalSeenNames.add(nameKey);
            const wasAlreadySaved = baselineIdSet.has(idKey) || (nameKey && baselineNameSet.has(nameKey));
            if (wasAlreadySaved) {
              mergedExisting.push({ ...mapped, isNewInRun: false });
            } else {
              mergedNew.push({ ...mapped, isNewInRun: baselineBusinesses.length > 0 });
            }
          }

          for (const b of baselineBusinesses) {
            const idKey = String(b.id);
            const nameKey = b.business_name.toLowerCase().trim();
            if (finalSeenIds.has(idKey) || (nameKey && finalSeenNames.has(nameKey))) continue;
            finalSeenIds.add(idKey);
            if (nameKey) finalSeenNames.add(nameKey);
            mergedExisting.push({ ...b, isNewInRun: false });
          }

          // If some or all found leads were already in SQLite and not yet in baseline, hydrate them from DB
          const currentCount = mergedNew.length + mergedExisting.length;
          if (currentCount < Math.min(limit, Math.max(foundTotal, limit))) {
            const dbRes = await fetch(`/api/leads?limit=${Math.max(limit * 3, 100)}&category=${encodeURIComponent(activeCat)}`);
            let dbList: any[] = [];
            if (dbRes.ok) {
              const dbData = await dbRes.json();
              dbList = Array.isArray(dbData.leads) ? dbData.leads : [];
            }
            if (dbList.length === 0) {
              const fallbackRes = await fetch(`/api/leads?limit=${Math.max(limit * 3, 100)}&search=${encodeURIComponent(activeCat)}`);
              if (fallbackRes.ok) {
                const fbData = await fallbackRes.json();
                dbList = Array.isArray(fbData.leads) ? fbData.leads : [];
              }
            }

            const cityMatched = dbList.filter(l => {
              const hay = `${l.city || ''} ${l.address || ''}`.toLowerCase();
              return activeCityToken && hay.includes(activeCityToken);
            });

            for (const l of cityMatched) {
              if (mergedNew.length + mergedExisting.length >= Math.max(limit, foundTotal, baselineBusinesses.length)) break;
              const mapped = mapDbLead(l, activeCat);
              const idKey = String(mapped.id);
              const nameKey = mapped.business_name.toLowerCase().trim();
              if (finalSeenIds.has(idKey) || (nameKey && finalSeenNames.has(nameKey))) continue;
              finalSeenIds.add(idKey);
              if (nameKey) finalSeenNames.add(nameKey);
              mergedExisting.push({ ...mapped, isNewInRun: false });
            }
          }

          const businesses: BusinessItem[] = [...mergedNew, ...mergedExisting];
          const total = businesses.length;
          const center = computeCenter(businesses, activeReg);

          setSearchResult({
            regionLabel: activeReg,
            center,
            radiusKm,
            businesses,
            total,
            reviewedCount: 0,
            leftCount: total
          });

          if (businesses.length > 0) {
            setSelectedId(businesses[0].id);
          }
          setTargetSpace(prev => ({ ...prev, regionLabel: activeReg }));

          await fetchQuarryLeads();
          await refreshCampaigns();

          const insertedCount = typeof data.inserted === 'number'
            ? data.inserted
            : (typeof t.inserted === 'number' ? t.inserted : mergedNew.length);
          if (useResume) {
            toast.success(`Resumed scan complete: +${insertedCount} new leads added (${total} total) for "${activeCat}" in ${activeReg}`);
          } else if (baselineBusinesses.length > 0) {
            toast.success(`Rescan complete: ${foundTotal} found (+${insertedCount} new, ${total} total) for "${activeCat}" in ${activeReg}`);
          } else {
            toast.success(`Scan complete: ${foundTotal} found (${insertedCount} new) for "${activeCat}" in ${activeReg}`);
          }

          if (data.autoSwitchedCampaign?.name) {
            toast.info(`Saved into "${data.autoSwitchedCampaign.name}" campaign so your active campaign stays clean.`);
          }

          setIsScanning(false);
          setScanProgress(null);
          return;
        }

        // Active states: initializing, scraping, deduplicating, saving
        setScanProgress({
          jobId,
          keyword: activeCat,
          city: activeReg,
          targetLimit: t.targetLimit || limit,
          status,
          placesHarvested: t.placesHarvested || 0,
          uniqueBusinesses: t.uniqueBusinesses || 0,
          noWebsiteCount: t.noWebsiteCount || 0,
          percent: typeof t.percent === 'number' ? Math.max(8, t.percent) : Math.min(92, 10 + elapsed * 2),
          elapsedSeconds: t.elapsedSeconds ?? elapsed,
          currentSubRegion: t.currentSubRegion || activeReg,
          wholeCity: Boolean(t.wholeCity ?? useWholeCity),
          resume: Boolean(t.resume ?? useResume),
          recentPlaces: Array.isArray(t.recentPlaces) ? t.recentPlaces.slice(0, 5) : []
        });

        // Stream newly discovered prospects live ON TOP of existing saved pins,
        // throttled so huge scans (1,000+ rows) never freeze the progress bar or main thread.
        if (Array.isArray(t.streamedPlaces) && t.streamedPlaces.length > 0) {
          const nowMs = Date.now();
          const hasNewStreamed = t.streamedPlaces.length !== lastStreamedCount;
          if (hasNewStreamed && (nowMs - lastStreamFlushAt >= 1500 || lastStreamFlushAt === 0)) {
            lastStreamedCount = t.streamedPlaces.length;
            lastStreamFlushAt = nowMs;
            const liveNew: BusinessItem[] = [];
            const seenLive = new Set<string>();
            for (const p of t.streamedPlaces) {
              const mapped = mapDbLead(p, activeCat);
              const nameKey = mapped.business_name.toLowerCase().trim();
              if (!nameKey || baselineNameSet.has(nameKey) || seenLive.has(nameKey)) continue;
              seenLive.add(nameKey);
              liveNew.push({ ...mapped, isNewInRun: true });
            }
            const combined = [...liveNew.reverse(), ...baselineBusinesses];
            setSearchResult({
              regionLabel: activeReg,
              center: computeCenter(combined, activeReg),
              radiusKm,
              businesses: combined,
              total: combined.length,
              reviewedCount: 0,
              leftCount: combined.length
            });
          }
        }
      } catch {
        consecutiveErrors += 1;
        if (consecutiveErrors >= 20) {
          stopPolling();
          setIsScanning(false);
          setScanProgress(null);
          toast.error('Lost connection to the Google Maps scan job. Check that the Quarry server is running.');
          return;
        }
        setScanProgress(prev => prev ? {
          ...prev,
          elapsedSeconds: elapsed,
          percent: Math.min(92, Math.max(prev.percent, 8 + elapsed * 2))
        } : null);
      } finally {
        inFlight = false;
      }
    };

    void pollOnce();
    scanPollTimerRef.current = setInterval(() => {
      void pollOnce();
    }, 600);
  }, [radiusKm, mapDbLead, fetchQuarryLeads, refreshCampaigns, extractCityToken]);

  // Run real Google Maps lead scan asynchronously via POST /api/search/maps (async: true) with resilient polling
  const runScan = useCallback(async (targetRegion?: string, targetCat?: string, limitOverride?: number, options?: { wholeCity?: boolean; resume?: boolean; fastMode?: boolean; extractEmails?: boolean; autoPipeline?: boolean }) => {
    const reg = (targetRegion !== undefined ? targetRegion : regionInput).trim();
    const cat = (targetCat !== undefined ? targetCat : category).trim();
    const useResume = Boolean(options?.resume);
    const useFastMode = options?.fastMode !== false;
    const useExtractEmails = options?.extractEmails === true;
    const useAutoPipeline = Boolean(options?.autoPipeline);
    const useWholeCity = useResume || (options?.wholeCity !== undefined ? Boolean(options.wholeCity) : wholeCityMode);
    const limit = useWholeCity ? 100000 : Math.max(1, Math.min(10000, limitOverride || scanLimit || 100));

    if (!reg || !cat) {
      toast.error('Please enter both a City/Location and a Niche/Domain before scanning.');
      return;
    }

    // Preserve already-fetched leads for the same city+niche so re-running or resuming
    // never wipes existing map pins or previously saved data from view.
    const cityToken = extractCityToken(reg);
    const sameCityOnScreen = Boolean(
      searchResult &&
      searchResult.businesses.length > 0 &&
      extractCityToken(searchResult.regionLabel) === cityToken
    );

    const baselineBusinesses: BusinessItem[] = [];
    const baselineIdSet = new Set<string>();
    const baselineNameSet = new Set<string>();
    const pushBaseline = (list: BusinessItem[]) => {
      for (const b of list) {
        const idKey = String(b.id);
        const nameKey = (b.business_name || '').toLowerCase().trim();
        if (baselineIdSet.has(idKey) || (nameKey && baselineNameSet.has(nameKey))) continue;
        baselineIdSet.add(idKey);
        if (nameKey) baselineNameSet.add(nameKey);
        baselineBusinesses.push({ ...b, isNewInRun: false });
      }
    };
    if (sameCityOnScreen && searchResult) {
      pushBaseline(searchResult.businesses);
    }
    if (useResume || sameCityOnScreen) {
      pushBaseline(getMatchingSavedLeads(reg, cat));
    }

    const jobId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const startMs = Date.now();
    setIsScanning(true);
    setSelectedId(null);
    const instantCenter = baselineBusinesses.length > 0
      ? computeCenter(baselineBusinesses, reg)
      : resolveCityCoords(reg);
    setSearchResult({
      regionLabel: reg,
      center: instantCenter || [40.7128, -74.006],
      radiusKm,
      businesses: baselineBusinesses,
      total: baselineBusinesses.length,
      reviewedCount: 0,
      leftCount: baselineBusinesses.length
    });
    if (!instantCenter) {
      geocodeCity(reg).then(coords => {
        if (!coords) return;
        setSearchResult(prev =>
          prev && prev.regionLabel === reg && prev.businesses.length === 0
            ? { ...prev, center: coords }
            : prev
        );
      });
    }
    setScanProgress({
      jobId,
      keyword: cat,
      city: reg,
      targetLimit: limit,
      status: 'initializing',
      placesHarvested: 0,
      uniqueBusinesses: 0,
      noWebsiteCount: 0,
      percent: 5,
      elapsedSeconds: 0,
      currentSubRegion: reg,
      wholeCity: useWholeCity,
      resume: useResume,
      recentPlaces: []
    });

    // Save to search history (max 10 items, deduplicated)
    setSearchHistory(prev => {
      const next = [reg, ...prev.filter(h => h.toLowerCase() !== reg.toLowerCase())].slice(0, 10);
      try { localStorage.setItem('quarry_scan_history', JSON.stringify(next)); } catch {}
      return next;
    });

    try {
      const res = await fetch('/api/search/maps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keyword: cat,
          location: reg,
          limit,
          jobId,
          wholeCity: useWholeCity,
          resume: useResume,
          fastMode: useFastMode,
          extractEmails: useExtractEmails,
          autoPipeline: useAutoPipeline,
          campaignId: activeCampaignId || undefined,
          async: true
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || `Scan failed (HTTP ${res.status})`);
      }

      attachScanPoller(data.jobId || jobId, {
        keyword: cat,
        city: reg,
        limit,
        wholeCity: useWholeCity,
        resume: useResume,
        startMs,
        baselineBusinesses
      });
    } catch (err: any) {
      toast.error(err?.message || 'Google Maps scan failed. Check that the Quarry server is running.');
      setIsScanning(false);
      setScanProgress(null);
    }
  }, [regionInput, category, radiusKm, scanLimit, wholeCityMode, searchResult, activeCampaignId, attachScanPoller, getMatchingSavedLeads, extractCityToken]);

  // Startup behavior: runs strictly ONCE on mount (loads saved history + existing DB leads without triggering a scrape or resetting inputs)
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;

    let initialRegion = 'Austin, TX';
    try {
      const storedHistory = localStorage.getItem('quarry_scan_history');
      if (storedHistory) {
        const parsed = JSON.parse(storedHistory);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSearchHistory(parsed);
          initialRegion = parsed[0];
          setRegionInput(initialRegion);
        }
      }
    } catch {}

    const loadInitialData = async (attempt = 0) => {
      let okLeads = false;
      let okCampaigns = false;
      try {
        const cRes = await fetch('/api/campaigns');
        if (cRes.ok) {
          const cData = await cRes.json();
          if (cData?.success && Array.isArray(cData.campaigns)) {
            setCampaigns(cData.campaigns);
            // Restore last active campaign across page reloads if it still exists
            try {
              const savedCid = localStorage.getItem('quarry_active_campaign_id');
              if (savedCid && activeCampaignIdRef.current === null) {
                const found = cData.campaigns.find((c: any) => Number(c.id) === Number(savedCid));
                if (found) {
                  activeCampaignIdRef.current = found.id;
                  setActiveCampaignIdState(found.id);
                  if (found.location) setRegionInput(found.location);
                  if (found.niche) setCategory(found.niche);
                }
              }
            } catch {}
            okCampaigns = true;
          }
        }
      } catch {}

      try {
        const res = await fetch('/api/leads?limit=all');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.leads)) {
            const loadedLeads: BusinessItem[] = data.leads.map((l: any) => mapDbLead(l));
            setLeads(loadedLeads);
            setTargetSpace(prev => ({
              ...prev,
              regionLabel: initialRegion,
              savedLeadsCount: loadedLeads.length
            }));
            okLeads = true;
          }
        }
      } catch {}

      try {
        const activeRes = await fetch('/api/search/maps/active');
        if (activeRes.ok) {
          const activeData = await activeRes.json();
          const jobs = Array.isArray(activeData?.jobs) ? activeData.jobs : [];
          if (jobs.length > 0 && !activeScanJobIdRef.current) {
            const job = jobs[0];
            attachScanPoller(job.jobId, {
              keyword: job.keyword || '',
              city: job.city || initialRegion,
              limit: job.targetLimit || 100,
              wholeCity: Boolean(job.wholeCity),
              resume: Boolean(job.resume),
              startMs: Date.now() - (Number(job.elapsedSeconds) || 0) * 1000,
              baselineBusinesses: []
            });
          }
        }
      } catch {}

      if ((!okLeads || !okCampaigns) && attempt < 4) {
        setTimeout(() => loadInitialData(attempt + 1), 800 * (attempt + 1));
      }
    };

    try {
      const lastSync = Number(localStorage.getItem('quarry_last_opens_sync') || 0);
      if (Date.now() - lastSync > 10 * 60 * 1000) {
        localStorage.setItem('quarry_last_opens_sync', String(Date.now()));
        setTimeout(() => {
          fetch('/api/notion/sync-opens', { method: 'POST' }).catch(() => {});
        }, 2500);
      }
    } catch {}

    loadInitialData(0);
  }, [mapDbLead, attachScanPoller]);

  // Select business action (auto-marks as Reviewed per Anti-Duplicate UX)
  const selectBusiness = useCallback((id: string | number) => {
    setSelectedId(id);
    setReviewedIds(prev => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setSearchResult(prev => {
      if (!prev) return null;
      const reviewed = prev.businesses.filter(b => b.id === id || reviewedIds.has(b.id)).length;
      return {
        ...prev,
        reviewedCount: reviewed,
        leftCount: Math.max(0, prev.total - reviewed)
      };
    });
  }, [reviewedIds]);

  // Toggle reviewed checkbox (stops propagation)
  const toggleReviewed = useCallback((id: string | number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setReviewedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Expand zone (+N / +S / +E / +W)
  const scanAdjacentSector = useCallback(async (dir: 'N' | 'S' | 'E' | 'W') => {
    if (!searchResult) return;
    setIsScanning(true);

    const offsets: Record<string, [number, number]> = {
      N: [0.06, 0],
      S: [-0.06, 0],
      E: [0, 0.06],
      W: [0, -0.06]
    };
    const [dLat, dLng] = offsets[dir] || [0, 0];
    const newCenter: [number, number] = [searchResult.center[0] + dLat, searchResult.center[1] + dLng];

    // Synthesize expansion sector and deduplicate by lowercase business name
    const existingNames = new Set(searchResult.businesses.map(b => b.business_name.toLowerCase().trim()));
    const suffixes = ['North Corridor', 'South Line', 'East Side', 'West Valley', 'Parkway Sector'];

    const newSectorBusinesses: BusinessItem[] = Array.from({ length: 6 })
      .map((_, i) => {
        const bName = `${category} Masters ${suffixes[i % suffixes.length]} ${dir}${i + 1}`;
        return enrichBusinessDetails({
          id: `expand-${dir}-${Date.now()}-${i}`,
          business_name: bName,
          category,
          rating: Number((4.0 + (i * 0.15) % 0.9).toFixed(1)),
          reviews_count: 5 + i * 8,
          has_no_website: i % 2 === 0,
          city: regionInput.split(',')[0],
          latitude: newCenter[0] + (Math.sin(i) * 0.02),
          longitude: newCenter[1] + (Math.cos(i) * 0.02)
        });
      })
      .filter(b => !existingNames.has(b.business_name.toLowerCase().trim()));

    setSearchResult(prev => {
      if (!prev) return null;
      const combined = [...prev.businesses, ...newSectorBusinesses];
      return {
        ...prev,
        center: newCenter,
        businesses: combined,
        total: combined.length,
        leftCount: combined.length - reviewedIds.size
      };
    });

    setIsScanning(false);
  }, [searchResult, category, regionInput, reviewedIds]);

  // Lookup profile by Phone (7+ digits), URL, or Name
  const lookupProfile = useCallback(async (input: string): Promise<BusinessItem | null> => {
    const query = input.trim();
    if (!query) return null;

    // 1. Check local scanned list first for instant phone / name match
    if (searchResult) {
      const cleanPhone = query.replace(/\D/g, '');
      const match = searchResult.businesses.find(b => {
        if (cleanPhone.length >= 7 && b.phone && b.phone.replace(/\D/g, '').includes(cleanPhone)) return true;
        if (b.business_name.toLowerCase().includes(query.toLowerCase())) return true;
        if (b.website && b.website.toLowerCase().includes(query.toLowerCase())) return true;
        return false;
      });
      if (match) {
        selectBusiness(match.id);
        return match;
      }
    }

    // 2. Fallback: synthesize target prospect and insert into scanned list
    const isUrl = /^https?:\/\//i.test(query);
    const isPhone = /^\+?[\d\s()-]{7,}$/.test(query);
    const brandName = isUrl
      ? query.replace(/^https?:\/\/(?:www\.)?/, '').split('/')[0].split('.')[0]
      : (isPhone ? `Target Contact ${query.slice(-4)}` : query);

    const directLead = enrichBusinessDetails({
      id: `lookup-${Date.now()}`,
      business_name: brandName.charAt(0).toUpperCase() + brandName.slice(1),
      category,
      phone: isPhone ? query : undefined,
      website: isUrl ? query : null,
      has_no_website: !isUrl,
      city: regionInput.split(',')[0]
    });

    setSearchResult(prev => {
      if (!prev) return null;
      return {
        ...prev,
        businesses: [directLead, ...prev.businesses],
        total: prev.total + 1,
        leftCount: prev.leftCount + 1
      };
    });

    selectBusiness(directLead.id);
    return directLead;
  }, [searchResult, category, regionInput, selectBusiness]);

  // Push to Leads action (persists lead)
  const pushToLeads = useCallback(async (business: BusinessItem) => {
    try {
      await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          business_name: business.business_name,
          category: business.category,
          phone: business.phone,
          website: business.website,
          rating: business.rating,
          reviews_count: business.reviews_count,
          address: business.address,
          city: business.city,
          status: 'new'
        })
      });
    } catch {}

    setLeads(prev => {
      if (prev.some(l => l.id === business.id || l.business_name.toLowerCase() === business.business_name.toLowerCase())) {
        return prev;
      }
      const updated = [business, ...prev];
      setTargetSpace(ts => ({ ...ts, savedLeadsCount: updated.length }));
      return updated;
    });
  }, []);

  // Push lead to Notion CRM + generate signed preview link
  const pushToNotion = useCallback(async (business: BusinessItem) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (notionApiKey.trim()) {
        headers['x-notion-key'] = notionApiKey.trim();
      }
      const trimmedBase = previewBaseUrl.trim().replace(/\/+$/, '');
      const customBaseUrl = trimmedBase && trimmedBase !== 'https://your-preview-site.vercel.app'
        ? trimmedBase
        : undefined;
      const res = await fetch('/api/notion/push-lead', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          lead: business,
          previewBaseUrl: customBaseUrl
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { synced: false, error: data.error || `HTTP ${res.status}` };
      }

      const patchLead = (item: BusinessItem): BusinessItem => {
        if (item.id !== business.id && item.business_name.toLowerCase() !== business.business_name.toLowerCase()) {
          return item;
        }
        return {
          ...item,
          business_id: data.businessId || item.business_id,
          preview_url: data.previewUrl || item.preview_url,
          notion_page_id: data.notionPageId || item.notion_page_id,
          notion_page_url: data.notionPageUrl || item.notion_page_url
        };
      };

      setSearchResult(prev => prev ? { ...prev, businesses: prev.businesses.map(patchLead) } : null);
      setLeads(prev => prev.map(patchLead));

      return {
        synced: Boolean(data.synced),
        mode: data.mode,
        businessId: data.businessId,
        previewUrl: data.previewUrl,
        previewMode: data.previewMode,
        previewExpiresAt: data.previewExpiresAt,
        notionPageUrl: data.notionPageUrl
      };
    } catch (err: any) {
      return { synced: false, error: err?.message || 'Failed to connect to Quarry Notion endpoint' };
    }
  }, [notionApiKey, previewBaseUrl]);

  const toggleBulkSelect = useCallback((id: string | number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setBulkSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAllBulk = useCallback((ids: Array<string | number>) => {
    setBulkSelectedIds(new Set(ids));
  }, []);

  const clearBulkSelection = useCallback(() => {
    setBulkSelectedIds(new Set());
  }, []);

  const bulkSyncPreviews = useCallback(async (
    businesses: BusinessItem[],
    nicheOverride?: string,
    options?: { label?: string; force?: boolean; onChunk?: () => void }
  ) => {
    const targets = options?.force
      ? businesses
      : businesses.filter(b => !hasValidPreviewUrl(b) || !b.notion_page_id);
    const skippedCount = businesses.length - targets.length;
    const updatedById = new Map<string, BusinessItem>(businesses.map(b => [String(b.id), b]));

    if (targets.length === 0) {
      return {
        total: businesses.length,
        syncedCount: 0,
        generatedCount: 0,
        skippedCount,
        updatedLeads: businesses
      };
    }

    previewSyncCancelledRef.current = false;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (notionApiKey.trim()) headers['x-notion-key'] = notionApiKey.trim();

    let totalSynced = 0;
    let totalGenerated = 0;
    let anyQueued = false;
    let completed = 0;
    const CHUNK_SIZE = 50;

    setPreviewSyncState({
      active: true,
      label: options?.label || 'Generating preview links',
      total: targets.length,
      completed: 0,
      generatedCount: 0,
      syncedCount: 0,
      skippedCount,
      currentBusiness: targets[0]?.business_name || '',
    });

    try {
      for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
        if (previewSyncCancelledRef.current) break;

        const chunk = targets.slice(i, i + CHUNK_SIZE).map(b => ({
          id: b.id,
          business_name: b.business_name,
          category: b.category,
          city: b.city,
          address: b.address,
          hours: b.hours,
          phone: b.phone,
          email: b.email,
          website: b.website,
          has_no_website: b.has_no_website,
          rating: b.rating,
          reviews_count: b.reviews_count,
          business_id: b.business_id,
          notion_page_id: b.notion_page_id,
          status: b.status,
          pitch_angle: b.pitch_angle,
          opportunity_score: b.opportunity_score,
        }));

        const res = await fetch('/api/templates/bulk-sync-preview', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            leads: chunk,
            nicheOverride,
            background: true
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || (data.generatedCount === 0 && data.error)) {
          setPreviewSyncState(null);
          return {
            total: targets.length,
            syncedCount: totalSynced,
            generatedCount: totalGenerated,
            skippedCount,
            updatedLeads: businesses.map(b => updatedById.get(String(b.id)) || b),
            error: data.error || `HTTP ${res.status}`
          };
        }

        const byId = new Map<string | number, any>();
        for (const r of (data.results || [])) {
          byId.set(r.id, r);
          if (r?.success) {
            const existing = updatedById.get(String(r.id));
            if (existing) {
              updatedById.set(String(r.id), {
                ...existing,
                business_id: r.businessId || existing.business_id,
                preview_url: r.previewUrl || existing.preview_url,
                notion_page_id: r.notionPageId || existing.notion_page_id,
                notion_page_url: r.notionPageUrl || existing.notion_page_url
              });
            }
          }
        }

        const patchList = (list: BusinessItem[]) => list.map(item => {
          const hit = byId.get(item.id);
          if (!hit || !hit.success) return item;
          return {
            ...item,
            business_id: hit.businessId || item.business_id,
            preview_url: hit.previewUrl || item.preview_url,
            notion_page_id: hit.notionPageId || item.notion_page_id,
            notion_page_url: hit.notionPageUrl || item.notion_page_url
          };
        });

        setSearchResult(prev => prev ? { ...prev, businesses: patchList(prev.businesses) } : null);
        setLeads(prev => patchList(prev));

        totalSynced += Number(data.syncedCount) || 0;
        totalGenerated += Number(data.generatedCount) || 0;
        if (data.queued) anyQueued = true;
        completed += chunk.length;

        setPreviewSyncState({
          active: true,
          label: options?.label || 'Generating preview links',
          total: targets.length,
          completed,
          generatedCount: totalGenerated,
          syncedCount: totalSynced,
          skippedCount,
          currentBusiness: chunk[chunk.length - 1]?.business_name || '',
        });

        if (options?.onChunk) options.onChunk();
      }

      const wasCancelled = previewSyncCancelledRef.current;
      setPreviewSyncState(null);
      return {
        total: targets.length,
        syncedCount: totalSynced,
        generatedCount: totalGenerated,
        skippedCount,
        queued: anyQueued,
        updatedLeads: businesses.map(b => updatedById.get(String(b.id)) || b),
        cancelled: wasCancelled
      };
    } catch (err: any) {
      setPreviewSyncState(null);
      return {
        total: targets.length,
        syncedCount: totalSynced,
        generatedCount: totalGenerated,
        skippedCount,
        updatedLeads: businesses.map(b => updatedById.get(String(b.id)) || b),
        error: err?.message || 'Bulk sync failed'
      };
    }
  }, [notionApiKey]);

  const bulkAuditWebsites = useCallback(async (
    businesses: BusinessItem[],
    options?: { label?: string; force?: boolean }
  ) => {
    const withSites = businesses.filter(b => !(b.has_no_website === true || b.has_no_website === 1 || !b.website));
    const targets = options?.force
      ? withSites
      : withSites.filter(b => b.audit_overall_score === null || b.audit_overall_score === undefined);
    const skippedCount = withSites.length - targets.length;

    if (targets.length === 0) {
      const alreadyWeak = withSites.filter(b => isWeakWebsite(b)).length;
      return {
        total: withSites.length,
        auditedCount: 0,
        weakCount: alreadyWeak,
        healthyCount: Math.max(0, withSites.length - alreadyWeak),
        skippedCount,
        failedCount: 0
      };
    }

    siteAuditCancelledRef.current = false;
    // 6 workers matches the browser HTTP/1.1 per-origin pool so UI requests never block and progress ticks 1, 2, 3...
    const AUDIT_CONCURRENCY = 6;
    let completed = 0;
    let auditedCount = 0;
    let weakCount = 0;
    let healthyCount = 0;
    let failedCount = 0;
    let nextIdx = 0;

    setSiteAuditState({
      active: true,
      label: options?.label || 'Auditing websites',
      total: targets.length,
      completed: 0,
      weakCount: 0,
      healthyCount: 0,
      failedCount: 0,
      skippedCount,
      currentBusiness: targets[0]?.business_name || ''
    });

    try {
      const worker = async () => {
        while (nextIdx < targets.length) {
          if (siteAuditCancelledRef.current) break;
          const idx = nextIdx++;
          const lead = targets[idx];
          if (!lead) break;

          try {
            const res = await fetch('/api/leads/audit-bulk', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                leadIds: [lead.id],
                force: Boolean(options?.force),
                concurrency: 1
              })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data?.success) {
              const hit = Array.isArray(data.results) ? data.results[0] : null;
              if (hit && hit.leadId !== undefined && !hit.error) {
                setLeads(prev => prev.map(l => String(l.id) === String(hit.leadId)
                  ? { ...l, audit_overall_score: hit.overallScore, audit_problems_count: hit.problemsCount }
                  : l));
              }
              auditedCount += Number(data.auditedCount || 0);
              weakCount += Number(data.weakCount || 0);
              healthyCount += Number(data.healthyCount || 0);
              failedCount += Number(data.failedCount || 0);
            } else {
              failedCount++;
            }
          } catch {
            failedCount++;
          }

          completed++;
          setSiteAuditState({
            active: true,
            label: options?.label || 'Auditing websites',
            total: targets.length,
            completed: Math.min(completed, targets.length),
            weakCount,
            healthyCount,
            failedCount,
            skippedCount,
            currentBusiness: lead.business_name || ''
          });
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(AUDIT_CONCURRENCY, targets.length) }, () => worker())
      );

      const wasCancelled = siteAuditCancelledRef.current;
      setSiteAuditState(null);
      await fetchQuarryLeads();
      return {
        total: targets.length,
        auditedCount,
        weakCount,
        healthyCount,
        skippedCount,
        failedCount,
        cancelled: wasCancelled
      };
    } catch (err: any) {
      setSiteAuditState(null);
      return {
        total: targets.length,
        auditedCount,
        weakCount,
        healthyCount,
        skippedCount,
        failedCount,
        error: err?.message || 'Bulk audit failed'
      };
    }
  }, [fetchQuarryLeads]);

  const bulkSendEmails = useCallback(async (
    businesses: BusinessItem[],
    options?: { label?: string; dryRun?: boolean; skipAlreadyEmailed?: boolean; strictVerified?: boolean; templateAngle?: string; allowMissingPreview?: boolean; delayMs?: number; provider?: string; mode?: 'initial' | 'followup' }
  ) => {
    const sendMode = options?.mode === 'followup' ? 'followup' : 'initial';
    const skipAlready = sendMode === 'followup' ? false : options?.skipAlreadyEmailed !== false;
    const targets = skipAlready
      ? businesses.filter(b => {
          const alreadySentEmail = Boolean(b.contacted_at) && (
            b.last_contact_channel === 'email' ||
            ['replied', 'won', 'lost', 'archived'].includes(String(b.status || ''))
          );
          return !alreadySentEmail;
        })
      : businesses;

    const preSkipped = businesses.length - targets.length;
    if (targets.length === 0) {
      return {
        total: businesses.length,
        sentCount: 0,
        skippedCount: preSkipped,
        failedCount: 0
      };
    }

    bulkEmailCancelledRef.current = false;
    const CHUNK_SIZE = 20;
    let completed = 0;
    let sentCount = 0;
    let skippedCount = preSkipped;
    let failedCount = 0;
    let firstError = '';

    setBulkEmailState({
      active: true,
      label: options?.label || (options?.dryRun ? 'Previewing bulk email' : 'Sending emails via SMTP'),
      total: targets.length,
      completed: 0,
      sentCount: 0,
      skippedCount,
      failedCount: 0,
      currentBusiness: targets[0]?.business_name || ''
    });

    try {
      for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
        if (bulkEmailCancelledRef.current) break;
        const chunk = targets.slice(i, i + CHUNK_SIZE);
        setBulkEmailState(prev => prev ? {
          ...prev,
          currentBusiness: chunk[0]?.business_name || prev.currentBusiness
        } : prev);

        const res = await fetch('/api/templates/send-bulk-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leads: chunk,
            dryRun: Boolean(options?.dryRun),
            skipAlreadyEmailed: skipAlready,
            strictVerified: Boolean(options?.strictVerified),
            templateAngle: options?.templateAngle,
            allowMissingPreview: Boolean(options?.allowMissingPreview),
            delayMs: options?.delayMs ?? 1200,
            provider: options?.provider || 'auto',
            mode: sendMode
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Bulk email send failed');
        }

        // Patch updated leads immediately if returned
        const updatedMap = new Map<string, any>();
        if (Array.isArray(data.results)) {
          for (const r of data.results) {
            if (!firstError && r?.status === 'failed' && r?.reason) {
              firstError = String(r.reason);
            }
            if (r?.lead && r.lead.id !== undefined) {
              updatedMap.set(String(r.lead.id), r.lead);
            }
          }
        }
        if (updatedMap.size > 0) {
          const patch = (list: BusinessItem[]) => list.map(l => {
            const hit = updatedMap.get(String(l.id));
            return hit ? { ...l, ...hit } : l;
          });
          setLeads(prev => patch(prev));
          setSearchResult(prev => prev ? { ...prev, businesses: patch(prev.businesses) } : null);
        }

        completed += chunk.length;
        sentCount += Number(data.sentCount || 0);
        skippedCount += Number(data.skippedCount || 0);
        failedCount += Number(data.failedCount || 0);

        setBulkEmailState({
          active: true,
          label: options?.label || (options?.dryRun ? 'Previewing bulk email' : 'Sending emails via SMTP'),
          total: targets.length,
          completed: Math.min(completed, targets.length),
          sentCount,
          skippedCount,
          failedCount,
          currentBusiness: targets[i + CHUNK_SIZE]?.business_name || chunk[chunk.length - 1]?.business_name || ''
        });
      }

      const wasCancelled = bulkEmailCancelledRef.current;
      setBulkEmailState(null);
      await fetchQuarryLeads();
      return {
        total: targets.length,
        sentCount,
        skippedCount,
        failedCount,
        cancelled: wasCancelled,
        firstError: firstError || undefined
      };
    } catch (err: any) {
      setBulkEmailState(null);
      await fetchQuarryLeads();
      return {
        total: targets.length,
        sentCount,
        skippedCount,
        failedCount,
        error: err?.message || 'Bulk email send failed'
      };
    }
  }, [fetchQuarryLeads]);

  const syncPreviewOpens = useCallback(async (silent = false) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (notionApiKey.trim()) headers['x-notion-key'] = notionApiKey.trim();

      const res = await fetch('/api/notion/sync-opens', { method: 'POST', headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (!silent) toast.error(data.error || 'Could not refresh preview opens');
        return { synced: false, updatedCount: 0, hotCount: 0, error: data.error };
      }

      if (Array.isArray(data.updates) && data.updates.length > 0) {
        const byBid = new Map<string, any>();
        const byPageId = new Map<string, any>();
        for (const u of data.updates) {
          if (u.businessId) byBid.set(u.businessId, u);
          if (u.notionPageId) byPageId.set(u.notionPageId, u);
        }

        const patchOpens = (list: BusinessItem[]) => list.map(item => {
          const hit = (item.business_id && byBid.get(item.business_id))
            || (item.notion_page_id && byPageId.get(item.notion_page_id));
          if (!hit) return item;
          return {
            ...item,
            preview_opens: hit.previewOpens,
            last_opened_at: hit.lastOpenedAt || item.last_opened_at
          };
        });

        setSearchResult(prev => prev ? { ...prev, businesses: patchOpens(prev.businesses) } : null);
        setLeads(prev => patchOpens(prev));
      }

      if (!silent) {
        if (!data.configured) {
          toast.info('Connect Notion in Settings to track client preview opens.');
        } else if (data.updatedCount > 0) {
          toast.success(`${data.updatedCount} prospect(s) opened their preview (${data.hotCount} hot)`);
        } else {
          toast.info('No preview opens recorded yet.');
        }
      }

      return {
        synced: Boolean(data.synced),
        updatedCount: data.updatedCount || 0,
        hotCount: data.hotCount || 0
      };
    } catch (err: any) {
      if (!silent) toast.error(err?.message || 'Failed to refresh preview opens');
      return { synced: false, updatedCount: 0, hotCount: 0, error: err?.message };
    }
  }, [notionApiKey]);

  const closeResearchModal = useCallback(() => {
    setResearchState(prev => (prev && prev.status === 'running' ? { ...prev, isOpen: false } : null));
  }, []);

  const cancelResearchJob = useCallback(async () => {
    const jobId = researchState?.jobId;
    if (!jobId) return;
    try {
      await fetch(`/api/osint/cancel/${encodeURIComponent(jobId)}`, { method: 'POST' });
      setResearchState(prev => (prev ? { ...prev, status: 'cancelled' } : null));
      toast.info('Business details search stopped.');
    } catch {}
  }, [researchState?.jobId]);

  const osintLead = useCallback(async (business: BusinessItem, force = false) => {
    setIsOsinting(true);
    const startMs = Date.now();
    setResearchState({
      isOpen: true,
      mode: 'single',
      jobId: null,
      status: 'running',
      total: 1,
      processed: 0,
      activeThreads: 1,
      elapsedSeconds: 0,
      hasWebsiteCount: 0,
      noWebsiteCount: 0,
      emailsFoundCount: 0,
      failedCount: 0,
      items: [{
        leadId: business.id,
        businessName: business.business_name,
        city: business.city || '',
        status: 'running',
        currentStep: 'Checking website & finding contact info...'
      }]
    });

    // Live elapsed timer for single-business research
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startMs) / 1000);
      setResearchState(prev => {
        if (!prev || prev.status !== 'running') return prev;
        const step = elapsed < 4
          ? 'Checking website & domain...'
          : elapsed < 9
            ? 'Searching emails & social profiles...'
            : 'Verifying contact details...';
        return {
          ...prev,
          elapsedSeconds: elapsed,
          items: prev.items.map(it => ({ ...it, currentStep: step }))
        };
      });
    }, 1000);

    try {
      const res = await fetch(`/api/osint/${encodeURIComponent(String(business.id))}${force ? '?force=true' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force, businessName: business.business_name })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || `Search failed (HTTP ${res.status})`);
      }

      const updated = data.lead || {};
      const contact = data.contact || {};
      const foundEmail = contact.email || (Array.isArray(data.contacts?.emails) && data.contacts.emails[0]) || updated.email || business.email;
      const foundWebsite = updated.website !== undefined ? updated.website : business.website;
      const foundPhone = contact.phone || updated.phone || business.phone;
      const hasNoWeb = updated.has_no_website !== undefined
        ? (updated.has_no_website === 1 || updated.has_no_website === true)
        : !foundWebsite;
      const socialCount = [updated.facebook_url, updated.instagram_url, ...(Array.isArray(data.contacts?.socials) ? data.contacts.socials : [])].filter(Boolean).length;

      const patch = (item: BusinessItem): BusinessItem => {
        if (String(item.id) !== String(business.id)) return item;
        return enrichBusinessDetails({
          ...item,
          email: foundEmail || undefined,
          phone: foundPhone || undefined,
          website: foundWebsite || null,
          has_no_website: hasNoWeb,
          website_status: updated.website_status || (hasNoWeb ? 'no_website' : 'active'),
          city: updated.city || item.city,
          address: updated.address || item.address
        });
      };

      setSearchResult(prev => prev ? { ...prev, businesses: prev.businesses.map(patch) } : null);
      setLeads(prev => prev.map(patch));

      setResearchState({
        isOpen: true,
        mode: 'single',
        jobId: null,
        status: 'completed',
        total: 1,
        processed: 1,
        activeThreads: 0,
        elapsedSeconds: Math.floor((Date.now() - startMs) / 1000),
        hasWebsiteCount: hasNoWeb ? 0 : 1,
        noWebsiteCount: hasNoWeb ? 1 : 0,
        emailsFoundCount: foundEmail ? 1 : 0,
        failedCount: 0,
        items: [{
          leadId: business.id,
          businessName: business.business_name,
          city: updated.city || business.city || '',
          status: 'done',
          currentStep: 'Done',
          decision: hasNoWeb ? 'no_website' : 'has_website',
          verifiedWebsite: foundWebsite || null,
          email: foundEmail || null,
          phone: foundPhone || null,
          socialCount
        }]
      });

      return { success: true, email: foundEmail || null, website: foundWebsite || null };
    } catch (err: any) {
      const msg = err?.message || 'Could not find business details';
      setResearchState(prev => prev ? {
        ...prev,
        status: 'error',
        activeThreads: 0,
        failedCount: 1,
        error: msg,
        items: prev.items.map(it => ({ ...it, status: 'failed', currentStep: 'Failed', error: msg }))
      } : null);
      toast.error(msg);
      return { success: false, error: msg };
    } finally {
      clearInterval(timer);
      setIsOsinting(false);
    }
  }, []);

  const runBatchOsint = useCallback(async (leadIds: Array<string | number>, forceRefresh = false, mode: 'fast' | 'deep' | 'full' = 'full') => {
    if (!leadIds || leadIds.length === 0) {
      toast.error('Select at least one business first.');
      return;
    }
    setIsOsinting(true);
    const startMs = Date.now();
    const currentList = searchResult?.businesses || leads;
    const initialItems: ResearchItemProgress[] = leadIds.map(id => {
      const hit = currentList.find(b => String(b.id) === String(id));
      return {
        leadId: id,
        businessName: hit?.business_name || `Business #${id}`,
        city: hit?.city || '',
        status: 'queued',
        currentStep: 'Waiting in queue...'
      };
    });

    setResearchState({
      isOpen: true,
      mode: 'batch',
      jobId: null,
      leadIds,
      status: 'running',
      total: leadIds.length,
      processed: 0,
      activeThreads: 1,
      elapsedSeconds: 0,
      hasWebsiteCount: 0,
      noWebsiteCount: 0,
      emailsFoundCount: 0,
      failedCount: 0,
      items: initialItems
    });

    try {
      const businessNames = initialItems
        .map(it => it.businessName)
        .filter(n => n && !n.startsWith('Business #'));
      const res = await fetch('/api/osint/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadIds, businessNames, forceRefresh, mode })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        throw new Error(data.error || `Search failed (HTTP ${res.status})`);
      }

      const jobId = data.jobId || null;
      setResearchState(prev => (prev ? { ...prev, jobId } : null));

      const formatStep = (step?: string, itemStatus?: string, err?: string | null) => {
        if (itemStatus === 'done') return 'Verification complete';
        if (itemStatus === 'uncertain') return 'Could not confirm website';
        if (itemStatus === 'failed') {
          if (err && /timed out/i.test(err)) return 'Timed out (retry after scan)';
          return 'Could not verify';
        }
        switch (step) {
          case 'queued': return 'Waiting in queue...';
          case 'finding_profiles': return 'Searching Google & socials...';
          case 'scanning_bio': return 'Scanning profiles for links...';
          case 'verifying_site': return 'Checking website...';
          case 'enriching_contacts': return 'Finding email & phone...';
          case 'done': return 'Verification complete';
          case 'failed': return 'Could not verify';
          default: return step || 'Checking...';
        }
      };

      let finalServerStatus: string = 'running';
      let lastProcessed = 0;
      let lastTotal = leadIds.length;
      if (jobId) {
        const maxAttempts = Math.max(1200, leadIds.length * 45);
        let consecutiveFailures = 0;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          await new Promise(r => setTimeout(r, 1200));
          let tRes: Response;
          try {
            tRes = await fetch(`/api/osint/telemetry/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
          } catch {
            consecutiveFailures++;
            if (consecutiveFailures >= 15) {
              finalServerStatus = 'disconnected';
              break;
            }
            continue;
          }
          if (!tRes.ok) {
            consecutiveFailures++;
            // Only give up immediately if the server explicitly says 404 (job gone after restart)
            if (tRes.status === 404 || consecutiveFailures >= 15) {
              finalServerStatus = tRes.status === 404 ? 'lost' : 'disconnected';
              break;
            }
            continue;
          }
          consecutiveFailures = 0;
          const tData = await tRes.json().catch(() => null);
          if (!tData) continue;

          const rawItems = Array.isArray(tData.items) ? tData.items : [];
          let emailsFound = 0;
          const mappedItems: ResearchItemProgress[] = rawItems.map((it: any) => {
            const em =
              it.contacts?.primary_email ||
              it.contacts?.email ||
              (Array.isArray(it.contacts?.emails) ? it.contacts.emails[0] : null) ||
              null;
            if (em) emailsFound++;
            const st = it.status || 'queued';
            return {
              leadId: it.leadId,
              businessName: it.businessName,
              city: it.city || '',
              status: st,
              currentStep: formatStep(it.currentStep, st, it.error),
              decision: it.decision || null,
              verifiedWebsite: it.verifiedWebsite || null,
              email: em,
              phone: it.contacts?.phone || null,
              socialCount: Array.isArray(it.socialProfiles) ? it.socialProfiles.length : 0,
              error: it.error || null
            };
          });

          lastProcessed = tData.processed || 0;
          lastTotal = tData.total || leadIds.length;
          finalServerStatus = tData.status || 'running';

          setResearchState(prev => ({
            isOpen: prev ? prev.isOpen : true,
            mode: 'batch',
            jobId,
            leadIds,
            status: tData.status || 'running',
            total: lastTotal,
            processed: lastProcessed,
            activeThreads: tData.activeThreads || 0,
            elapsedSeconds: tData.elapsedSeconds ?? Math.floor((Date.now() - startMs) / 1000),
            hasWebsiteCount: tData.hasWebsiteCount || 0,
            noWebsiteCount: tData.noWebsiteCount || 0,
            emailsFoundCount: Math.max(tData.emailsFoundCount || 0, emailsFound),
            failedCount: tData.failedCount || 0,
            items: mappedItems.length > 0 ? mappedItems : (prev?.items || initialItems)
          }));

          if (finalServerStatus === 'completed' || finalServerStatus === 'cancelled' || finalServerStatus === 'error') {
            break;
          }
        }
      }

      await fetchQuarryLeads();
      await refreshCampaigns();
      const dbRes = await fetch('/api/leads?limit=5000');
      if (dbRes.ok) {
        const dbData = await dbRes.json();
        const byId = new Map<string, any>();
        for (const l of (dbData.leads || [])) byId.set(String(l.id), l);
        setSearchResult(prev => {
          if (!prev) return null;
          return {
            ...prev,
            businesses: prev.businesses.map(b => {
              const hit = byId.get(String(b.id));
              return hit ? mapDbLead(hit, b.category) : b;
            })
          };
        });
      }

      if (finalServerStatus === 'completed' || lastProcessed >= lastTotal) {
        setResearchState(prev => (prev && prev.status === 'running' ? { ...prev, status: 'completed', activeThreads: 0 } : prev));
      } else if (finalServerStatus === 'disconnected' || finalServerStatus === 'lost') {
        const disconnectMsg = finalServerStatus === 'lost'
          ? 'Backend restarted during verification - saved results are kept.'
          : 'Live progress polling lost connection (backend batch is still running & saving in background).';
        setResearchState(prev => (prev ? {
          ...prev,
          status: 'error',
          activeThreads: 0,
          error: disconnectMsg,
          items: prev.items.map(it => (it.status === 'running' ? { ...it, status: 'queued', currentStep: 'Running in background...' } : it))
        } : prev));
        toast.warning(disconnectMsg);
      }
    } catch (err: any) {
      const msg = err?.message || 'Could not complete business details search';
      setResearchState(prev => (prev ? { ...prev, status: 'error', activeThreads: 0, error: msg } : null));
      toast.error(msg);
    } finally {
      setIsOsinting(false);
    }
  }, [fetchQuarryLeads, mapDbLead, searchResult, leads]);

  // Update strategy notes
  const updateStrategyNotes = useCallback((notes: string) => {
    setTargetSpace(prev => ({ ...prev, strategyNotes: notes }));
  }, []);

  // Toggle checklist item
  const toggleChecklistItem = useCallback((id: string) => {
    setTargetSpace(prev => ({
      ...prev,
      checklist: prev.checklist.map(item => item.id === id ? { ...item, completed: !item.completed } : item)
    }));
  }, []);

  // Add checklist item
  const addChecklistItem = useCallback((text: string) => {
    if (!text.trim()) return;
    setTargetSpace(prev => ({
      ...prev,
      checklist: [...prev.checklist, { id: Date.now().toString(), text, completed: false }]
    }));
  }, []);

  // Log outreach event
  const logOutreachEvent = useCallback((
    leadId: string | number,
    event: {
      channel: 'whatsapp' | 'email' | 'phone' | 'instagram' | 'facebook' | 'linkedin';
      notes: string;
      adminEmail?: string;
      touchStep?: number;
      followUpDays?: number;
    }
  ) => {
    const normalizedChannel: 'whatsapp' | 'email' | 'phone' =
      event.channel === 'email' ? 'email' : event.channel === 'phone' ? 'phone' : 'whatsapp';
    const nowIso = new Date().toISOString();
    const newEntry = {
      id: `outreach-${Date.now()}`,
      channel: normalizedChannel,
      date: nowIso.split('T')[0],
      notes: event.notes,
      admin_email_used: event.adminEmail
    };

    const nextStatus = (curr?: string) => (curr === 'replied' || curr === 'won' ? curr : 'messaged');

    const computeNextState = (b: BusinessItem): BusinessItem => {
      const currTouch = (b.status === 'new' && !b.contacted_at) ? 0 : Math.max(0, Number(b.sequence_step) || 0);
      const nextTouch = event.touchStep && event.touchStep > 0
        ? Math.max(currTouch, event.touchStep)
        : Math.min(4, currTouch + 1);
      const stage = nextStatus(b.status);
      let nextFollowUp: string | null = null;
      if (stage === 'messaged' && nextTouch < 3) {
        const days = event.followUpDays || (nextTouch === 1 ? 3 : 4);
        const d = new Date();
        d.setDate(d.getDate() + days);
        nextFollowUp = d.toISOString().split('T')[0];
      }
      return {
        ...b,
        status: stage,
        sequence_step: nextTouch,
        contacted_at: nowIso,
        last_sequence_sent_at: nowIso,
        follow_up_at: nextFollowUp,
        last_contact_channel: event.channel,
        outreach_history: [newEntry, ...(b.outreach_history || [])]
      };
    };

    setSearchResult(prev => {
      if (!prev) return null;
      return {
        ...prev,
        businesses: prev.businesses.map(b => (String(b.id) === String(leadId) ? computeNextState(b) : b))
      };
    });

    setLeads(prev => prev.map(l => (String(l.id) === String(leadId) ? computeNextState(l) : l)));

    // Persist permanently to SQLite + schedule next follow-up + refresh campaign stats
    if (/^\d+$/.test(String(leadId))) {
      fetch(`/api/leads/${encodeURIComponent(String(leadId))}/contacted`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: event.channel,
          note: event.notes,
          days: event.followUpDays || (event.touchStep === 2 ? 4 : 3),
          touchStep: event.touchStep
        })
      })
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (data?.lead) {
            const mapped = mapDbLead(data.lead);
            setLeads(prev => prev.map(l => (String(l.id) === String(leadId) ? { ...l, ...mapped } : l)));
            setSearchResult(prev => prev ? {
              ...prev,
              businesses: prev.businesses.map(b => (String(b.id) === String(leadId) ? { ...b, ...mapped } : b))
            } : null);
          }
          refreshCampaigns();
        })
        .catch(() => {});
    }
  }, [refreshCampaigns, mapDbLead]);

  const updateLeadStage = useCallback(async (
    id: string | number,
    status: 'new' | 'messaged' | 'replied' | 'negotiating' | 'won' | 'lost',
    dealValue?: number | null
  ): Promise<boolean> => {
    const prevLead = leads.find(l => String(l.id) === String(id))
      || searchResult?.businesses.find(b => String(b.id) === String(id));
    const clearsFollowUp = status === 'replied' || status === 'won' || status === 'lost';
    const applyPatch = (list: BusinessItem[]) =>
      list.map(b =>
        String(b.id) === String(id)
          ? {
              ...b,
              status,
              deal_value: dealValue !== undefined && dealValue !== null ? dealValue : b.deal_value,
              follow_up_at: clearsFollowUp ? null : b.follow_up_at
            }
          : b
      );

    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));

    try {
      const payload: Record<string, any> = { status };
      if (dealValue !== undefined && dealValue !== null) payload.deal_value = dealValue;
      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}/stage`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Stage update failed');
      const labels: Record<string, string> = {
        won: 'Marked as Won Client',
        replied: 'Marked as Replied',
        negotiating: 'Moved to Negotiating',
        lost: 'Marked as Lost',
        messaged: 'Marked as Contacted',
        new: 'Reset to New'
      };
      const prevStatus = (prevLead?.status || 'messaged') as 'new' | 'messaged' | 'replied' | 'negotiating' | 'won' | 'lost';
      if (status === 'lost' && prevLead && prevStatus !== 'lost') {
        toast.success(labels[status], {
          action: {
            label: 'Undo',
            onClick: () => { void updateLeadStage(id, prevStatus); }
          }
        });
      } else {
        toast.success(labels[status] || `Stage updated to ${status}`);
      }
      refreshCampaigns();
      return true;
    } catch {
      toast.error('Could not update lead stage');
      return false;
    }
  }, [leads, searchResult, refreshCampaigns]);

  const restoreFollowUpDate = useCallback(async (id: string | number, followUpDate: string) => {
    const applyPatch = (list: BusinessItem[]) =>
      list.map(b => (String(b.id) === String(id) ? { ...b, follow_up_at: followUpDate } : b));
    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}/schedule-followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUpDate })
      });
      if (!res.ok) throw new Error('Restore failed');
      toast.info('Restored previous follow-up date');
      refreshCampaigns();
    } catch {
      toast.error('Could not restore follow-up date');
    }
  }, [refreshCampaigns]);

  const snoozeFollowUp = useCallback(async (
    id: string | number,
    days: number,
    note?: string
  ): Promise<boolean> => {
    const prevDate = (leads.find(l => String(l.id) === String(id))
      || searchResult?.businesses.find(b => String(b.id) === String(id)))?.follow_up_at || null;
    const followUpDate = addDaysIsoDate(days);
    const applyPatch = (list: BusinessItem[]) =>
      list.map(b => (String(b.id) === String(id) ? { ...b, follow_up_at: followUpDate } : b));
    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}/schedule-followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followUpDate, note })
      });
      if (!res.ok) throw new Error('Failed to reschedule follow-up');
      const data = await res.json().catch(() => ({}));
      if (data?.lead) {
        const syncPatch = (list: BusinessItem[]) => list.map(b => (String(b.id) === String(id) ? { ...b, ...data.lead } : b));
        setLeads(syncPatch);
        setSearchResult(prev => (prev ? { ...prev, businesses: syncPatch(prev.businesses) } : null));
      }
      toast.success(
        `Snoozed follow-up (+${days}d)`,
        prevDate ? { action: { label: 'Undo', onClick: () => { void restoreFollowUpDate(id, prevDate); } } } : undefined
      );
      refreshCampaigns();
      return true;
    } catch {
      toast.error('Could not snooze follow-up');
      return false;
    }
  }, [leads, searchResult, restoreFollowUpDate, refreshCampaigns]);

  const clearLeadFollowUp = useCallback(async (id: string | number): Promise<boolean> => {
    const prevDate = (leads.find(l => String(l.id) === String(id))
      || searchResult?.businesses.find(b => String(b.id) === String(id)))?.follow_up_at || null;
    const applyPatch = (list: BusinessItem[]) =>
      list.map(b => (String(b.id) === String(id) ? { ...b, follow_up_at: null } : b));
    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}/clear-followup`, { method: 'POST' });
      if (!res.ok) throw new Error('Failed to clear follow-up');
      toast.success(
        'Follow-up sequence completed',
        prevDate ? { action: { label: 'Undo', onClick: () => { void restoreFollowUpDate(id, prevDate); } } } : undefined
      );
      refreshCampaigns();
      return true;
    } catch {
      toast.error('Could not clear follow-up');
      return false;
    }
  }, [leads, searchResult, restoreFollowUpDate, refreshCampaigns]);

  const deleteSearchHistoryItem = useCallback((item: string) => {
    setSearchHistory(prev => {
      const next = prev.filter(h => h !== item);
      try { localStorage.setItem('quarry_scan_history', JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    try { localStorage.removeItem('quarry_scan_history'); } catch {}
  }, []);

  const toggleInterested = useCallback(async (id: string | number, nextValue?: boolean) => {
    const existing = leads.find(l => String(l.id) === String(id))
      || searchResult?.businesses.find(b => String(b.id) === String(id));
    const targetVal = nextValue !== undefined ? Boolean(nextValue) : !Boolean(existing?.is_interested);

    const applyPatch = (list: BusinessItem[]) =>
      list.map(b => (String(b.id) === String(id) ? { ...b, is_interested: targetVal } : b));

    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));

    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_interested: targetVal ? 1 : 0 }),
      });
      if (!res.ok) throw new Error('Failed to update starred status');
      toast.success(targetVal ? 'Starred for research' : 'Removed from Starred');
    } catch {
      const rollback = (list: BusinessItem[]) =>
        list.map(b => (String(b.id) === String(id) ? { ...b, is_interested: !targetVal } : b));
      setLeads(rollback);
      setSearchResult(prev => (prev ? { ...prev, businesses: rollback(prev.businesses) } : null));
      toast.error('Could not update starred status');
    }
  }, [leads, searchResult]);

  const bulkSetInterested = useCallback(async (ids: Array<string | number>, nextValue: boolean) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids.map(String));
    const applyPatch = (list: BusinessItem[]) =>
      list.map(b => (idSet.has(String(b.id)) ? { ...b, is_interested: nextValue } : b));

    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));

    try {
      const res = await fetch('/api/leads/batch-interested', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, is_interested: nextValue }),
      });
      if (!res.ok) throw new Error('Batch update failed');
      toast.success(nextValue ? `Starred ${ids.length} leads` : `Unstarred ${ids.length} leads`);
    } catch {
      toast.error('Failed to update starred leads');
    }
  }, []);

  const toggleLeadFlag = useCallback(async (id: string | number, flagId: DispositionId): Promise<boolean> => {
    const existing = leads.find(l => String(l.id) === String(id))
      || searchResult?.businesses.find(b => String(b.id) === String(id));
    const currentTags = parseTags(existing?.tags);
    const isRemoving = currentTags.includes(flagId);
    const nextTags = isRemoving
      ? currentTags.filter(t => t !== flagId)
      : [...currentTags, flagId];

    const def = DISPOSITION_MAP[flagId];
    const nextStatus = (!isRemoving && def?.isTerminal) ? 'lost' : existing?.status;
    const nextOptedOut = flagId === 'do_not_contact' ? !isRemoving : Boolean(existing?.opted_out);

    const applyPatch = (list: BusinessItem[]) =>
      list.map(b =>
        String(b.id) === String(id)
          ? { ...b, tags: nextTags, status: nextStatus || b.status, opted_out: nextOptedOut }
          : b
      );

    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));

    try {
      const payload: Record<string, any> = { tags: nextTags };
      if (!isRemoving && def?.isTerminal) payload.status = 'lost';
      if (flagId === 'do_not_contact') payload.opted_out = isRemoving ? 0 : 1;

      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Failed to save flag');
      const label = def?.label || flagId;
      toast.success(isRemoving ? `Removed "${label}"` : `Marked as "${label}"`);
      return !isRemoving;
    } catch {
      const rollback = (list: BusinessItem[]) =>
        list.map(b =>
          String(b.id) === String(id)
            ? { ...b, tags: currentTags, status: existing?.status || b.status, opted_out: existing?.opted_out }
            : b
        );
      setLeads(rollback);
      setSearchResult(prev => (prev ? { ...prev, businesses: rollback(prev.businesses) } : null));
      toast.error('Could not save lead flag');
      return false;
    }
  }, [leads, searchResult]);

  const updateLeadNotes = useCallback(async (id: string | number, notes: string) => {
    const applyPatch = (list: BusinessItem[]) =>
      list.map(b => (String(b.id) === String(id) ? { ...b, notes } : b));
    setLeads(applyPatch);
    setSearchResult(prev => (prev ? { ...prev, businesses: applyPatch(prev.businesses) } : null));

    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(String(id))}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes }),
      });
      if (!res.ok) throw new Error('Failed to save notes');
      toast.success('Research notes saved');
    } catch {
      toast.error('Could not save research notes');
    }
  }, []);

  const selectedBusiness = searchResult?.businesses.find(b => b.id === selectedId) || null;

  return (
    <QuarryContext.Provider
      value={{
        activeWorkspace,
        setActiveWorkspace,
        regionInput,
        setRegionInput,
        category,
        setCategory,
        radiusKm,
        setRadiusKm,
        scanLimit,
        setScanLimit,
        wholeCityMode,
        setWholeCityMode,
        searchHistory,
        deleteSearchHistoryItem,
        clearSearchHistory,
        searchResult,
        selectedId,
        selectedBusiness,
        reviewedIds,
        targetSpace,
        filterChip,
        setFilterChip,
        filterQuery,
        setFilterQuery,
        isScanning,
        scanProgress,
        cancelScan,
        runScan,
        loadSavedForSearch,
        selectBusiness,
        toggleReviewed,
        toggleInterested,
        bulkSetInterested,
        toggleLeadFlag,
        updateLeadNotes,
        scanAdjacentSector,
        lookupProfile,
        pushToLeads,
        updateStrategyNotes,
        toggleChecklistItem,
        addChecklistItem,
        logOutreachEvent,
        updateLeadStage,
        snoozeFollowUp,
        clearLeadFollowUp,
        leads,
        leadsGroupBy,
        setLeadsGroupBy,
        leadsStatusFilter,
        setLeadsStatusFilter,
        leadsSearchQuery,
        setLeadsSearchQuery,
        isOutreachModalOpen,
        setIsOutreachModalOpen,
        isEmailSignatureModalOpen,
        setIsEmailSignatureModalOpen,
        isSettingsModalOpen,
        setIsSettingsModalOpen,
        outreachChannel,
        setOutreachChannel,
        theme,
        toggleTheme,
        notionApiKey,
        setNotionApiKey,
        previewBaseUrl,
        setPreviewBaseUrl,
        pushToNotion,
        fetchQuarryLeads,
        campaigns,
        refreshCampaigns,
        removeCampaignLeadsLocally,
        activeCampaignId,
        setActiveCampaignId,
        bulkSelectedIds,
        toggleBulkSelect,
        selectAllBulk,
        clearBulkSelection,
        isBulkOutreachModalOpen,
        setIsBulkOutreachModalOpen,
        bulkSyncPreviews,
        previewSyncState,
        cancelPreviewSync,
        bulkAuditWebsites,
        siteAuditState,
        cancelSiteAudit,
        bulkSendEmails,
        bulkEmailState,
        cancelBulkEmail,
        realtimeConnected,
        realtimeRevision,
        syncPreviewOpens,
        isOsinting,
        researchState,
        closeResearchModal,
        cancelResearchJob,
        osintLead,
        runBatchOsint
      }}
    >
      {children}
    </QuarryContext.Provider>
  );
}

export function useQuarry() {
  const context = useContext(QuarryContext);
  if (!context) {
    throw new Error('useQuarry must be used within an QuarryProvider');
  }
  return context;
}
