'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { useQuarry } from '@/context/QuarryContext';
import { BusinessItem } from '@/types/quarry';
import { BulkEmailLaunchModal } from './BulkEmailLaunchModal';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  DISPOSITIONS,
  DispositionId,
  getLeadDispositions,
  getDispositionStyle,
  hasFlag
} from '@/constants/dispositions';
import {
  getTouchCount,
  isFollowUpDue,
  getFollowUpInfo,
  getStageBadge,
  isClientLead,
  isRepliedLead,
  isLostLead
} from '@/constants/crmStatus';
import {
  getEmailDefectReason,
  getLeadBlockReason,
  hasValidPreviewUrl,
  isActionableDueFollowUp,
  isWeakWebsite,
  validateMessageDraft
} from '@/constants/sendGuards';
import { openWhatsAppChat, isQuarryCompanionInstalled } from '@/utils/whatsappLauncher';
import {
  WARMUP_TIERS,
  WarmupTier,
  WhatsAppSafetyState,
  loadWhatsAppSafetyState,
  saveWhatsAppSafetyState,
  recordWhatsAppColdSend,
  getCooldownRemainingSeconds,
  formatCooldown,
  buildSafeWhatsAppOpener,
  buildSafeWhatsAppLinkReply
} from '@/utils/whatsappSafeMode';
import {
  CloudUpload,
  Copy,
  Check,
  ExternalLink,
  Send,
  Mail,
  Loader2,
  ArrowRight,
  Star,
  RotateCcw,
  FileEdit,
  Search,
  Eye,
  Flag,
  ChevronDown,
  X,
  ShieldCheck,
  ShieldAlert,
  Shuffle,
  MessageSquare,
  Award,
  AlertTriangle,
  MoreHorizontal
} from 'lucide-react';

const CHANNELS = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'email', label: 'Email' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'linkedin', label: 'LinkedIn' }
] as const;

type ChannelId = typeof CHANNELS[number]['id'];

interface OutreachScreenProps {
  onInspect?: (lead: BusinessItem) => void;
  onEditTemplates?: () => void;
  mode?: 'outreach' | 'followups';
  filterPreset?: {
    filter: 'all' | 'ready' | 'due' | 'replied';
    leadId?: string | number;
    channel?: string;
    campaignId?: string | number | null;
    followUpDate?: string | null;
    seq: number;
  } | null;
}

export function OutreachScreen({ onInspect, onEditTemplates, mode = 'outreach', filterPreset }: OutreachScreenProps) {
  const isFollowUpsMode = mode === 'followups';
  const {
    searchResult,
    leads,
    campaigns,
    activeCampaignId,
    bulkSelectedIds,
    bulkSyncPreviews,
    previewSyncState,
    bulkSendEmails,
    bulkEmailState,
    logOutreachEvent,
    toggleInterested,
    toggleLeadFlag,
    updateLeadStage,
    snoozeFollowUp,
    clearLeadFollowUp,
    osintLead,
    fetchQuarryLeads,
    realtimeConnected
  } = useQuarry();
  const autoAuditedIdsRef = useRef<Set<string>>(new Set());

  const [followupCampaignId, setFollowupCampaignId] = useState<string>('all');
  const [followupDateFilter, setFollowupDateFilter] = useState<string | null>(null);
  const [ignoreCampaignScope, setIgnoreCampaignScope] = useState(false);

  const todayIsoLocal = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  const getLeadPrimaryChannel = (b: any): ChannelId => {
    const ch = String(b?.last_contact_channel || '').toLowerCase();
    if (ch === 'whatsapp' || ch === 'email' || ch === 'instagram' || ch === 'facebook' || ch === 'linkedin') {
      return ch;
    }
    return b?.phone ? 'whatsapp' : (b?.email ? 'email' : 'whatsapp');
  };

  const isDueCandidate = (b: any) => {
    if (!followupDateFilter) return isActionableDueFollowUp(b);
    const raw = String(b?.follow_up_at || '').trim();
    const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    if (!match) return false;
    const key = match[1];
    if (followupDateFilter === 'overdue') {
      return key < todayIsoLocal && isActionableDueFollowUp(b);
    }
    if (key !== followupDateFilter) return false;
    return isActionableDueFollowUp({ ...b, follow_up_at: todayIsoLocal });
  };

  const allLeads = useMemo(() => {
    if (isFollowUpsMode) {
      return leads.filter(b => {
        if (!isDueCandidate(b)) return false;
        if (followupCampaignId !== 'all' && String(b.campaign_id ?? '') !== followupCampaignId) return false;
        return true;
      });
    }
    if (bulkSelectedIds.size > 0) {
      const merged = [...(searchResult?.businesses || []), ...leads];
      const seen = new Set<string>();
      return merged.filter(b => {
        const key = String(b.id);
        if (!bulkSelectedIds.has(b.id) || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (ignoreCampaignScope) {
      return leads;
    }
    if (searchResult?.businesses && searchResult.businesses.length > 0) {
      return searchResult.businesses;
    }
    if (activeCampaignId) {
      return leads.filter(l => Number(l.campaign_id) === Number(activeCampaignId));
    }
    return leads;
  }, [isFollowUpsMode, followupCampaignId, followupDateFilter, todayIsoLocal, ignoreCampaignScope, searchResult, leads, activeCampaignId, bulkSelectedIds]);

  const baseQueueLeads = allLeads;

  const campaignNameMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const c of campaigns) m.set(Number(c.id), c.name);
    return m;
  }, [campaigns]);

  const followupCampaignOptions = useMemo(() => {
    if (!isFollowUpsMode) return [];
    const counts = new Map<string, number>();
    for (const l of leads) {
      if (!isDueCandidate(l)) continue;
      const cid = String(l.campaign_id ?? '');
      if (cid) counts.set(cid, (counts.get(cid) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([id, cnt]) => ({ id, name: campaignNameMap.get(Number(id)) || `Campaign #${id}`, count: cnt }))
      .sort((a, b) => b.count - a.count);
  }, [isFollowUpsMode, leads, campaignNameMap]);

  const channelDueCounts = useMemo(() => {
    const counts: Record<ChannelId, number> = { whatsapp: 0, email: 0, instagram: 0, facebook: 0, linkedin: 0 };
    if (!isFollowUpsMode) return counts;
    for (const b of baseQueueLeads) {
      counts[getLeadPrimaryChannel(b)] += 1;
    }
    return counts;
  }, [isFollowUpsMode, baseQueueLeads]);

  const isWaFallback = (b: any) =>
    hasFlag(b?.tags, 'not_on_whatsapp') || hasFlag(b?.tags, 'wrong_number');

  const hasChannelContact = (b: any, ch: ChannelId) => {
    const sp = (b?.social_profiles && typeof b.social_profiles === 'object' ? b.social_profiles : {}) as Record<string, any>;
    if (ch === 'whatsapp') return Boolean(b?.phone);
    if (ch === 'email') return Boolean(b?.email);
    if (ch === 'instagram') return Boolean(b?.instagram_url || sp.instagram);
    if (ch === 'facebook') return Boolean(b?.facebook_url || sp.facebook);
    if (ch === 'linkedin') return Boolean(sp.linkedin);
    return true;
  };

  const [crossChannelMode, setCrossChannelMode] = useState<'all' | 'exclusive'>(() => {
    if (typeof window === 'undefined') return 'all';
    const saved = window.localStorage.getItem('quarry_cross_channel_mode');
    return saved === 'exclusive' ? 'exclusive' : 'all';
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('quarry_cross_channel_mode', crossChannelMode);
    }
  }, [crossChannelMode]);

  const SHORT_CHANNEL_LABEL: Record<ChannelId, string> = {
    whatsapp: 'WA',
    email: 'Email',
    instagram: 'IG',
    facebook: 'FB',
    linkedin: 'LI',
  };

  // Returns the short label of another channel this lead was already reached on, or null.
  // Never blocks Not-on-WA leads from appearing on socials unless actually reached on another channel.
  const getOtherContactedChannel = (b: any, activeCh: ChannelId): string | null => {
    if (!b?.contacted_at && getTouchCount(b) <= 0) return null;
    const lastCh = String(b?.last_contact_channel || '').toLowerCase() as ChannelId;
    if (!CHANNELS.some(c => c.id === lastCh)) return null;
    if (lastCh === activeCh) return null;
    return SHORT_CHANNEL_LABEL[lastCh];
  };

  const channelContactCounts = useMemo(() => {
    const counts: Record<ChannelId, number> = { whatsapp: 0, email: 0, instagram: 0, facebook: 0, linkedin: 0 };
    for (const b of baseQueueLeads) {
      for (const ch of CHANNELS) {
        if (!hasChannelContact(b, ch.id)) continue;
        if (crossChannelMode === 'exclusive' && getOtherContactedChannel(b, ch.id)) continue;
        counts[ch.id] += 1;
      }
    }
    return counts;
  }, [baseQueueLeads, crossChannelMode]);

  const isChannelBlockedByFlag = (b: any, ch: ChannelId) => {
    if (b?.opted_out || hasFlag(b?.tags, 'do_not_contact') || hasFlag(b?.tags, 'not_interested')) {
      return true;
    }
    if (ch === 'whatsapp' && (hasFlag(b?.tags, 'not_on_whatsapp') || hasFlag(b?.tags, 'wrong_number'))) {
      return true;
    }
    if (ch === 'email' && hasFlag(b?.tags, 'email_bounced')) {
      return true;
    }
    if ((ch === 'instagram' || ch === 'facebook' || ch === 'linkedin') && hasFlag(b?.tags, 'dm_closed')) {
      return true;
    }
    return false;
  };

  const isChannelReady = (b: any, ch: ChannelId) =>
    hasChannelContact(b, ch) &&
    !isChannelBlockedByFlag(b, ch) &&
    !isClientLead(b) &&
    !isLostLead(b);

  const [channel, setChannel] = useState<ChannelId>('whatsapp');
  const [queueFilter, setQueueFilter] = useState<
    | 'all'
    | 'due'
    | 'ready'
    | 'replied'
    | 'opened'
    | 'has_email'
    | 'no_website'
    | 'weak_site'
    | 'has_website'
    | 'preview_live'
    | 'starred'
    | 'not_sent'
    | 'needs_sync'
    | 'flagged'
    | 'not_on_wa'
  >('all');
  const [showMissingSocial, setShowMissingSocial] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const moreFiltersRef = useRef<HTMLDivElement>(null);
  const [moreChannelsOpen, setMoreChannelsOpen] = useState(false);
  const moreChannelsRef = useRef<HTMLDivElement>(null);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const [queueSearch, setQueueSearch] = useState('');
  const [selectedEmailIds, setSelectedEmailIds] = useState<Set<string | number>>(new Set());
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [pendingLeadId, setPendingLeadId] = useState<string | number | null>(null);

  useEffect(() => {
    if (!filterPreset) return;
    setQueueFilter(filterPreset.filter);
    if (isFollowUpsMode) {
      if (filterPreset.campaignId !== undefined && filterPreset.campaignId !== null) {
        setFollowupCampaignId(String(filterPreset.campaignId));
      } else {
        setFollowupCampaignId('all');
      }
      setFollowupDateFilter(filterPreset.followUpDate ?? null);
    }
    if (filterPreset.channel && CHANNELS.some(c => c.id === filterPreset.channel)) {
      setChannel(filterPreset.channel as ChannelId);
    }
    if (filterPreset.leadId !== undefined && filterPreset.leadId !== null) {
      setQueueSearch('');
      setPendingLeadId(filterPreset.leadId);
    } else {
      setActiveIndex(0);
    }
  }, [filterPreset, isFollowUpsMode]);

  useEffect(() => {
    if (!moreFiltersOpen && !moreChannelsOpen && !actionsMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (moreFiltersOpen && moreFiltersRef.current && !moreFiltersRef.current.contains(e.target as Node)) {
        setMoreFiltersOpen(false);
      }
      if (moreChannelsOpen && moreChannelsRef.current && !moreChannelsRef.current.contains(e.target as Node)) {
        setMoreChannelsOpen(false);
      }
      if (actionsMenuOpen && actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setActionsMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreFiltersOpen(false);
        setMoreChannelsOpen(false);
        setActionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreFiltersOpen, moreChannelsOpen, actionsMenuOpen]);
  const [touchStep, setTouchStep] = useState<'initial' | 'send_link' | 'followup' | 'followup_3' | 'followup_4' | 'opened'>('initial');
  const [manualStepOverride, setManualStepOverride] = useState(false);
  const [tone, setTone] = useState<'elevator' | 'template' | 'short' | 'problem' | 'friendly'>('elevator');
  const [autoOpenOnApprove, setAutoOpenOnApprove] = useState(false);
  const [flagMenuOpen, setFlagMenuOpen] = useState(false);
  const flagMenuRef = useRef<HTMLDivElement>(null);
  const [variationOffset, setVariationOffset] = useState(0);
  const [waSafety, setWaSafety] = useState<WhatsAppSafetyState>({
    date: '',
    count: 0,
    lastSentAt: null,
    lastLeadId: null,
    tier: 'new',
    safeMode: true
  });
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    const loaded = loadWhatsAppSafetyState();
    setWaSafety(loaded);
    setCooldownSec(getCooldownRemainingSeconds(loaded));
  }, []);

  const isSocialTab = channel === 'instagram' || channel === 'facebook' || channel === 'linkedin';
  const isDmChannel = channel === 'whatsapp' || isSocialTab;

  useEffect(() => {
    if (!isSocialTab && queueFilter === 'not_on_wa') {
      setQueueFilter('all');
    }
    setShowMissingSocial(false);
  }, [isSocialTab, channel]);

  useEffect(() => {
    if (!isDmChannel && touchStep === 'send_link') {
      setTouchStep('initial');
    }
  }, [isDmChannel, touchStep]);

  useEffect(() => {
    const update = () => setCooldownSec(getCooldownRemainingSeconds(waSafety));
    update();
    if (!waSafety.lastSentAt) return;
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [waSafety]);

  const updateWaSafety = (patch: Partial<WhatsAppSafetyState>) => {
    setWaSafety(prev => {
      const next = { ...prev, ...patch };
      saveWhatsAppSafetyState(next);
      return next;
    });
  };

  const isNoWebsiteLead = (b: any) =>
    b.has_no_website === true || b.has_no_website === 1 || !b.website;

  const isWeakSiteLead = (b: any) => isWeakWebsite(b);

  const didAutoPickFollowupChannelRef = useRef(false);
  useEffect(() => {
    if (!isFollowUpsMode) {
      didAutoPickFollowupChannelRef.current = false;
      return;
    }
    if (didAutoPickFollowupChannelRef.current) return;
    if (channelDueCounts[channel] > 0) {
      didAutoPickFollowupChannelRef.current = true;
      return;
    }
    const firstNonEmpty = CHANNELS.find(c => channelDueCounts[c.id] > 0);
    if (firstNonEmpty) {
      didAutoPickFollowupChannelRef.current = true;
      if (firstNonEmpty.id !== channel) {
        setChannel(firstNonEmpty.id);
        setActiveIndex(0);
      }
    }
  }, [isFollowUpsMode, channelDueCounts, channel]);

  const queueLeads = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    const filtered = baseQueueLeads.filter(b => {
      if (isFollowUpsMode && getLeadPrimaryChannel(b) !== channel) return false;
      // On social tabs in Outreach mode, hide leads without a handle by default (Option A).
      if (!isFollowUpsMode && isSocialTab && !showMissingSocial && !hasChannelContact(b, channel)) return false;
      // Cross-channel exclusivity mode: hide leads already reached on a different channel.
      if (!isFollowUpsMode && crossChannelMode === 'exclusive' && getOtherContactedChannel(b, channel)) return false;
      if (q) {
        const hay = `${b.business_name || ''} ${b.city || ''} ${b.phone || ''} ${b.email || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (queueFilter === 'due' && !isFollowUpDue(b)) return false;
      if (queueFilter === 'ready' && !isChannelReady(b, channel)) return false;
      if (queueFilter === 'replied' && !isRepliedLead(b)) return false;
      if (queueFilter === 'opened' && (Number(b.preview_opens) || 0) <= 0) return false;
      if (queueFilter === 'has_email' && !Boolean(b.email)) return false;
      if (queueFilter === 'no_website' && !isNoWebsiteLead(b)) return false;
      if (queueFilter === 'has_website' && isNoWebsiteLead(b)) return false;
      if (queueFilter === 'weak_site' && !isWeakSiteLead(b)) return false;
      if (queueFilter === 'preview_live' && !Boolean(b.preview_url)) return false;
      if (queueFilter === 'starred' && !b.is_interested) return false;
      if (queueFilter === 'not_sent' && (getTouchCount(b) > 0 || isClientLead(b) || isRepliedLead(b) || isLostLead(b))) return false;
      if (queueFilter === 'needs_sync' && Boolean(b.preview_url)) return false;
      if (queueFilter === 'flagged' && getLeadDispositions(b.tags).length === 0 && !b.opted_out) return false;
      if (queueFilter === 'not_on_wa' && !isWaFallback(b)) return false;
      return true;
    });

    if (isFollowUpsMode) {
      // Highest buying intent first: Hot Preview Opens -> Most Overdue -> id ASC
      return [...filtered].sort((a, b) => {
        const openDiff = (Number(b.preview_opens) || 0) - (Number(a.preview_opens) || 0);
        if (openDiff !== 0) return openDiff;
        const aDue = String(a.follow_up_at || '9999-99-99').slice(0, 10);
        const bDue = String(b.follow_up_at || '9999-99-99').slice(0, 10);
        if (aDue !== bDue) return aDue.localeCompare(bDue);
        return Number(a.id) - Number(b.id);
      });
    }

    // Fixed, never-jumping checklist order (id ASC) so leads stay in their exact row
    // when approved/flagged AND keep the exact same order after closing and reopening Quarry.
    return [...filtered].sort((a, b) => {
      const idDiff = Number(a.id) - Number(b.id);
      if (Number.isFinite(idDiff) && idDiff !== 0) return idDiff;
      return String(a.id).localeCompare(String(b.id));
    });
  }, [isFollowUpsMode, baseQueueLeads, queueFilter, queueSearch, channel, isSocialTab, showMissingSocial, crossChannelMode]);

  const socialMissingCount = useMemo(
    () => (isSocialTab ? baseQueueLeads.filter(b => !hasChannelContact(b, channel)).length : 0),
    [isSocialTab, baseQueueLeads, channel]
  );

  const socialWaFallbackCount = useMemo(
    () => (isSocialTab ? baseQueueLeads.filter(b => hasChannelContact(b, channel) && isWaFallback(b)).length : 0),
    [isSocialTab, baseQueueLeads, channel]
  );

  const filterCounts = useMemo(() => {
    let due = 0;
    let replied = 0;
    let opened = 0;
    let hasEmail = 0;
    let noWebsite = 0;
    let hasWebsite = 0;
    let weakSite = 0;
    let previewLive = 0;
    let needsSync = 0;
    let starred = 0;
    let notSent = 0;
    let flagged = 0;
    let sent = 0;
    for (const b of baseQueueLeads) {
      if (isFollowUpDue(b)) due++;
      if (isRepliedLead(b)) replied++;
      if ((Number(b.preview_opens) || 0) > 0) opened++;
      if (b.email) hasEmail++;
      const noWeb = isNoWebsiteLead(b);
      if (noWeb) noWebsite++;
      else {
        hasWebsite++;
        if (isWeakSiteLead(b)) weakSite++;
      }
      if (b.preview_url) previewLive++;
      else needsSync++;
      if (b.is_interested) starred++;
      if (getTouchCount(b) === 0 && !isClientLead(b) && !isRepliedLead(b) && !isLostLead(b)) notSent++;
      if (getLeadDispositions(b.tags).length > 0 || b.opted_out) flagged++;
      if (b.status === 'messaged' || b.status === 'replied' || b.status === 'won') sent++;
    }
    return { due, replied, opened, hasEmail, noWebsite, hasWebsite, weakSite, previewLive, needsSync, starred, notSent, flagged, sent };
  }, [baseQueueLeads]);

  const dueCount = filterCounts.due;
  const repliedCount = filterCounts.replied;
  const flaggedCount = filterCounts.flagged;
  const sentCount = filterCounts.sent;

  const [activeIndex, setActiveIndex] = useState(0);
  const [visibleQueueCount, setVisibleQueueCount] = useState(100);
  useEffect(() => {
    setVisibleQueueCount(100);
  }, [channel, queueFilter, queueSearch, activeCampaignId]);
  useEffect(() => {
    if (activeIndex >= visibleQueueCount) {
      setVisibleQueueCount(Math.min(queueLeads.length, activeIndex + 40));
    }
  }, [activeIndex, visibleQueueCount, queueLeads.length]);
  const didAutoJumpInitialRef = useRef(false);
  const [renderedMap, setRenderedMap] = useState<Record<string, any>>({});
  const [draftSubject, setDraftSubject] = useState('');
  const [draftText, setDraftText] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSendingBulk, setIsSendingBulk] = useState(false);
  const [isSendingSingle, setIsSendingSingle] = useState(false);
  const [smtpReady, setSmtpReady] = useState(false);
  const [senderName, setSenderName] = useState('Your Name');
  const [copied, setCopied] = useState(false);
  const [companionReady, setCompanionReady] = useState(false);

  useEffect(() => {
    if (isQuarryCompanionInstalled()) {
      setCompanionReady(true);
    }
    const onMsg = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      if (event.data?.type === 'QUARRY_COMPANION_READY') {
        setCompanionReady(true);
      }
    };
    window.addEventListener('message', onMsg);
    window.postMessage({ type: 'QUARRY_COMPANION_PING' }, window.location.origin);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    if (activeIndex >= queueLeads.length && queueLeads.length > 0) {
      setActiveIndex(0);
    }
  }, [activeIndex, queueLeads.length]);

  // On initial load of Outreach, land cursor on the first unsent ready lead so you pick up where you left off
  useEffect(() => {
    if (didAutoJumpInitialRef.current || queueLeads.length === 0) return;
    didAutoJumpInitialRef.current = true;
    const firstUnsentIdx = queueLeads.findIndex(
      b => getTouchCount(b) === 0 && !isChannelBlockedByFlag(b, channel) && !isClientLead(b) && !isLostLead(b)
    );
    if (firstUnsentIdx > 0) {
      setActiveIndex(firstUnsentIdx);
    }
  }, [queueLeads, channel]);

  const activeLead = queueLeads[activeIndex] || queueLeads[0] || null;

  useEffect(() => {
    if (pendingLeadId === null) return;
    const idx = queueLeads.findIndex(item => String(item.id) === String(pendingLeadId));
    if (idx >= 0) {
      setActiveIndex(idx);
      setPendingLeadId(null);
    }
  }, [pendingLeadId, queueLeads]);

  useEffect(() => {
    fetch('/api/templates/email-status')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d) {
          setSmtpReady(Boolean(d.configured));
          if (d.senderName) setSenderName(String(d.senderName));
        }
      })
      .catch(() => {});
  }, [realtimeConnected]);

  // Render messages for queue leads whenever channel or queue changes
  useEffect(() => {
    if (queueLeads.length === 0) return;
    fetch('/api/templates/render-messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads: queueLeads, channel })
    })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.items && Array.isArray(data.items)) {
          const map: Record<string, any> = {};
          for (const it of data.items) map[String(it.id)] = it;
          setRenderedMap(map);
        }
      })
      .catch(() => {});
  }, [queueLeads, channel]);

const PRESERVE_UPPER = new Set([
  'LLC', 'FZCO', 'FZE', 'LTD', 'INC', 'UAE', 'UK', 'USA', 'US', 'JLT', 'DIFC', 'DMCC', 'VIP', 'HQ', '3D', 'MD', 'DDS', 'DMD', 'II', 'III'
]);

function cleanBusinessNameForPitch(rawName?: string | null): string {
  let s = String(rawName || '').trim();
  if (!s) return 'your team';

  // Strip SEO keyword taglines after separators (|, -, :, /, @, () when a real brand name precedes it
  const splitters = [/\s*\|\s*/, /\s+[-\u2013\u2014]\s+/, /\s+-[A-Z0-9]/, /\s*:\s+/, /\s+@\s+/, /\s*\(/];
  for (const re of splitters) {
    const m = s.match(re);
    if (m && m.index !== undefined && m.index >= 4) {
      s = s.slice(0, m.index).trim();
    }
  }

  // Remove trailing punctuation / stray separators
  s = s.replace(/[\s|,\-\u2013\u2014:\/]+$/, '').trim();
  if (!s) return String(rawName || '').trim() || 'your team';

  // If mostly ALL CAPS ASCII (scraped Google Maps title), convert to natural Title Case
  const letters = s.replace(/[^A-Za-z]/g, '');
  const upperCount = (s.match(/[A-Z]/g) || []).length;
  if (letters.length >= 4 && upperCount / letters.length >= 0.85) {
    s = s
      .split(/\s+/)
      .map((word, idx) => {
        const bare = word.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (PRESERVE_UPPER.has(bare)) return word.toUpperCase();
        const lower = word.toLowerCase();
        if (idx > 0 && ['and', 'of', 'the', 'for', 'in', 'at', 'by', 'to'].includes(lower)) {
          return lower;
        }
        return lower.replace(/^([^A-Za-z]*)([a-z])/, (_, pre, ch) => pre + ch.toUpperCase());
      })
      .join(' ');
  }

  return s;
}

const buildProblemSummary = (lead: any) => {
    const noWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;
    if (noWeb) return 'you do not have a website linked on Google yet';
    const issues: string[] = [];
    if (lead.sig_ad_leaking === 'problem') issues.push('people clicking your ads do not have a quick way to call or book');
    if (lead.sig_no_ssl === 'problem') issues.push('browsers show a "Not Secure" warning when customers open your website');
    if (lead.sig_not_mobile === 'problem') issues.push('the website is hard to read and tap on a phone');
    if (lead.sig_no_booking === 'problem') issues.push('customers cannot request an appointment right from the page');
    if (lead.sig_no_form === 'problem') issues.push('there is no quick inquiry form for new customers');
    if (lead.sig_outdated === 'problem') issues.push('the website looks a bit dated compared to other local businesses');
    if (issues.length > 0) return issues.slice(0, 2).join(' and ');
    return 'it takes too many steps for someone on their phone to call or book with you';
  };

  const getInitialDraft = (
    lead: any,
    stepOverride: 'initial' | 'send_link' | 'followup' | 'followup_3' | 'followup_4' | 'opened' = touchStep,
    toneOverride: 'elevator' | 'template' | 'short' | 'problem' | 'friendly' = tone,
    variationOverride: number = variationOffset
  ) => {
    if (!lead) return { subject: '', body: '' };
    const hit = renderedMap[String(lead.id)];
    const name = cleanBusinessNameForPitch(lead.business_name);
    const city = lead.city || 'your area';
    const link = lead.preview_url || '[Click Generate Unique Link to insert preview URL]';
    const opens = Number(lead.preview_opens) || 0;
    const noWeb = lead.has_no_website === true || lead.has_no_website === 1 || !lead.website;

    if (stepOverride === 'send_link') {
      return {
        subject: `Preview link for ${name}`,
        body: buildSafeWhatsAppLinkReply({
          leadId: lead.id,
          name,
          city,
          rating: lead.rating,
          reviewsCount: lead.reviews_count,
          noWeb,
          gapSummary: buildProblemSummary(lead),
          previewLink: link,
          tone: toneOverride,
          variationOffset: variationOverride
        })
      };
    }

    const isEmail = channel === 'email';
    const hasRating = Number(lead.rating) >= 4.0;
    const ratingIntro = hasRating
      ? (Number(lead.reviews_count) >= 15
        ? `your ${Number(lead.rating).toFixed(1)}★ listing (${lead.reviews_count} reviews) in ${city}`
        : `your ${Number(lead.rating).toFixed(1)}★ listing in ${city}`)
      : `your business in ${city}`;

    if (stepOverride === 'followup') {
      return {
        subject: `Re: quick page idea for ${name}`,
        body: `Hi there,\n\nJust in case my last ${isEmail ? 'email' : 'message'} got buried, I kept the sample site for ${name} live here so you can check it on your phone:\n${link}\n\nIt stays up for 14 days with no pressure at all. If you want your real photos and hours added, just reply "yes" and I will handle it.`
      };
    }

    if (stepOverride === 'followup_4') {
      return {
        subject: `keeping this handy for ${name}`,
        body: `Hi there,\n\nJust keeping my note handy in case you ever want a fresh website for ${name} later this year. No rush at all, just reply whenever you're ready.\n\nWishing you a great month ahead.`
      };
    }

    if (stepOverride === 'followup_3') {
      return {
        subject: `still want a look at ${name}'s sample site?`,
        body: `Hi there,\n\nI know things get busy, so just leaving the sample site for ${name} here in case you get a quick minute:\n${link}\n\nNo pressure at all. If timing is better later, just reply anytime.`
      };
    }

    if (stepOverride === 'opened') {
      return {
        subject: `any edits for ${name}?`,
        body: `Hi there,\n\nJust checking back on the sample site I sent for ${name}${opens > 1 ? ' earlier' : ''}:\n${link}\n\nWould you like me to swap in your real photos, prices, or phone button so you can see how the finished version looks? A quick "yes" or "not now" helps me close it out.`
      };
    }

    // Anti-ban link-free opener for WhatsApp Safe Mode and cold Social DMs (Instagram, Facebook, LinkedIn)
    const isSocialChannel = channel === 'instagram' || channel === 'facebook' || channel === 'linkedin';
    if ((channel === 'whatsapp' && waSafety.safeMode) || (isSocialChannel && toneOverride !== 'template')) {
      return {
        subject: `Quick question for ${name}`,
        body: buildSafeWhatsAppOpener({
          leadId: lead.id,
          name,
          city,
          rating: lead.rating,
          reviewsCount: lead.reviews_count,
          noWeb,
          gapSummary: buildProblemSummary(lead),
          previewLink: link,
          tone: toneOverride,
          variationOffset: variationOverride
        })
      };
    }

    if (toneOverride === 'elevator') {
      if (channel === 'email') {
        if (noWeb) {
          return {
            subject: `Quick website preview for ${name}`,
            body: `Hi there,\n\nI came across ${ratingIntro} and noticed there is no website linked on your Google profile yet.\n\nI put together a simple sample site for ${name} so people on phones can call or request a quote in one tap:\n${link}\n\nTake a quick look whenever you have a minute, and reply if you'd like any changes or want to launch it.\n\nBest,\n${senderName}`
          };
        }
        const gap = buildProblemSummary(lead);
        return {
          subject: `Quick website preview for ${name}`,
          body: `Hi there,\n\nI came across ${ratingIntro} and checked your page on my phone. I noticed ${gap}.\n\nI built a clean sample page for ${name} that puts your phone button and quote option right up front:\n${link}\n\nTake a quick look whenever you have a minute, and reply if you'd like any changes or want to launch it.\n\nBest,\n${senderName}`
        };
      }

      if (noWeb) {
        return {
          subject: `quick page idea for ${name}`,
          body: `Hi ${name}, I came across ${ratingIntro} and noticed there's no website linked yet. I made a simple sample site for you. Okay if I send the link here?`
        };
      }
      const gap = buildProblemSummary(lead);
      return {
        subject: `mobile idea for ${name}`,
        body: `Hi ${name}, I checked your site in ${city} on my phone and noticed ${gap}. I mocked up a simpler version. Okay to share the link?`
      };
    }

    if (toneOverride === 'short') {
      if (isEmail) {
        return {
          subject: `Quick website preview for ${name}`,
          body: `Hi there,\n\nI came across ${ratingIntro} and put together a simple sample site for ${name}:\n${link}\n\nLet me know what you think.\n\nBest,\n${senderName}`
        };
      }
      return {
        subject: `quick page idea for ${name}`,
        body: `Hi there,\n\nI came across ${ratingIntro} and put together a simple sample site for ${name}.\n\nOkay if I send the link over?`
      };
    }

    if (toneOverride === 'problem') {
      const gap = buildProblemSummary(lead);
      return {
        subject: `mobile idea for ${name}`,
        body: `Hi there,\n\nI came across ${ratingIntro} and noticed ${gap}.\n\nI built a simpler sample site for ${name}. Worth sending the link over?`
      };
    }

    if (toneOverride === 'friendly') {
      return {
        subject: `quick page idea for ${name}`,
        body: `Hi there,\n\nI came across ${ratingIntro} and put together a quick sample site using your details.\n\nOkay if I share the link so you can peek at it on your phone?`
      };
    }

    const subject = hit?.subject || `quick page idea for ${name}`;
    const body = hit?.body || `Hi there,\n\nI came across ${ratingIntro} and put together a simple sample site for ${name}.\n\nOkay if I send the link over?`;
    return { subject, body };
  };

  useEffect(() => {
    if (!activeLead) return;
    setVariationOffset(0);
    setManualStepOverride(false);
    const touches = getTouchCount(activeLead);
    if ((Number(activeLead.preview_opens) || 0) > 0) {
      setTouchStep('opened');
    } else if (isRepliedLead(activeLead) && isDmChannel) {
      setTouchStep('send_link');
    } else if (touches >= 3) {
      setTouchStep('followup_4');
    } else if (touches === 2) {
      setTouchStep('followup_3');
    } else if (touches === 1) {
      setTouchStep('followup');
    } else {
      setTouchStep('initial');
    }
  }, [activeLead?.id]);

  useEffect(() => {
    const { subject, body } = getInitialDraft(activeLead, touchStep, tone, variationOffset);
    setDraftSubject(subject);
    setDraftText(body);
  }, [activeLead, renderedMap, touchStep, tone, channel, waSafety.safeMode, variationOffset, senderName]);

  const handleResetDraft = () => {
    if (!activeLead) return;
    const { subject, body } = getInitialDraft(activeLead, touchStep, tone, variationOffset);
    setDraftSubject(subject);
    setDraftText(body);
    toast.success('Draft restored');
  };

  const handleShuffleWording = () => {
    if (!activeLead) return;
    const nextOffset = variationOffset + 1;
    setVariationOffset(nextOffset);
    const { subject, body } = getInitialDraft(activeLead, touchStep, tone, nextOffset);
    setDraftSubject(subject);
    setDraftText(body);
  };

  const handleSyncAll = async () => {
    if (queueLeads.length === 0) return;
    setIsSyncing(true);
    const tid = toast.loading(`Syncing ${queueLeads.length} preview links to Notion...`);
    const res = await bulkSyncPreviews(queueLeads);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error, { id: tid });
    } else if (res.queued) {
      toast.success(`Generated ${res.generatedCount} preview link${res.generatedCount === 1 ? '' : 's'} (syncing to Notion in background)`, { id: tid });
    } else if (res.generatedCount > 0 && res.syncedCount === 0) {
      toast.error('0 leads synced to Notion! Add your Notion API key in Settings (or .env) so live preview links load client details.', { id: tid });
    } else {
      toast.success(`Synced ${res.syncedCount} / ${res.generatedCount} unique preview links to Notion`, { id: tid });
    }
  };

  const handleSyncActiveLead = async () => {
    if (!activeLead) return;
    setIsSyncing(true);
    const tid = toast.loading(`Generating preview link for ${activeLead.business_name}...`);
    const res = await bulkSyncPreviews([activeLead], activeLead.category || undefined);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error, { id: tid });
    } else {
      toast.success(`Preview link ready for ${activeLead.business_name}`, { id: tid });
    }
  };

  const hasUniquePreviewUrl = (lead: any): boolean => hasValidPreviewUrl(lead);

  const isAlreadySentOnChannel = (b: any, ch: ChannelId = channel) =>
    Boolean(b?.contacted_at) && (
      b?.last_contact_channel === ch ||
      ['replied', 'won', 'lost', 'archived'].includes(String(b?.status || ''))
    );

  const isAlreadyEmailed = (b: any) => isAlreadySentOnChannel(b, 'email');

  const hasUnsentInQueue = useMemo(
    () => queueLeads.some(b => {
      if (channel === 'email' && getEmailDefectReason(b.email)) return false;
      return isChannelReady(b, channel) && !isAlreadySentOnChannel(b, channel);
    }),
    [queueLeads, channel]
  );

  const hasDueInQueue = useMemo(
    () => queueLeads.some(b => {
      if (channel === 'email' && getEmailDefectReason(b.email)) return false;
      return isChannelReady(b, channel) && isFollowUpDue(b) && getTouchCount(b) < 4;
    }),
    [queueLeads, channel]
  );

  const isFollowUpStepActive = isFollowUpsMode
    || queueFilter === 'due'
    || (manualStepOverride && (
      touchStep === 'followup'
      || touchStep === 'followup_3'
      || touchStep === 'followup_4'
    ))
    || (!hasUnsentInQueue && hasDueInQueue);

  const isEligibleForChannelSelect = (b: any, ch: ChannelId = channel) => {
    if (hasFlag(b.tags, 'off_niche')) return false;
    if (ch === 'email' && getEmailDefectReason(b.email)) return false;
    return isFollowUpStepActive
      ? isChannelReady(b, ch) && isFollowUpDue(b) && getTouchCount(b) < 4
      : isChannelReady(b, ch) && !isAlreadySentOnChannel(b, ch);
  };

  const isEligibleForBulkEmail = (b: any) => isEligibleForChannelSelect(b, 'email');

  const eligibleEmailIds = useMemo(
    () => queueLeads.filter(b => isEligibleForChannelSelect(b, channel)).map(b => b.id),
    [queueLeads, channel, isFollowUpStepActive]
  );

  const alreadyEmailedInQueueCount = useMemo(
    () => queueLeads.filter(b => isAlreadySentOnChannel(b, channel)).length,
    [queueLeads, channel]
  );

  // Clear selection when switching channels so selections never leak across tabs
  useEffect(() => {
    setSelectedEmailIds(new Set());
  }, [channel]);

  // Auto-deselect any lead the moment it gets contacted, flagged, or closed (live SSE or bulk send)
  useEffect(() => {
    setSelectedEmailIds(prev => {
      if (prev.size === 0) return prev;
      const byId = new Map<string | number, any>();
      for (const b of baseQueueLeads) byId.set(b.id, b);
      let changed = false;
      const next = new Set<string | number>();
      for (const id of prev) {
        const lead = byId.get(id);
        if (!lead || isEligibleForChannelSelect(lead, channel)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [baseQueueLeads, channel]);

  const selectedEmailLeads = useMemo(
    () => queueLeads.filter(b => selectedEmailIds.has(b.id) && isEligibleForChannelSelect(b, channel)),
    [queueLeads, selectedEmailIds, channel, isFollowUpStepActive]
  );

  const selectedMissingPreviewLeads = useMemo(
    () => selectedEmailLeads.filter(b => !hasUniquePreviewUrl(b)),
    [selectedEmailLeads]
  );

  const selectedWithPreviewCount = selectedEmailLeads.length - selectedMissingPreviewLeads.length;

  const allEligibleSelected =
    eligibleEmailIds.length > 0 && eligibleEmailIds.every(id => selectedEmailIds.has(id));

  const toggleEmailSelect = (b: any, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isEligibleForChannelSelect(b, channel)) {
      toast.info(
        isAlreadySentOnChannel(b, channel)
          ? `${b.business_name} was already contacted on ${channel} (auto-skipped).`
          : `${b.business_name} is missing a valid ${channel} contact or flagged.`
      );
      return;
    }
    setSelectedEmailIds(prev => {
      const next = new Set(prev);
      if (next.has(b.id)) next.delete(b.id);
      else next.add(b.id);
      return next;
    });
  };

  const toggleSelectAllEmail = () => {
    if (eligibleEmailIds.length === 0) {
      toast.info(`All leads in this view are already contacted, flagged, or missing a valid ${channel} contact.`);
      return;
    }
    if (allEligibleSelected) {
      setSelectedEmailIds(prev => {
        const next = new Set(prev);
        for (const id of eligibleEmailIds) next.delete(id);
        return next;
      });
      return;
    }
    setSelectedEmailIds(new Set(eligibleEmailIds));
    const newlySelected = queueLeads.filter(b => isEligibleForChannelSelect(b, channel));
    const missingCount = newlySelected.filter(b => !hasUniquePreviewUrl(b)).length;
    const readyCount = newlySelected.length - missingCount;
    const skippedAlready = alreadyEmailedInQueueCount;
    if (missingCount > 0) {
      toast.warning(
        `Selected ${newlySelected.length} unsent leads: ${readyCount} have unique links, ${missingCount} have NO unique link yet. Click "Generate ${missingCount} links" before sending.`
      );
    } else {
      toast.success(
        skippedAlready > 0
          ? `Selected ${newlySelected.length} unsent leads with unique links (${skippedAlready} already emailed auto-deselected)`
          : `Selected ${newlySelected.length} unsent leads (all have unique preview links!)`
      );
    }
  };

  const handleSyncMissingLinks = async (missing: BusinessItem[]) => {
    if (!missing || missing.length === 0) return;
    setIsSyncing(true);
    const res = await bulkSyncPreviews(missing);
    setIsSyncing(false);
    if (res.error) {
      toast.error(res.error);
    } else if (res.queued) {
      toast.success(`Generated ${res.generatedCount} preview link${res.generatedCount === 1 ? '' : 's'} (syncing to Notion in background)`);
    } else if (res.generatedCount > 0 && res.syncedCount === 0) {
      toast.error('0 leads synced to Notion! Add your Notion API key in Settings (or .env) so live preview links load client details.');
    } else {
      toast.success(`Generated ${res.syncedCount} / ${res.generatedCount} unique preview links`);
    }
  };

  const handleConfirmBulkEmail = async (
    targets: BusinessItem[],
    options: { delayMs: number; mode: 'batch' | 'selected'; provider: string; allowMissingPreview: boolean; strictVerified?: boolean; autoGenerateLinks?: boolean }
  ) => {
    if (targets.length === 0 || bulkEmailState?.active) return;
    setIsSendingBulk(true);
    try {
      let finalTargets = targets;
      if (options.autoGenerateLinks) {
        const missing = targets.filter(t => !hasValidPreviewUrl(t));
        if (missing.length > 0) {
          setIsSyncing(true);
          const syncTid = toast.loading(`Auto-generating ${missing.length} unique preview link${missing.length === 1 ? '' : 's'} before sending...`);
          const syncRes = await bulkSyncPreviews(missing);
          setIsSyncing(false);
          if (syncRes.error) {
            toast.error(`Could not auto-generate links: ${syncRes.error}`, { id: syncTid });
            return;
          }
          const freshById = new Map<string, BusinessItem>();
          for (const u of (syncRes.updatedLeads || [])) freshById.set(String(u.id), u);
          const merged = targets.map(t => freshById.get(String(t.id)) || t);
          finalTargets = merged.filter(t => hasValidPreviewUrl(t));
          if (finalTargets.length === 0) {
            toast.error('Could not generate unique preview links (check Notion API key in Settings). Send cancelled.', { id: syncTid });
            return;
          }
          if (finalTargets.length < merged.length) {
            toast.warning(`Generated ${finalTargets.length}/${merged.length} links; sending only leads with live links.`, { id: syncTid });
          } else {
            toast.success(`All ${finalTargets.length} unique preview links ready. Sending emails now...`, { id: syncTid });
          }
        }
      }
      const providerTag = options.provider === 'auto'
        ? 'Auto SMTP'
        : options.provider === 'mailjet'
          ? 'Mailjet'
          : options.provider === 'resend'
            ? 'Resend'
            : 'Custom SMTP';
      const res = await bulkSendEmails(finalTargets, {
        dryRun: !smtpReady,
        skipAlreadyEmailed: !isFollowUpStepActive,
        strictVerified: Boolean(options.strictVerified),
        templateAngle: tone,
        allowMissingPreview: options.allowMissingPreview,
        delayMs: options.delayMs,
        provider: options.provider,
        mode: isFollowUpStepActive ? 'followup' : 'initial',
        label: smtpReady
          ? `Sending ${finalTargets.length} ${isFollowUpStepActive ? 'follow-up ' : ''}email${finalTargets.length === 1 ? '' : 's'} via ${providerTag}`
          : `Previewing ${finalTargets.length} ${isFollowUpStepActive ? 'follow-up ' : ''}email${finalTargets.length === 1 ? '' : 's'}`
      });
      if (options.mode === 'selected' && !res.error) {
        setSelectedEmailIds(new Set());
      }
      if (res.error) {
        toast.error(res.error);
      } else if (res.sentCount === 0 && res.skippedCount > 0) {
        toast.info(`All ${res.skippedCount} selected leads were already emailed or have no valid email.`);
      } else if (res.cancelled) {
        toast.info(`Stopped bulk email: ${res.sentCount} sent, ${res.skippedCount} skipped`);
      } else if (res.sentCount === 0 && res.failedCount > 0) {
        toast.error(`0 sent, ${res.failedCount} failed${res.firstError ? `: ${res.firstError}` : ''}`);
      } else {
        toast.success(
          smtpReady
            ? `Sent ${res.sentCount} email${res.sentCount === 1 ? '' : 's'} (${res.skippedCount} skipped${res.failedCount ? `, ${res.failedCount} failed${res.firstError ? `: ${res.firstError}` : ''}` : ''})`
            : `Dry-run complete: ${res.sentCount} emails ready (add SMTP in .env to send live)`
        );
      }
    } finally {
      setIsSendingBulk(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(draftText);
    setCopied(true);
    toast.success('Message copied');
    setTimeout(() => setCopied(false), 1600);
  };

  const getSocialUrlForChannel = (lead: any, ch: ChannelId): string | null => {
    if (!lead) return null;
    const sp = (lead.social_profiles && typeof lead.social_profiles === 'object' ? lead.social_profiles : {}) as Record<string, any>;
    const raw =
      ch === 'instagram' ? (lead.instagram_url || sp.instagram)
      : ch === 'facebook' ? (lead.facebook_url || sp.facebook)
      : ch === 'linkedin' ? sp.linkedin
      : null;
    if (!raw || typeof raw !== 'string') return null;
    return raw.startsWith('http') ? raw : `https://${raw}`;
  };

  const checkAndRecordWhatsAppColdSend = (leadId: string | number) => {
    if (channel !== 'whatsapp' || touchStep !== 'initial') return;
    const tierCfg = WARMUP_TIERS[waSafety.tier] || WARMUP_TIERS.new;
    const remaining = getCooldownRemainingSeconds(waSafety);
    const isSameLeadRecently =
      waSafety.lastLeadId === String(leadId) &&
      waSafety.lastSentAt !== null &&
      Date.now() - waSafety.lastSentAt < 90_000;

    if (!isSameLeadRecently) {
      if (waSafety.count >= tierCfg.dailyCap) {
        toast.warning(
          `WhatsApp daily warmup cap reached (${waSafety.count}/${tierCfg.dailyCap}). Consider using Email or Social for the rest of today.`
        );
      } else if (remaining > 0) {
        toast.warning(
          `WhatsApp pacing guard: wait ~${formatCooldown(remaining)} before starting another new chat to avoid restrictions.`
        );
      }
    }

    setWaSafety(prev => recordWhatsAppColdSend(prev, leadId));
  };

  const ensureLeadPreparedForSend = async (
    lead: BusinessItem,
    requireLink: boolean
  ): Promise<{ lead: BusinessItem; subject: string; body: string } | null> => {
    let preparedLead = lead;
    let nextSubject = draftSubject;
    let nextBody = draftText;

    if (requireLink && !hasValidPreviewUrl(preparedLead)) {
      setIsSyncing(true);
      const tid = toast.loading(`Auto-generating unique preview link for ${preparedLead.business_name}...`);
      const syncRes = await bulkSyncPreviews([preparedLead], preparedLead.category || undefined);
      setIsSyncing(false);
      const fresh = syncRes.updatedLeads?.[0];
      if (syncRes.error || !fresh || !hasValidPreviewUrl(fresh)) {
        toast.error(
          syncRes.error || 'Could not auto-generate unique preview link (check Notion API key in Settings).',
          { id: tid }
        );
        return null;
      }
      preparedLead = fresh;
      const regenerated = getInitialDraft(preparedLead, touchStep, tone, variationOffset);
      nextSubject = regenerated.subject;
      nextBody = regenerated.body;
      setDraftSubject(nextSubject);
      setDraftText(nextBody);
      toast.success(`Unique preview link ready for ${preparedLead.business_name}`, { id: tid });
    }

    if (
      (channel === 'email' && !nextSubject.trim()) ||
      !nextBody.trim() ||
      /\{\{[^}]+\}\}|\[Click Generate Unique Link/i.test(`${nextSubject} ${nextBody}`)
    ) {
      const refilled = getInitialDraft(preparedLead, touchStep, tone, variationOffset);
      if (channel === 'email' && !nextSubject.trim()) nextSubject = refilled.subject;
      if (!nextBody.trim() || /\{\{[^}]+\}\}|\[Click Generate Unique Link/i.test(nextBody)) nextBody = refilled.body;
      if (/\{\{[^}]+\}\}/.test(nextSubject)) nextSubject = refilled.subject;
      setDraftSubject(nextSubject);
      setDraftText(nextBody);
    }

    return { lead: preparedLead, subject: nextSubject, body: nextBody };
  };

  const handleOpenChannel = async (): Promise<boolean> => {
    if (!activeLead) return false;
    const hit = renderedMap[String(activeLead.id)];

    const blockReason = getLeadBlockReason(activeLead, channel, { allowReplied: touchStep === 'send_link' });
    if (blockReason) {
      toast.error(`Blocked: ${blockReason}`);
      return false;
    }

    const requirePreviewLink = channel === 'email' || touchStep === 'send_link' || touchStep === 'followup' || touchStep === 'followup_3' || touchStep === 'opened';
    const prepared = await ensureLeadPreparedForSend(activeLead, requirePreviewLink);
    if (!prepared) return false;

    const draftErr = validateMessageDraft({
      subject: prepared.subject,
      body: prepared.body,
      channel,
      requirePreviewLink,
      previewUrl: prepared.lead.preview_url
    });
    if (draftErr) {
      toast.error(draftErr);
      return false;
    }

    if (channel === 'whatsapp') {
      if (prepared.lead.phone || hit?.launchUrl) {
        checkAndRecordWhatsAppColdSend(prepared.lead.id);
        await openWhatsAppChat(prepared.lead.phone || '', prepared.body, hit?.launchUrl);
        return true;
      }
      navigator.clipboard.writeText(prepared.body);
      toast.info(`No phone number on file for ${prepared.lead.business_name}. Message copied instead.`);
      return false;
    }

    if (channel === 'email') {
      if (prepared.lead.email) {
        const subj = encodeURIComponent(prepared.subject || `Website preview for ${prepared.lead.business_name}`);
        window.open(`mailto:${prepared.lead.email}?subject=${subj}&body=${encodeURIComponent(prepared.body)}`, '_blank');
        return true;
      }
      navigator.clipboard.writeText(prepared.body);
      toast.info(`No email address on file for ${prepared.lead.business_name}. Message copied instead.`);
      return false;
    }

    // Instagram / Facebook / LinkedIn do not support URL-prefilled DMs; copy first so Ctrl+V pastes immediately
    const socialUrl = getSocialUrlForChannel(prepared.lead, channel) || hit?.launchUrl || null;
    try {
      await navigator.clipboard.writeText(prepared.body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
    if (socialUrl) {
      toast.success(`Message copied! Press Ctrl+V in ${channel} DM`);
      window.open(socialUrl, '_blank');
      return true;
    }
    toast.info(`No ${channel} profile URL found yet (message copied)`);
    return false;
  };

  const handleSendSingleEmail = async (): Promise<boolean> => {
    if (!activeLead) return false;
    const blockReason = getLeadBlockReason(activeLead, 'email');
    if (blockReason) {
      toast.error(`Blocked: ${blockReason}`);
      return false;
    }
    if (!activeLead.email) {
      toast.error('This lead has no email yet. Click "Find details" above to search automatically.');
      return false;
    }
    const prepared = await ensureLeadPreparedForSend(activeLead, true);
    if (!prepared) return false;
    const draftErr = validateMessageDraft({
      subject: prepared.subject,
      body: prepared.body,
      channel: 'email',
      requirePreviewLink: true,
      previewUrl: prepared.lead.preview_url
    });
    if (draftErr) {
      toast.error(draftErr);
      return false;
    }
    if (!smtpReady) {
      toast.info('SMTP is not configured in .env. Opening your default mail app instead.');
      return await handleOpenChannel();
    }
    setIsSendingSingle(true);
    const tid = toast.loading(`Sending email to ${prepared.lead.email}...`);
    try {
      const res = await fetch('/api/templates/send-bulk-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leads: [prepared.lead],
          subject: prepared.subject,
          body: prepared.body,
          delayMs: 0,
          dryRun: false,
          skipAlreadyEmailed: !(isFollowUpStepActive || touchStep !== 'initial'),
          allowMissingPreview: false,
          mode: isFollowUpStepActive ? 'followup' : 'initial'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success || Number(data.sentCount || 0) === 0 || data.failedCount > 0) {
        const reason = data?.results?.[0]?.reason || data?.results?.[0]?.error || data?.error || 'Could not send email';
        throw new Error(reason);
      }
      const meta = resolveTouchMetadata();
      logOutreachEvent(activeLead.id, {
        channel: 'email',
        notes: `Sent via SMTP (${touchStep}): ${prepared.subject}`,
        touchStep: meta.num,
        followUpDays: meta.days
      });
      toast.success(`Email sent to ${prepared.lead.email} (${meta.label})`, { id: tid });
      if (activeIndex < queueLeads.length - 1) {
        setActiveIndex(activeIndex + 1);
      }
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send email', { id: tid });
      return false;
    } finally {
      setIsSendingSingle(false);
    }
  };

  const resolveTouchMetadata = () => {
    if (touchStep === 'initial') return { num: 1, days: 3, label: 'Msg 1 sent (follow-up in 3d)' };
    if (touchStep === 'send_link') return { num: 2, days: 4, label: 'Preview link sent (Msg 2)' };
    if (touchStep === 'followup') return { num: 2, days: 4, label: 'Msg 2 sent (follow-up in 4d)' };
    if (touchStep === 'followup_3') return { num: 3, days: 25, label: 'Msg 3 sent (Day-30 follow-up in 25d)' };
    if (touchStep === 'followup_4') return { num: 4, days: 0, label: 'Msg 4 sent (sequence complete)' };
    const nextNum = Math.max(2, getTouchCount(activeLead) + 1);
    return { num: nextNum, days: 3, label: `Opened-link follow-up sent (Msg ${nextNum})` };
  };

  const handleSendAndNext = async () => {
    if (!activeLead) return;
    const blockReason = getLeadBlockReason(activeLead, channel, { allowReplied: touchStep === 'send_link' });
    if (blockReason) {
      toast.error(`Blocked: ${blockReason}`);
      return;
    }
    if (channel === 'email' && smtpReady) {
      await handleSendSingleEmail();
      return;
    }
    if (autoOpenOnApprove) {
      const opened = await handleOpenChannel();
      if (!opened) return;
    } else if (channel === 'whatsapp') {
      checkAndRecordWhatsAppColdSend(activeLead.id);
    }
    const meta = resolveTouchMetadata();
    logOutreachEvent(activeLead.id, {
      channel,
      notes: `Sent via ${channel} (${touchStep})`,
      touchStep: meta.num,
      followUpDays: meta.days
    });
    toast.success(`${activeLead.business_name}: ${meta.label}`);
    // On 'Unsent' filter the approved lead drops out so activeIndex already points to the next lead;
    // on 'All' / 'Ready' it stays right in its row with its 'Msg 1 Sent' badge, so advance +1.
    if (queueFilter !== 'not_sent' && activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    }
  };

  const handleSkip = () => {
    if (activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    } else if (queueLeads.length > 0) {
      setActiveIndex(0);
    }
  };

  const quickFlagForChannel: { id: DispositionId; label: string } =
    channel === 'whatsapp'
      ? { id: 'not_on_whatsapp', label: 'Not on WhatsApp' }
      : channel === 'email'
        ? { id: 'email_bounced', label: 'Email Bounced' }
        : { id: 'dm_closed', label: 'DMs Closed' };

  const handleToggleFlag = async (flagId: DispositionId) => {
    if (!activeLead) return;
    setFlagMenuOpen(false);
    const added = await toggleLeadFlag(activeLead.id, flagId);
    if (!added) return;

    const blocksCurrentChannel =
      flagId === 'not_interested' ||
      flagId === 'do_not_contact' ||
      (channel === 'whatsapp' && (flagId === 'not_on_whatsapp' || flagId === 'wrong_number')) ||
      (channel === 'email' && flagId === 'email_bounced') ||
      ((channel === 'instagram' || channel === 'facebook' || channel === 'linkedin') && flagId === 'dm_closed');

    // If queueFilter === 'ready' and this flag blocks the active channel, the lead drops
    // out of queueLeads automatically; otherwise it stays in its row and we advance +1.
    if (!(queueFilter === 'ready' && blocksCurrentChannel) && activeIndex < queueLeads.length - 1) {
      setActiveIndex(activeIndex + 1);
    }
  };

  useEffect(() => {
    setFlagMenuOpen(false);
  }, [activeLead?.id, channel]);

  useEffect(() => {
    if (!flagMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (flagMenuRef.current && !flagMenuRef.current.contains(e.target as Node)) {
        setFlagMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFlagMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [flagMenuOpen]);

  // WarmyBiz-style keyboard shortcuts: [A] Approve & Next, [S] Skip, [C] Copy (only when not typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'a') { e.preventDefault(); handleSendAndNext(); }
      else if (k === 's') { e.preventDefault(); handleSkip(); }
      else if (k === 'c') { e.preventDefault(); handleCopy(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeHasNoWeb = activeLead
    ? (activeLead.has_no_website === true || activeLead.has_no_website === 1 || !activeLead.website)
    : false;

  // Silently audit unaudited websites once per session so the pitch box auto-fills with real gaps
  useEffect(() => {
    if (!activeLead || activeHasNoWeb || !activeLead.website) return;
    if (activeLead.audit_overall_score !== null && activeLead.audit_overall_score !== undefined) return;
    const key = String(activeLead.id);
    if (autoAuditedIdsRef.current.has(key)) return;
    autoAuditedIdsRef.current.add(key);
    fetch(`/api/leads/${encodeURIComponent(key)}/audit-website`, { method: 'POST' })
      .then(r => (r.ok ? fetchQuarryLeads() : null))
      .catch(() => {});
  }, [activeLead?.id, activeHasNoWeb, fetchQuarryLeads]);

  const activeWhyReasons = useMemo(() => {
    if (!activeLead) return [];
    const ratingNum = Number(activeLead.rating) || 0;
    const revCount = Number(activeLead.reviews_count) || 0;
    const reasons: string[] = [];
    if (ratingNum > 0 && revCount > 0) {
      reasons.push(`${ratingNum}★ across ${revCount} Google reviews`);
    } else if (revCount > 0) {
      reasons.push(`${revCount} Google reviews`);
    } else if (ratingNum > 0) {
      reasons.push(`${ratingNum}★ on Google`);
    }
    if (activeHasNoWeb) {
      reasons.push('No official website linked on Google Maps');
    } else {
      if (activeLead.sig_ad_leaking === 'problem') reasons.push('Running ads with leaking conversion');
      if (activeLead.sig_no_ssl === 'problem') reasons.push('No HTTPS / SSL');
      if (activeLead.sig_not_mobile === 'problem') reasons.push('Not mobile friendly');
      if (activeLead.sig_outdated === 'problem') reasons.push('Outdated website');
      if (activeLead.sig_no_booking === 'problem') reasons.push('No online booking');
      if (activeLead.sig_no_form === 'problem') reasons.push('No contact form');
      if (activeLead.sig_diy_builder === 'problem') reasons.push('Built on DIY builder');
      if (reasons.length === 1) {
        reasons.push(
          activeLead.audit_problems_count
            ? `${activeLead.audit_problems_count} website growth gaps detected`
            : 'Website missing instant booking / conversion triggers'
        );
      }
    }
    return reasons;
  }, [activeLead, activeHasNoWeb]);

  return (
    <div className="space-y-4">
      {/* Inline Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-[var(--q-ink)]">
            {isFollowUpsMode ? 'Follow-Ups Due' : 'Outreach'}
          </h1>
          {(() => {
            const scopedCamp = isFollowUpsMode
              ? (followupCampaignId !== 'all' ? campaigns.find(c => String(c.id) === String(followupCampaignId)) : null)
              : (!ignoreCampaignScope && activeCampaignId !== null ? campaigns.find(c => Number(c.id) === Number(activeCampaignId)) : null);
            const primaryLabel = scopedCamp
              ? (scopedCamp.location && scopedCamp.location.toLowerCase().includes(scopedCamp.name.toLowerCase())
                  ? scopedCamp.location
                  : [scopedCamp.name, scopedCamp.location].filter(Boolean).join(' · '))
              : (isFollowUpsMode
                  ? 'All Campaigns'
                  : (activeLead?.campaign_id != null ? (campaignNameMap.get(Number(activeLead.campaign_id)) || 'All Campaigns') : 'All Campaigns'));
            const leadCountry = (activeLead as any)?.country;
            const label = leadCountry && !primaryLabel.toLowerCase().includes(String(leadCountry).toLowerCase())
              ? `${primaryLabel}, ${leadCountry}`
              : primaryLabel;

            const total = queueLeads.length;
            const noWeb = total > 0 ? queueLeads.filter(isNoWebsiteLead).length : 0;
            const weak = total > 0 ? queueLeads.filter(isWeakSiteLead).length : 0;
            let scopeTag = '';
            if (total > 0) {
              if (noWeb === total) scopeTag = 'No website';
              else if (weak === total) scopeTag = 'Weak site';
              else if (noWeb === 0 && weak === 0) scopeTag = 'Has website';
              else if (noWeb > weak) scopeTag = 'No website';
              else if (weak > 0) scopeTag = 'Weak site';
            }

            return (
              <Badge variant="default" className="text-[11px] font-medium px-2 py-0.5 inline-flex items-center gap-1.5 text-[var(--q-body)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)] shrink-0" />
                {scopeTag ? `${label} · ${scopeTag}` : label}
              </Badge>
            );
          })()}
          <p className="text-xs text-[var(--q-muted)]">
            {isFollowUpsMode
              ? 'Cross-campaign due queue sorted by Hot Preview Opens and overdue date.'
              : 'Review every personalized message and preview link before sending. Nothing sends until you approve it.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFollowUpsMode && followupDateFilter && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { setFollowupDateFilter(null); setActiveIndex(0); }}
              className="gap-1.5 text-xs font-medium border-amber-500/35 text-amber-700 dark:text-amber-400"
              title="Clear Calendar date filter"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              <span>
                {followupDateFilter === 'overdue'
                  ? 'Overdue only'
                  : `Due ${new Date(`${followupDateFilter}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}
              </span>
              <X className="w-3 h-3 opacity-70" />
            </Button>
          )}
          {isFollowUpsMode && followupCampaignOptions.length > 0 && (
            <Select
              value={followupCampaignId}
              onChange={e => { setFollowupCampaignId(e.target.value); setActiveIndex(0); }}
              align="end"
              minMenuWidth={210}
            >
              <option value="all">All Campaigns ({leads.filter(isDueCandidate).length})</option>
              {followupCampaignOptions.map(c => (
                <option key={c.id} value={c.id}>{c.name} ({c.count})</option>
              ))}
            </Select>
          )}
          {!isFollowUpsMode && ignoreCampaignScope && (
            <Button variant="secondary" size="sm" onClick={() => setIgnoreCampaignScope(false)}>
              Back to Active Campaign
            </Button>
          )}
          {!isFollowUpsMode && baseQueueLeads.length > 0 && (
            <Card className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs shadow-none">
              <span className="font-mono font-semibold text-[var(--q-ink)]">
                {sentCount} / {baseQueueLeads.length} sent
              </span>
              <Progress value={sentCount} max={Math.max(1, baseQueueLeads.length)} className="w-20" />
            </Card>
          )}
        </div>
      </div>
      {/* Channel Tabs + Calm Primary Action + Overflow Menu */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div data-tour="outreach-channels" className="flex items-center gap-2 flex-wrap">
          {(() => {
            const getCount = (id: ChannelId) => (isFollowUpsMode ? channelDueCounts[id] : channelContactCounts[id]);
            const visibleChannels = CHANNELS.filter(ch => ch.id === channel || getCount(ch.id) > 0);
            const hiddenChannels = CHANNELS.filter(ch => ch.id !== channel && getCount(ch.id) === 0);
            return (
              <div className="flex items-center gap-1.5 flex-wrap">
                {visibleChannels.map(ch => {
                  const count = getCount(ch.id);
                  const showCount = isFollowUpsMode ? count > 0 : baseQueueLeads.length > 0;
                  return (
                    <Button
                      key={ch.id}
                      variant={channel === ch.id ? 'default' : 'secondary'}
                      size="sm"
                      onClick={() => setChannel(ch.id)}
                      className="text-xs"
                    >
                      {ch.label}{showCount ? ` (${count})` : ''}
                    </Button>
                  );
                })}
                {hiddenChannels.length > 0 && (
                  <div className="relative" ref={moreChannelsRef}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMoreChannelsOpen(v => !v)}
                      aria-expanded={moreChannelsOpen}
                      aria-haspopup="menu"
                      className="text-xs gap-1 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
                    >
                      <span>More channels</span>
                      <ChevronDown className={cn('w-3 h-3 transition-transform', moreChannelsOpen && 'rotate-180')} />
                    </Button>
                    {moreChannelsOpen && (
                      <div
                        role="menu"
                        className="absolute left-0 top-full mt-1.5 w-44 rounded-xl border border-[var(--q-border-strong)] bg-[var(--q-card)] p-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)] z-50"
                      >
                        {hiddenChannels.map(ch => (
                          <button
                            key={ch.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setChannel(ch.id);
                              setMoreChannelsOpen(false);
                            }}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                          >
                            <span>{ch.label}</span>
                            <span className="text-[10.5px] font-mono tabular-nums text-[var(--q-muted)]">0</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {!isFollowUpsMode && (
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[var(--q-surface)] border border-[var(--q-border)] gap-0.5"
              title="Switch between showing leads on every eligible channel or hiding leads already contacted on another channel"
            >
              {([
                { id: 'all', label: 'All eligible' },
                { id: 'exclusive', label: 'Uncontacted only' },
              ] as const).map(opt => {
                const active = crossChannelMode === opt.id;
                return (
                  <Button
                    key={opt.id}
                    variant={active ? 'secondary' : 'ghost'}
                    size="xs"
                    onClick={() => { setCrossChannelMode(opt.id); setActiveIndex(0); }}
                    className={cn(
                      'rounded-md px-2 text-[11px] font-medium h-6',
                      active
                        ? 'bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-xs'
                        : 'text-[var(--q-muted)] hover:text-[var(--q-ink)]'
                    )}
                  >
                    {opt.label}
                  </Button>
                );
              })}
            </div>
          )}
        </div>

        <div data-tour="outreach-primary-actions" className="flex items-center gap-2">
          <div className="relative" ref={actionsMenuRef}>
            <Button
              variant="outline"
              size="icon"
              onClick={() => setActionsMenuOpen(v => !v)}
              aria-label="More outreach actions"
              aria-expanded={actionsMenuOpen}
              aria-haspopup="menu"
              className="h-8 w-8 text-[var(--q-muted)] hover:text-[var(--q-ink)]"
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
            {actionsMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-52 rounded-xl border border-[var(--q-border-strong)] bg-[var(--q-card)] p-1 shadow-[0_12px_32px_rgba(0,0,0,0.12)] z-50"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={isSyncing || queueLeads.length === 0}
                  onClick={() => {
                    setActionsMenuOpen(false);
                    handleSyncAll();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
                >
                  {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--q-muted)]" /> : <CloudUpload className="w-3.5 h-3.5 text-[var(--q-muted)]" />}
                  <span>Create sample sites ({queueLeads.length})</span>
                </button>
                {onEditTemplates && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      onEditTemplates();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                  >
                    <FileEdit className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                    <span>Edit template</span>
                  </button>
                )}
                {activeLead && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      updateLeadStage(activeLead.id, isClientLead(activeLead) ? 'replied' : 'won');
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                  >
                    <Award className={cn('w-3.5 h-3.5', isClientLead(activeLead) ? 'text-[var(--q-ok)]' : 'text-[var(--q-muted)]')} />
                    <span>{isClientLead(activeLead) ? 'Unmark Client' : 'Mark Client'}</span>
                  </button>
                )}
                {activeLead && onInspect && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      onInspect(activeLead);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[var(--q-ink)] hover:bg-[var(--q-hover)] cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-[var(--q-muted)]" />
                    <span>View details</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {channel === 'email' && (
            <Button
              size="sm"
              disabled={isSendingBulk || Boolean(bulkEmailState?.active) || queueLeads.length === 0}
              onClick={() => setIsBulkModalOpen(true)}
              className="text-xs font-semibold"
            >
              {(isSendingBulk || bulkEmailState?.active) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              <span>
                {bulkEmailState?.active
                  ? `Sending ${bulkEmailState.sentCount}/${bulkEmailState.total}...`
                  : selectedEmailLeads.length > 0
                    ? `Send (${selectedEmailLeads.length} selected)`
                    : smtpReady
                      ? (isFollowUpsMode ? `Send Follow-Ups (${eligibleEmailIds.length})` : 'Send Emails')
                      : 'Preview Bulk Email'}
              </span>
            </Button>
          )}
        </div>
      </div>

      {/* Unified 3-Pane Workspace (Queue | Composer | Context & Preview Rail) */}
      <Card className="overflow-hidden grid grid-cols-1 lg:grid-cols-[260px_1fr_290px]">
        {/* Pane 1: Queue */}
        <div data-tour="outreach-queue" className="overflow-visible flex flex-col max-h-[640px] lg:border-r border-b lg:border-b-0 border-[var(--q-border)]">
          <div className="px-3 py-2.5 space-y-2 bg-[var(--q-surface)] border-b border-[var(--q-border)]">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
              <span>Queue ({queueLeads.length})</span>
              {queueLeads.length !== baseQueueLeads.length && (
                <span className="font-mono text-[10px]">of {baseQueueLeads.length}</span>
              )}
            </div>
            {queueLeads.length > 0 && (
              <div className="space-y-1.5">
                <div
                  className={cn(
                    'flex items-center justify-between gap-2 text-[10.5px] px-2.5 py-1.5 rounded-lg border text-[var(--q-muted)] bg-[var(--q-card)]',
                    selectedEmailLeads.length > 0 && selectedMissingPreviewLeads.length > 0
                      ? 'border-[var(--q-danger-border)]'
                      : 'border-[var(--q-border)]'
                  )}
                >
                  <label className="inline-flex items-center gap-1.5 cursor-pointer min-w-0 font-medium text-[var(--q-ink)]">
                    <input
                      type="checkbox"
                      checked={allEligibleSelected}
                      onChange={toggleSelectAllEmail}
                      disabled={eligibleEmailIds.length === 0}
                      className="w-3.5 h-3.5 rounded shrink-0 cursor-pointer accent-[var(--q-ink)] disabled:opacity-40"
                      title="Select all leads that have NOT been emailed yet (auto-deselects already-emailed leads)"
                    />
                    <span className="truncate">
                      {isFollowUpStepActive
                        ? (selectedEmailLeads.length > 0
                          ? `${selectedEmailLeads.length} due selected`
                          : `Select all (${eligibleEmailIds.length} due)`)
                        : (selectedEmailLeads.length > 0
                          ? `${selectedEmailLeads.length} unsent selected`
                          : `Select all (${eligibleEmailIds.length} unsent)`)}
                    </span>
                  </label>
                  {selectedEmailLeads.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSelectedEmailIds(new Set())}
                      className="hover:underline shrink-0 font-medium text-[var(--q-muted)] cursor-pointer"
                    >
                      Clear
                    </button>
                  ) : !isFollowUpStepActive && alreadyEmailedInQueueCount > 0 ? (
                    <span className="shrink-0 text-[9px] text-[var(--q-muted)] tabular-nums">
                      {alreadyEmailedInQueueCount} sent
                    </span>
                  ) : null}
                </div>

                {selectedEmailLeads.length > 0 && (
                  selectedMissingPreviewLeads.length > 0 ? (
                    <div className="px-2 py-1.5 rounded-lg flex flex-wrap items-center justify-between gap-1.5 text-[10px] bg-[var(--q-danger-soft)] border border-[var(--q-danger-border)]">
                      <span className="font-semibold inline-flex items-center gap-1 min-w-0 text-[var(--q-danger)]">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {selectedWithPreviewCount} link ready · {selectedMissingPreviewLeads.length} missing
                        </span>
                      </span>
                      <Button
                        size="xs"
                        disabled={isSyncing}
                        onClick={() => handleSyncMissingLinks(selectedMissingPreviewLeads)}
                        className="h-5 px-2 text-[10px] font-semibold shrink-0"
                      >
                        {isSyncing && previewSyncState?.active
                          ? `${previewSyncState.completed}/${previewSyncState.total}`
                          : `Generate ${selectedMissingPreviewLeads.length}`}
                      </Button>
                    </div>
                  ) : (
                    <div className="px-1 flex items-center gap-1.5 text-[10.5px] font-medium text-[var(--q-ok)]">
                      <Check className="w-3 h-3 shrink-0" />
                      <span className="tabular-nums">All {selectedEmailLeads.length} links ready</span>
                    </div>
                  )
                )}
              </div>
            )}
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--q-muted)]" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => { setQueueSearch(e.target.value); setActiveIndex(0); }}
                placeholder="Search queue..."
                className="w-full h-7 pl-7 pr-2 rounded-lg text-[11px] outline-none bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] focus:border-[var(--q-ink)]/50"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 relative" ref={moreFiltersRef}>
              {[
                { id: 'all', label: 'All' },
                { id: 'ready', label: 'Ready' },
                { id: 'due', label: dueCount > 0 ? `Due (${dueCount})` : 'Due' },
                { id: 'replied', label: repliedCount > 0 ? `Replied (${repliedCount})` : 'Replied' },
                { id: 'opened', label: filterCounts.opened > 0 ? `Opened (${filterCounts.opened})` : 'Opened' }
              ].map(f => (
                <Button
                  key={f.id}
                  variant={queueFilter === f.id ? 'default' : 'outline'}
                  size="xs"
                  onClick={() => { setQueueFilter(f.id as any); setActiveIndex(0); setMoreFiltersOpen(false); }}
                  className="h-6 px-2 text-[10px] tabular-nums"
                >
                  {f.label}
                </Button>
              ))}
              {isSocialTab && socialWaFallbackCount > 0 && (
                <Button
                  variant={queueFilter === 'not_on_wa' ? 'default' : 'secondary'}
                  size="xs"
                  onClick={() => { setQueueFilter(queueFilter === 'not_on_wa' ? 'all' : 'not_on_wa'); setActiveIndex(0); setMoreFiltersOpen(false); }}
                  className={cn(
                    'h-6 px-2 text-[10px] tabular-nums',
                    queueFilter !== 'not_on_wa' && 'bg-[var(--q-warn-soft)] text-[var(--q-warn)] border-[var(--q-warn-border)]'
                  )}
                >
                  Not on WA ({socialWaFallbackCount})
                </Button>
              )}
              {!isFollowUpsMode && isSocialTab && socialMissingCount > 0 && (
                <Button
                  variant={showMissingSocial ? 'default' : 'outline'}
                  size="xs"
                  onClick={() => { setShowMissingSocial(prev => !prev); setActiveIndex(0); }}
                  className="h-6 px-2 text-[10px] tabular-nums"
                >
                  {showMissingSocial ? `Hide missing (${socialMissingCount})` : `Show missing (${socialMissingCount})`}
                </Button>
              )}
              {(() => {
                const secondaryOptions = [
                  { id: 'has_email' as const, label: `Has email (${filterCounts.hasEmail})`, short: `Email (${filterCounts.hasEmail})` },
                  { id: 'no_website' as const, label: `No website (${filterCounts.noWebsite})`, short: `No site (${filterCounts.noWebsite})` },
                  { id: 'weak_site' as const, label: `Weak site (${filterCounts.weakSite})`, short: `Weak (${filterCounts.weakSite})` },
                  { id: 'has_website' as const, label: `Has website (${filterCounts.hasWebsite})`, short: `Has site (${filterCounts.hasWebsite})` },
                  { id: 'preview_live' as const, label: `Preview live (${filterCounts.previewLive})`, short: `Live (${filterCounts.previewLive})` },
                  { id: 'needs_sync' as const, label: `Unsynced links (${filterCounts.needsSync})`, short: 'Unsynced' },
                  { id: 'not_sent' as const, label: `Unsent only (${filterCounts.notSent})`, short: 'Unsent' },
                  { id: 'starred' as const, label: `Starred (${filterCounts.starred})`, short: 'Starred' },
                  { id: 'flagged' as const, label: `Flagged (${flaggedCount})`, short: `Flagged (${flaggedCount})` }
                ];
                const activeSecondary = secondaryOptions.find(o => o.id === queueFilter) || null;
                return (
                  <div className="relative">
                    <Button
                      variant={activeSecondary ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => setMoreFiltersOpen(prev => !prev)}
                      className="h-6 px-2 text-[10px]"
                    >
                      <span>{activeSecondary ? activeSecondary.short : 'More'}</span>
                      <ChevronDown className="w-2.5 h-2.5" />
                    </Button>
                    {moreFiltersOpen && (
                      <Card className="absolute left-0 top-full mt-1 w-44 p-1 shadow-xl z-[1200] space-y-0.5 max-h-64 overflow-y-auto border-[var(--q-border-strong)]">
                        {secondaryOptions.map(opt => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setQueueFilter(opt.id);
                              setActiveIndex(0);
                              setMoreFiltersOpen(false);
                            }}
                            className={cn(
                              'w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer',
                              queueFilter === opt.id
                                ? 'text-[var(--q-ok)] bg-[var(--q-ok-soft)]'
                                : 'text-[var(--q-ink)] hover:bg-[var(--q-surface)]'
                            )}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </Card>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--q-border)]">
            {queueLeads.length > 0 ? queueLeads.slice(0, visibleQueueCount).map((b, i) => {
              const isActive = i === activeIndex;
              const hasContact = hasChannelContact(b, channel);
              const flags = getLeadDispositions(b.tags);
              const stageBadge = getStageBadge(b);
              const followUp = getFollowUpInfo(b);
              return (
                <div
                  key={b.id}
                  onClick={() => setActiveIndex(i)}
                  className={cn(
                    'px-3.5 py-2.5 cursor-pointer border-l-2 transition-colors',
                    isActive
                      ? 'bg-[var(--q-surface)]/80 border-l-[var(--q-ink)]'
                      : 'bg-transparent border-l-transparent hover:bg-[var(--q-surface)]/50'
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      {(() => {
                        const alreadySent = isAlreadySentOnChannel(b, channel);
                        const emailDefect = channel === 'email' ? getEmailDefectReason(b.email) : null;
                        const eligible = isEligibleForChannelSelect(b, channel);
                        return (
                          <input
                            type="checkbox"
                            checked={eligible && selectedEmailIds.has(b.id)}
                            disabled={!eligible}
                            onClick={(e) => toggleEmailSelect(b, e)}
                            onChange={() => {}}
                            aria-label={
                              emailDefect
                                ? `${b.business_name}: ${emailDefect}`
                                : alreadySent
                                  ? `${b.business_name} already contacted`
                                  : eligible
                                    ? `Select ${b.business_name}`
                                    : `${b.business_name} cannot be contacted on ${channel}`
                            }
                            title={
                              emailDefect
                                ? `${emailDefect} (${b.email || 'none'})`
                                : alreadySent
                                  ? `Already contacted on ${channel} (auto-excluded by Select all)`
                                  : eligible
                                    ? `Select for bulk action on ${channel}`
                                    : `Missing valid ${channel} contact or flagged`
                            }
                            className="w-3.5 h-3.5 rounded shrink-0 cursor-pointer accent-[var(--q-ink)] disabled:opacity-35 disabled:cursor-not-allowed"
                          />
                        );
                      })()}
                      <span className="text-xs font-semibold truncate text-[var(--q-ink)]">
                        {b.business_name}
                      </span>
                    </div>
                    {b.is_interested && <Star className="w-3 h-3 shrink-0 fill-current text-amber-500" />}
                  </div>
                  <div className="text-[11px] mt-0.5 flex items-center justify-between gap-1.5 text-[var(--q-muted)]">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate">{b.preview_url ? 'Link ready' : 'Needs sync'}</span>
                      {isSocialTab && isWaFallback(b) && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-muted)] leading-none shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-warn)] shrink-0" />
                          <span>Not on WA</span>
                        </span>
                      )}
                    </span>
                    {stageBadge.stage !== 'new' ? (
                      <Badge
                        variant={
                          stageBadge.stage === 'won'
                            ? 'success'
                            : stageBadge.stage === 'replied'
                              ? 'info'
                              : stageBadge.stage === 'lost'
                                ? 'destructive'
                                : 'default'
                        }
                        className="text-[9px] px-1.5 py-0 leading-tight shrink-0"
                      >
                        {stageBadge.label}
                      </Badge>
                    ) : !hasContact ? (
                      <span className="text-[var(--q-warn)]">No {channel}</span>
                    ) : null}
                  </div>
                  {!isFollowUpsMode && crossChannelMode === 'all' && (() => {
                    const otherCh = getOtherContactedChannel(b, channel);
                    if (!otherCh) return null;
                    return (
                      <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[9.5px] font-medium text-[var(--q-muted)]">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                        <span>Sent on {otherCh}</span>
                      </div>
                    );
                  })()}
                  {followUp && (
                    <div
                      className={cn(
                        'text-[10px] font-medium mt-0.5 flex items-center justify-between gap-1',
                        followUp.isDue ? 'text-[var(--q-warn)]' : 'text-[var(--q-muted)]'
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        {followUp.isDue && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-warn)] shrink-0" />
                        )}
                        <span>{followUp.text}</span>
                      </span>
                      {isFollowUpsMode && b.campaign_id != null && campaignNameMap.get(Number(b.campaign_id)) && (
                        <span className="truncate max-w-[110px] text-[var(--q-muted)]">
                          {campaignNameMap.get(Number(b.campaign_id))}
                        </span>
                      )}
                    </div>
                  )}
                  {channel === 'email' && getEmailDefectReason(b.email) && (
                    <div
                      className="mt-1 inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--q-danger)]"
                      title={`${getEmailDefectReason(b.email)}: ${b.email || 'none'}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-danger)] shrink-0" />
                      <span className="truncate">{getEmailDefectReason(b.email)}</span>
                    </div>
                  )}
                  {flags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {flags.slice(0, 2).map(flag => (
                        <Badge
                          key={flag.id}
                          variant={
                            flag.tone === 'danger'
                              ? 'destructive'
                              : flag.tone === 'warn'
                                ? 'warning'
                                : flag.tone === 'info'
                                  ? 'info'
                                  : 'default'
                          }
                          className="text-[9px] px-1.5 py-0 leading-tight"
                        >
                          {flag.shortLabel}
                        </Badge>
                      ))}
                      {flags.length > 2 && (
                        <Badge className="text-[9px] font-semibold px-1.5 py-0 rounded-full border-0 bg-[var(--q-muted-bg)] text-[var(--q-muted)]">
                          +{flags.length - 2}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              );
            }) : (
              <div className="p-6 text-center text-xs text-[var(--q-muted)]">
                No leads match this filter.
              </div>
            )}
            {queueLeads.length > visibleQueueCount && (
              <div className="p-2.5 text-center border-t border-[var(--q-border)]">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setVisibleQueueCount(prev => prev + 100)}
                  className="text-[11px] font-medium text-[var(--q-accent)] hover:bg-[var(--q-accent-soft)]"
                >
                  Show 100 more ({(queueLeads.length - visibleQueueCount).toLocaleString()} remaining)
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Pane 2: Message Composer */}
        <div data-tour="outreach-composer" className="p-5 space-y-3 lg:border-r border-b lg:border-b-0 border-[var(--q-border)] min-w-0">
          {activeLead ? (
            <>
              <div className="flex flex-col gap-2.5 pb-2.5 border-b border-[var(--q-border)]">
                <div className="min-w-0 flex items-start gap-2">
                  <button
                    type="button"
                    onClick={() => toggleInterested(activeLead.id)}
                    title={activeLead.is_interested ? 'Remove from Starred' : 'Star for later research'}
                    className={cn(
                      'mt-0.5 p-1 rounded hover:bg-[var(--q-hover)] shrink-0 cursor-pointer',
                      activeLead.is_interested ? 'text-amber-500' : 'text-[var(--q-muted)]'
                    )}
                  >
                    <Star className={cn('w-3.5 h-3.5', activeLead.is_interested && 'fill-current')} />
                  </button>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onInspect ? (
                        <button
                          type="button"
                          onClick={() => onInspect(activeLead)}
                          className="text-sm font-semibold truncate hover:underline text-left block max-w-full text-[var(--q-ink)] cursor-pointer"
                          title="Open full business details"
                        >
                          {activeLead.business_name}
                        </button>
                      ) : (
                        <div className="text-sm font-semibold truncate text-[var(--q-ink)]">
                          {activeLead.business_name}
                        </div>
                      )}
                      {(() => {
                        const campName = activeLead.campaign_id != null ? campaignNameMap.get(Number(activeLead.campaign_id)) : null;
                        const loc = [activeLead.city, (activeLead as any)?.country].filter(Boolean).join(', ');
                        const meta = [campName, loc].filter(Boolean).join(' · ');
                        const tz = (activeLead as any)?.timezone;
                        let localTime: string | null = null;
                        if (tz) {
                          try {
                            localTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: String(tz) }).format(new Date());
                          } catch {
                            localTime = null;
                          }
                        }
                        if (!meta && !localTime) return null;
                        return (
                          <>
                            {meta && (
                              <Badge className="text-[10px] font-medium px-1.5 py-0 text-[var(--q-muted)] shrink-0">
                                {meta}
                              </Badge>
                            )}
                            {localTime && (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-mono tabular-nums text-[var(--q-muted)] shrink-0"
                                title={`Current local time in ${loc || tz} (${tz})`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                                {localTime} local
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--q-muted)]">
                      <span className="truncate">
                        {channel === 'email'
                          ? (activeLead.email || 'No email found yet')
                          : channel === 'whatsapp'
                            ? (activeLead.phone || 'No phone found yet')
                            : (getSocialUrlForChannel(activeLead, channel) || `No ${channel} profile URL found yet`)}
                      </span>
                      {channel === 'email' && activeLead.email && getEmailDefectReason(activeLead.email) && (
                        <Badge variant="destructive" className="font-sans text-[10px] font-semibold px-1.5 py-0 shrink-0">
                          {getEmailDefectReason(activeLead.email)}
                        </Badge>
                      )}
                      {((channel === 'email' && !activeLead.email)
                        || (channel === 'whatsapp' && !activeLead.phone)
                        || (channel !== 'email' && channel !== 'whatsapp' && !getSocialUrlForChannel(activeLead, channel))) && (
                        <button
                          type="button"
                          onClick={() => osintLead(activeLead)}
                          className="font-sans text-[10px] font-medium px-2 py-0.5 rounded-md hover:bg-[var(--q-surface)] shrink-0 bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] shadow-xs cursor-pointer transition-colors"
                        >
                          Find details
                        </button>
                      )}
                    </div>
                    {isSocialTab && isWaFallback(activeLead) && (
                      <div className="mt-1.5">
                        <Badge variant="warning" className="text-[10px] px-2 py-0.5 font-semibold">
                          Not on WhatsApp - Reach on {CHANNELS.find(c => c.id === channel)?.label || channel}
                        </Badge>
                      </div>
                    )}
                    {channel === 'whatsapp' && isWaFallback(activeLead) && (() => {
                      const fallbackSocials = (['instagram', 'facebook', 'linkedin'] as const)
                        .filter(ch => Boolean(getSocialUrlForChannel(activeLead, ch)));
                      if (fallbackSocials.length === 0) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {fallbackSocials.map(ch => (
                            <Button
                              key={ch}
                              variant="secondary"
                              size="xs"
                              onClick={() => {
                                setPendingLeadId(activeLead.id);
                                setQueueFilter('all');
                                setChannel(ch);
                              }}
                              className="h-6 px-2 text-[10px] font-semibold bg-[var(--q-warn-soft)] text-[var(--q-warn)] border border-[var(--q-warn-border)] hover:opacity-85"
                            >
                              Switch to {CHANNELS.find(c => c.id === ch)?.label || ch}
                              <ArrowRight className="w-2.5 h-2.5 ml-1" />
                            </Button>
                          ))}
                        </div>
                      );
                    })()}
                    {getLeadDispositions(activeLead.tags).length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 mt-1.5">
                        {getLeadDispositions(activeLead.tags).map(flag => (
                          <button
                            key={flag.id}
                            type="button"
                            onClick={() => toggleLeadFlag(activeLead.id, flag.id)}
                            title={`Click to remove "${flag.label}" flag`}
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 hover:opacity-80 transition-opacity cursor-pointer"
                            style={getDispositionStyle(flag.tone)}
                          >
                            <span>{flag.label}</span>
                            <X className="w-2.5 h-2.5" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-7">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => updateLeadStage(activeLead.id, isRepliedLead(activeLead) ? 'messaged' : 'replied')}
                    title={isRepliedLead(activeLead) ? 'Unmark Replied' : 'Mark this business as Replied (stops cold follow-ups)'}
                    className={cn(
                      isRepliedLead(activeLead) && 'bg-[var(--q-info-soft)] text-[var(--q-info)] border-[var(--q-info-border)]'
                    )}
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>Replied</span>
                  </Button>
                  {isClientLead(activeLead) && (
                    <Badge variant="success" className="text-[10.5px] font-medium px-2 py-0.5 inline-flex items-center gap-1">
                      <Award className="w-3 h-3" />
                      <span>Client</span>
                    </Badge>
                  )}
                  <Badge variant="default" className="ml-auto capitalize inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--q-body)]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                    {CHANNELS.find(c => c.id === channel)?.label || channel}
                  </Badge>
                </div>
              </div>

              {/* "Why them:" Rationale Strip */}
              <div className="px-3 py-2 rounded-lg text-xs flex flex-wrap items-center gap-1.5 bg-[var(--q-surface)] border border-[var(--q-border)]">
                <span className="font-semibold text-[var(--q-ink)]">Why them:</span>
                <span className="text-[var(--q-body)]">
                  {activeWhyReasons.join(' · ')}
                </span>
              </div>

              {/* WhatsApp Anti-Ban Safe Mode & Warmup Pacing Bar */}
              {channel === 'whatsapp' && (() => {
                const tierCfg = WARMUP_TIERS[waSafety.tier] || WARMUP_TIERS.new;
                const capReached = waSafety.count >= tierCfg.dailyCap;
                const hasUrlInFirstMsg = touchStep === 'initial' && /https?:\/\//i.test(draftText);
                return (
                  <div className="px-3 py-2 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] border bg-[var(--q-surface)] border-[var(--q-border)]">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateWaSafety({ safeMode: !waSafety.safeMode })}
                        title="Safe Mode removes external links from 1st WhatsApp messages and varies wording per lead to avoid restrictions"
                        className="inline-flex items-center gap-1.5 font-semibold hover:opacity-80 transition-opacity cursor-pointer text-[var(--q-ink)]"
                      >
                        {waSafety.safeMode ? (
                          <ShieldCheck className="w-3.5 h-3.5 text-[var(--q-accent)]" />
                        ) : (
                          <ShieldAlert className="w-3.5 h-3.5 text-[var(--q-warn)]" />
                        )}
                        <span>Safe Mode: {waSafety.safeMode ? 'ON' : 'OFF'}</span>
                      </button>

                      {waSafety.safeMode && touchStep === 'initial' && (
                        <>
                          <span className="text-[var(--q-muted)]">· No link in 1st msg</span>
                          <button
                            type="button"
                            onClick={handleShuffleWording}
                            title="Generate a different natural phrasing for this lead"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium transition-colors bg-[var(--q-card)] text-[var(--q-ink)] border border-[var(--q-border)] hover:bg-[var(--q-hover)] cursor-pointer"
                          >
                            <Shuffle className="w-2.5 h-2.5" />
                            <span>Shuffle wording</span>
                          </button>
                        </>
                      )}

                      {hasUrlInFirstMsg && (
                        <span className="font-medium text-[var(--q-warn)]">
                          · Link in 1st msg raises spam risk on new numbers
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={waSafety.tier}
                        onChange={(e) => updateWaSafety({ tier: e.target.value as WarmupTier })}
                        aria-label="WhatsApp account warmup level"
                        minMenuWidth={150}
                        className="h-6 px-2 rounded-md text-[10px]"
                      >
                        {(Object.values(WARMUP_TIERS) as Array<typeof WARMUP_TIERS[WarmupTier]>).map(t => (
                          <option key={t.id} value={t.id}>
                            {t.shortLabel}
                          </option>
                        ))}
                      </Select>

                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium tabular-nums text-[var(--q-body)]">
                        <span
                          className={cn(
                            'w-1.5 h-1.5 rounded-full shrink-0',
                            capReached ? 'bg-[var(--q-danger)]' : cooldownSec > 0 ? 'bg-[var(--q-warn)]' : 'bg-[var(--q-ok)]'
                          )}
                        />
                        <span>
                          {waSafety.count}/{tierCfg.dailyCap} today
                          {capReached
                            ? ' · Cap reached'
                            : cooldownSec > 0
                              ? ` · Wait ${formatCooldown(cooldownSec)}`
                              : ' · Ready'}
                        </span>
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Follow-Up Step + Message Style Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { id: 'initial', label: '1st Message' },
                    ...(isDmChannel ? [{ id: 'send_link', label: 'Send Link (Replied)' }] : []),
                    { id: 'followup', label: '2nd Follow-Up' },
                    { id: 'followup_3', label: '3rd Follow-Up' },
                    { id: 'followup_4', label: '4th Follow-Up' },
                    {
                      id: 'opened',
                      label: (Number(activeLead.preview_opens) || 0) > 0
                        ? `Opened (${activeLead.preview_opens}x)`
                        : 'Opened Link'
                    }
                  ].map(step => (
                    <Button
                      key={step.id}
                      variant={touchStep === step.id ? 'default' : 'outline'}
                      size="xs"
                      onClick={() => {
                        setManualStepOverride(true);
                        setTouchStep(step.id as any);
                      }}
                      className="h-6 px-2.5 text-[11px]"
                    >
                      {step.label}
                    </Button>
                  ))}
                </div>

                {touchStep === 'initial' && (
                  <div className="flex flex-wrap items-center gap-1">
                    {[
                      { id: 'elevator', label: 'Elevator Pitch' },
                      { id: 'template', label: 'Template' },
                      { id: 'short', label: 'Short' },
                      { id: 'problem', label: 'Problem-First' },
                      { id: 'friendly', label: 'Friendly' }
                    ].map(t => (
                      <Button
                        key={t.id}
                        variant={tone === t.id ? 'secondary' : 'ghost'}
                        size="xs"
                        onClick={() => setTone(t.id as any)}
                        className={cn(
                          'h-6 px-2 text-[10px]',
                          tone === t.id && 'border-[var(--q-border-strong)] text-[var(--q-ink)] font-semibold'
                        )}
                      >
                        {t.label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>

              {!hasUniquePreviewUrl(activeLead) && (
                channel === 'email' ||
                draftText.includes('[Click Generate Unique Link') ||
                /https?:\/\//i.test(draftText)
              ) && (
                <div className="rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-[var(--q-danger-soft)] border border-[var(--q-danger-border)]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--q-danger)]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>No unique preview link generated for this business yet.</span>
                  </span>
                  <Button
                    size="xs"
                    disabled={isSyncing}
                    onClick={handleSyncActiveLead}
                    className="h-6 px-2.5 text-[11px] font-semibold"
                  >
                    {isSyncing ? 'Generating...' : 'Generate link'}
                  </Button>
                </div>
              )}

              {channel === 'email' && (
                <div>
                  <label className="block text-[10px] font-medium mb-1 uppercase tracking-wider text-[var(--q-muted)]">
                    Subject
                  </label>
                  <input
                    type="text"
                    value={draftSubject}
                    onChange={(e) => setDraftSubject(e.target.value)}
                    placeholder={`Quick website preview for ${activeLead.business_name}`}
                    className="w-full h-8 px-3 rounded-lg text-xs font-medium outline-none bg-[var(--q-surface)] text-[var(--q-ink)] border border-[var(--q-border)] focus:border-[var(--q-ink)]/50 focus:bg-[var(--q-card)]"
                  />
                </div>
              )}

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={channel === 'email' ? 8 : 9}
                className="w-full p-3 rounded-lg text-[13px] leading-relaxed outline-none resize-y bg-[var(--q-surface)] text-[var(--q-ink)] border border-[var(--q-border)] focus:border-[var(--q-ink)]/50 focus:bg-[var(--q-card)]"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={handleCopy}>
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                    <kbd className="text-[10px] font-mono px-1 rounded bg-[var(--q-muted-bg)] text-[var(--q-muted)]">C</kbd>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleResetDraft} title="Restore default template message">
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleSkip}>
                    <span>Skip</span>
                    <kbd className="text-[10px] font-mono px-1 rounded bg-[var(--q-muted-bg)] text-[var(--q-muted)]">S</kbd>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleToggleFlag(quickFlagForChannel.id)}
                    title={
                      hasFlag(activeLead.tags, quickFlagForChannel.id)
                        ? `Remove "${quickFlagForChannel.label}" flag`
                        : `Mark lead as "${quickFlagForChannel.label}" and move to next`
                    }
                    style={
                      hasFlag(activeLead.tags, quickFlagForChannel.id)
                        ? getDispositionStyle(quickFlagForChannel.id === 'email_bounced' ? 'danger' : 'warn')
                        : undefined
                    }
                  >
                    {hasFlag(activeLead.tags, quickFlagForChannel.id) ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Flag className="w-3.5 h-3.5" />
                    )}
                    <span>{quickFlagForChannel.label}</span>
                  </Button>
                  <div className="relative" ref={flagMenuRef}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setFlagMenuOpen(o => !o)}
                      title="Mark lead disposition / channel status"
                    >
                      <span>More flags</span>
                      <ChevronDown className="w-3 h-3" />
                    </Button>
                    {flagMenuOpen && (
                      <Card className="absolute left-0 bottom-full mb-1.5 w-52 shadow-lg p-1.5 z-30 space-y-0.5 border-[var(--q-border-strong)]">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                          Outreach flags
                        </div>
                        {DISPOSITIONS.map(opt => {
                          const active = hasFlag(activeLead.tags, opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleToggleFlag(opt.id)}
                              className="w-full px-2 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 text-left transition-colors hover:bg-[var(--q-hover)] text-[var(--q-ink)] cursor-pointer"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className={cn(
                                    'w-2 h-2 rounded-full shrink-0',
                                    opt.tone === 'danger'
                                      ? 'bg-[var(--q-danger)]'
                                      : opt.tone === 'warn'
                                        ? 'bg-[var(--q-warn)]'
                                        : opt.tone === 'info'
                                          ? 'bg-[var(--q-info)]'
                                          : 'bg-[var(--q-muted)]'
                                  )}
                                />
                                <span className="truncate">{opt.label}</span>
                              </span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--q-ok)]" />}
                            </button>
                          );
                        })}
                      </Card>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {channel !== 'email' && (
                    <label
                      className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none mr-1 text-[var(--q-muted)]"
                      title="Automatically open WhatsApp/Social when clicking Approve & next"
                    >
                      <input
                        type="checkbox"
                        checked={autoOpenOnApprove}
                        onChange={(e) => setAutoOpenOnApprove(e.target.checked)}
                        className="rounded accent-[var(--q-ink)]"
                      />
                      <span>Auto-open</span>
                    </label>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleOpenChannel}
                    title={
                      channel === 'whatsapp' && companionReady
                        ? 'Single-tab mode active: reuses your already-open WhatsApp Web tab'
                        : undefined
                    }
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>
                      {channel === 'whatsapp'
                        ? (activeLead.phone ? 'Open WhatsApp' : 'No phone (Copy)')
                        : channel === 'email'
                          ? (activeLead.email ? 'Open Email' : 'No email (Copy)')
                          : `Copy & Open ${CHANNELS.find(c => c.id === channel)?.label.split(' ')[0]}`}
                    </span>
                    {channel === 'whatsapp' && companionReady && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0 bg-[var(--q-ok)]"
                        aria-label="Single-tab WhatsApp reuse active"
                      />
                    )}
                  </Button>
                  {channel === 'email' && smtpReady && (
                    <Button
                      size="sm"
                      disabled={isSendingSingle || !activeLead.email}
                      onClick={handleSendSingleEmail}
                      className="px-3.5 font-semibold"
                    >
                      {isSendingSingle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                      <span>{isSendingSingle ? 'Sending...' : 'Send Email'}</span>
                    </Button>
                  )}
                  {(isFollowUpsMode || isFollowUpDue(activeLead)) && (
                    <>
                      <Button variant="secondary" size="sm" onClick={() => snoozeFollowUp(activeLead.id, 3)} title="Snooze follow-up by 3 days" className="px-2">
                        +3d
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => snoozeFollowUp(activeLead.id, 7)} title="Snooze follow-up by 7 days" className="px-2">
                        +7d
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => clearLeadFollowUp(activeLead.id)} title="Complete follow-up sequence (remove from Due queue)" className="px-2">
                        Done
                      </Button>
                    </>
                  )}
                  <Button
                    variant={channel === 'email' && smtpReady ? 'secondary' : 'default'}
                    size="sm"
                    onClick={handleSendAndNext}
                    className="px-3.5 font-semibold"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Approve &amp; next</span>
                    <kbd className="text-[10px] font-mono px-1 rounded bg-white/15">A</kbd>
                  </Button>
                </div>
              </div>
              <div className="px-4 py-1.5 border-t border-[var(--q-border)] bg-[var(--q-canvas)]/50 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-[var(--q-muted)] select-none">
                <span className="inline-flex items-center gap-1">
                  <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]">A</kbd>
                  <span>Approve &amp; next</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]">S</kbd>
                  <span>Skip</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]">C</kbd>
                  <span>Copy</span>
                </span>
                <span className="inline-flex items-center gap-1 ml-auto">
                  <kbd className="font-mono px-1.5 py-0.5 rounded border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)]">Ctrl+K</kbd>
                  <span>Jump anywhere</span>
                </span>
              </div>
            </>
          ) : (
            <div className="py-16 text-center space-y-2.5 text-xs text-[var(--q-muted)]">
              <div>
                {isFollowUpsMode
                  ? 'All follow-ups due on this channel are cleared.'
                  : 'Select leads on 1. Discover to prepare personalized outreach.'}
              </div>
              {!isFollowUpsMode && !ignoreCampaignScope && activeCampaignId !== null && leads.length > 0 && (
                <Button size="sm" onClick={() => setIgnoreCampaignScope(true)} className="font-semibold">
                  Show All Campaigns ({leads.length} leads)
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Pane 3: Clean Light Context & Preview Rail */}
        <div className="flex flex-col p-4 gap-4 bg-[var(--q-surface)]/55 min-w-0">
          {activeLead ? (
            <>
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-muted)]">
                  Live preview
                </div>
                <div className="rounded-lg border border-[var(--q-border)] bg-[var(--q-card)] overflow-hidden">
                  <div className="px-3 py-2 text-[10.5px] font-mono flex items-center justify-between gap-2 bg-[var(--q-surface)] border-b border-[var(--q-border)] text-[var(--q-muted)]">
                    <span className="truncate">
                      {activeLead.preview_url ? activeLead.preview_url.replace(/^https?:\/\//, '').replace(/\?.*$/, '') : 'preview.not-synced-yet'}
                    </span>
                    {activeLead.preview_url && (
                      <a
                        href={activeLead.preview_url}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 text-[var(--q-ok)] hover:opacity-75"
                        title="Open live preview"
                        aria-label="Open live preview"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="p-3.5 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--q-ok)]">
                      {activeLead.category || 'Business'} Preview
                    </div>
                    <div className="text-sm font-semibold leading-snug text-[var(--q-ink)]">
                      {activeLead.business_name}
                    </div>
                    <div className="text-[11px] text-[var(--q-muted)] tabular-nums">
                      {[
                        (Number(activeLead.rating) || 0) > 0 ? `${activeLead.rating}★` : null,
                        (Number(activeLead.reviews_count) || 0) > 0 ? `${activeLead.reviews_count} reviews` : null,
                        activeLead.city || 'Local',
                      ].filter(Boolean).join(' · ')}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {(Number(activeLead.preview_opens) || 0) > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--q-border)] bg-[var(--q-card)] text-[10px] font-medium tabular-nums text-[var(--q-ink)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--q-ok)]" />
                          Opened {activeLead.preview_opens}x
                        </span>
                      )}
                      {activeLead.phone && (
                        <span className="text-[11px] font-mono text-[var(--q-body)] tabular-nums">
                          {activeLead.phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="text-[11px] leading-relaxed text-[var(--q-muted)] space-y-2.5">
                <p>
                  This business receives its own unique 14-day preview link populated live from Notion.
                </p>
                {activeLead.preview_url ? (
                  <a
                    href={activeLead.preview_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex w-full h-8 rounded-lg text-xs font-semibold items-center justify-center gap-1.5 border border-[var(--q-border)] bg-[var(--q-card)] text-[var(--q-ink)] hover:bg-[var(--q-hover)] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Live Preview</span>
                  </a>
                ) : (
                  <Button
                    size="sm"
                    disabled={isSyncing}
                    onClick={handleSyncActiveLead}
                    className="w-full"
                  >
                    {isSyncing ? 'Generating...' : 'Generate Unique Link'}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <div className="p-6 text-center text-xs text-[var(--q-muted)]">
              Preview appears here once a lead is selected.
            </div>
          )}
        </div>
      </Card>

      <BulkEmailLaunchModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        queueLeads={queueLeads}
        selectedLeads={selectedEmailLeads}
        smtpReady={smtpReady}
        sendMode={isFollowUpStepActive ? 'followup' : 'initial'}
        onConfirmSend={handleConfirmBulkEmail}
        onGenerateMissingLinks={handleSyncMissingLinks}
        isGeneratingLinks={isSyncing}
        linkProgress={previewSyncState?.active ? { completed: previewSyncState.completed, total: previewSyncState.total } : null}
      />
    </div>
  );
}
